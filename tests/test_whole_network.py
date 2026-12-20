"""Private, revision-bound evidence joins and replay across the two API surfaces."""

import asyncio
import json

import pytest
from fastapi import HTTPException
from test_flow import login, req
from test_packet import payload
from test_practice import local
from test_prep import client_for

from app import coach, defense_evidence, scaffold
from app import engineering_review as er


def revision(other="after"):
    net = payload()
    net["devices"][-1]["features"] = ["RIP"]
    net["devices"].append(dict(net["devices"][-1], id="R2", features=[]))
    net["cables"].append(
        {
            "a": "R1",
            "b": "R2",
            "media": "串口",
            "pa": "Serial0/1/0",
            "pb": "Serial0/1/0",
            "ma": "",
            "mb": "",
        }
    )
    net["signals"] = {
        "checks": [
            {
                "device": "R1",
                "nat": ["pat"],
                "inside": ["FastEthernet0/0"],
                "outside": ["Serial0/1/0"],
                "standby": [],
                "missingACL": False,
                "complete": True,
                "other": False,
            }
        ]
    }
    return {
        "packet": net,
        "claims": [
            {
                "kind": "service",
                "token": "RIP",
                "assertion": "设计",
                "source": "第 15 段",
            }
        ],
        "snapshots": [
            {
                "device": "R1",
                "kind": "route",
                "phase": "after",
                "routes": [{"code": "R", "net": f"N{i}/24"} for i in range(1, 15)]
                + [{"code": "S", "net": "default"}],
            },
            {
                "device": "R2",
                "kind": "route",
                "phase": other,
                "routes": [{"code": "C", "net": "N1/24"}],
            },
        ],
    }


def select(v, device):
    return next(
        f["ref"]
        for f in v["findings"]
        if f["devices"] == [device] and "show ip route" in f["evidence"]
    )


def test_retrieve_comparison_and_correct_numeric_confusion():
    v = er.build(er.Submission(**revision()))
    a, b = select(v, "R2"), select(v, "R1")
    assert any(
        "相邻设备" in r["title"] and "N1/24" in r["evidence"] for r in v["relations"]
    )
    assert any(
        "出口转换" in r["title"] and "缺少" in r["evidence"] for r in v["relations"]
    )
    request = er.RequestAI(
        mode="ask", ref=a, message="R1 的路由表有多少条 R 路由？", consent=True
    )

    async def invoke(_, user):
        data = json.loads(user)
        assert data["evidence"][0]["ref"] == a
        assert b in {v["ref"] for v in data["evidence"]}
        assert data["whole_network"]["routeCounts"][0]["counts"]["R"] == 14
        return json.dumps(
            {
                "ref": a,
                "refs": [a, b],
                "reply": "R1 有 33 条 R 路由。",
                "memory": "R1 有 33 条 R 路由。",
            }
        ), {}

    asyncio.run(er.explain(v, request, invoke))
    record = v["dialogs"][a]["recent"][0]
    assert (
        "14" in record["reply"]
        and b in record["refs"]
        and "33" not in str(v["dialogs"][a])
    )


def test_phase_and_device_boundaries():
    v = er.build(er.Submission(**revision("before")))
    assert not any("相邻设备" in r["title"] for r in v["relations"])
    a = select(v, "R2")
    request = er.RequestAI(mode="ask", ref=a, message="R999 的情况怎样？", consent=True)

    async def invoke(_, user):
        return json.dumps({"ref": a, "refs": [a], "reply": "R999 有 5 条 R 路由。"}), {}

    with pytest.raises(HTTPException) as exc:
        asyncio.run(er.explain(v, request, invoke))
    assert exc.value.status_code == 502 and not v["dialogs"]


