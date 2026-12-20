"""Synthetic, offline contract tests for browser observations and joint review."""

import asyncio
import json

import pytest
from pydantic import ValidationError

from app import engineering_review as er
from app import packet, simulation

LEFT = "GigabitEthernet1/0/3"
RIGHT = "GigabitEthernet1/0/7"


def table(device, peer, local, remote):
    return {
        "device": device,
        "powered": True,
        "forwarding": True,
        "connected": 3,
        "staticCount": 0,
        "rip": 0,
        "ospf": 2,
        "eigrp": 0,
        "sample": [{"code": "O", "net": "N7/24", "hop": "IP7", "out": "Vlan21"}],
        "adj": {
            "full": 3,
            "distinct": 1,
            "limit": 2,
            "explicit": True,
            "area": 0,
            "mask": 0,
            "subnet": 1,
            "timers": 0,
            "duplicateRouterId": 0,
            "peers": [{"device": peer, "local": local, "remote": remote}],
            "paths": [
                {
                    "net": "N7/24",
                    "candidates": 3,
                    "selected": 2,
                    "installed": 2,
                    "metric": 9,
                }
            ],
        },
    }


def port(device, name, net, ip, virtual=False):
    return {
        "device": device,
        "port": name,
        "net": net,
        "address": ip,
        "virtual": ["IP3"] if virtual else [],
        "helpers": [],
        "shutdown": False,
        "setting": "" if virtual else "三层口",
        "group": 0,
        "mode": "",
    }


@pytest.fixture
def project():
    sim = {
        "state": "completed",
        "engine": "opl/0.3",
        "devices": 3,
        "links": 2,
        "boundary": 0,
        "unsupported": 0,
        "stable": True,
        "truncated": False,
        "limited": False,
        "clipped": False,
        "seconds": 240,
        "routes": [table("SW1", "SW2", LEFT, RIGHT), table("SW2", "SW1", RIGHT, LEFT)],
        "dhcp": {
            "clients": 1,
            "ambiguous": 0,
            "possible": 0,
            "bound": 1,
            "unbound": 0,
            "incomplete": 0,
            "boundaryLimited": 0,
            "verified": 1,
            "sample": [
                {
                    "device": "PC1",
                    "server": "SW1",
                    "status": "verified",
                    "conflict": False,
                    "gateway": "IP1",
                }
            ],
        },
        "nat": [],
        "natSkipped": 0,
        "diagnostics": [],
        "channels": [],
        "standby": [
            {
                "device": device,
                "port": "Vlan21",
                "group": 4,
                "role": role,
                "peers": 1,
                "vip": "IP3",
            }
            for device, role in [("SW1", "Active"), ("SW2", "Standby")]
        ],
    }
    return {
        "version": "8.2",
        "other": 0,
        "skipped": 0,
        "simulation": sim,
        "devices": [
            {"id": d, "kind": "三层交换机", "features": ["OSPF"], "vlans": [21]}
            for d in ("SW1", "SW2")
        ]
        + [{"id": "PC1", "kind": "终端", "features": [], "vlans": []}],
        "cables": [
            {
                "a": "SW1",
                "b": "SW2",
                "pa": LEFT,
                "pb": RIGHT,
                "ma": "",
                "mb": "",
                "media": "铜缆",
            },
            {
                "a": "SW2",
                "b": "PC1",
                "pa": "FastEthernet0/2",
                "pb": "FastEthernet0",
                "ma": "VLAN 21",
                "mb": "",
                "media": "铜缆",
            },
        ],
        "signals": {
            "ports": [
                port("SW1", LEFT, "N4/30", "IP4"),
                port("SW2", RIGHT, "N5/30", "IP5"),
                port("SW1", "Vlan21", "N1/24", "IP1", True),
                port("SW2", "Vlan21", "N1/24", "IP2", True),
            ],
            "pools": [
                {
                    "device": "SW1",
                    "type": "IOS",
                    "enabled": True,
                    "net": "N1/24",
                    "gateway": "IP1",
                    "dns": "",
                    "start": "",
                    "end": "",
                    "excluded": 3,
                    "gatewayExcluded": True,
                    "capacity": 200,
                    "rangeOK": True,
                    "gatewayOK": True,
                    "collision": False,
                }
            ],
        },
    }


