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
            details = "PC1 和 PC2 通过 SW1 接入，SW1 仅画出一条到 R1 的上联。"
        elif op == "document":
            title = "机房地址规划"
            where = "文本第 1 行"
            details = p["material"][:80]
        else:
            title = p["topic"] or "虚构机房扩容"
            where = "业务区域"
            details = "虚构教学区有 27 个终端和 1 个网关，地址规划为 192.0.2.0/27。"
        d = dict(
            title=title,
            brief="说明终端的访问路径，并验证关键业务可用。",
            facts=[dict(location=where, detail=details)],
            unknown=["网关配置与实际连通性有待确认。"],
            steps=["列出终端和业务。", "画出请求与回程。", "核对模拟结果。"],
        )
    elif op == "diagnose":
        d = dict(
            verdict="共享接入适合小规模教学，但需核对单链路中断时的业务要求。",
            strengths=["接入路径短，便于定位。"],
            risks=["上联中断可能影响跨网段业务。"],
            tests=["先验证正常访问，再在模拟器中暂停上联做对照。"],
            topics=["访问路径", "上联影响", "地址容量", "扩容条件", "对照验证"],
        )
    elif op == "ask":
        n = len(p["history"])
        q = (
            (
                "从 PC1 访问 R1 时，SW1 负责什么？"
                if p["mode"] == "拓扑图答辩"
                else "哪些终端需要同时访问这项业务？"
            )
            if not n
            else (
                "你提到了网关，怎样判断地址需求是否包含它？"
                if p["follow"] and n == 1
                else f"第 {n + 1} 轮，你将如何验证{p['topic']}？"
            )
        )
        d = dict(
            ref=1,
            question=q,
            hint="先沿图中一条路径依次说出经过的设备。",
            change="新增六个终端" if p["index"] == 3 else "",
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
