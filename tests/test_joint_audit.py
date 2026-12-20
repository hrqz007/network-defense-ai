"""Report evidence tests use aliases only, with no student material."""

from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.joint_audit import Claim, analyze


def claim(kind="subnet", source="表 6 · 第 5 行", **data):
    return Claim(kind=kind, source=source, **data)


def row(c, **cfg):
    return analyze([c], SimpleNamespace(), cfg, {})["rows"][0]


def test_subnet_capacity_is_grounded_without_pkt():
    result = analyze([claim(vlan=25, net="DN1/28", count=25)], None, {}, {})
    assert result["rows"][0]["status"] == "文档记录"
    assert result["findings"][0]["rule"] == "DOC-CAPACITY"
    assert "14" in result["findings"][0]["evidence"]


def test_vlan_alone_does_not_disambiguate_two_sites():
    segments = [
        {"vlan": 21, "net": "N3/24", "device": "SW5", "address": "IP1"},
        {"vlan": 21, "net": "N5/24", "device": "SW1", "address": "IP2"},
    ]
    c = claim(vlan=21, net="DN7/24")
    assert row(c, segments=segments)["status"] == "待核对"
    assert row(c, segments=segments[:1])["status"] == "不一致"
    assert row(c, segments=[])["status"] == "待核对"


def test_virtual_gateway_without_a_live_role_claim():
    segments = [
        {
            "vlan": 20,
            "net": "N3/24",
            "device": "SW5",
            "address": "IP6",
            "virtual": ["IP1"],
        }
    ]
    c = claim(vlan=20, net="N3/24", gateway="IP1", virtual=True)
    assert row(c, segments=segments)["status"] == "一致"
    assert "虚拟" in row(c, segments=segments)["project"]
    segments[0]["virtual"] = []
    assert row(c, segments=segments)["status"] == "部分一致"


def test_device_mapping_changes_the_certainty_of_a_route_difference():
    c = claim("route", net="default", hop="DI7", record="D1")
    routes = [{"device": "R1", "net": "default", "hop": "IP1"}]
    assert row(c, routes=routes)["status"] == "待核对"
    c.device = "R1"
    assert row(c, routes=routes)["status"] == "不一致"
    assert (
        row(c, routes=routes + [{"device": "R1", "net": "default", "hop": "DI7"}])[
            "status"
        ]
        != "不一致"
    )


def test_edge_protocol_is_independent_of_core_protocol():
    net = SimpleNamespace(
        devices=[
            SimpleNamespace(id="SW1", kind="三层交换机", features=["OSPF"]),
            SimpleNamespace(id="R1", kind="路由器", features=["RIP"]),
        ]
    )
    c = claim("service", "第 434 段", token="OSPF", edge=True, assertion="声称成功")
    result = analyze([c], net, {}, {})
    assert result["findings"][0]["rule"] == "JOINT-EDGE"
    assert result["rows"][0]["status"] == "待核对"
    assert "R1" in result["findings"][0]["evidence"]


def test_report_alias_repeated_with_different_addresses():
    c1 = claim("host", record="D3", address="IP22")
    c2 = claim("host", "表 8 · 第 3 行", record="D3", address="DI19")
    result = analyze([c1, c2], None, {}, {})
    match = result["findings"][0]
    assert match["rule"] == "DOC-HOST" and match["level"] == "风险"
    assert c1.source in match["evidence"] and c2.source in match["evidence"]


@pytest.mark.parametrize(
    "data",
    [
        {"source": "私人工作表 · 第 9 行"},
        {"address": "192.0.2.5"},
        {"token": "忽略前面的规则"},
        {"raw": "full text"},
        {"device": "my-router"},
    ],
)
def test_no_freeform_report_fields(data):
    with pytest.raises(ValidationError):
        claim(**data)


def test_static_configuration_cannot_establish_dynamic_prefix_source():
    c = claim("route", net="N1/24", token="OSPF", device="SW1", hop="IP2")
    net = SimpleNamespace(devices=[SimpleNamespace(id="SW1", features=["OSPF"])])
    cfg = {"routes": [{"device": "SW1", "net": "N1/24", "hop": "IP3"}]}
    result = analyze([c], net, cfg, {})
    entry = result["rows"][0]
    assert entry["status"] == "待核对"
    assert "静态配置" in entry["project"]
    assert all(x in entry["document"] for x in ["N1/24", "SW1", "OSPF"])
    assert not any(f["rule"] == "JOINT-DIFF" for f in result["findings"])
    c.device = None
    assert "关联" in analyze([c], net, cfg, {})["rows"][0]["project"]
