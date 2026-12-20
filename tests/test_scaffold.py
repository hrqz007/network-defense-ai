"""Student-level regression suite. Synthetic evidence, no provider or local inference."""

import json
import pytest
from fastapi import HTTPException
from app import practice, coach, scaffold, questioning, syllabus, providers
from test_practice import local, set_key, request, create, pic
from studio_fixtures import fake, module

HARD = "图 1 左上把候诊叫号服务器、叫号大屏和门诊工作站接在同一台 2960-24TT 下，你打算按什么业务边界划分 VLAN，哪些终端必须和服务器群跨 VLAN 互访？"
FACT = "可见 Server-PT“候诊叫号”、Laptop-PT“叫号大屏”、多台 PC-PT 及 Printer-PT，经 2960-24TT 交换机接入；附近还有门诊医生工作站。"


def case(scope=None, mode="image"):
    return dict(
        node="ask",
        mode=mode,
        level="引导练习",
        scope=scope or [],
        limit=8,
        diagnosis={"topics": ["业务边界、跨区访问和地址规划"] * 5},
        project={
            "title": "模拟门诊",
            "brief": "读图",
            "facts": [dict(detail=FACT, location="图 1 左上")],
        },
        events=[],
        calls=[],
        turns=[],
        tools=[],
        repair=False,
        draft="草稿",
        online=True,
    )


def test_compound_question_from_hospital_is_replaced_once(tmp_path, monkeypatch):
    c = local(tmp_path)
    set_key(c)
    seen = []

    async def simulate(key, system, user, images):
        op = module(system)
        seen.append((op, len(images)))
        if op == "ask" and seen.count(("ask", 0)) == 1:
            context = json.loads(user)
            assert context["tier"] == 0
            if not context["history"]:
                assert context["lesson"] == "2-3"
            assert "diagnosis" not in context and "业务边界" not in context["topic"]
            assert "一题只做一件事" in system and "worked" not in context["course_card"]
            return json.dumps(dict(question=HARD, ref=1, hint="划分 VLAN。")), {
                "tokens": 1
            }
        raw, receipt = await fake(key, system, user, images)
        obj = json.loads(raw)
        if op == "image":
            obj["facts"] = case()["project"]["facts"]
        return json.dumps(obj), receipt

    monkeypatch.setattr(providers, "complete", simulate)
    route = "runs/" + create(c, "image", limit=8, images=[pic(c)])
    s = request(c, route + "/continue")
    assert seen == [("image", 1), ("diagnose", 0), ("ask", 0), ("ask", 0)]
    q = s["turns"][0]
    assert s["node"] == "ready" and "source" not in q and q["ref"] == 1
    assert q["question"] == "门诊叫号时，交换机起什么作用？"
    assert "VLAN" not in str(q) and "reference" not in q
    assert "过难" in s["calls"][-2]["validation"]
    request(c, route + "/action", dict(turn=1, kind="answer", text="交换机"))
    nxt = request(c, route + "/continue")
    assert "reference" not in nxt["turns"][0]
    assert nxt["turns"][0]["review"]["status"] == "需补充"
    assert nxt["turns"][1]["support"] and nxt["turns"][1]["tier"] == 0
    assert len(seen) == 6 and sum(imgs for _, imgs in seen) == 1


def test_existing_run_can_be_simplified_without_a_key(tmp_path, monkeypatch):
    c = local(tmp_path)
    set_key(c)
    monkeypatch.setattr(providers, "complete", fake)
    path = "runs/" + create(c, "image", limit=8, images=[pic(c)])
    old = request(c, path + "/continue")
    old.update(version="practice-2.2.2", draft="交换机")
    old["project"]["facts"] = case()["project"]["facts"]
    old["turns"][0].update(
        lesson="5-3", question=HARD, phase="明确需求", topic="业务范围"
    )
    for k in ("support", "tier"):
        old["turns"][0].pop(k)
    c.app.state.store.save(old)
    request(c, "profile", method="DELETE")
    monkeypatch.setattr(providers, "complete", None)
    data = dict(kind="simplify", turn=1)
    new = request(c, path + "/action", data)
    row = new["turns"][0]
    assert (
        row["original_question"] == HARD
        and row["lesson"] == "2-3"
        and "交换机" in row["question"]
        and not scaffold.VISUAL.search(row["question"])
    )
    assert (
        new["draft"] == "交换机" and new["node"] == "ready" and len(new["turns"]) == 1
    )
    assert old["calls"] == new["calls"] and old["images"] == new["images"]
    request(c, path + "/action", data, code=409)
    assert request(c, path, method="GET")["turns"] == new["turns"]
    assert HARD not in str(coach.project_context(new))


