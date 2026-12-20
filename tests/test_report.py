"""Fictional project reports only. No student data or external API is needed."""

import asyncio
import base64
import json
from io import BytesIO
from docx import Document
from fastapi import UploadFile
from PIL import Image
import pytest
from app import coach, diagram, feedback, practice, report, scaffold, tutor
from test_diagram import sample

HEADER = "【表 2 · 第 1 行】区域 | 网关 | 掩码 | VLAN号 | 业务网段"
ROW = "访客 | 192.168.10.1 | 255.255.255.0 | 20 | 192.168.20.0"
TABLE = f"{HEADER}\n【表 2 · 第 2 行】{ROW}\n【表 2 · 第 3 行】办公区 | 192.168.20.1 | 255.255.255.0 | 30 | 192.168.20.0"
HEADER_PEER = "【表 3 · 第 1 行】交换机名称 | 接口 | 对端设备接口 | IP地址 | 子网掩码"


def state(text, images=None, **options):
    return practice.start_state(
        practice.New(
            mode="document",
            online=True,
            consent=True,
            text=text,
            images=images or [],
            **options,
        ),
        True,
    )


def mock(*facts):
    return dict(
        title="教学练习",
        brief="根据报告分析",
        facts=list(facts),
        unknown=[],
        steps=["理解方案", "独立测试"],
    )


def test_hint_tracks_last_wording():
    row = dict(target="接入位置", aspect="双上联")
    for q, topic in (
        ("SW1 同时上联 SW2 和 SW3 有什么好处？", "好处"),
        ("这种接法要注意什么？", "注意"),
        ("有什么好处或需要注意的一点？", "任选"),
        ("如何核对备用路径？", "检查"),
    ):
        meta = dict(structure=row, tier=0, follow=False)
        data = dict(question=q, hint="说一个需要注意的地方")
        feedback.orient(meta, data)
        assert topic in meta["topic"]
        if topic == "好处":
            assert "风险" not in data["hint"] and "注意" not in data["hint"]


@pytest.mark.parametrize(
    "text,reason",
    [
        (
            "叫号服务器和终端接在一台交换机上，叫号流量不用绕到核心层，路径更短。",
            feedback.LOCAL,
        ),
        ("同一交换机下可以就近转发。", feedback.LOCAL),
        ("报文一定经过核心交换机。", feedback.PATH),
        ("采用双上联就能自动切换。", feedback.BACKUP),
        ("ping 成功证明了应用可用。", feedback.PING),
    ],
)
def test_unsupported_claims_are_bounded_in_each_surface(text, reason):
    data = dict(
        comment=text,
        reference=text,
        summary=text,
        checks=[dict(advice=text)],
        risks=[text],
        tests=[text],
        accept=text,
        todo=[text],
    )
    feedback.review(data)
    assert data["comment"] == data["reference"] == data["summary"] == reason
    assert (
        data["checks"][0]["advice"]
        == data["risks"][0]
        == data["accept"]
        == data["todo"][0]
        == reason
    )
    assert feedback.qualify(reason) == reason


@pytest.mark.parametrize(
    "value",
    [
        "能否就近转发要看实际配置。",
        "若终端处于同一 VLAN 且同一子网，可以本地转发。",
        "仅凭双上联不能确认自动切换。",
        "需要在模拟模式观察流量经过哪些设备。",
    ],
)
def test_conditional_guidance_is_not_deleted(value):
    assert feedback.qualify(value) == value


def test_table_roles_and_contradictions():
    s = state(TABLE)
    coach.transition(s, "document", mock())
    audit = s["report_review"]
    assert audit["address_rows"] == 2
    assert audit["checks"][0]["locations"] == ["表 2 · 第 2 行"]
    assert "重叠" in audit["checks"][1]["message"]
    assert not s["network"]["links"]
    assert "网关" in s["project"]["facts"][0]["header"]
    rows = report.anchors(s, [dict(ref=1, anchor=ROW), dict(ref=1, anchor="捏造" * 40)])
    assert rows == [dict(ref=1, anchor="访客")]
    coach.amend(s, 1, "访客网关更正为 192.168.20.1")
    assert not s["report_review"]["checks"]


