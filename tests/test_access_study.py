"""Exercise the browser data boundary and the agent's automatic review plan."""

import json

import pytest
from pydantic import ValidationError
from test_command_coverage import sample

from app import access_study, packet
from app import engineering_review as er


def material():
    data = sample()
    data["devices"].extend(
        [
            {"id": "SRV1", "kind": "服务器", "features": [], "vlans": []},
            {"id": "R1", "kind": "路由器", "features": [], "vlans": []},
        ]
    )
    data["simulation"].update(
        devices=6,
        engine="opl/0.6",
        faults=[],
        faultScope="none",
        access={
            "limited": False,
            "radius": [
                {
                    "device": "R1",
                    "list": 1,
                    "entry": "vpn",
                    "server": "SRV1",
                    "path": "roundtrip",
                    "service": "ready",
                    "fallback": True,
                    "users": True,
                    "local": False,
                    "accept": "permit",
                    "reject": "deny",
                    "timeout": "empty",
                }
            ],
            "vpn": [
                {
                    "device": "R1",
                    "sequence": 10,
                    "kind": "remote",
                    "state": "no-client",
                    "port": "Serial0/3/0",
                    "peer": "SW1",
                    "applied": True,
                    "ready": True,
                    "aaa": True,
                    "pool": True,
                    "transforms": True,
                    "path": True,
                    "loginList": 1,
                    "acl": "absent",
                    "trials": [1, 0, 1],
                    "control": [0, 0, 0],
                    "gated": [1, 0, 0],
                },
                {
                    "device": "R1",
                    "sequence": 11,
                    "kind": "site",
                    "state": "draft",
                    "applied": False,
                    "ready": False,
                    "aaa": False,
                    "pool": False,
                    "transforms": True,
                    "path": False,
                    "acl": "missing",
                    "trials": [],
                    "control": [],
                },
            ],
        },
    )
    return data


def test_student_does_not_need_a_target_or_a_followup():
    data = material()
    view = er.build(
        er.Submission(
            packet=data,
            lessonSignals=[{"lesson": "X8", "term": "AAA", "source": "第 18 段"}],
        )
    )
    lookup = er.index_of(view)
    planned = [lookup[k] for k in view["reviewPlan"]]
    assert [f["rule"] for f in planned] == [
        "ACCESS-RADIUS",
        "ACCESS-IPSEC",
        "ACCESS-DRAFT",
    ]
    assert planned[0]["study"]["report"] == "第 18 段"
    assert "未见账户" in planned[0]["evidence"]
    assert "ACL" not in planned[1]["evidence"]
    assert planned[1]["study"]["gate"] == ["已分配", "未分配", "未分配"]
    assert all(x["level"] == "待验证" for x in planned)
    body = json.loads(er.prompt(view, er.RequestAI(consent=True))[1])
    assert set(view["reviewPlan"]) == set(body["access_tests"])
    assert "真实认证" in body["access_scope"]
    assert packet.Network.model_validate(
        view["_material"]["packet"]
    ).simulation.access.vpn[0].gated == [1, 0, 0]
    assert "_material" not in er.public(view)


@pytest.mark.parametrize(
    "field,value",
    [
        ("timeout", "local"),
        ("local", True),
        ("path", "unreached"),
        ("server", "SRV9"),
        ("entry", "line"),
        ("service", "port"),
        ("users", False),
        ("raw", "forbidden"),
        ("boundary", "R1"),
        ("device", "SW1"),
    ],
)
def test_reject_inconsistent_credentials_or_foreign_devices(field, value):
    data = material()
    data["simulation"]["access"]["radius"][0][field] = value
    with pytest.raises(ValidationError):
        packet.Network.model_validate(data)


@pytest.mark.parametrize(
    "field,value",
    [
        ("loginList", 2),
        ("trials", [1, 0]),
        ("control", [0, 2, 0]),
        ("gated", [1, 1, 0]),
        ("gated", [1, 0, 1]),
        ("gated", [-1, 0, 0]),
        ("path", False),
        ("pool", False),
        ("state", "draft"),
        ("applied", False),
        ("sequence", -1),
        ("port", "bad"),
    ],
)
def test_cross_protocol_checks(field, value):
    data = material()
    data["simulation"]["access"]["vpn"][0][field] = value
    with pytest.raises(ValidationError):
        packet.Network.model_validate(data)


def test_restricted_syllabus_never_expands_and_local_declaration_is_not_a_login():
    data = material()
    a = data["simulation"]["access"]
    a["radius"][0].update(local=True, timeout="local")
    a["vpn"][0].update(gated=[1, 0, -1])
    v = er.build(er.Submission(packet=data, focus=["X10.2"], targets=["IPSec"]))
    lines = [er.index_of(v)[ref] for ref in v["reviewPlan"]]
    assert len(lines) == 1 and lines[0]["key"] == "X10.2"
    assert lines[0]["study"]["gate"][-1] == "未判定"
    v = er.build(er.Submission(packet=data, focus=["5-3.1"]))
    assert not any(er.index_of(v)[ref].get("study") for ref in v["reviewPlan"])


def test_server_offline_does_not_turn_a_hypothetical_permit_into_access():
    data = material()
    a = data["simulation"]["access"]
    a["radius"][0].update(
        service="off", path="oneway", accept="untested", reject="untested"
    )
    a["vpn"][0].update(gated=[-1, -1, 0])
    v = er.build(er.Submission(packet=data, targets=["AAA", "RADIUS", "IPSec"]))
    plan = [er.index_of(v)[ref] for ref in v["reviewPlan"]]
    assert "未开启" in plan[0]["evidence"]
    assert plan[1]["study"]["gate"] == ["未判定", "未判定", "未分配"]
    assert access_study.overclaim("认证已通过，隧道已经建立")
    assert access_study.overclaim("请提供密码")
