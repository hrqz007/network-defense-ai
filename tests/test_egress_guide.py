"""Synthetic, offline exit checks shared by the project guide and practice."""

import json

import pytest
from test_defense_evidence import advance, submit
from test_network_review import make

from app import defense_evidence as defense
from app import engineering_review as review
from app import practice, questioning, scaffold
from app import project_guide as guide

MISTAKE = json.dumps(
    {
        "brief": "ping 通就证明 NAT 生效。",
        "answer": "直接放行所有来源。",
        "configs": [{"device": "R1", "commands": ["access-list 1 permit any"]}],
        "memory": "全网正常",
    }
)


def context(rule="ACL", policy="local", edge="R1"):
    return f"""Packet Tracer 9.0
本轮主要设备 PC1
出网策略 {policy}
{edge} 出网复核 EGRESS-{rule} PC1
{edge} 出口候选 wan 内侧 Gi0/0 外侧 Gi0/1 WAN1
PC1 终端
{edge} {"路由器" if edge == "R1" else "防火墙"}
直连端口未提取到"""


@pytest.mark.parametrize(
    ("code", "keyword", "diagnostic"),
    [
        ("MISSING", "本地出口", "show ip route"),
        ("ACL", "PC1", "show access-lists"),
        ("DIRECTION", "inside", "show ip nat statistics"),
        ("PATH", "下一跳", "show ip route"),
        ("RETURN", "回应", "show ip route"),
        ("REPLY", "仿真", "show ip nat translations"),
        ("CHECK", "本地出口", "show ip nat translations"),
    ],
)
def test_selected_exit_review_is_read_only_even_on_bad_model_or_fallback(
    code, keyword, diagnostic
):
    evidence = guide.clean(context(code), "")
    question = "复核出网"
    for r in (
        guide.guidance(MISTAKE, "", "", question, evidence),
        guide.local_answer(evidence, "", [], [], "模拟中断", question),
    ):
        assert keyword in r["brief"] + r["nextStep"]
        assert not r["configs"] and "全网正常" not in r["memory"]
        assert "放行所有" not in str(r) and "permit any" not in str(r)
        assert r["locations"][0]["devices"] == ["R1"]
        (checks,) = r["diagnostics"]
        assert checks["device"] == "R1" and diagnostic in checks["commands"]
        assert 1 <= len(checks["commands"]) <= 3 and all(
            c.startswith("show ") for c in checks["commands"]
        )


@pytest.mark.parametrize(
    ("source", "via", "expect_probe"),
    [
        ("PC1", "经过候选出口", True),
        ("PC2", "经过候选出口", False),
        ("PC1", "未见经过候选出口", False),
    ],
)
def test_plain_question_uses_only_matching_traffic(source, via, expect_probe):
    excerpt = context().replace(
        "R1 出网复核 EGRESS-ACL PC1",
        f"R1 独立仿真 {source} → SRV1 http {via} reply_only",
    )
    r = guide.guidance(MISTAKE, "", "", "外网能访问就有 NAT 吗", excerpt)
    assert ("仿真中有回复" in r["brief"]) is expect_probe


def test_row_prompt_targets_the_named_customer_when_only_the_exit_was_selected():
    data = (
        context()
        .replace("本轮主要设备 PC1", "本轮主要设备 R1")
        .replace(
            "R1 出网复核 EGRESS-ACL PC1",
            "R1 出网样本 PC1 N1/24 网关 SW1 去程 bypass 回程 待查",
        )
    )
    r = guide.guidance(
        MISTAKE, "", "", "请按 PC1 从 N1/24 出网的情况，核对 R1 的路径和回程。", data
    )
    assert "PC1" in r["brief"] and "下一跳" in r["nextStep"]


@pytest.mark.parametrize(
    ("policy", "keyword"),
    [("routed", "路由互通"), ("upstream", "上游"), ("auto", "还是只走路由")],
)
def test_line_alone_does_not_require_a_local_translation(policy, keyword):
    r = guide.guidance(MISTAKE, "", "", "检查外网", context("MISSING", policy))
    assert keyword in r["brief"] + r["nextStep"]
    if policy != "auto":
        assert r["diagnostics"][0]["commands"] == ["show ip route"]
    assert not guide.guidance(MISTAKE, "", "", "检查外网", context(edge="FW1"))[
        "diagnostics"
    ]
    assert not guide.guidance(MISTAKE, "", "", "配置 NAT")["configs"]
    assert not guide.guidance(MISTAKE, "", "", "检查外网", context(), mode="原理讲解")[
        "diagnostics"
    ]


def practice_state(policy="auto", difficulty="入门", scope=("6-5",)):
    packet = make()
    packet["devices"].append(
        {"id": "R1", "kind": "路由器", "features": [], "vlans": []}
    )
    packet["signals"]["egress"] = [
        {
            "device": "R1",
            "reason": "wan",
            "sources": [
                {
                    "net": "N1/24",
                    "vlan": 20,
                    "sample": "PC1",
                    "coverage": "unknown",
                    "route": "candidate",
                }
            ],
        }
    ]
    audit = review.build(review.Submission(packet=packet, exitPolicy=policy))
    return practice.start_state(
        practice.New(
            mode="image",
            audit_id=audit["id"],
            online=False,
            scope=list(scope),
            difficulty=difficulty,
            limit=5,
        ),
        False,
        audit,
    )


@pytest.mark.parametrize(
    ("policy", "expected", "keyword"),
    [
        ("auto", "MISSING", "出网要求"),
        ("routed", "ROUTED", "仅路由"),
        ("upstream", "UPSTREAM", "上游"),
    ],
)
def test_review_handoff_exercises_the_matching_business_check(
    policy, expected, keyword
):
    s = practice_state(policy)
    advance(s)
    t = s["turns"][-1]
    row = defense.item(s, t)
    assert (
        row["exit_check"] == expected and row["device_roles"]["exit_candidate"] == "R1"
    )
    assert row["refs"] and "R1" in t["question"]
    assert not scaffold.too_hard(t["question"], 0)
    for bad in (
        "ping 通证明 NAT 配好了",
        "让 PC1 执行 show ip nat translations",
        "外网必须做 NAT",
    ):
        with pytest.raises(questioning.QuestionError):
            defense.validate(s, t, {"question": t["question"], "accept": bad})
    submit(s, "暂时不会")
    advance(s)
    assert keyword in s["turns"][0]["reference"]["example"]


def test_egress_practice_respects_teacher_scope_and_difficulty():
    s = practice_state(scope=("5-3",))
    advance(s)
    assert not any(v.get("exit_check") for v in s["defense_items"].values())
    for level in ("基础应用", "提高"):
        s = practice_state(difficulty=level)
        advance(s)
        t = s["turns"][-1]
        assert "R1" in t["question"]
        if t["tier"] == 2:
            assert scaffold.SCENARIO.search(t["question"])
