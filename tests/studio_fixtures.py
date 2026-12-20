"""Fictitious protocol responses used by studio tests only. No external requests."""

import json
import asyncio
import io
from PIL import Image, ImageDraw
from app import coach


def topology():
    f = io.BytesIO()
    im = Image.new("RGB", (760, 340), "white")
    d = ImageDraw.Draw(im)
    nodes = [(380, 48, "R1"), (380, 158, "SW1"), (138, 282, "PC1"), (620, 282, "PC2")]
    for a, b in [(0, 1), (1, 2), (1, 3)]:
        d.line((nodes[a][:2], nodes[b][:2]), fill="#5486a2", width=4)
    for x, y, name in nodes:
        d.rounded_rectangle(
            (x - 63, y - 30, x + 63, y + 30),
            radius=9,
            fill="#114363" if x == 380 else "#087d73",
        )
        d.text((x, y), name, anchor="mm", font_size=23)
    im.save(f, "PNG")
    return f.getvalue()


def module(system):
    return next(k for k, v in coach.PROMPTS.items() if v in system)


async def fake(profile, system, user, images=(), probe=False):
    if probe:
        return "OK", {"model": "mock", "tokens": 3}
    await asyncio.sleep(0.04)
    op = module(system)
    p = json.loads(user)
    if op in coach.MODE:
        if op == "image":
            assert len(images) > 0
            title = "虚构实验室接入拓扑"
            where = "图 1 · 中间"
            details = "PC1 和 PC2 直接连接到 SW1，SW1 另有一条到 R1 的上联。"
        elif op == "document":
            title = (
                "门诊网络打印方案" if "门诊电脑" in p["material"] else "机房地址规划"
            )
            where = "文本第 1 行"
            details = p["material"][:80]
        else:
            title = p["topic"] or "虚构机房扩容"
            where = "业务区域"
            details = "虚构教学区有 27 个终端和 1 个网关，地址规划为 192.0.2.0/27。"
        if op == "generate" and "5-3 VLAN" in system and "1-1 概述" not in system:
            details = "教学区和访客区需要通过 VLAN 隔离。"
        d = dict(
            title=title,
            brief="说明终端的访问路径，并验证关键业务可用。",
            facts=[dict(location=where, detail=details)],
            unknown=["网关配置与实际连通性有待确认。"],
            steps=["列出终端和业务。", "画出请求与回程。", "核对模拟结果。"],
        )
        if op == "image":
            d["facts"][0]["links"] = [
                dict(
                    a="SW1",
                    kind_a="交换机",
                    b=k,
                    kind_b=("路由器" if k == "R1" else "终端"),
                )
                for k in ("PC1", "PC2", "R1")
            ]
    elif op == "diagnose":
        d = dict(
            verdict="共享接入适合小规模教学，但需核对单链路中断时的业务要求。",
            strengths=["接入路径短，便于定位。"],
            risks=["上联中断可能影响跨网段业务。"],
            tests=["先验证正常访问，再在模拟器中暂停上联做对照。"],
            topics=["访问路径", "上联影响", "地址容量", "扩容条件", "对照验证"],
        )
    elif op == "ask":
        n = p["completed_count"]
        focus = p["anchor"]
        detail = p["project"]["facts"][0]["detail"]
        what = "教学区" if "教学区" in detail else ("机房" if "机房" in detail else "")
        if "图书检索" in detail:
            what = "图书检索"
        if p.get("structure") and p["follow"]:
            q = "SW1 连接 PC1 时负责什么？"
        elif p.get("structure"):
            q = (
                "从这些连接看，SW1 属于哪一层？"
                if p.get("rewrite")
                else "SW1 直接连接 PC1 和 PC2，更像哪一层的设备？"
            )
        elif "门诊电脑" in detail:
            q = [
                "门诊电脑共用一台网络打印机，交换机在这里起什么作用？",
                "门诊电脑发出打印数据后，交换机对这份数据做什么？",
                "想验证门诊电脑真的能打印，你会做什么测试？",
            ][n]
        elif p.get("rewrite"):
            q = f"在{what or '这个项目'}中，{focus}能帮用户做什么？"
        elif not n and "SW1" in detail and "R1" in detail and "PC1" in detail:
            q = "从 PC1 访问 R1 时，SW1 负责什么？"
        elif not n and "VLAN" in detail:
            q = f"在{what or '这个项目'}中，划分 VLAN 有什么用？"
        elif "叫号" in detail:
            q = (
                "门诊叫号时，交换机起什么作用？"
                if not n
                else "门诊叫号时交换机要怎样处理收到的数据？"
            )
        elif p["follow"] and "网关" in detail:
            q = (
                "机房电脑把数据交给网关后，网关要做什么？"
                if "机房" in detail
                else "教学区电脑访问外网时网关起什么作用？"
            )
        else:
            intents = [
                "有什么作用",
                "能怎样帮助用户通信",
                "出了问题会影响什么",
                "怎样验证运行情况",
                "怎样支持用户访问",
                "需要什么条件才能工作",
                "还能怎样检查",
                "失效会影响谁",
                "能解决什么困难",
                "可以如何验证",
            ]
            q = f"{what or '项目'}中的{focus}{intents[n]}？"
        d = dict(
            ref=p["ref"],
            question=q,
            hint="想想数据要从哪里发到哪里。",
            accept="说明设备在这项通信中的具体作用。",
            change="",
        )
    elif op in ("evaluate", "resolve"):
        need = len(p["history"][-1]["answer"]) < 14
        d = dict(
            status="需补充" if need else "已说明",
            comment="核对终端和网关的角色，再用一条访问记录佐证。",
            gap="需要解释网关位置。" if need else "",
            action="追问" if need else "推进",
            tools=[{"tool": "子网", "network": "192.0.2.0/27", "required": 28}]
            if op == "evaluate" and "192.0.2.0/27" in p["history"][-1]["answer"]
            else [],
        )
        if "门诊电脑" in p["history"][-1]["question"]:
            explained = "转发" in p["history"][-1]["answer"]
            d.update(
                status="已说明" if explained else "需补充",
                comment="你说清了交换机会在门诊电脑和打印机之间转发数据。"
                if explained
                else "你说出了连接设备的作用，再想想数据是怎样送到打印机的。",
                gap="" if explained else "试着说出一个转发动作。",
                action="推进" if explained else "追问",
                reference="交换机把电脑和打印机连接起来，在二者之间转发数据。",
            )
    else:
        d = dict(
            summary="已尝试说明访问路径。请把验证记录与判断对应。",
            todo=["补一张验证截图。", "核对每个上联的用途。"],
            checks=[
                dict(
                    turn=0 if i == 3 else 1,
                    advice="标明分工与复核记录。"
                    if i == 3
                    else "说明实际参数和验证步骤。",
                )
                for i, _ in enumerate(p["rubric"])
            ],
            retry="上联断开时哪些业务仍可使用？",
            resources=["子网划分"],
        )
    return json.dumps(d, ensure_ascii=False), dict(model="模拟接口", tokens=15)