def test_start_from_my_revision_only(client, tmp_path):
    online = client_for(client)
    other = client_for(client)
    login(online, "student1")
    login(other, "student5")
    for c, p in [(online, "prep/"), (local(tmp_path), "")]:
        audit = req(c, "POST", p + "audits", json=revision())
        assert "_material" not in audit and audit["canPractice"]
        data = {"mode": "image", "audit_id": audit["id"], "online": False}
        if c == online:
            req(other, "POST", p + "runs", 404, json=data)
        req(c, "POST", p + "runs", 422, json=data | {"packet": payload()})
        req(
            c,
            "POST",
            p + "runs",
            422,
            json=data | {"mode": "document", "text": "其他报告"},
        )
        run = req(c, "POST", p + "runs", json=data)
        context = run["audit_context"]
        assert (
            context["mode"] == "联合点评"
            and context["claims"] == 1
            and context["proofs"] == 2
        )
        assert context["relations"] and context["id"] == audit["id"]
        req(c, "DELETE", p + "audits/" + audit["id"])
        req(c, "POST", p + "runs", 404, json=data)
        assert req(c, "GET", p + "runs/" + run["id"])["audit_context"] == context


def test_report_only(tmp_path):
    c = local(tmp_path)
    audit = req(c, "POST", "audits", json={"claims": revision()["claims"]})
    run = req(
        c,
        "POST",
        "runs",
        json={"mode": "document", "audit_id": audit["id"], "online": False},
    )
    assert "第 15 段" in run["text"] and run["audit_context"]["mode"] == "报告点评"


def test_joint_practice_budget_recovers_rejected_questions_but_remains_bounded():
    s = {"limit": 5, "turns": [], "calls": [{"step": "ask"} for _ in range(9)]}
    bad = {"step": "ask", "validation": "难度不符"}
    s["calls"].extend([bad] * 7)
    assert coach.call_limit(s) == 16
    s["defense_items"] = [{"focus": "自动取址"}]
    assert len(s["calls"]) + 3 <= coach.call_limit(s) == 23
    s["calls"].extend([bad] * 7)
    assert len(s["calls"]) == coach.call_limit(s)
    s["calls"] = [{"step": "ask"}] * 16
    assert coach.call_limit(s) == 16


def test_teamwork_needs_student_evidence():
    check = {"turn": 1, "advice": "要检查聚合端口和成员状态。"}
    defense_evidence.check_teamwork([{"answer": "在两端查看聚合成员状态。"}], check)
    assert check["turn"] == 0 and "分工" in check["advice"]
    check = {"turn": 1, "advice": "说明了分工，请附同伴复核记录。"}
    defense_evidence.check_teamwork([{"answer": "我负责路由，组员帮我复核。"}], check)
    assert check["turn"] == 1


def test_single_check_is_not_two_tasks():
    assert not scaffold.too_hard(
        "在 SW19 提供自动取址时，怎样观察终端是否自动获得地址？", 0
    )
    assert not scaffold.too_hard("怎样判断 SW2 和 SW4 之间的链路是否聚合？", 0)
    assert not scaffold.too_hard("在 SW19 上如何核实终端是否取到了地址？", 0)
    assert scaffold.too_hard("怎样判断链路是否聚合，为什么要聚合？", 0)
    assert scaffold.too_hard("如何检查链路是否聚合以及路由是否正常？", 0)
    assert scaffold.too_hard("如何查看网关，是否支持转发？", 0)


def test_model_short_string_keeps_approved_check_only():
    s = {"defense_items": {"33": {"devices": ["SW2", "SW4"], "focus": "链路聚合"}}}
    meta = {"ref": 33, "practice_case": "工程关联"}
    obj = {
        "ref": 33,
        "question": "SW2 与 SW4 之间并排接了几条线，你会做哪个检查来确认它们是否已组成一条聚合链路？",
        "short": "SW2 上怎么查并行线是否已聚合？",
        "accept": "核对两端聚合状态。",
        "hint": "想想设备怎么记录。",
    }
    alt = defense_evidence.short_form(s, meta, obj)
    assert alt["ref"] == 33 and alt["question"] == obj["short"]
    assert not scaffold.too_hard(alt["question"], 0)
    for diff in (
        {"ref": 32},
        {"short": "SW2 上怎么查路由？"},
        {"short": "SW9 上怎么查聚合状态？"},
        {"hint": "去 SW8 核实。"},
        {"short": "SW2 链路聚合有什么作用？"},
    ):
        assert not defense_evidence.short_form(s, meta, obj | diff)
