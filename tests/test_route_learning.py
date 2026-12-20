"""Device, prefix and phase isolation for course routing objectives."""

import json

import pytest
import test_simulation
from fastapi import HTTPException
from test_simulation import LEFT, RIGHT

from app import engineering_review as er
from app import proof, route_learning

project = test_simulation.project


def claim(protocol="OSPF", prefix="N7/24", device="SW1"):
    return {
        "kind": "route",
        "source": "表 1 · 第 2 行",
        "device": device,
        "net": prefix,
        "token": protocol,
    }


def check(data, **kwargs):
    x = er.Submission(packet=data, **kwargs)
    facts = proof.review(x.packet, x.claims, x.goals, x.snapshots)
    return route_learning.review(x, facts)


def route(code, prefix):
    return {"code": code, "net": prefix, "out": "Vlan21", "hop": "IP4"}


def change(project, **kwargs):
    table = project["simulation"]["routes"][0]
    table.update(ospf=0, adj=None, sample=[])
    table.update(kwargs)
    return table


@pytest.mark.parametrize(
    ("objective", "installed", "code"),
    [
        ("OSPF", "staticCount", "S"),
        ("RIP", "ospf", "O"),
        ("EIGRP", "rip", "R"),
        ("RIP", "eigrp", "D"),
    ],
)
def test_other_protocol_on_exact_target(project, objective, installed, code):
    change(project, sample=[route(code, "N7/24")], **{installed: 1})
    f = check(project, claims=[claim(objective)])[0]
    assert f["rule"] == "LEARN-ROUTE-TARGET"
    assert f["level"] == "风险" and f["devices"] == ["SW1"]
    assert f"{code}（" in f["evidence"] and "仿真" in f["evidence"]
    assert "show ip route" in f["verify"] and objective in f["verify"]


@pytest.mark.parametrize(
    "flag", ["unsupported", "limited", "boundary", "clipped", "unstable", "partial"]
)
def test_limited_simulation_only_offers_a_clue(project, flag):
    table = change(project, sample=[route("S", "N7/24")], staticCount=1)
    sim = project["simulation"]
    if flag == "unstable":
        sim["stable"] = False
    elif flag == "partial":
        table["ospf"] = 4
    else:
        sim[flag] = 1 if flag in ("unsupported", "boundary") else True
    f = check(project, claims=[claim()])[0]
    assert f["level"] == "待验证"
    if flag == "unstable":
        assert "独立仿真" not in f["evidence"]
    if flag == "partial":
        assert "全表有 4 条" in f["evidence"]


def test_other_prefix_default_and_other_router_do_not_validate_this_one(project):
    change(
        project,
        sample=[route("O", "N8/24"), route("S", "default")],
        ospf=1,
        staticCount=1,
    )
    f = check(project, claims=[claim()])[0]
    assert f["rule"] == "LEARN-ROUTE-TARGET"
    assert f["level"] == "待验证"
    assert "未在已读条目中匹配" in f["evidence"]
    assert "N7/24" in f["title"] and "N8/24" not in f["evidence"]


def test_selected_but_not_installed_is_not_a_match(project):
    table = project["simulation"]["routes"][0]
    table.update(ospf=0, sample=[])
    table["adj"]["paths"][0]["installed"] = 0
    f = check(project, claims=[claim()])[0]
    assert "入表 0 条" in f["evidence"] and f["level"] == "待验证"
    assert "同前缀可见" not in f["evidence"]
    table.update(ospf=2)
    table["adj"]["paths"][0]["installed"] = 2
    f = check(project, claims=[claim()])[0]
    assert "同前缀可见 O" in f["evidence"] and f["level"] == "待验证"


def test_adjacency_alone_is_not_an_installed_route(project):
    table = project["simulation"]["routes"][0]
    table.update(ospf=0, sample=[])
    table["adj"]["paths"] = []
    f = check(project)[0]
    assert f["rule"] == "LEARN-ROUTE-PROCESS" and "Full" in f["title"]
    assert "入表 0 条" in f["evidence"] and f["level"] == "待验证"


@pytest.mark.parametrize("protocol", ["RIP", "OSPF", "EIGRP"])
def test_empty_and_static_only_tables_give_short_first_step(project, protocol):
    project["devices"][0]["features"] = [protocol]
    table = change(project, connected=0)
    f = check(project)[0]
    assert f["rule"] == "LEARN-ROUTE-PROCESS"
    assert "show ip interface brief" in f["advice"]
    table.update(connected=1, staticCount=1, sample=[route("S", "default")])
    f = check(project)[0]
    assert "静态" in f["title"]
    assert f["level"] == "待验证" and "保留" in f["advice"]


def test_after_snapshot_has_priority_and_existing_conflict_is_not_duplicated(project):
    before = {
        "kind": "route",
        "device": "SW1",
        "phase": "before",
        "routes": [{"code": "O", "net": "N7/24"}],
    }
    after = {
        "kind": "route",
        "device": "SW1",
        "phase": "after",
        "routes": [{"code": "C", "net": "N7/24"}],
    }
    x = er.Submission(packet=project, claims=[claim()], snapshots=[after, before])
    f = route_learning.review(x, [])[0]
    assert "操作后" in f["evidence"] and "C（直连）" in f["evidence"]
    assert "独立仿真" not in f["evidence"]
    facts = proof.review(x.packet, x.claims, [], x.snapshots)
    assert any(f["rule"] == "RUN-ROUTE-TARGET" for f in facts)
    assert not route_learning.review(x, facts)
    f = check(project, claims=[claim()], snapshots=[before])[0]
    assert f["level"] == "合理" and "操作前" in f["evidence"]
    before["partial"] = True
    f = check(project, claims=[claim()], snapshots=[before])[0]
    assert f["level"] == "待验证" and "不完整" in f["evidence"]


