"""Cross-edition engineering review regression cases. No live services or files."""

import asyncio
import json

import pytest
from fastapi import HTTPException
from test_flow import login, req
from test_packet import payload
from test_practice import local
from test_prep import client_for

from app import engineering_review as er
from app import packet, proof


def network(vip="IP3"):
    ids = ["SW1", "SW2"]
    return packet.Network(
        version="9.0.1",
        devices=[
            {"id": d, "kind": "三层交换机", "features": ["OSPF"], "vlans": [10]}
            for d in ids
        ],
        cables=[
            {
                "a": "SW1",
                "b": "SW2",
                "pa": "FastEthernet0/1",
                "pb": "FastEthernet0/1",
                "ma": "Trunk",
                "mb": "Trunk",
                "media": "铜缆",
            }
        ],
        other=0,
        skipped=0,
        signals={
            "ports": [
                {
                    "device": d,
                    "port": "Vlan10",
                    "vlan": 10,
                    "net": "N1/24",
                    "address": "IP" + d[-1],
                    "virtual": [vip],
                    "helpers": [],
                    "shutdown": False,
                    "setting": "",
                    "group": 0,
                    "mode": "",
                }
                for d in ids
            ],
            "checks": [
                {
                    "device": d,
                    "nat": [],
                    "inside": [],
                    "outside": [],
                    "missingACL": False,
                    "complete": True,
                    "other": False,
                    "standby": [
                        {
                            "port": "Vlan10",
                            "group": 1,
                            "version": 1,
                            "vip": vip,
                            "priority": 110,
                            "preempt": True,
                            "track": False,
                        }
                    ],
                }
                for d in ids
            ],
        },
    )


def rows(net, rule, *shots, goals=()):
    return [
        x
        for x in proof.review(net, [], list(goals), list(shots))
        if x["rule"] == "RUN-" + rule
    ]


def test_connected_static_default_do_not_prove_ospf():
    net = network()
    route = proof.Snapshot(
        device="SW1",
        kind="route",
        routes=[
            {"code": k, "net": n}
            for k, n in [
                ("C", "N1/24"),
                ("L", "N2/32"),
                ("S", "default"),
                ("S", "N3/24"),
            ]
        ],
    )
    assert rows(net, "ROUTE-LEARN", route)[0]["level"] == "风险"
    assert not rows(net, "ROUTE-SEEN", route)
    assert (
        rows(net, "ROUTE-LEARN", route.model_copy(update={"partial": True}))[0]["level"]
        == "待验证"
    )
    route.routes.append(proof.Learned(code="O", net="N4/24"))
    assert rows(net, "ROUTE-SEEN", route)[0]["level"] == "合理"


def test_nat_requires_intent_and_matching_traffic():
    net = network()
    assert not rows(net, "NAT-MISSING")
    assert rows(net, "NAT-MISSING", goals=["NAT"])[0]["level"] == "风险"
    check = net.signals.checks[0]
    check.inside = ["Vlan10"]
    check.outside = ["FastEthernet0/1"]
    assert "转换规则" in rows(net, "NAT-CONFIG")[0]["evidence"]
    check.nat = ["pat"]
    assert rows(net, "NAT-CHECK")[0]["level"] == "待验证"
    before = proof.Snapshot(device="SW1", kind="nat")
    after = proof.Snapshot(device="SW1", kind="nat", phase="after", staticCount=1)
    assert [v["level"] for v in rows(net, "NAT-RESULT", before, after)] == [
        "待验证",
        "风险",
    ]
    for change in [{"partial": True}, {"translations": 2}]:
        assert (
            rows(net, "NAT-RESULT", after.model_copy(update=change))[0]["level"]
            == "待验证"
        )


def test_hsrp_collision_double_active_and_takeover():
    net = network()
    assert not rows(net, "HSRP-PAIR")
    collision = rows(network("IP1"), "HSRP-PAIR")[0]
    assert collision["level"] == "风险" and "真实接口地址" in collision["evidence"]

    def state(device, status, phase="before"):
        return proof.Snapshot(
            device=device,
            phase=phase,
            kind="hsrp",
            groups=[{"group": 1, "state": status, "vip": "IP3"}],
        )

    active = state("SW1", "active")
    assert rows(net, "HSRP-STATE", active, state("SW2", "active"))[0]["level"] == "风险"
    after = state("SW2", "active", "after")
    assert rows(net, "HSRP-STATE", after)[0]["level"] == "待验证"
    seen = rows(net, "HSRP-STATE", active, state("SW2", "standby"), after)[-1]
    assert (
        seen["level"] == "合理"
        and "SW2" in seen["evidence"]
        and "业务" in seen["advice"]
    )