@pytest.mark.parametrize(
    "question",
    [
        "怎么划分 VLAN 并配置路由？",
        "交换机在哪里，有什么作用？",
        "图里交换机的数量和作用是什么？",
        "跨 VLAN 的业务有哪些？",
        "说明端到端路径及其依据？",
        "如何设计对照实验？",
        "图中的 DNS 和 DHCP 有何区别？",
        "图中交换机型号、数量和位置是什么？",
    ],
)
def test_one_question_mark_is_not_one_task(question):
    with pytest.raises(questioning.QuestionError):
        coach.validate_answer(
            "ask", json.dumps(dict(question=question, ref=1, hint="先看图。")), case()
        )


@pytest.mark.parametrize("level", ["引导练习", "教室模拟"])
def test_progression_is_earned_and_reversible(level):
    s = case()
    s["level"] = level
    scores = []
    for i in range(8):
        meta = coach.next_question(s)
        scores.append(meta["progress"])
        assert meta["tier"] == 0 and meta["difficulty"] == "入门"
        coach.transition(s, "ask", scaffold.local(s, meta))
        if level == "教室模拟":
            with pytest.raises(HTTPException):
                practice.apply_action(s, practice.Action(turn=i + 1, kind="simplify"))
        practice.apply_action(
            s,
            practice.Action(
                turn=i + 1,
                kind="answer",
                text="我不会" if i == 4 else "交换机帮电脑把数据转发到打印机。",
            ),
        )
        coach.transition(
            s,
            "evaluate",
            dict(status="已说明", action="推进", comment="继续。", gap=""),
        )
        if i == 4:
            assert s["turns"][-1]["review"]["status"] == "需补充"
            assert coach.next_question(s)["support"]
    assert scores == [0, 0, 1, 1, 2, 0, 0, 0]


@pytest.mark.parametrize("flag", ["skip", "assisted", "simplified", "hinted"])
def test_no_upgrade_after_assistance(flag):
    t = dict(answer="交换机", review=dict(status="已说明", action="推进"))
    assert scaffold.tier([t] * 3 + [t | {flag: True}]) == 0
    assert not scaffold.stuck(dict(answer="交换机不会把每一个单播帧都广播出去。"))


def test_no_claims_for_unclear_or_missing_image():
    s = case()
    s["project"]["facts"][0]["detail"] = "有电脑，无法确认是否接入交换机。"
    assert "交换机" not in scaffold.usable(s["project"]["facts"][0])
    s["project"]["facts"] = []
    coach.use_outline(s, "原图不清楚")
    assert not s["turns"] and s["clarification"]


def test_walkthrough_with_image_uses_notes_only(tmp_path, monkeypatch):
    c = local(tmp_path)
    monkeypatch.setattr(providers, "complete", None)
    path = "runs/" + create(
        c, "image", False, images=[pic(c)], text="电脑连接到一台交换机。", limit=3
    )
    for i in range(1, 4):
        s = request(c, path + "/continue")
        assert not s["calls"] and "没有调用 AI 识图" in s["project"]["brief"]
        assert s["project"]["facts"][0]["detail"] == "电脑连接到一台交换机。"
        request(c, path + "/action", dict(kind="skip", turn=i))
    assert request(c, path + "/continue")["node"] == "done"


def test_all_cards_fit_ten_rounds_even_with_hints_and_repeated_skips():
    assert len(syllabus.CARDS) == len(syllabus.STARTERS) == 80
    for k, a in syllabus.STARTERS.items():
        for field in ("question", "choice"):
            assert not scaffold.too_hard(a[field], 0), (k, a[field])
            assert a[field].count("？") == 1
        assert len(a["hint"]) <= 28 and a["answer"] and a["choice_answer"]
        assert not any(syllabus.contains_unselected_topic([k], v) for v in a.values())
        s = case([k], "document")
        s.update(limit=10, online=False)
        for i in range(1, 11):
            meta = coach.next_question(s)
            assert meta["lesson"] == k and meta["tier"] == 0 and meta["depth"] <= 1
            out = scaffold.local(s, meta)
            assert syllabus.check_question(s, meta, out)
            coach.transition(s, "ask", out | dict(source="starter"))
            practice.apply_action(s, practice.Action(kind="simplify", turn=i))
            t = s["turns"][-1]
            assert t["lesson"] == k and t["question"] != out["question"]
            assert not scaffold.too_hard(t["question"], 0)
            assert not syllabus.contains_unselected_topic([k], t["question"])
            practice.apply_action(s, practice.Action(kind="skip", turn=i))
            coach.transition(
                s, "evaluate", dict(status="待验证", comment="已记录", action="推进")
            )
            assert t["reference"]["example"] and t["review"]["status"] == "需补充"
        assert len({t["question"] for t in s["turns"]}) == 10
