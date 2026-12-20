"""Regression examples for project-driven oral defenses. All materials are fictional."""

import asyncio
import json
import pytest
from fastapi import HTTPException
from app import coach, practice, tutor, questioning, scaffold
from studio_fixtures import module

PRINTER = "门诊的电脑与网络打印机在同一局域网，通过交换机直接打印。"
RADIO = "病区的手持终端连上了无线网络，计划通过 DHCP 自动取址。"
WEB = "挂号网站要通过域名访问，用 IP 地址可以打开网页。"
QUESTIONS = [
    (PRINTER, "2-3", "门诊电脑共用打印机时，交换机起什么作用？"),
    (RADIO, "3-4", "病区终端连上无线网络后，为什么还需要 DHCP？"),
    (WEB, "3-3", "用域名打开挂号网站时，DNS 帮助电脑做什么？"),
]


def session(*details, mode="document", scope=()):
    s = practice.start_state(
        practice.New(
            mode="document",
            online=True,
            text="\n".join(details) or "空白",
            consent=True,
            scope=list(scope),
        ),
        True,
    )
    s["mode"] = mode
    if mode == "image":
        s["text"] = ""
    coach.transition(
        s,
        mode,
        dict(
            title="同一个医院项目",
            brief="仅供测试",
            facts=[dict(location="图1左上", detail=v) for v in details],
            unknown=[],
            steps=["梳理目标", "验证"],
        ),
    )
    return s


def diagnose(s, directions=None):
    coach.transition(
        s,
        "diagnose",
        dict(verdict="测试", directions=directions or [], topics=["设计"] * 5),
    )
    coach.transition(s, "verify", {})


def ask(s, text, ref=1):
    raw = json.dumps(
        dict(question=text, ref=ref, hint="想一想实际效果。", accept="内部判定要点")
    )
    out = coach.validate_answer("ask", raw, s)
    coach.transition(s, "ask", out)


def answer(s, text, status="已说明", **kwargs):
    practice.apply_action(
        s, practice.Action(turn=len(s["turns"]), kind="answer", text=text)
    )
    coach.transition(
        s,
        "evaluate",
        dict(
            status=status,
            action="推进" if status in ("已说明", "待验证") else "追问",
            comment="说一项理由。",
            gap="缺少理由",
            reference="内部示范内容",
            **kwargs,
        ),
    )


@pytest.mark.parametrize("detail,expected,q", QUESTIONS)
@pytest.mark.parametrize("mode", ["document", "image", "generate"])
def test_same_title_different_evidence_drives_question(detail, expected, q, mode):
    s = session(detail, mode=mode)
    diagnose(s)
    op, p = coach.prepare(s)
    assert op == "ask" and p["lesson"] == expected
    assert p["ref"] == 1 and p["project"]["facts"][0]["detail"] == detail
    assert not {
        "starter",
        "worked",
        "question",
        "choice",
        "answer",
        "followup",
    }.intersection(p["course_card"])
    if mode == "image":
        assert "左上" not in str(p["project"])
    ask(s, q)
    assert s["turns"][0]["question"] == q
    assert "内部判定要点" not in str(tutor.window(s))
    assert "hint" not in tutor.window(s)["turns"][0]


@pytest.mark.parametrize(
    "bad",
    [
        "图左侧中部的 AccessPoint-PT 标注是什么？",
        "图上能看清任意一条连线吗？",
        "你能读出图中一个设备的名字吗？",
        "门诊交换机的型号是什么？",
        "交换机有什么作用？",
        "门诊电脑能访问打印机吗？",
        "门诊 VLAN 20 中的电脑要怎样配置网关？",
        "门诊电脑如何接入并验证打印服务？",
        "门诊电脑如何访问护士站的挂号服务器？",
        "打印机已经连通，门诊怎么确认它的网关？",
        "图中哪台交换机连接了门诊电脑？",
    ],
)
def test_reject_screenshot_regressions_and_invented_facts(bad):
    s = session(PRINTER, mode="image")
    diagnose(s)
    with pytest.raises(questioning.QuestionError):
        ask(s, bad)


def test_rewrite_retries_once_then_no_canned_question_or_raw_error():
    s = session(PRINTER)
    diagnose(s)
    seen = []

    async def invoke(system, user, images):
        assert not images and module(system) == "ask"
        seen.append(system)
        return json.dumps(
            dict(question="图上能看清任意一条连线吗？", ref=1, hint="泄漏的原文")
        ), {}

    asyncio.run(coach.advance(s, lambda _: None, invoke))
    assert len(seen) == 2 and "修正上次" in seen[1] and "泄漏的原文" not in str(s)
    assert s["node"] == "ready" and s["question_failed"] and not s["turns"]
    practice.apply_action(s, practice.Action(turn=0, kind="retry_question"))
    assert s["node"] == "ask" and not s.get("clarification")