def test_report_does_not_discard_tests_after_long_appendix():
    content = (
        "【第 3 段】门诊工作站通过 DHCP 自动获取地址。\n"
        + "【第 4 段】交换机连接接入设备。\n" * 1900
        + "【第 1710 段】测试结果显示 DHCP 终端成功获取地址。"
    )
    s = state(content)
    _, p = coach.prepare(s)
    assert (
        len(s["text"]) > 32000
        and len(p["material"]) <= 9500
        and "第 1710 段" in p["material"]
    )
    assert p["report_review"]["coverage"][0]["record"] == "第 1710 段"
    assert not report.index(content.replace("测试结果显示", "预期测试结果显示"))[1][
        "coverage"
    ][0]["record"]


def test_detect_peer_table_without_inventing_shortcuts():
    rows = [HEADER_PEER]
    for i in range(1, 4):
        for j in range(1, 10):
            rows.append(
                f"【表 3 · 第 {len(rows) + 1} 行】核心层{i} | Gi0/{j} | 汇聚层{j} f0/{i} | 192.168.{j}.{i} | 255.255.255.0"
            )
    s = state("\n".join(rows))
    coach.transition(s, "document", mock())
    assert len(s["network"]["links"]) == 27 and len(s["network"]["devices"]) == 12
    assert s["report_review"]["declared_pairs"] == 27
    assert all(
        e["a"].startswith("核心") != e["b"].startswith("核心")
        for e in s["network"]["links"]
    )
    choice = scaffold.candidates(s)[0]
    assert choice["structure"]["aspect"] == "双上联"
    assert len(choice["structure"]["refs"]) >= 2
    assert s["project"]["facts"][choice["ref"] - 1]["rows"][0] == "表 3 · 第 2 行"


def test_mixed_file_rejects_forged_quotes_images_and_guessed_names():
    image = sample()
    small = BytesIO()
    Image.new("RGB", (64, 42), "white").save(small, "PNG")
    blank = "data:image/png;base64," + base64.b64encode(small.getvalue()).decode()
    s = state(
        TABLE, [blank, image], figure_locations=["第 1 段 · 图 1", "第 14 段 · 图 1"]
    )

    async def send(system, user, pics):
        assert len(pics) == 3 and pics[:2] == [blank, image]
        result = mock(
            dict(location="图3", kind="图示", detail="SW901 — SW902"),
            dict(location="第 2 段", detail="未经报告支持的跨区连接。"),
        )
        return json.dumps(
            result | dict(labels={"1": "杜撰标记"}, uncertain=["标签仅为占位"])
        ), {}

    raw, _ = asyncio.run(diagram.complete(s, send, "", "{}", s["images"], coach.COMMON))
    coach.transition(s, "document", coach.validate_answer("document", raw, s))
    visible = tutor.window(s)
    assert visible["network"]["figure"] == 2 and len(s["network"]["links"]) == 16
    assert all(x not in str(visible) for x in ("SW901", "杜撰标记", "未经报告"))
    assert s["project"]["facts"][-1]["origin"] == "第 14 段 · 图 1"
    assert any(v["detail"] == ROW for v in s["project"]["facts"])


def test_report_source_privacy_and_late_image_priority():
    doc = Document()
    table = doc.add_table(rows=2, cols=3)
    for cells, texts in zip(
        table.rows, [["姓名", "学号", "分工"], ["示例甲", "1234567890", "配置路由"]]
    ):
        for c, v in zip(cells.cells, texts):
            c.text = v
    doc.add_paragraph("enable secret dummy")
    for i in range(14):
        doc.add_paragraph("实验记录")
        doc.add_picture(BytesIO(base64.b64decode(sample().split(",")[1])))
    doc.add_paragraph("全网总体拓扑图")
    doc.add_paragraph("终端使用 DHCP 获得地址。")
    data = BytesIO()
    doc.save(data)
    data.seek(0)
    info = practice.read_material(
        UploadFile(data, filename="teaching.docx"), "document"
    )
    assert len(info["previews"]) == 12 and info["count"] == 14
    assert (
        info["previews"][0]["tag"] == "拓扑候选"
        and "第 29 段" in info["previews"][0]["where"]
    )
    assert "DHCP" in info["text"] and all(
        v not in info["text"] for v in ("示例甲", "1234567890", "dummy", "配置路由")
    )