@pytest.mark.parametrize(
    ("path", "bad"),
    [
        ("rawConfig", "synthetic private configuration"),
        ("officialRuntime", True),
        ("gradeAllowed", True),
        ("routes.0.sample.0.hop", "192.0.2.15"),
        ("routes.0.sample.0.net", "192.0.2.0/24"),
        ("routes.0.adj.peers.0.remote", "password synthetic"),
        ("dhcp.sample.0.gateway", "198.51.100.77"),
        ("routes.0.device", "SW99"),
        ("routes.0.adj.peers.0.device", "R99"),
        ("dhcp.sample.0.server", "SRV88"),
        ("standby.1.device", "R88"),
        ("devices", 4),
        ("links", 3),
        ("seconds", 200),
        ("routes.0.ospf", 0),
        ("routes.0.adj.distinct", 12),
        ("routes.0.adj.limit", 1),
        ("routes.1.device", "SW1"),
        ("routes.0.adj.paths.0.installed", 3),
        ("routes.1.adj.paths.0.selected", 4),
        ("dhcp.unbound", 1),
        ("dhcp.verified", 0),
        ("dhcp.restore", {"tried": 1, "verified": 1}),
        ("dhcp.sample.0.server", None),
        (
            "channels",
            [
                {
                    "device": "SW1",
                    "group": 1,
                    "up": True,
                    "protocol": "LACP",
                    "members": 2,
                    "joined": 2,
                    "reserve": 1,
                    "issues": [],
                }
            ],
        ),
        (
            "nat",
            [
                {
                    "device": "SW1",
                    "source": "PC1",
                    "target": "SW2",
                    "protocol": "icmp",
                    "via": False,
                    "attempts": 2,
                    "status": "translated_reply",
                }
            ],
        ),
    ],
)
def test_untrusted_observations_rejected_by_packet(project, path, bad):
    obj = project["simulation"]
    *fields, last = path.split(".")
    for field in fields:
        obj = obj[int(field) if field.isdigit() else field]
    obj[last] = bad
    with pytest.raises(ValidationError) as err:
        packet.Network.model_validate(project)
    assert any(
        "simulation" in e["loc"] or "仿真" in e["msg"] or "OSPF" in e["msg"]
        for e in err.value.errors()
    )


def findings(view, rule):
    return [f for f in view["findings"] if f["rule"] == rule]


def reciprocal_defaults(project):
    project["signals"]["ports"][1]["net"] = "N4/30"
    project["signals"]["routes"] = [
        {"device": "SW1", "net": "default", "hop": "IP5", "port": "", "direct": [LEFT]},
        {
            "device": "SW2",
            "net": "default",
            "hop": "IP4",
            "port": "",
            "direct": [RIGHT],
        },
    ]
    for row, hop in zip(project["simulation"]["routes"], ["IP5", "IP4"]):
        row["staticCount"] = 1
        row["sample"].append({"code": "S", "net": "default", "hop": hop, "out": ""})


@pytest.mark.parametrize("missing", ["prefix", "peer", "stable", "forwarding"])
def test_reciprocal_route_requires_two_observed_next_hops(project, missing):
    reciprocal_defaults(project)
    sim = project["simulation"]
    second = sim["routes"][1]
    if missing == "prefix":
        second["sample"][-1]["net"] = "N8/24"
    elif missing == "peer":
        second["sample"][-1]["hop"] = "IP7"
    elif missing == "stable":
        sim["stable"] = False
    else:
        second["forwarding"] = False
    (finding,) = findings(er.build(er.Submission(packet=project)), "RT-07")
    assert finding["level"] == "风险"
    assert "独立仿真" not in finding["evidence"]


def test_matching_route_samples_cannot_establish_an_actual_loop(project):
    reciprocal_defaults(project)
    view = er.build(er.Submission(packet=project))
    (finding,) = findings(view, "RT-07")
    assert finding["level"] == "风险"
    assert "独立仿真路由表也有这两条记录" in finding["evidence"]
    view.update(findings=[finding], lessons=[], relations=[])

    async def invoke(*_):
        item = {
            "ref": finding["ref"],
            "reason": "两台设备已经形成转发环路。",
            "next": "直接删除默认路由。",
        }
        return json.dumps({"items": [item]}), {}

    asyncio.run(er.explain(view, er.RequestAI(consent=True), invoke))
    (item,) = view["ai"]["items"]
    assert item["reason"] == finding["impact"]
    assert item["next"] == finding["advice"]

    async def follow_up(*_):
        return json.dumps(
            {
                "ref": finding["ref"],
                "reply": "现在直接删除默认路由。",
                "memory": "所有业务中断。",
                "question": "已经形成环路，如何调整？",
            }
        ), {}

    request = er.RequestAI(
        mode="ask", message="如何修改？", ref=finding["ref"], consent=True
    )
    asyncio.run(er.explain(view, request, follow_up))
    discussion = view["dialogs"][finding["ref"]]
    assert "show ip route" in discussion["recent"][-1]["reply"]
    assert "中断" not in discussion["memory"]
    assert discussion["question"] == finding["question"]


