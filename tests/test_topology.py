"""Purely synthetic topologies. Verify actual graph dependencies as well as prompts."""

import json
import pytest
from app import topology, coach, scaffold, tutor, practice
from app.questioning import QuestionError
from test_project_agent import session, diagnose, ask, answer

CAMPUS = (
    "门诊电脑 — SW1 — SW5",
    "挂号电脑 — SW2 — SW5",
    "人事电脑 — SW3 — SW6",
    "财务电脑 — SW4 — SW6",
    "SW5 — SW7 — SW6",
    "叫号终端 — SW7",
)


def prepare(*paths, scope=(), difficulty="入门"):
    s = session(*paths, mode="image", scope=scope)
    s.update(difficulty=difficulty, limit=8)
    diagnose(s)
    return s


def test_structure_first_even_when_model_wants_a_different_lesson():
    s = session(*CAMPUS, mode="image")
    op, req = coach.prepare(s)
    assert op == "diagnose" and "connections" in req and "structure_candidates" in req
    diagnose(s, [dict(lesson="1-1", anchor="门诊", ref=1, focus="门诊业务")])
    graph = s["network"]
    assert len(graph["links"]) == 11
    assert ["门诊电脑", "SW1", "SW5", "SW7"] in graph["paths"]
    goals = s["directions"][:4]
    assert [m["structure"]["target"] for m in goals] == [
        "接入判断",
        "汇聚判断",
        "骨干判断",
        "接入位置",
    ]
    assert [m["anchor"] for m in goals] == ["SW1", "SW5", "SW7", "SW7"]
    assert "叫号终端" in goals[3]["structure"]["neighbors"]
    for ref, role, q, a in [
        (1, "接入层", "SW1 直接连接门诊电脑，更像哪一层的设备？", "接入层"),
        (1, "汇聚层", "根据这些连接，SW5 属于哪一层？", "汇聚层"),
        (5, "核心层", "从这些分支的连接看，哪台设备可承担核心层职责？", "SW7"),
        (
            6,
            "需核对",
            "把叫号终端直接接到 SW7 上需要考虑什么？",
            "需要考虑接入控制和业务规模。",
        ),
    ]:
        op, req = coach.prepare(s)
        assert op == "ask" and req["structure"]["role"] == role and req["ref"] == ref
        assert "分层" in req["course_card"]["name"]
        if ref == 5:
            assert set(req["structure"]["refs"]) == {1, 2, 3, 4, 5}
            assert len(req["supporting_facts"]) == 4
            with pytest.raises(QuestionError):
                ask(s, "SW7 与 SW1 直连时，它属于哪一层？", ref)
        ask(s, q, ref)
        current = tutor.window(s)
        assert "observations" not in current["network"]
        assert not {"focus", "structure", "goal", "accept", "anchor"}.intersection(
            current["turns"][-1]
        )
        assert current["turns"][-1]["connections"]
        answer(s, a)
        assert "小型网络" in s["turns"][-1]["reference"]["principle"]
    coach.amend(s, 3, "人事电脑 — SW3")
    assert len(s["turns"]) == 2 and len(s["retired"]) == 2
    assert all(t["role"] != "核心层" for t in s["network"]["observations"])


def test_same_devices_different_connections_produce_different_analysis():
    a = prepare(*CAMPUS)
    b = prepare(
        "门诊电脑 — SW7 — SW5",
        "挂号电脑 — SW2 — SW5",
        "人事电脑 — SW3 — SW6",
        "财务电脑 — SW4 — SW6",
        "SW5 — SW1 — SW6",
        "叫号终端 — SW1",
    )
    assert [t["anchor"] for t in a["directions"][:4]] == ["SW1", "SW5", "SW7", "SW7"]
    assert [t["anchor"] for t in b["directions"][:4]] == ["SW7", "SW5", "SW1", "SW1"]


def test_small_network_placement_and_scope():
    s = prepare("图书馆电脑 — SW1 — 借阅服务器")
    assert [t["target"] for t in s["network"]["observations"]] == [
        "接入判断",
        "接入位置",
    ]
    assert not any(
        t["role"] in ("汇聚层", "核心层") for t in s["network"]["observations"]
    )
    assert not prepare(*CAMPUS, scope=["3-3"])["directions"]
    assert coach.next_question(prepare(*CAMPUS, scope=["P3"]))["lesson"] == "P3"


