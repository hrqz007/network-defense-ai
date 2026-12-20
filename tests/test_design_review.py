"""Bound a declared fault to its own direction, device and observation."""

import asyncio
import json
from collections import Counter
from copy import deepcopy

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app import engineering_review as er
from app import project_guide as guide


def topology():
    # Two distribution switches, two cores with independent uplinks, one router.
    edges = [
        ("SW9", "PC1"),
        ("SW10", "PC2"),
        ("SW11", "PC3"),
        ("SW12", "PC4"),
        ("SW8", "SW9"),
        ("SW8", "SW10"),
        ("SW7", "SW11"),
        ("SW7", "SW12"),
        ("SW8", "PC29"),
        ("SW8", "SW4"),
        ("SW7", "SW4"),
        ("SW8", "SW3"),
        ("SW7", "SW3"),
        ("SW4", "R2"),
        ("SW3", "SW4"),
        ("SW4", "SRV1"),
    ]
    links = []
    counts = Counter()
    for a, b in edges:
        counts[a] += 1
        counts[b] += 1
        links.append(
            {
                "a": a,
                "b": b,
                "pa": "FastEthernet0/" + str(counts[a]),
                "pb": "FastEthernet0/" + str(counts[b]),
                "ma": "VLAN 16" if b == "PC29" else "",
                "mb": "",
                "media": "铜缆",
            }
        )
    types = {"R2": "路由器", "SRV1": "服务器", "PC29": "打印机"}
    return {
        "version": "9.0",
        "devices": [
            {
                "id": d,
                "kind": types.get(d, "终端" if d.startswith("PC") else "三层交换机"),
                "vlans": [],
                "features": [],
            }
            for d in counts
        ],
        "cables": links,
        "skipped": 0,
        "other": 0,
    }


def trial(device="SW8", peer="", kind="internal", down=3):
    wires = [c for c in topology()["cables"] if device in (c["a"], c["b"])]
    t = {
        "state": "tested",
        "reason": "原报告姓名及私有名称 192.168.1.9",
        "device": device,
        "removed": 1 if peer else len(wires),
        "wait": 240,
        "metrics": [
            {
                "kind": kind,
                "total": 4,
                "down": down,
                "restored": 4,
                "lost": ["PC1"] if down < 4 else [],
                "path": ["PC1", "SW9", "SW8", "SW4", "SRV1"],
                "excluded": 1,
            }
        ],
    }
    if peer:
        t["peer"] = peer
        t["port"] = next(c["pa"] for c in wires if c["a"] == device and c["b"] == peer)
    return t


def submission(*trials, scopes=("link", "core"), service="all", **fields):
    return er.Submission(
        packet=topology(),
        design={
            "goals": [
                {"ref": "2.1.3", "scope": scope, "timing": "ms", "service": service}
                for scope in scopes
            ],
            "figures": [
                {
                    "ref": "图2-3",
                    "kind": "direct",
                    "devices": ["SW8", "PC29"],
                    "edges": [["PC29", "SW8"]],
                }
            ],
            "trials": list(trials),
        },
        **fields,
    )


def pick(view, device="SW8", rule="GRAPH-cut"):
    return next(
        f for f in view["findings"] if f["rule"] == rule and f["devices"][0] == device
    )


def test_keep_design_context_and_prioritize_verified_goal_conflict():
    x = submission(trial(), trial("SW8", "SW4"), trial("SW4", kind="external", down=0))
    original = x.model_dump()
    v = er.build(x)
    placement = pick(v, rule="GRAPH-placement")
    assert placement["level"] == "优化" and "图2-3" in placement["evidence"]
    assert "保留" in placement["advice"] and "打印" in placement["verify"]
    core = pick(v, "SW4")
    assert core["design"]["verdict"] == "目标冲突" and "R2" in core["advice"]
    assert v["reviewPlan"][0] == core["ref"]
    d = pick(v)["design"]
    assert d["role"] == "汇聚层" and d["verdict"] == "目标冲突"
    assert "单线" in d["headline"] and "不属于单核心" in d["basis"]
    assert d["trialIndexes"] == [0, 1] and "3/4" in d["impact"]
    assert er.public(v)["design"] == v["design"]
    body = json.loads(er.prompt(v, er.RequestAI())[1])
    assert core["ref"] in body["priority_refs"]
    assert body["design"]["decisions"][core["ref"]]["role"] == "核心层"
    assert "192.168" not in json.dumps(body)
    assert original == x.model_dump()


