"""Both editions receive the same lesson-bound checks and safe command templates."""

import asyncio
import json
from html import unescape
from pathlib import Path

import pytest
from fastapi import HTTPException
from test_flow import login, req
from test_practice import local
from test_prep import client_for

from app import engineering_review as engine
from app import learning, lesson_review, lessons, syllabus


def signal(code, term):
    return {"lesson": code, "term": term, "source": "第 22 段"}


def test_all_lectures_available_with_auditable_checks():
    assert set(lessons.LECTURES) == {
        k for k in syllabus.CARDS if "-" in k or k.startswith("X")
    }
    assert len(lessons.LECTURES) == 37 and len(lessons.CHECKS) == 100
    assert len(lessons.COMMANDS) >= 40
    for group in lessons.COMMANDS:
        assert set(group["keys"]) <= lessons.CHECKS.keys()
        assert group["why"] and group["verify"] and group["mode"] and group["syntax"]
        assert "ip addrwss" not in str(group) and "ip nat nat pool" not in str(group)
    assert "channel-group" in str(
        lessons.command_context(["5-5"], "链路聚合用什么命令？")
    )
    assert not lessons.command_context(["3-3"], "链路聚合用什么命令？")
    assert "ip helper-address" in str(lessons.support("5-4", "DHCP中继", "跨网段"))


def test_only_selected_content_sent_to_model_and_unknown_is_not_an_error():
    x = engine.Submission(
        lessonSignals=[signal("3-2", "FTP权限"), signal("5-4", "DHCP中继")],
        focus=["5-4.2"],
    )
    view = engine.build(x)
    assert view["mode"] == "报告点评"
    (check,) = view["lessons"]
    assert check["key"] == "5-4.2" and "第 22 段" in check["evidence"]
    _, msg = engine.prompt(view, engine.RequestAI(consent=True))
    assert "ip helper-address" in msg and "FTP" not in msg
    assert len(json.loads(msg)["evidence"]) == 1

    async def invoke(system, user):
        return json.dumps(
            {
                "items": [
                    {
                        "ref": check["ref"],
                        "reason": "本题涉及集中供址",
                        "next": "查客户端入口",
                        "question": "为什么需要中继？",
                    }
                ]
            }
        ), {}

    asyncio.run(engine.explain(view, engine.RequestAI(consent=True), invoke))
    assert view["ai"]["items"][0]["ref"] == check["ref"]
    other = engine.build(x.model_copy(update={"focus": ["6-5.2"]}))
    assert other["lessons"][0]["level"] == "未知"
    assert not other["levels"].get("问题")
    with pytest.raises(HTTPException):
        engine.build(x.model_copy(update={"focus": ["ZZZ"]}))
    with pytest.raises(HTTPException):
        engine.build(x.model_copy(update={"lessonVersion": "old"}))


def test_no_inference_of_specific_subtype_from_generic_term():
    scope = [
        signal("3-3", "域名解析"),
        signal("3-2", "FTP权限"),
        signal("5-5", "链路聚合"),
    ]
    v = engine.build(engine.Submission(lessonSignals=scope))
    assert {"3-2.1", "3-3.1", "5-5.2"} <= {f["key"] for f in v["lessons"]}
    assert not {"3-3.3", "5-5.4", "X2.1"} & {f["key"] for f in v["lessons"]}
    for word in ["NAT", "DNS", "链路聚合"]:
        key = {"NAT": "6-5", "DNS": "3-3", "链路聚合": "5-5"}[word]
        assert (
            sum(bool(lesson_review.score_fact(c, word)) for c in lessons.LECTURES[key])
            == 1
        )


def test_online_and_portable_read_same_curriculum_and_command_set(client, tmp_path):
    online = client_for(client)
    login(online, "student1")
    a = req(online, "GET", "prep/lesson-checks")
    b = local(tmp_path).get("/api/lesson-checks").json()
    assert a == b and len(a["items"]) == 100 and len(a["commands"]) == 50
    assert {cmd for row in a["commands"] for cmd in row["syntax"]} >= {
        "show standby brief",
        "show ip ospf neighbor",
        "show ip dhcp binding",
        "show etherchannel summary",
        "show ip nat translations",
        "show access-lists",
    }
    assert online.get("/api/simulator").status_code in (404, 405)


def test_teaching_criteria_vs_student_intent():
    assert len(learning.TARGETS) == 23
    assert learning.TARGETS["AAA"] == learning.TARGETS["RADIUS"] == ("X8.1",)
    assert learning.TARGETS["IPSec"] == ("X10.2",)
    assert set(engine.Submission(targets=list(learning.TARGETS)).targets) == set(
        learning.TARGETS
    )
    for card in lessons.CHECKS.values():
        assert all(
            card[field].strip() for field in ("goal", "misconception", "acceptance")
        )
    assert not learning.intentions(engine.Submission(focus=["X1.1", "5-5.2"]))
    view = engine.build(
        engine.Submission(lessonSignals=[signal("3-2", "FTP权限")], targets=["OSPF"])
    )
    item = next(f for f in view["lessons"] if f["key"] == "X1.2")
    assert item["outcome"]["state"] == "需补配置依据"
    assert not item["devices"] and not view["levels"].get("问题")
    assert learning.overclaim("ping 通就说明 OSPF 已经生效")
    assert not learning.overclaim("ping 通不能证明 OSPF 已经生效")


def test_offline_handbook_matches_criteria_in_both_editions():
    doc = Path(__file__).resolve().parents[1] / "docs" / "课件知识点与生效判据.html"
    sections = unescape(doc.read_text("utf8")).split("<details data-code=")[1:]
    assert len(sections) == len(lessons.CHECKS)
    for key, card in lessons.CHECKS.items():
        item = next(row for row in sections if f"<em>{key}</em>" in row)
        for field in (
            "topic",
            "goal",
            "misconception",
            "acceptance",
            "question",
            "answer",
            "verify",
        ):
            assert card[field] in item, (key, field)