def test_fabricated_ai_reference_never_overwrites_analysis():
    view = er.build(er.Submission(packet=payload(), goals=["NAT"]))
    original = json.dumps(view)

    async def invoke(system, user):
        return json.dumps(
            {
                "items": [
                    {
                        "ref": "E99999",
                        "reason": "来自错误的记录",
                        "next": "先执行复查",
                        "question": "怎样验证？",
                    }
                ]
            }
        ), {}

    with pytest.raises(HTTPException) as err:
        asyncio.run(er.explain(view, er.RequestAI(consent=True), invoke))
    assert err.value.status_code == 502
    assert json.dumps(view) == original


def test_same_review_and_versions_online_and_portable(client, tmp_path):
    portable = local(tmp_path)
    owner = client_for(client)
    login(owner, "student1")
    data = {"packet": payload(), "goals": ["NAT"]}
    first = req(owner, "POST", "prep/audits", json=data)
    other = req(portable, "POST", "audits", json=data)
    assert first["findings"] == other["findings"]
    title = next(
        v["title"] for v in first["findings"] if v["rule"] == "RUN-NAT-MISSING"
    )
    for c, path, old in [(owner, "prep/audits", first), (portable, "audits", other)]:
        current = req(
            c,
            "POST",
            path,
            json={"packet": payload(), "previous": old["id"], "goals": ["动态路由"]},
        )
        diff = current["comparison"]
        assert diff["id"] == old["id"] and title in diff["missing"] and diff["added"]
        assert not diff["changedMode"]
        assert req(c, "GET", path + "/" + old["id"]) == old
        assert current["id"] in {row["id"] for row in req(c, "GET", path)}
    stranger = client_for(client)
    login(stranger, "student5")
    path = "prep/audits/" + first["id"]
    assert first["id"] not in {x["id"] for x in req(stranger, "GET", "prep/audits")}
    req(stranger, "GET", path, 404)
    req(stranger, "DELETE", path, 404)
    req(stranger, "POST", path + "/ai", 404, json={"request": {"consent": True}})
    req(stranger, "POST", "prep/audits", 404, json=data | {"previous": first["id"]})
    assert req(owner, "GET", path) == first


def test_ospf_on_another_prefix_does_not_prove_the_requested_route():
    claim = er.joint_audit.Claim(
        source="表 2 · 第 4 行", kind="route", device="SW1", net="N3/24", token="OSPF"
    )
    snap = proof.Snapshot(
        kind="route",
        device="SW1",
        routes=[{"code": "O", "net": "N4/24"}, {"code": "S", "net": "N3/24"}],
    )
    result = proof.review(network(), [claim], [], [snap])
    mismatch = next(v for v in result if v["rule"] == "RUN-ROUTE-TARGET")
    assert mismatch["level"] == "风险" and claim.source in mismatch["evidence"]
    assert "N3/24" in mismatch["evidence"] and "N4/24" not in mismatch["evidence"]


def test_hsrp_real_host_gateway_and_actual_revision():
    source = network().model_dump()
    source["devices"].append({"id": "PC1", "kind": "终端", "features": [], "vlans": []})
    source["cables"].append(
        {
            "a": "SW1",
            "b": "PC1",
            "pa": "FastEthernet0/2",
            "pb": "FastEthernet0",
            "ma": "VLAN 10",
            "mb": "",
            "media": "铜缆",
        }
    )
    host = {
        "device": "PC1",
        "address": "IP4",
        "net": "N1/24",
        "gateway": "IP1",
        "gatewayOK": True,
        "dhcp": False,
    }
    source["signals"]["hosts"] = [host]
    first = er.build(er.Submission(packet=source))
    risk = next(f for f in first["findings"] if f["rule"] == "RUN-HSRP-GATEWAY")
    assert "PC1" in risk["evidence"] and risk["level"] == "风险"
    host["gateway"] = "IP3"
    revised = er.build(er.Submission(packet=source, previous=first["id"]), first)
    assert risk["title"] in revised["comparison"]["missing"]
    assert not any(f["rule"] == "RUN-HSRP-GATEWAY" for f in revised["findings"])
    assert revised["comparison"]["continued"]