@pytest.mark.parametrize(
    "t,scopes,service",
    [
        (trial(), ["core"], "all"),
        (trial("SW8", "SW4"), ["core"], "all"),
        (trial("SW8", "SW4"), ["link"], "external"),
        (trial("SW8", "SW4", kind="pat"), ["link"], "all"),
        (trial("SW8", "SW4") | {"state": "partial"}, ["link"], "all"),
        (
            trial("SW8", "SW4") | {"state": "unsupported", "removed": 0, "metrics": []},
            ["link"],
            "all",
        ),
    ],
)
def test_no_false_target_failure_from_unrelated_power_loss_service_or_partial_trial(
    t, scopes, service
):
    d = pick(er.build(submission(t, scopes=scopes, service=service)))["design"]
    assert d["verdict"] == "需要核实" and "冲突" not in d["headline"]


def test_recovery_and_deadline_require_separate_evidence():
    t = trial("SW8", "SW4")
    t["metrics"][0]["restored"] = 1
    assert pick(er.build(submission(t)))["design"]["verdict"] == "需要核实"
    job = submission(trial("SW8", "SW4"))
    job.design.goals[0].limitMs = 300_000
    assert pick(er.build(job))["design"]["verdict"] == "需要核实"
    d = pick(er.build(submission(trial("SW8", "SW4", down=4))))["design"]
    assert d["verdict"] == "样本符合" and "不能测出" in d["basis"]


def test_visible_failure_when_physical_graph_does_not_have_cut():
    v = er.build(submission(trial("SW3")))
    f = pick(v, "SW3", "GRAPH-trial")
    assert f["design"]["verdict"] == "目标冲突"
    scoped = er.build(submission(trial("SW3"), focus=["5-5.5"]))
    body = json.loads(er.prompt(scoped, er.RequestAI())[1])
    assert "design" not in body
    assert all(er.index_of(scoped)[r].get("lesson") for r in scoped["reviewPlan"])


def test_backup_server_branch_and_partial_silent_link_are_not_a_proven_failover():
    power = trial("SW3", down=0)
    power["metrics"][0].update(
        target="SRV1", path=["PC1", "SW9", "SW8", "SW3", "SW1", "SRV1"]
    )
    power["removed"] += 1
    line = trial("SW3", "SW4", down=4)
    line.update(state="partial", reason="未观测到基线请求经过隔离点")
    data = submission(power, line).model_dump()
    net = data["packet"]
    net["devices"].append(net["devices"][0] | {"id": "SW1", "kind": "交换机"})
    net["cables"] = [c for c in net["cables"] if c["b"] != "SRV1"]
    for peer, a, b, mode in [
        ("SRV1", 2, 0, "VLAN 2"),
        ("SW4", 23, 9, ""),
        ("SW3", 24, 24, "Trunk"),
    ]:
        net["cables"].append(
            {
                "a": "SW1",
                "b": peer,
                "pa": f"FastEthernet0/{a}",
                "pb": f"FastEthernet0/{b}",
                "ma": mode,
                "mb": "",
                "media": "铜缆",
            }
        )
    v = er.build(er.Submission.model_validate(data))
    f = pick(v, "SW3", "GRAPH-trial")
    assert "SW1 Fa0/23 至 SW4 Fa0/9" in f["advice"]
    assert "VLAN 2" in f["advice"] and "网关" in f["advice"]
    assert "未见基线流量" in er.design_review.summary(f["design"])
    assert "基线" in f["impact"] and "无法判定" in f["impact"]


def test_unusable_model_reply_keeps_measured_facts_and_a_narrow_followup():
    async def invalid(system, user):
        return "not JSON", {}

    v = er.build(submission(trial("SW8", "SW4")))
    f = pick(v)
    ref = f["ref"]
    request = er.RequestAI(ref=ref, mode="ask", message="怎么复测？", consent=True)
    updated = asyncio.run(er.explain(v, request, invalid))
    response = updated["dialogs"][ref]["recent"][0]
    assert response["source"] == "设计核验"
    assert response["reply"] == f["design"]["acceptance"]


