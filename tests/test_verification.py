"""Project level checks cover validation, fault attribution and evidence scheduling."""

import asyncio
import json

import pytest
from pydantic import ValidationError
from test_engineering_review import network

from app import engineering_review as er
from app import coach, defense_evidence, packet, practice, simulation, verification


def project(**override):
    data = network().model_dump()
    data["devices"].extend(
        {"id": f"PC{i}", "kind": "终端", "features": [], "vlans": []} for i in [1, 2]
    )
    data["cables"].extend(
        [
            dict(
                data["cables"][0],
                b=f"PC{i}",
                pa="FastEthernet0/" + str(i + 1),
                pb="FastEthernet0",
                ma="",
                mb="",
            )
            for i in (1, 2)
        ]
    )
    trial = {
        "kind": "uplink",
        "device": "SW1",
        "port": "FastEthernet0/1",
        "peer": "SW2",
        "remote": "FastEthernet0/1",
        "sources": ["PC1", "PC2"],
        "gateway": "SW2",
        "vlan": 10,
        "replies": [8, 0, 8],
        "control": [4, 4, 4],
    }
    trial.update(override)
    data["simulation"] = {
        "state": "completed",
        "engine": "opl/0.4",
        "devices": 4,
        "links": 3,
        "boundary": 0,
        "unsupported": 0,
        "stable": True,
        "truncated": False,
        "limited": False,
        "clipped": False,
        "seconds": 240,
        "routes": [],
        "nat": [],
        "natSkipped": 0,
        "standby": [],
        "diagnostics": [],
        "channels": [],
        "faultScope": "sampled",
        "faults": [trial],
    }
    return packet.Network.model_validate(data)


@pytest.mark.parametrize(
    "bad",
    [
        {"port": "FastEthernet0/4"},
        {"peer": "SW7"},
        {"replies": [8, 1, 9]},
        {"control": [4, 5, 4]},
        {"sources": ["PC1", "PC1"]},
        {"altPort": "FastEthernet0/1", "alternate": "SW2"},
        {"action": "power"},
        {"kind": "hsrp", "action": "power", "active": ["SW1", "SW2", "SW1"]},
    ],
)
def test_foreign_or_impossible_trials_never_reach_model(bad):
    with pytest.raises(ValidationError):
        project(**bad)


def test_loss_is_proactive_recovery_is_required_and_originals_stay_unchanged():
    net = project()
    before = net.model_dump()
    view = er.build(er.Submission(packet=net))
    f = view["faults"][0]
    assert f["status"] == "中断后恢复" and f["ref"] == view["reviewPlan"][0]
    data = json.loads(er.prompt(view, er.RequestAI(consent=True))[1])
    assert data["priority_refs"][0] == f["ref"]
    assert "0/8" in data["evidence"][0]["evidence"]
    assert net.model_dump() == before
    for sample in ([7, 0, 8], [8, 0, 2]):
        incomplete = er.build(er.Submission(packet=project(replies=sample)))
        tr = incomplete["faults"][0]
        assert tr["status"] == "需重测"
        assert er.index_of(incomplete)[tr["ref"]]["level"] == "待验证"


def test_power_loss_requires_role_change_but_not_preemption():
    t = project(
        action="power", kind="hsrp", active=["SW2", "SW1", "SW1"], replies=[8, 8, 8]
    ).simulation.faults[0]
    card = verification.trial(t)
    assert (
        "主网关 SW2 电源" in card["evidence"] and card["trial"]["status"] == "样本可达"
    )
    assert (
        verification.fault_result(t.model_copy(update={"active": ["SW2"] * 3}))
        == "角色待核对"
    )
    assert (
        verification.fault_result(
            t.model_copy(
                update={
                    "kind": "channel",
                    "action": "link",
                    "active": None,
                    "joined": [2, 2, 2],
                }
            )
        )
        == "成员待核对"
    )


def test_teacher_scope_hides_unrelated_trials_from_model_and_unsafe_reply_is_not_shown():
    view = er.build(er.Submission(packet=project(), focus=["5-5.5"], targets=["HSRP"]))
    lookup = er.index_of(view)
    ref = view["reviewPlan"][0]
    assert lookup[ref]["key"] == "5-5.5"
    data = json.loads(er.prompt(view, er.RequestAI(consent=True))[1])
    assert data["priority_refs"] == [ref]
    assert all(lookup[f["ref"]].get("key") == "5-5.5" for f in data["evidence"])

    async def irrelevant(*args):
        return json.dumps(
            {"ref": ref, "reply": "SW912 一定已经成功", "refs": ["E888"]}
        ), {}

    asyncio.run(
        er.explain(
            view,
            er.RequestAI(mode="ask", message="我该看什么？", ref=ref, consent=True),
            irrelevant,
        )
    )
    d = view["dialogs"][ref]["recent"][-1]
    assert (
        d["source"] == "课件核验"
        and "SW912" not in d["reply"]
        and "show standby" in d["reply"]
    )