def test_report_heading_does_not_create_a_nat_requirement():
    claim = {"source": "第 7 段", "kind": "service", "token": "NAT"}
    for assertion in ["提及", "验证计划", "设计", "声称成功"]:
        view = er.build(
            er.Submission(packet=payload(), claims=[claim | {"assertion": assertion}])
        )
        flags = [f for f in view["findings"] if f["rule"] == "RUN-NAT-MISSING"]
        assert bool(flags) == (assertion in ("设计", "声称成功"))
        if flags:
            assert claim["source"] in flags[0]["evidence"]


def test_foreign_or_repeated_snapshots_rejected():
    snap = proof.Snapshot(device="R1", kind="nat")
    for records in [[snap, snap], [snap.model_copy(update={"device": "R99"})]]:
        with pytest.raises(HTTPException) as err:
            er.build(er.Submission(packet=payload(), snapshots=records))
        assert err.value.status_code == 422


def test_discussion_rejects_cross_references_and_stale_turns():
    view = er.build(er.Submission(packet=payload(), goals=["NAT"]))
    ref = view["findings"][0]["ref"]
    request = er.RequestAI(mode="ask", message="如何核实？", ref=ref, consent=True)

    async def wrong(system, user):
        return json.dumps({"ref": "E99999", "reply": "这是另一项检查"}), {}

    async def reply(system, user):
        return json.dumps({"ref": ref, "reply": "在出口核实访问前后的记录"}), {}

    with pytest.raises(HTTPException) as err:
        asyncio.run(er.explain(view, request, wrong))
    assert err.value.status_code == 502 and not view["dialogs"]
    asyncio.run(er.explain(view, request, reply))
    with pytest.raises(HTTPException) as err:
        asyncio.run(er.explain(view, request, reply))
    assert err.value.status_code == 409 and view["dialogs"][ref]["count"] == 1


def test_simulator_launch_only_accepts_digest_and_version(tmp_path, monkeypatch):
    calls = []
    from app import pt_bridge

    monkeypatch.setattr(
        pt_bridge, "available", lambda: {"installed": True, "version": "6.2"}
    )

    def launch(digest, version):
        calls.append((digest, version))
        return {"opened": False, "version": "6.2", "message": "test"}

    monkeypatch.setattr(pt_bridge, "launch", launch)
    profile = local(tmp_path)
    path = "/api/simulator"
    valid = {"sha256": "a" * 64, "version": "9.0.1.0858"}
    assert profile.get(path).json()["version"] == "6.2"
    for patch in [
        {"path": "untrusted.pkt"},
        {"args": ["other"]},
        {"version": "x"},
        {"sha256": "bad"},
    ]:
        assert profile.post(path, json=valid | patch).status_code == 422
    assert (
        profile.post(
            path, json=valid, headers={"Origin": "https://example.org"}
        ).status_code
        == 403
    )
    assert not calls
    assert not profile.post(path, json=valid).json()["opened"]
    assert calls == [("a" * 64, "9.0.1.0858")]


def test_yes_no_questions_replaced_by_open_course_prompts():
    assert not er.open_question("你是否打开了模拟器？", "", 90)
    assert not er.open_question("这条链路能访问吗？", "", 90)
    assert er.open_question("怎样验证主备接管？", "", 90)


def test_printer_alias_does_not_assume_desktop_cli():
    from test_config_audit import host, project

    data = project(hosts=[host(gatewayOK=False)])
    data["devices"][0]["kind"] = "打印机"
    view = er.build(er.Submission(packet=data))
    f = next(item for item in view["findings"] if item["rule"] == "IP-03")
    assert "打印机" in f["title"] and "打印机网络设置" in f["verify"]
    assert "ipconfig" not in f["verify"]

    async def invoke(system, user):
        assert any(
            x["deviceKinds"].get("PC1") == "打印机"
            for x in json.loads(user)["evidence"]
        )
        return json.dumps(
            {
                "items": [
                    {
                        "ref": f["ref"],
                        "reason": "需要核对网关",
                        "next": "请在 PC1 上运行 ipconfig /all",
                        "question": "是否正确？",
                    }
                ]
            }
        ), {}

    asyncio.run(er.explain(view, er.RequestAI(consent=True), invoke))
    assert view["ai"]["items"][0]["next"] == f["verify"]
    assert "掩码" in view["ai"]["items"][0]["question"]
