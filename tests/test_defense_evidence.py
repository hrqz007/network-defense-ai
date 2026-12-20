"""Review-to-practice regressions using a synthetic network and no model calls."""

import asyncio
import json

import pytest
from test_network_review import make, start

from app import coach, practice, scaffold, tutor
from app import defense_evidence as de
from app import engineering_review as er


def reviewed(scope=(), report_only=False):
    p = make()
    p["devices"][2]["features"] = ["RIP"]
    audit = er.build(
        er.Submission(
            packet=None if report_only else er.Network.model_validate(p),
            claims=[
                {
                    "source": "表 1 · 第 3 行",
                    "kind": "subnet",
                    "device": None if report_only else "SW2",
                    "vlan": 20,
                    "net": "DN1/26",
                    "gateway": "DI1",
                    "count": 70,
                }
            ],
            snapshots=[]
            if report_only
            else [
                {
                    "device": "SW2",
                    "kind": "route",
                    "phase": "before",
                    "routes": [{"code": "R", "net": "N1/24"}],
                }
            ],
        )
    )
    return practice.start_state(
        practice.New(
            mode="document" if report_only else "image",
            audit_id=audit["id"],
            scope=list(scope),
            online=False,
            limit=5,
        ),
        False,
        audit,
    )


def advance(state):
    asyncio.run(coach.advance(state, lambda _: None, None))


def submit(s, text="我先核对终端的地址。"):
    practice.apply_action(
        s, practice.Action(kind="answer", turn=len(s["turns"]), text=text)
    )


def test_review_verification_steps_are_separate_from_the_visible_question():
    s = reviewed()
    advance(s)
    t = s["turns"][-1]
    row = de.item(s, t)
    assert row and row["verify"]
    submit(s, "我会拿报告中的网关和掩码与三层接口对照。")
    s["online"] = True
    for node in ("evaluate", "resolve"):
        coach.goto(s, node)
        _, payload = coach.prepare(s)
        assert payload["history"][-1]["question"] == t["question"]
        assert "verify" not in payload["project_check"]
        assert payload["optional_follow_up"] == row["verify"]
        assert "optional_follow_up" in coach.instruction_for(node, s)
    assert de.context(s, t)["project_check"]["verify"] == row["verify"]


def test_five_rounds_change_topic_and_device():
    state = start(make(), limit=5)
    for _ in range(5):
        advance(state)
        submit(state, "暂时不会")
    advance(state)
    turns = state["turns"]
    assert sum(bool(t.get("structure")) for t in turns) == 1
    assert len({de.family(t) for t in turns}) == 5
    assert "地址规划" in {de.family(t) for t in turns}
    assert all(not scaffold.too_hard(t["question"], 0) for t in turns)
    assert len({t["anchor"] for t in turns}) > 1


def test_joint_report_runtime_and_relations_keep_real_refs_and_avoid_private_metadata():
    s = reviewed()
    s["audit_context"].update(title="不发送此标题", summary="private-metadata-sentinel")
    for _ in range(5):
        advance(s)
        turn = s["turns"][-1]
        assert turn["ref"] and turn["ref"] <= len(s["project"]["facts"])
        if turn.get("practice_case"):
            # Use the same model input and validation path without a live provider.
            old = s["turns"].pop()
            s["online"] = True
            coach.goto(s, "ask")
            _, p = coach.prepare(s)
            assert (
                p["project_check"]["observed"]
                == s["project"]["facts"][turn["ref"] - 1]["detail"]
            )
            body = coach.as_json(p)
            assert "不发送此标题" not in body and "sk-private-key" not in body
            assert not de.EVIDENCE.search(p["project"]["facts"][0]["location"])
            out = {k: old[k] for k in ["question", "hint", "ref", "change"]}
            coach.validate_answer("ask", json.dumps(out, ensure_ascii=False), s)
            with pytest.raises(ValueError):
                coach.validate_answer(
                    "ask",
                    json.dumps(
                        {**out, "question": "SW99 是哪一层？"}, ensure_ascii=False
                    ),
                    s,
                )
            coach.transition(s, "ask", out)
            s["online"] = False
        submit(s)
        if turn.get("practice_case"):
            assert coach.prepare(s)[1]["project_check"]["topic"] == turn["focus"]
    advance(s)
    assert {"报告差异", "运行摘录", "工程关联"} <= {
        t.get("practice_case") for t in s["turns"]
    }
    facts = s["project"]["facts"]
    first = s["turns"][0]
    assert "报告" in first["question"]
    assert "表 1" in facts[first["ref"] - 1]["detail"]
    assert "E" in first["reference"]["source"]
    shot = next(t for t in s["turns"] if t.get("practice_case") == "运行摘录")
    assert "操作前" in facts[shot["ref"] - 1]["detail"]
    assert s["report"]["project_checks"]
    window = tutor.window(s)
    assert "defense_items" not in window and window["audit_context"]["proofs"] == 1


def test_scope_and_rewrite_are_preserved():
    s = reviewed(["6-3"])
    advance(s)
    t = s["turns"][-1]
    assert t["lesson"] == "6-3" and "SW2" in t["question"]
    coach.simplify(s)
    new = s["turns"][-1]
    assert t["question"] != new["question"] and new["ref"] == t["ref"]
    assert all(d["lesson"] == "6-3" for d in s["directions"])


def test_report_only_review_respects_evidence_boundary():
    s = reviewed(report_only=True)
    advance(s)
    turn = s["turns"][0]
    assert "运行摘录" != turn.get("practice_case")
    assert turn["ref"] and s["project"]["facts"][turn["ref"] - 1]["detail"]
    assert "70" in s["text"] and not s.get("packet")