def test_different_diagrams_and_scopes_do_not_bridge():
    line = "【第 3 段】使用 DHCP 给访客分配地址。"
    s = state(line, [sample(), sample()], scope=["3-4"])
    coach.transition(
        s,
        "document",
        mock(
            dict(location="图1", kind="图示", detail="PC1 — SW1"),
            dict(location="图2", kind="图示", detail="SW1 — SW2"),
        ),
    )
    assert len(s["network"]["links"]) == 1
    rows = scaffold.candidates(s)
    assert rows and all(c["lesson"] == "3-4" for c in rows)


def test_do_not_promote_host_inventory_to_cabling():
    s = state(
        "【第 1 段】设备清单包括 PC1、SW1、SW2、路由器。\n【第 2 段】访问路径可能经过 SW1 → SW2。"
    )
    coach.transition(s, "document", mock())
    assert not s["network"]["links"]


def test_denial_needs_a_control_and_prompt_asks_for_intent():
    data = dict(
        comment="访问失败说明隔离规则生效。",
        reference="访问不通说明规则起了作用。",
        accept="访问失败就证明隔离成功。",
    )
    feedback.review(data)
    assert all(v == feedback.ISOLATION for v in data.values())
    meta = dict(tier=0, follow=False)
    answer = dict(
        question="访客电脑访问办公区，看通不通，这算哪种检查？", hint="去做一次测试。"
    )
    feedback.orient(meta, answer)
    assert "在检查什么" in meta["topic"] and "允许访问" in answer["hint"]
    assert "可能" in feedback.qualify(
        "访问不通可能是隔离生效，也可能是目标本身不可达。"
    )


def test_short_document_question_discards_hard_or_multi_step_main_candidate():
    s = state("【第 5 段】门诊工作站用 DHCP 自动获取地址。")
    coach.transition(s, "document", mock())
    coach.transition(s, "diagnose", dict(directions=[], topics=["模拟"] * 5))
    coach.transition(s, "verify", {})
    short = dict(
        ref=1,
        question="门诊工作站用 DHCP 自动取址有什么好处？",
        hint="想想省了哪一步。",
        accept="减少手工配置。",
    )
    for q in [
        "门诊工作站用 DHCP 时怎么选择地址池？",
        "门诊工作站取址和配置这两步各起什么作用？",
    ]:
        data = short | dict(question=q, short=short)
        item = coach.validate_answer("ask", json.dumps(data), s)
        assert item["shortened"] and item["question"] == short["question"]


def test_conditional_rebuttal_is_kept_and_overclaim_is_not_rewarded():
    s = state("工作站与服务器接在同一台交换机上。")
    coach.transition(s, "document", mock())
    coach.transition(s, "diagnose", dict(directions=[], topics=["模拟"] * 5))
    coach.transition(s, "verify", {})
    coach.transition(
        s,
        "ask",
        dict(ref=1, question="工作站和服务器这样接有什么好处？", hint="想想接入位置。"),
    )
    practice.apply_action(
        s, practice.Action(kind="answer", turn=1, text="流量一定不用绕到核心层。")
    )
    coach.transition(
        s,
        "evaluate",
        dict(
            status="已说明",
            comment="没错。",
            reference="流量一定不用绕到核心层。",
            action="推进",
            gap="",
            tools=[],
        ),
    )
    t = s["turns"][-1]
    assert t["review"]["status"] == "需修正" and "VLAN" in t["reference"]["example"]
    assert (
        t["answer"] == "流量一定不用绕到核心层。" and coach.next_question(s)["follow"]
    )