def test_unclear_no_charge_for_round_or_repeated_image():
    s = session(mode="image")
    assert s["node"] == "ready" and s["clarification"] and not s["turns"]
    practice.apply_action(s, practice.Action(turn=0, kind="correct", text=RADIO))
    assert s["node"] == "diagnose"
    diagnose(s)
    ask(s, QUESTIONS[1][2])
    assert len(s["turns"]) == 1 and s["turns"][0]["lesson"] == "3-4"
    with pytest.raises(HTTPException):
        practice.apply_action(
            s, practice.Action(turn=1, revision=0, kind="answer", text="旧页面")
        )
    assert not s["turns"][-1]["answer"]


def test_teacher_scope_must_intersect_student_evidence():
    s = session(PRINTER, scope=["3-3"])
    diagnose(s, [dict(ref=1, anchor="打印机", lesson="3-3", focus="DNS")])
    assert not s["directions"]
    asyncio.run(coach.advance(s, lambda _: None, None))
    assert "DNS" in s["clarification"] and not s["turns"]
    practice.apply_action(s, practice.Action(turn=0, kind="correct", text=WEB))
    diagnose(s)
    assert coach.next_question(s)["ref"] == 2
    ask(s, QUESTIONS[2][2], 2)


def test_reflect_partial_correct_and_revise_different_relations():
    s = session(PRINTER, WEB)
    directions = [
        dict(ref=1, lesson="2-3", anchor="打印机", focus="门诊打印的数据转发"),
        dict(ref=2, lesson="3-3", anchor="域名", focus="挂号网站访问"),
    ]
    diagnose(s, directions)
    ask(s, QUESTIONS[0][2])
    answer(s, "能")
    assert s["turns"][0]["review"]["status"] == "需补充"
    assert coach.next_question(s)["follow"]
    ask(s, "门诊电脑发出打印数据后，交换机对它做什么？")
    assert "内部示范内容" not in str(tutor.window(s))
    assert tutor.window(s)["turns"][0]["deferred"]
    answer(s, "可以转发打印数据", "需补充")
    assert not coach.next_question(s)["follow"] and coach.next_question(s)["ref"] == 2
    ask(s, QUESTIONS[2][2], 2)
    answer(s, "DNS 可以把域名解析到 IP 地址。", quote="解析到 IP 地址")
    assert s["turns"][2]["mastery"] == "独立说明"
    assert "内部示范内容" in str(tutor.window(s))
    coach.amend(s, 1, "实际是通过护士站电脑共享 USB 打印。")
    assert len(s["retired"]) == 2 and len(s["turns"]) == 1 and s["turns"][0]["ref"] == 2
    assert (
        "转发打印数据" not in str(coach.prepare(s))
        and "解析到 IP 地址" in s["learning_memory"]["summary"]
    )
    diagnose(s)
    assert s["node"] == "ask" and not coach.next_question(s)["follow"]


def test_explicit_correction_is_not_a_wrong_answer():
    s = session(PRINTER)
    diagnose(s)
    ask(s, QUESTIONS[0][2])
    note = "其实是 USB 打印机接在护士站电脑上，由电脑共享。"
    answer(s, note, correction=note)
    assert (
        s["node"] == "diagnose"
        and not s["turns"]
        and s["project"]["facts"][0]["detail"] == note
    )
    assert PRINTER not in str(coach.prepare(s))
    diagnose(s)
    with pytest.raises(questioning.QuestionError):
        ask(s, QUESTIONS[0][2])


def test_only_actual_numeric_inputs_reach_tools_and_no_fake_text_quote():
    s = session(PRINTER)
    project = coach.Project(
        title="测试",
        brief="测试",
        steps=["A", "B"],
        facts=[dict(location="模拟", detail="门诊的打印机连接 456 台主机。")],
        unknown=[],
    ).model_dump()
    assert all("456" not in v["detail"] for v in scaffold.ground(s, project)["facts"])
    coach.run_tools(
        s, [dict(tool="端口", units=1, per_unit=24, reserved=2, required=23)]
    )
    assert s["tools"] == []
    s = session("一台 24 口交换机，2 个上联口，需要接 23 台电脑。")
    coach.run_tools(
        s, [dict(tool="端口", units=1, per_unit=24, reserved=2, required=23)]
    )
    assert s["tools"][0]["result"]["端口余量"] == -1


def test_replan_old_unanswered_question_without_resending_picture():
    s = session(PRINTER)
    diagnose(s)
    ask(s, QUESTIONS[0][2])
    answer(s, "能转发到打印机。")
    ask(s, "门诊电脑怎样验证能打印？")
    s.update(version="practice-2.3.0", draft="旧题的草稿")
    s["turns"][1]["question"] = "图上能看清任意一条连线吗？"
    assert tutor.window(s)["can_upgrade"]
    practice.apply_action(s, practice.Action(turn=2, kind="upgrade"))
    assert s["version"] == coach.VERSION and s["node"] == "diagnose"
    assert len(s["turns"]) == 1 and s["archived_draft"]["text"] == "旧题的草稿"
    assert "旧题的草稿" not in str(coach.prepare(s))
    assert "图上能看清" not in str(coach.prepare(s))


def test_explained_role_is_not_reasked_by_rephrasing():
    s = session(PRINTER)
    diagnose(s)
    ask(s, QUESTIONS[0][2])
    answer(s, "交换机转发打印数据。")
    with pytest.raises(questioning.QuestionError, match="已说清"):
        ask(s, "门诊电脑共用打印机时，交换机有什么作用？")
    ask(s, "门诊电脑怎样验证能打印？")