@pytest.mark.parametrize("field", ["boundary", "unsupported", "devices", "links"])
def test_partial_simulation_exposes_coverage_limit(project, field):
    project["simulation"][field] = 1 if field != "devices" else 2
    assert (
        simulation.describe(packet.Network.model_validate(project))["state"]
        == "partial"
    )


def radio_project(project):
    s = project["simulation"]
    s.update(engine="opl/0.4", boundary=1)
    d = s["dhcp"]
    d["checkpoints"] = [0, 1, 1, 1]
    d["sample"][0].update(dora=True, relay=True)
    d["wireless"] = [
        {"device": "PC1", "state": "bridged", "ap": "AP1", "savedLease": False}
    ]
    project["devices"].append(
        {"id": "AP1", "kind": "无线AP", "features": [], "vlans": []}
    )
    s["devices"] += 1
    return d


def test_dhcp_radio_report_separates_history_and_simulation(project):
    d = radio_project(project)
    net = packet.Network.model_validate(project)
    summary = simulation.describe(net)
    assert "45、120" in summary["leaseNote"]
    assert summary["leases"][0]["verified"]
    assert "AP1" in summary["leases"][0]["path"]
    assert "四步" in summary["leases"][0]["detail"]
    d.update(checkpoints=[0] * 4, verified=0, bound=0, incomplete=1)
    d["sample"][0].update(server=None, status="incomplete", dora=False)
    d["wireless"][0].update(state="incompatible", reason="security", savedLease=True)
    net = packet.Network.model_validate(project)
    assert not simulation.describe(net)["leases"][0]["verified"]
    row = next(
        x for x in simulation.review(net) if x["rule"] == "SIM-WLAN-incompatible"
    )
    assert "旧租约" in row["evidence"] and "安全设置" in row["evidence"]
    assert row["level"] == "风险"


@pytest.mark.parametrize(
    "change",
    [
        {"ap": "AP98"},
        {"state": "powered-off"},
        {"reason": "security"},
        {"ssid": "unknown"},
        {"password": "not-allowed"},
        {"ap": "PC1"},
    ],
)
def test_dhcp_radio_rejects_unsupported_client_claims(project, change):
    d = radio_project(project)
    d["wireless"][0].update(change)
    with pytest.raises(ValidationError):
        packet.Network.model_validate(project)


def test_dhcp_v4_cannot_hide_unverified_clients_or_invent_traffic(project):
    d = radio_project(project)
    d["firewalls"] = [{"device": "SW2", "modeled": False, "forwarded": 1, "denied": 0}]
    with pytest.raises(ValidationError):
        packet.Network.model_validate(project)
    d["firewalls"] = []
    d["sample"] = []
    d["wireless"] = []
    with pytest.raises(ValidationError):
        packet.Network.model_validate(project)


@pytest.mark.parametrize("state", ["timeout", "unsupported", "partial"])
def test_unavailable_or_truncated_retains_static_evidence(project, state):
    if state == "partial":
        project["simulation"].update(
            truncated=True, limited=True, stable=False, seconds=25, dhcp=None
        )
    else:
        project["simulation"] = {"state": state}
    view = er.build(er.Submission(packet=project))
    status = view["overview"]["simulation"]
    assert status["state"] == state
    assert not any(f["origin"] == "独立仿真" for f in view["findings"])
    assert view["segments"] and view["canPractice"]
    assert view["_material"]["packet"]["cables"] == project["cables"]
    assert "_material" not in er.public(view)
    assert view["proofs"] == []


def test_ospf_bidirectional_rejection_has_one_grounded_finding(project):
    claims = [
        {
            "source": "第 3 段",
            "kind": "service",
            "device": "SW1",
            "token": "OSPF",
            "assertion": "提及",
        },
        {
            "source": "第 8 段",
            "kind": "service",
            "device": "SW1",
            "token": "OSPF",
            "assertion": "设计",
        },
    ]
    view = er.build(er.Submission(packet=project, claims=claims))
    assert view["mode"] == "联合点评"
    (issue,) = findings(view, "SIM-OSPF-PEER")
    assert issue["origin"] == "独立仿真" and issue["level"] == "风险"
    assert set(issue["devices"]) == {"SW1", "SW2"}
    assert all(
        t in issue["evidence"]
        for t in ("SW1", LEFT, "N4/30", "SW2", RIGHT, "N5/30", "第 8 段")
    )
    assert "第 3 段" not in issue["evidence"]
    assert "network" in issue["advice"] and "掩码" in issue["question"]
    assert issue["ref"] in view["recommended"]
    assert er.index_of(view)[issue["ref"]] == issue
    route = next(f for f in findings(view, "SIM-ROUTE-OSPF") if f["devices"] == ["SW2"])
    assert "第 8 段" not in route["evidence"]
    assert "候选 3" in route["evidence"] and "入表 2" in route["evidence"]
    assert route["level"] == "待验证"
    body = json.loads(er.prompt(view, er.RequestAI())[1])
    assert body["whole_network"]["routeCounts"] == []
    assert any(
        f["ref"] == issue["ref"] and f["origin"] == "独立仿真" for f in body["evidence"]
    )


