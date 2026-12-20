"""Check both common over-grading cases and misleadingly similar wrong answers."""

import pytest
from test_project_agent import QUESTIONS, answer, ask, diagnose, session

from app import assessment, coach, network_review, project_book, scaffold, tutor

REPORT = "SW14 的 VLAN 21 地址，对照报告哪项核实网段？"
DEFAULT = "SW4 上配置的默认路由，在转发去往外部网络的数据时起什么作用？"
GATEWAY = "PC22 要访问其他网段的服务器时，它配置的网关地址起什么作用？"


def test_correct_a_misconception_without_attributing_the_solution_to_the_student():
    lead = "你抓住了“默认路由是兜底出口”这个方向，但"
    correction = "“所有报文都优先走它”说反了，先看更具体的路由。"
    out = {"status": "需修正", "comment": lead + correction}
    assessment.ground_correction(
        {"answer": "默认路由是兜底出口，所有报文都优先走它。"}, out
    )
    assert out["comment"] == lead + correction
    assessment.ground_correction({"answer": "所有报文都优先走它。"}, out)
    assert out == {"status": "需修正", "comment": correction}


@pytest.mark.parametrize(
    "question,response",
    [
        (REPORT, "报告的网段和掩码。"),
        (
            REPORT,
            "对照报告里的网段与掩码，检查工程中的接口 IP 地址和子网掩码，确认位于预期网段且不冲突。",
        ),
        (DEFAULT, "没有更具体的路由时按默认路由转发。"),
        (GATEWAY, "交给网关转发。"),
        ("DHCP 有什么作用？", "自动分配IP地址"),
        ("DNS 有什么作用？", "把域名解析成 IP 地址。"),
    ],
)
def test_only_requested_fact(question, response):
    out = {"status": "需补充", "action": "追问", "gap": "请再说出设备名称"}
    assessment.credit({"question": question, "answer": response}, out)
    assert out["status"] == "已说明" and not out["gap"] and out["action"] == "推进"
    assert out["quote"] == response


@pytest.mark.parametrize(
    "question,response",
    [
        (REPORT, "网关名称和端口"),
        (REPORT, "看网段和掩码，不同网段也可以随便填网关"),
        ("SW14 的网段与报告哪项不一致？", "报告的网段和掩码。"),
        ("用哪条命令查报告中哪个网段？", "网段和掩码"),
        (DEFAULT, "路由表用来按目标地址选下一跳，优先匹配更具体的网段。"),
        (DEFAULT, "所有报文先走默认路由"),
        (GATEWAY, "不交给网关转发"),
        ("为什么两个 VLAN 必须使用网关？", "交给网关转发"),
        ("DHCP 中继起什么作用？", "自动分配IP地址"),
        ("DHCP Snooping 有什么作用？", "自动分配IP地址"),
        ("DNS 的 MX 记录有什么作用？", "把域名解析成 IP 地址。"),
        ("浮动默认路由有什么作用？", "没有更具体的路由时按默认路由转发。"),
        ("默认路由有什么作用？怎么验证？", "没有更具体的路由时按默认路由转发。"),
        ("DNS 和 DHCP 各有什么作用？", "自动分配IP地址"),
    ],
)
def test_no_credit_for_partial_guess_or_other_task(question, response):
    out = {"status": "需补充"}
    assessment.credit({"question": question, "answer": response}, out)
    assert out == {"status": "需补充"}


@pytest.mark.parametrize(
    "text,expected",
    [
        ("老师，我暂时不会。", True),
        ("我不知道怎么回答", True),
        ("不清楚", True),
        ("不会，备用链路还能用", False),
        ("不确定是否成功，先查看租约", False),
        ("不会配置就先看路由表", False),
        ("我觉得不一定能切换", False),
    ],
)
def test_technical_negation_is_not_abstention(text, expected):
    assert scaffold.stuck({"answer": text}) is expected


@pytest.mark.parametrize(
    "kind,text,wrong",
    [
        (network_review.BUNDLE, "单条流不一定翻倍", False),
        (network_review.BUNDLE, "两条线不一定是聚合", False),
        (network_review.DHCP, "配了地址池不一定能获取地址", False),
        (network_review.DHCP, "配了地址池一定能获取地址", True),
        (network_review.BUNDLE, "单条流必然翻倍", True),
    ],
)
def test_negation_does_not_trigger_absolute_claim(monkeypatch, kind, text, wrong):
    monkeypatch.setattr(
        network_review,
        "get_card",
        lambda *_: {"kind": kind, "why": "示范", "check": "检查"},
    )
    out = {"status": "已说明"}
    network_review.grade({}, {"answer": text, "reference": {}}, out)
    assert (out["status"] == "需修正") is wrong


@pytest.mark.parametrize("tier", range(3))
def test_quote_and_current_question(tier):
    detail, _lesson, q = QUESTIONS[1]
    s = session(detail)
    diagnose(s)
    ask(s, q)
    t = s["turns"][-1]
    t.update(tier=tier, difficulty=scaffold.DIFFICULTIES[tier])
    response = "终端可以自动获得 IP 地址。"
    answer(s, response, quote="自动获得IP地址")
    assert t["review"]["status"] == "已说明" and t["review"]["quote"] == response
    for op in ["evaluate", "resolve"]:
        s["node"] = op
        _, payload = coach.prepare(s)
        assert payload["current_turn"]["question"] == t["question"]
        assert payload["current_turn"]["answer"] == response
        assert payload["difficulty"] == t["difficulty"]
        assert assessment.POLICY in coach.instruction_for(op, s)


def test_later_progress_and_unverified_work():
    p = {"events": []}

    def turn(status, **extras):
        return {
            "lesson": "5-3",
            "answer": "说明",
            "review": {"status": status, "gap": "原缺口", "action": "推进"},
            **extras,
        }

    assert not tutor.brief([turn("需补充"), turn("已说明")])["unresolved"]
    for flag in ["follow", "simplified", "seen_example", "hinted"]:
        project_book.run_event(
            p,
            {
                "id": "try",
                "node": "done",
                "turns": [turn("已说明", **{flag: True})],
                "limit": 3,
            },
        )
        assert not p["events"][-1]["mastered"]
    project_book.run_event(
        p, {"id": "try", "node": "done", "turns": [turn("待验证")], "limit": 3}
    )
    assert not p["events"][-1]["weak"] and not p["events"][-1]["mastered"]
