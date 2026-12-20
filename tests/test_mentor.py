"""Check teaching against project evidence without calling a live model."""

import asyncio
import json

import pytest
from pydantic import ValidationError
from test_design_review import pick, submission, trial

from app import engineering_review as er
from app import mentor
from app import project_guide as guide

CONTEXT = "Packet Tracer 9.0\n本轮主要设备 SW8\nSW8 三层交换机 汇聚层\n直连端口\nSW8 FastEthernet0/4 — SW4 FastEthernet0/1 铜缆"


@pytest.mark.parametrize(
    "question,mode",
    [
        ("我没学过", "start"),
        ("听不懂", "simple"),
        ("举个例子", "example"),
        ("一步步教我", "walk"),
        ("找不到", "stuck"),
        ("怎么改？", "fix"),
        ("然后呢？", "next"),
    ],
)
def test_ask_for_help(question, mode):
    req = guide.Question(
        question=question,
        student_level="提高",
        need_topics=["DHCP", "地址191.0.2.1", "Trunk"],
    )
    memory = "提问 这条线断了会怎样？"
    kind = mentor.action(req, question, memory)
    assert kind == mode
    lesson, prompt = mentor.teaching(req, kind, memory)
    assert lesson["level"] == (
        "入门" if mode in {"simple", "start", "stuck"} else "提高"
    )
    assert lesson["extra_practice"] == ["DHCP", "Trunk"]
    assert mentor.ACTIONS[kind] in prompt


def test_no_free_text_to_personalization_fields():
    for fields in (
        {"student_level": "custom"},
        {"need_topics": ["DHCP"] * 7},
        {"design_ref": "invalid"},
    ):
        with pytest.raises(ValidationError):
            guide.Question(question="讲一下", **fields)


def test_trial_walkthrough_is_not_a_claim_of_real_repair():
    v = er.build(submission(trial(), trial("SW8", "SW4")))
    w = mentor.walkthrough(pick(v), v)
    assert "仿真" in w["title"] and "4 台" in w["title"] and "1 台" in w["title"]
    assert w["steps"][0]["devices"] == ["SW8", "SW4"]
    assert "PC1" in w["example"]
    assert "私有名称" not in str(w)
    p = mentor.walkthrough(pick(v, rule="GRAPH-placement"), v)
    assert p["steps"][0]["devices"][0] == "SW8"
    partial = er.build(submission(trial("SW8", "SW4") | {"state": "partial"}))
    assert mentor.walkthrough(pick(partial), partial) is None


def test_keeps_correct_finding_for_teaching_and_drops_stale_context(monkeypatch):
    v = er.build(submission(trial(), trial("SW8", "SW4")))
    ref = pick(v)["ref"]
    calls = []

    async def complete(profile, system, user, images):
        calls.append(json.loads(user))
        return json.dumps(
            {
                "brief": "整机已经修好。",
                "answer": "整机已经修好。",
                "nextStep": "整机已经修好。",
            }
        ), {"model": "test"}

    monkeypatch.setattr(guide.providers, "complete", complete)
    x = guide.Question(
        question="我听不懂",
        help_action="simple",
        context=CONTEXT,
        audit_id=v["id"],
        design_ref=ref,
        student_level="提高",
    )
    x._audit = v
    r = asyncio.run(guide.ask(x, {"key": ""}, lambda: None))
    assert calls[0]["teaching"]["level"] == "入门"
    assert r["designRef"] == ref and not r["configs"] and r["walkthrough"]
    assert "整机已经修好" not in str(r)
    assert (
        mentor.followup(v, ref, guide.Topology(CONTEXT), "simple", "换成 SW98") is None
    )
    assert (
        mentor.followup(
            v, ref, guide.Topology(CONTEXT.replace("SW8", "SW9")), "simple", "没听懂"
        )
        is None
    )


def test_new_project_teacher_actions_and_progress(monkeypatch):
    requests = []

    async def complete(profile, system, user, images):
        requests.append(json.loads(user))
        return json.dumps(
            {
                "brief": "交换机负责转交消息。",
                "answer": "互通。",
                "nextStep": "看看地址。",
                "missing": ["现在的 IP 是多少？"],
            }
        ), {"model": "test"}

    monkeypatch.setattr(guide.providers, "complete", complete)
    memory = ""
    for question, help_action, stage in [
        ("只会拖设备。想先让两台电脑互发消息，第一步点哪里？", "", 1),
        ("这个知识点我没学过。", "start", 1),
        ("接下来该做什么？", "next", 2),
        ("这步不会", "stuck", 2),
    ]:
        q = guide.Question(question=question, help_action=help_action, memory=memory)
        r = asyncio.run(guide.ask(q, {"key": ""}, lambda: None))
        assert r["starter"] == stage and not r["missing"]
        assert requests[-1]["practice_step"]["step"] == stage
        assert ("End Devices" if stage == 1 else "自动连线") in r["nextStep"]
        assert r["brief"] == "交换机负责转交消息。"
        memory = r["memory"]
    assert mentor.starter_example("我已经配好了地址，怎么不通？", memory, "") is None
    assert (
        mentor.starter_example("第一步为两台电脑跨网通信配置路由器。", "", "") is None
    )