def test_untrusted_label_other_equipment_or_impossible_totals_rejected():
    base = submission(trial("SW8", "SW4")).model_dump()
    with pytest.raises(ValidationError):
        er.Submission.model_validate(
            base | {"design": {"goals": [{"ref": "个人信息", "scope": "core"}]}}
        )
    for alteration in (
        {"peer": "SW999"},
        {"port": "FastEthernet0/8"},
        {"removed": 2},
        {"metrics": [{"kind": "gateway", "total": 2, "down": 4, "restored": 2}]},
    ):
        copy = deepcopy(base)
        copy["design"]["trials"][0].update(alteration)
        with pytest.raises(HTTPException):
            er.build(er.Submission.model_validate(copy))


def test_consistent_review_discussion_guide_and_memory(monkeypatch):
    v = er.build(submission(trial(), trial("SW8", "SW4")))
    f = pick(v)
    ref = f["ref"]
    false = "SW8 是核心，整机停机违反核心承诺，已经修好。"
    called = []

    async def invoke(system, user):
        body = json.loads(user)
        called.append(body)
        if body.get("mode") == "review":
            return json.dumps(
                {"items": [{"ref": ref, "reason": false, "next": false}]}
            ), {}
        return json.dumps(
            {
                "ref": ref,
                "refs": [ref],
                "reply": false,
                "question": false,
                "memory": false,
            }
        ), {}

    v = asyncio.run(er.explain(v, er.RequestAI(consent=True), invoke))
    assert "单线" in v["ai"]["items"][0]["reason"]
    req = er.RequestAI(
        ref=ref,
        mode="ask",
        message="请结合我上传的设计报告和工程，判断 SW8 这一项是否违背小组的设计目标。报告具体怎么要求？这台设备整机故障的影响又该怎么判断？请给出一条改进方案和验收方法。材料没写清的请直说。",
        consent=True,
    )
    v = asyncio.run(er.explain(v, req, invoke))
    discussion = v["dialogs"][ref]
    assert "单线" in discussion["recent"][0]["reply"] and false not in str(discussion)

    async def complete(profile, system, user, images):
        called.append(json.loads(user))
        return json.dumps({"brief": false, "answer": false, "nextStep": false}), {
            "model": "mock"
        }

    monkeypatch.setattr(guide.providers, "complete", complete)
    context = "Packet Tracer 9.0\n本轮主要设备 SW8\nSW8 三层交换机 汇聚层\n直连端口\nSW8 FastEthernet0/4 — SW4 FastEthernet0/1 铜缆"
    for question in [
        "请结合设计报告判断 SW8 整机故障的结构风险，报告怎么要求的？是否符合目标，如何改善和验证？没有报告依据请说明。",
        "SW8 的整机停机符合设计目标吗？",
        "「" + f["title"] + "」有哪些风险，会影响谁？请结合当前工程说明。",
    ]:
        x = guide.Question(audit_id=v["id"], question=question, context=context)
        x._audit = v
        r = asyncio.run(guide.ask(x, {"key": ""}, lambda: None))
        assert r["designRef"] == ref and not r["configs"] and "单线" in r["brief"]
        assert "汇聚" in r["answer"] and false not in str(r)
    assert all(b["design"]["goals"] and b["design"]["trials"] for b in called)
    for q in ("SW8 做了什么配置？", "SW8 的地址是多少？"):
        x = guide.Question(audit_id=v["id"], question=q, context=context)
        x._audit = v
        r = asyncio.run(guide.ask(x, {"key": ""}, lambda: None))
        assert "designRef" not in r


def test_novice_link_language_keeps_the_selected_fault():
    from app import design_review

    v = er.build(submission(trial(), trial("SW8", "SW4")))
    f = pick(v)
    assert f["design"]["chosenTrial"] == 1
    assert f["design"]["chosenMetric"] == "internal"
    for question in [
        "报告里要求断一根线也要能用，我没学过备用线路，SW8 这里怎么回事？",
        "SW8 和 SW4 之间的线断了会怎么样，报告里的要求能达到吗？",
        "如果拔了这根网线，会有谁连不上？",
    ]:
        assert design_review.selected(v, question, ["SW8", "SW4"]) == f
    assert not design_review.selected(v, "SW8 和 SW3 的线断了呢？", ["SW8", "SW3"])
    assert not design_review.selected(v, "SW8 做了哪些配置？", ["SW8"])
