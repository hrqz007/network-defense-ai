"""Reproducible synthetic discussion. Counts serialized characters, not model tokens."""

import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from app import tutor


def serialize(x):
    return json.dumps(x, ensure_ascii=False, separators=(",", ":"))


def experiment():
    full = []
    state = {}
    samples = []
    target = "VLAN 217"
    query = "档案室打印机归属哪个 VLAN？"
    for n in range(1, 61):
        claim = {
            1: "本次项目包含图书馆和两个阅览室。",
            26: "档案室打印机归属 VLAN 217，还需交换机记录佐证。",
        }.get(n, f"第{n}轮，学生正在核对接入端口，缺少对照结果。")
        student = claim + "我根据接线表逐个检查。怎样记录验证步骤？" * 8
        reply = "从接线表定位端口，再对照交换机记录。请说明预期和实际有什么差别。" * 8
        state = tutor.update(state, student, reply, claim, "等待验证记录")
        full.append(dict(n=n, student=student, coach=reply))
        if n in (10, 30, 60):
            section = tutor.context(state, query)
            samples.append(
                dict(
                    rounds=n,
                    full_history_chars=len(serialize(full)),
                    bounded_context_chars=len(serialize(section)),
                    notes=len(state["notes"]),
                    recent=len(section["recent"]),
                )
            )
    assert section["recall"][0]["n"] == 26
    assert target not in serialize(section["recent"]) + section["summary"]
    assert target in serialize(section["recall"])
    assert "图书馆" in section["summary"]
    assert len(state["notes"]) == 48 and len(section["recent"]) == 3
    assert not tutor.context(state, "无线信道")["recall"]
    edited = "更正，档案室打印机属于 VLAN 318，请重新核实。"
    new = tutor.update(state, edited, "请提供记录。", edited, "核对端口", True)
    assert target not in serialize(new) and "VLAN 318" in serialize(
        tutor.context(new, query)
    )
    assert samples[-1]["bounded_context_chars"] < samples[-1]["full_history_chars"]
    return {
        "单位": "只统计对话上下文的紧凑 JSON 字符数，不含提示词、原题、当前消息或图片。不是 token、费用或模型效果。",
        "方法": "合成 60 轮学生问答和逐轮摘要。直接运行实际记忆代码，不请求模型。第 26 轮埋入旧参数，第 61 轮更正。",
        "samples": samples,
        "question": query,
        "target": target,
        "recent_only_hit": False,
        "summary_only_hit": False,
        "recalled_rounds": [v["n"] for v in section["recall"]],
        "correction": "旧参数已移除，保留 VLAN 318",
    }


if __name__ == "__main__":
    output = json.dumps(experiment(), ensure_ascii=False, indent=2)
    print(output)
    if "--write" in sys.argv:
        (root / "docs" / "智能体记忆验证.json").write_text(
            output + "\n", encoding="utf8"
        )
