"""Regression cases for concise feedback. No network, keys or user projects."""

import asyncio
import json

from app import assessment, coach, tutor


def turn(device, status, index=1, **overrides):
    return {
        "lesson": "2-3",
        "question": f"{device} 直连打印机，它承担哪一层的任务？",
        "answer": "直连的是终端。",
        "focus": "分层",
        "ref": 1,
        "index": index,
        "structure": {"device": device, "target": "接入位置"},
        "reference": {"verify": f"核对 {device} 的端口对端。"},
        "review": {
            "status": status,
            "gap": f"核对 {device} 的直连关系。",
            "action": "推进",
        },
    } | overrides


def recap(turns, online=True):
    report = {
        "summary": "先对照工程中的连接。",
        "todo": ["指出直连的终端。", "再练一个问题。"],
        "retry": "图中左上角的设备叫什么名字？",
        "checks": [
            {"turn": n, "advice": "结合对应设备的直连关系解释。"}
            for n in (1, 99, 2, 2, 2)
        ],
    }
    state = {"mode": "document", "online": online, "turns": turns}
    out = coach.validate_answer("report", json.dumps(report), state)
    coach.transition(state, "report", out)
    return state["report"]


def test_corrected_followup_does_not_hide_a_different_objective_or_device():
    turns = [
        turn("SW1", "需修正"),
        turn("SW2", "需补充"),
        turn("SW1", "已说明", follow=True),
        turn("SW2", "已说明", index=4),
        turn("SW3", "待验证"),
    ]
    assert [n for n, _ in assessment.pending_turns(turns)] == [2, 5]
    assert tutor.brief(turns)["unresolved"] == {"2-3": "核对 SW2 的直连关系。"}
    assert recap(turns)["priority_turn"] == 2
    turns.append(turn("SW2", "已说明", follow=True))
    assert not tutor.brief(turns)["unresolved"]
    assert recap(turns)["priority_turn"] == 5
    turns.append(turn("SW3", "已说明", follow=True))
    assert "priority_turn" not in recap(turns)


def test_one_specific_correction_before_skips_and_unverified_work():
    turns = [
        turn("SW1", "需补充", skip=True),
        turn("SW2", "需修正"),
        turn("SW3", "待验证"),
    ]
    out = recap(turns)
    assert out["priority_turn"] == 2 and out["retry"] == turns[1]["question"]
    assert out["todo"] == ["指出直连的终端。"]
    # Neither a skipped question nor an invalid index can act as evidence.
    # A switch interconnection also cannot count as human collaboration.
    assert [row["turn"] for row in out["checks"]] == [0, 0, 2, 0, 2]
    offline = recap([turns[2]], online=False)
    assert offline["todo"] == ["核对 SW3 的端口对端。"]
    assert not tutor.brief([turns[2]])["unresolved"]


def test_scope_blocks_unrelated_advice_and_retry():
    turns = [turn("SW1", "已说明")]
    state = {"online": True, "scope": ["2-3"], "turns": turns}
    report = {
        "summary": "试着说明 DHCP。",
        "todo": ["查看 DHCP 地址池。", "比较两端的端口类型。"],
        "checks": [{"turn": 1, "advice": "练习 OSPF。"}],
        "retry": "SW1 上如何启用 OSPF？",
    }
    coach.focus_recap(state, report)
    assert report["retry"] == turns[0]["question"]
    assert report["todo"] == ["比较两端的端口类型。"]
    assert report["checks"][0]["turn"] == 0
    assert "DHCP" not in report["summary"]


def test_offline_discussion_follows_specific_lookup_before_checklist():
    result = "PC1 到 SRV1 存在一条候选路径，不能据此判定业务已通。"
    q = {
        "lesson": "2-3",
        "text": "怎样核对设备的接线？",
        "whole_network": {"lookup": {"result": result}},
        "project_check": {"verify": "检查保存的配置。"},
    }
    message = tutor.Message(turn=1, text="PC1 到 SRV1 经过哪些设备？")
    memory = asyncio.run(tutor.respond({}, message, q, ["2-3"], None))
    assert memory["recent"][0]["coach"] == result
    assert memory["sources"]


def test_unknown_device_and_visual_guess_do_not_become_the_next_step():
    state = {
        "online": True,
        "packet": {"devices": [{"id": "SW1"}]},
        "turns": [turn("SW1", "需修正")],
    }
    report = {
        "summary": "SW99 可能连错了。",
        "todo": ["在 SW99 上检查端口。", "指出图中左上角设备的名称。"],
        "retry": "SW99 的端口怎样验证？",
        "checks": [{"turn": 1, "advice": "在 sw99 上对照端口。"}],
    }
    coach.focus_recap(state, report)
    assert report["todo"] == ["核对 SW1 的端口对端。"]
    assert "SW99" not in str(report).upper()