@pytest.mark.parametrize("missing", ["cable", "badMask", "same", "unstable"])
def test_ospf_needs_matching_saved_interfaces(project, missing):
    if missing == "cable":
        project["cables"][0]["pb"] = "GigabitEthernet1/0/8"
    elif missing == "badMask":
        project["signals"]["ports"][0]["badMask"] = True
    elif missing == "same":
        project["signals"]["ports"][1]["net"] = "N4/30"
    else:
        project["simulation"]["stable"] = False
    flags = [
        f
        for f in simulation.review(packet.Network(**project))
        if f["rule"] == "SIM-OSPF-PEER"
    ]
    assert not any(f["level"] == "风险" for f in flags)


def test_dhcp_gateway_cross_checked_against_pair_pool_and_report(project):
    claims = [
        {
            "source": "表 2 · 第 6 行",
            "kind": "subnet",
            "net": "N6/24",
            "gateway": "IP1",
        },
        {
            "source": "表 2 · 第 7 行",
            "kind": "subnet",
            "net": "N1/24",
            "gateway": "IP1",
        },
    ]
    view = er.build(er.Submission(packet=project, claims=claims))
    (issue,) = findings(view, "SIM-DHCP-HSRP")
    assert issue["level"] == "风险" and issue["origin"] == "独立仿真"
    assert set(issue["devices"]) == {"PC1", "SW1", "SW2"}
    assert all(
        token in issue["evidence"] for token in ("IP1", "IP3", "N1/24", "第 7 行")
    )
    assert "第 6 行" not in issue["evidence"]


@pytest.mark.parametrize(
    "change",
    [
        "conflict",
        "limited",
        "wrong_group",
        "no_peer",
        "same_role",
        "disabled_pool",
        "virtual_gateway",
    ],
)
def test_no_gateway_risk_without_correlated_evidence(project, change):
    s = project["simulation"]
    lease = s["dhcp"]["sample"][0]
    peer = s["standby"][1]
    pool = project["signals"]["pools"][0]
    if change == "conflict":
        lease["conflict"] = True
    elif change == "limited":
        s["limited"] = True
    elif change == "wrong_group":
        peer["group"] = 8
    elif change == "no_peer":
        peer["peers"] = 0
    elif change == "same_role":
        peer["role"] = "Active"
    elif change == "disabled_pool":
        pool["enabled"] = False
    else:
        lease["gateway"] = pool["gateway"] = "IP3"
    rows = simulation.review(packet.Network(**project))
    assert not any(f["rule"] == "SIM-DHCP-HSRP" for f in rows)


def test_manual_route_snapshot_is_not_replaced_by_simulation(project):
    snap = {
        "kind": "route",
        "device": "SW1",
        "phase": "after",
        "routes": [{"code": "C", "net": "N4/30"}],
    }
    view = er.build(er.Submission(packet=project, snapshots=[snap]))
    assert len(view["proofs"]) == 1 and view["proofs"][0]["device"] == "SW1"
    row = next(f for f in findings(view, "SIM-ROUTE-OSPF") if f["devices"] == ["SW1"])
    assert "测试后" in row["evidence"] and "0 条 OSPF" in row["evidence"]
    assert "入表 2 条" in row["evidence"]
    req = er.RequestAI(mode="ask", ref=row["ref"], message="请核对路由")
    context = json.loads(er.prompt(view, req)[1])["whole_network"]
    (manual,) = context["routeCounts"]
    assert manual["counts"] == {"C": 1} and manual["phase"] == "after"
    assert any(
        "SW1" in item and "OSPF 2" in item
        for item in context["teachingSimulation"]["tables"]
    )


def test_scoped_review_excludes_unrelated_simulation(project):
    view = er.build(er.Submission(packet=project, focus=["5-4.2"]))
    body = json.loads(er.prompt(view, er.RequestAI())[1])
    assert body["whole_network"] == {}
    assert "comparison" not in body
    assert [row["ref"] for row in body["evidence"]] == [view["lessons"][0]["ref"]]
    assert "OSPF" not in json.dumps(body, ensure_ascii=False)