def test_declared_and_chosen_intentions_do_not_confuse_mention_with_success(project):
    report = {"source": "第 1 段", "kind": "service", "token": "RIP"}
    assert not check(project, claims=[report])
    assert not check(project, claims=[{**report, "assertion": "验证计划"}])
    assert not check(project, claims=[claim(prefix="DN7/24")])
    f = check(project, claims=[{**report, "assertion": "声称成功", "device": "SW1"}])[0]
    assert f["rule"] == "LEARN-ROUTE-INTENT" and f["devices"] == ["SW1"]
    assert "OSPF" in f["evidence"] and "声称成功" in f["evidence"]
    chosen = check(project, targets=["RIP"])[0]
    assert "本次选择核对" in chosen["evidence"]
    assert "声称成功" not in chosen["evidence"] and chosen["level"] == "待验证"
    assert not check(None, targets=["RIP"])


def test_saved_interface_evidence_is_not_an_installed_route(project):
    project["simulation"] = None
    f = check(project, claims=[claim(prefix="N1/24")])[0]
    assert "直连接口" in f["evidence"] and "缺少" in f["evidence"]
    assert f["level"] == "待验证"


def test_same_rip_objective_different_default_sources(project):
    # The receiving device, not the count of RIP routes elsewhere, is decisive.
    for d in project["devices"][:2]:
        d["features"] = ["RIP"]
    left, right = project["simulation"]["routes"]
    left.update(ospf=0, adj=None, rip=28, sample=[route("R", "default")])
    right.update(
        ospf=0,
        adj=None,
        rip=26,
        staticCount=1,
        sample=[route("S", "default"), route("R", "N7/24")],
    )
    assert not check(project)
    result = check(project, claims=[claim("RIP", "default", d) for d in ("SW1", "SW2")])
    assert len(result) == 2
    assert "R（RIP）" in result[0]["evidence"] and "SW2" not in result[0]["evidence"]
    assert "26 条 RIP" in result[1]["evidence"] and "S（静态）" in result[1]["evidence"]
    assert result[1]["level"] == "待验证"


def test_without_report_compare_actual_peer_network_and_ignore_other_subnets(project):
    ports = project["signals"]["ports"]
    ports[1]["net"] = ports[0]["net"]
    ports[3]["net"] = "N8/24"
    project["signals"]["speakers"] = [
        {
            "device": "SW1",
            "protocol": "OSPF",
            "area": 0,
            "ports": [LEFT],
            "nets": ["N4/30"],
        },
        {
            "device": "SW2",
            "protocol": "OSPF",
            "area": 0,
            "ports": [RIGHT, "Vlan21"],
            "nets": ["N4/30", "N8/24"],
        },
    ]
    table = change(
        project,
        ospf=1,
        staticCount=1,
        sample=[route("O", "N7/24"), route("S", "N8/24")],
    )
    f = check(project)[0]
    assert f["level"] == "待验证" and f["devices"] == ["SW1", "SW2"]
    assert "N8/24" in f["evidence"] and "S（静态）" in f["evidence"]
    assert "N7/24" not in f["evidence"]
    table["sample"][1]["net"] = "N9/24"
    assert not check(project)
    table["sample"][1]["net"] = "N8/24"
    ports[1]["shutdown"] = True
    assert not check(project)
    ports[1]["shutdown"] = False
    project["signals"]["speakers"][0]["area"] = 1
    assert not check(project)


def test_chosen_objective_precedes_other_devices_and_static_routes(project):
    for d in project["devices"][:2]:
        d["features"] = ["RIP"]
    left, right = project["simulation"]["routes"]
    left.update(ospf=0, adj=None, rip=28, sample=[route("R", "default")])
    right.update(
        ospf=0,
        adj=None,
        rip=26,
        staticCount=1,
        sample=[route("S", "default"), route("R", "N7/24")],
    )
    goal = {"device": "SW2", "token": "RIP", "net": "default"}
    view = er.build(er.Submission(packet=project, targets=["RIP"], routeGoal=goal))
    lesson = view["lessons"][0]
    assert lesson["key"] == "6-3.1" and lesson["devices"] == ["SW2"]
    o = lesson["outcome"]
    assert o["state"] == "待核对" and o["where"] == "SW2"
    assert "SW1" not in o["config"] and o["command"] == "show ip route"
    assert "本次目标" in o["reason"] and "S（静态）" in o["reason"]
    assert "26 条 RIP" in o["reason"] and "静态优先" in o["next"]
    assert "报告" not in o["objective"] and "默认路由" in o["goal"]
    _, msg = er.prompt(view, er.RequestAI(consent=True))
    assert json.loads(msg)["lectureChecks"][lesson["ref"]]["outcome"] == o


@pytest.mark.parametrize(
    "device,token,net",
    [("SW9", "RIP", "default"), ("SW2", "OSPF", "default"), ("SW2", "RIP", "N99/24")],
)
def test_route_goal_must_reference_selected_project(project, device, token, net):
    with pytest.raises(HTTPException) as error:
        er.build(
            er.Submission(
                packet=project,
                targets=["RIP"],
                routeGoal={"device": device, "token": token, "net": net},
            )
        )
    assert error.value.status_code == 422