def test_explicit_goals_before_cross_cutting_noise_and_no_extra_questions():
    view = er.build(er.Submission(packet=project(), targets=["链路聚合", "HSRP"]))
    refs = json.loads(er.prompt(view, er.RequestAI(consent=True))[1])["priority_refs"]
    assert [er.index_of(view)[r]["outcome"]["target"] for r in refs] == [
        "链路聚合",
        "HSRP",
    ]
    assert any(f["rule"] == "LEARN-CHANNEL-GAP" for f in view["findings"])
    assert not any(
        f["rule"] == "LEARN-CHANNEL-GAP"
        for f in er.build(er.Submission(packet=project()))["findings"]
    )


def test_no_pat_conclusion_without_paired_baseline():
    values = project().simulation.model_dump()
    values["pat"] = {
        "device": "SW2",
        "samples": [
            {"source": "PC1", "target": "PC2", "protocol": "icmp", "reply": False}
        ],
    }
    s = simulation.Simulation.model_validate(values)
    with pytest.raises(ValueError, match="PAT"):
        s.validate_inventory({"PC1", "PC2", "SW1", "SW2"}, 3)


@pytest.mark.parametrize("field", ["anchor", "focus", "lesson"])
def test_long_optional_outline_does_not_block_valid_diagnosis(field):
    row = {"ref": 1, "anchor": "SW1", "focus": "备用路径承担什么业务", "lesson": "5-5"}
    data = {
        "verdict": "备用链路仍需验证。",
        "strengths": [],
        "risks": ["断线时网关样本中断，原因待核对。"],
        "tests": ["在副本测试网关。"],
        "topics": ["业务", "拓扑", "技术", "变化", "验证"],
        "directions": [row, row | {field: "不可作为证据" * 40}],
    }
    s = {"mode": "image", "defense_items": {"1": row}}
    out = coach.validate_answer("diagnose", json.dumps(data), s)
    assert out["directions"] == [row] and out["verdict"] == data["verdict"]
    assert out["risks"] == data["risks"]
    for bad in (
        {"directions": [row | {"ref": 0}]},
        {"verdict": "含有限定条件的判断" * 80},
        {"tests": []},
    ):
        with pytest.raises(ValidationError):
            coach.validate_answer("diagnose", json.dumps(data | bad), s)


def test_a_fault_survives_the_handoff_and_does_not_override_course_scope():
    view = er.build(er.Submission(packet=project()))

    def start(scope):
        state = practice.start_state(
            practice.New(
                mode="image", audit_id=view["id"], scope=scope, online=False, limit=3
            ),
            False,
            view,
        )
        defense_evidence.install(state)
        if not scope:
            state["review_focus"] = {
                "lessons": ["5-2", "2-2", "6-1"],
                "topics": ["VLAN", "IP"],
            }
            first = coach.next_question(state)
            assert first["focus"] == "备用路径"
            first["answer"] = "只要同一网段能互通就证明接管成功了。"
            result = {"status": "需修正", "comment": "还要查看路径。"}
            defense_evidence.compare_uplink(state, first, result)
            assert "8/8 → 0/8 → 8/8" in result["comment"] and "4/4" in result["comment"]
            result = {"status": "已说明", "comment": "正确"}
            defense_evidence.compare_uplink(state, first, result)
            assert result["comment"] == "正确"
        return list(state["defense_items"].values())

    rows = start([])
    assert rows[0]["refs"] == view["reviewPlan"][:1]
    assert rows[0]["focus"] == "备用路径" and rows[0]["devices"][0] == "SW1"
    assert all(r["lesson"] == "2-2" for r in start(["2-2"]))


def test_loss_does_not_prove_a_specific_vlan_configuration_mistake():
    view = er.build(er.Submission(packet=project()))

    async def invoke(*_):
        return json.dumps(
            {
                "items": [
                    {
                        "ref": view["reviewPlan"][0],
                        "reason": "断开后说明备用路径未承载 VLAN 10。",
                        "next": "立即放行全部 VLAN。",
                        "question": "怎样核对备用路径？",
                    }
                ]
            }
        ), {"model": "test"}

    asyncio.run(er.explain(view, er.RequestAI(consent=True), invoke))
    row = view["ai"]["items"][0]
    assert "0/8" in row["reason"] and "未承载" not in row["reason"]
    assert "放行全部" not in row["next"]