@pytest.mark.parametrize(
    "difficulty,q",
    [
        ("入门", "直接连接门诊电脑的 SW1 更像哪一层的设备？"),
        ("基础应用", "根据这些连接，判断 SW1 所在层级的理由是什么？"),
        ("提高", "如果门诊电脑到 SW1 的连接断开，会影响哪段通信？"),
    ],
)
def test_structural_questions_in_all_levels(difficulty, q):
    s = prepare(*CAMPUS, difficulty=difficulty)
    task = coach.next_question(s)
    assert task["difficulty"] == difficulty
    assert task["structure"]["device"] == "SW1"
    local = scaffold.local(s, task)
    assert "SW1" in local["question"] and not scaffold.too_hard(
        local["question"], task["tier"]
    )
    ask(s, q)
    assert topology.ASK in coach.instruction_for("ask", s)


def test_inventory_ambiguous_links_and_conflicting_types():
    s = session("图示设备包括服务器、交换机、电脑。", mode="image")
    assert s.get("clarification") and not s["turns"]

    def fact(text, a, b, k="交换机"):
        return dict(detail=text, links=[dict(a=a, b=b, kind_a=k, kind_b="交换机")])

    for f in [
        fact("SW1 和 SW2 的连接看不清", "SW1", "SW2"),
        fact("SW1 和 SW2 的线条交叉", "SW1", "SW2"),
        fact("SW1、SW2", "SW1", "SW2"),
        fact("SW1 — SW2 — SW3", "SW1", "SW3"),
        fact("SW1 — SW2", "SW1", "SW9"),
        fact("SW10 连接 SW2", "SW1", "SW2"),
        fact("SW1 不连接 SW2", "SW1", "SW2"),
    ]:
        assert not topology.build([f])["links"]
    graph = topology.build(
        [fact("SW1 — SW2", "SW1", "SW2"), fact("SW1 — SW3", "SW1", "SW3", "终端")]
    )
    assert graph["conflicts"] == ["SW1"] and not graph["links"]


@pytest.mark.parametrize(
    "bad",
    [
        "SW1 是什么型号？",
        "SW1 在哪一层，为什么？",
        "SW1 接在了图中哪个位置？",
        "门诊电脑使用 SW1 有什么好处？",
        "SW1 一定是接入层的原因是什么？",
        "SW1 和 PC99 直连时，SW1 属于哪一层？",
    ],
)
def test_bad_inferences_do_not_reach_students(bad):
    with pytest.raises(QuestionError):
        ask(prepare(*CAMPUS), bad)


def test_typed_relations_checked_and_used_in_chat():
    project = dict(
        title="小型分支",
        brief="一台打印机",
        facts=[
            dict(
                location="图1",
                detail="办公室工作站和分支设备甲相连",
                links=[
                    dict(
                        a="办公室工作站", b="分支设备甲", kind_a="终端", kind_b="交换机"
                    )
                ],
            )
        ],
        unknown=[],
        steps=["核对连接", "验证通信"],
    )
    out = coach.validate_answer("image", json.dumps(project), {})
    s = practice.start_state(
        practice.New(online=True, mode="document", text="练习", consent=True), True
    )
    s.update(mode="image", text="")
    coach.transition(s, "image", out)
    diagnose(s)
    assert coach.next_question(s)["anchor"] == "分支设备甲"
    assert topology.READ in coach.instruction_for("image", s)
    ask(s, "根据相连的工作站，分支设备甲属于哪一层？")
    practice.apply_action(s, practice.Action(turn=1, kind="answer", text="接入层"))
    assert coach.prepare(s)[1]["structure"]["role"] == "接入层"
    assert topology.GRADE in coach.instruction_for("evaluate", s)


def test_distributed_diagram_and_typed_notes():
    from pathlib import Path

    base = Path(__file__).resolve().parents[1] / "demo"
    assert (base / "医院网络拓扑.png").read_bytes().startswith(b"\x89PNG")
    assert tuple((base / "医院网络连接.txt").read_text("utf8").splitlines()) == CAMPUS
    s = prepare(*CAMPUS)
    s["online"] = False
    for term in ("门诊电脑", "SW5", "核心层", "叫号终端"):
        meta = coach.next_question(s)
        q = scaffold.local(s, meta)
        assert term in q["question"]
        assert topology.validate(meta["structure"], q["question"], meta)
        coach.transition(s, "ask", q)
        answer(s, "结合实际连接分析。", "待验证")
    assert "接入交换机" in s["turns"][-1]["reference"]["example"]


def test_changed_connection_feedback_teaches_impact():
    s = prepare(*CAMPUS, difficulty="提高")
    s.update(online=False)
    meta = coach.next_question(s)
    coach.transition(s, "ask", scaffold.local(s, meta))
    answer(s, "门诊电脑会失去这条连接。", "待验证")
    reply = s["turns"][0]["reference"]["example"]
    assert all(x in reply for x in ("门诊电脑", "SW1", "备用路径"))
    assert "接入层" not in reply