def test_worksheet_varies_the_task_on_the_same_piece_of_work():
    s = session(PRINTER)
    s["online"] = False
    diagnose(s)
    for goal in ("交换机有什么作用", "验证", "好处"):
        meta = coach.next_question(s)
        out = scaffold.local(s, meta)
        assert goal in out["question"]
        assert "打印" in out["question"] and "门诊" in out["question"]
        coach.transition(s, "ask", out)
        answer(s, "可以打印测试页。", "待验证")


@pytest.mark.parametrize("mode", ["generate", "document", "image"])
@pytest.mark.parametrize(
    "difficulty,tier,question",
    [
        ("入门", 0, "门诊电脑共用打印机时，交换机有什么作用？"),
        ("基础应用", 1, "怎样验证门诊电脑可以使用网络打印机？"),
        ("提高", 2, "如果门诊交换机断电，打印会受到什么影响？"),
    ],
)
def test_question_difficulty_is_a_real_input(mode, difficulty, tier, question):
    s = session(PRINTER, mode=mode, scope=["2-3"])
    s.update(difficulty=difficulty, level="教室模拟")
    diagnose(s)
    meta = coach.next_question(s)
    assert meta["ref"] == 1 and meta["tier"] == tier and meta["lesson"] == "2-3"
    assert meta["difficulty"] == difficulty
    assert meta["goal"] in coach.instruction_for("ask", s)
    assert coach.prepare(s)[1]["goal"] == meta["goal"]
    if tier:
        with pytest.raises(questioning.QuestionError, match=difficulty):
            ask(s, QUESTIONS[0][2])
    else:
        with pytest.raises(questioning.QuestionError, match="故障"):
            ask(s, "如果门诊网络打印机停止工作，哪项服务会受影响？")
    ask(s, question)
    assert tutor.window(s)["turns"][0]["difficulty"] == difficulty
    practice.apply_action(s, practice.Action(kind="draft", turn=1, text="保留这句话"))
    old = tutor.window(s)["turns"][0].copy()
    target = "提高" if tier < 2 else "入门"
    practice.apply_action(
        s, practice.Action(kind="difficulty", turn=1, difficulty=target)
    )
    assert (
        s["draft"] == "保留这句话"
        and tutor.window(s)["turns"][0] == old
        and s["scope"] == ["2-3"]
    )
    practice.apply_action(
        s, practice.Action(kind="answer", turn=1, text="我会打印一张测试页。")
    )
    assert coach.prepare(s)[1]["difficulty"] == difficulty
    coach.transition(
        s, "evaluate", dict(status="已说明", comment="已记录", action="推进")
    )
    assert coach.next_question(s)["difficulty"] == target


def test_difficulty_help_does_not_raise_the_ceiling_or_skip_a_followup():
    s = session(PRINTER)
    s["difficulty"] = "提高"
    diagnose(s)
    ask(s, "若门诊交换机断电，打印会受到什么影响？")
    answer(s, "我不会", "需补充")
    meta = coach.next_question(s)
    assert meta["follow"] and meta["difficulty"] == "入门" and s["difficulty"] == "提高"
    ask(s, "门诊电脑发出打印数据后，交换机对它做什么？")
    answer(s, "将数据转发给打印机。")
    assert (
        not coach.next_question(s)["follow"]
        and coach.next_question(s)["difficulty"] == "提高"
    )


def test_choosing_difficulty_is_persistent_and_never_starts_a_provider(tmp_path):
    from test_practice import local, create, request

    c = local(tmp_path)
    request(c, "runs", dict(mode="generate", online=False, difficulty="专家"), code=422)
    path = "runs/" + create(
        c, "document", False, limit=3, text=PRINTER, difficulty="基础应用"
    )
    first = request(c, path + "/continue")
    assert (
        first["turns"][0]["difficulty"] == "基础应用"
        and "好处" in first["turns"][0]["question"]
    )
    request(
        c,
        path + "/action",
        dict(kind="difficulty", turn=1, difficulty="提高", scope=["1-1"]),
        code=422,
    )
    request(c, path + "/action", dict(kind="difficulty", turn=1, difficulty="提高"))
    assert request(local(tmp_path), path, method="GET")["difficulty"] == "提高"
    request(
        c, path + "/action", dict(kind="answer", turn=1, text="在局域网中传输数据。")
    )
    second = request(c, path + "/continue")
    assert (
        "如果" in second["turns"][-1]["question"]
        and second["turns"][-1]["difficulty"] == "提高"
    )
    request(c, path + "/action", dict(kind="difficulty", turn=2, difficulty="入门"))
    request(c, path + "/action", dict(kind="answer", turn=2, text="数据无法传送。"))
    third = request(c, path + "/continue")
    assert third["turns"][-1]["difficulty"] == "入门" and not third["calls"]
    request(
        c,
        path + "/action",
        dict(kind="difficulty", turn=3, difficulty="提高"),
        code=409,
    )
