"""Independent ASGI fixture service. Pure string rules, no weights, model or network access."""

import asyncio
import json
import os
import re

from fastapi import FastAPI
from fastapi.responses import StreamingResponse

mock = FastAPI(title="网络问辩 · 独立教学模拟服务")


def reply(m, x):
    if m == "case":
        return dict(
            business=x["need"], constraints=x["constraints"], acceptance=x["acceptance"]
        )
    if m == "parse":
        return {"fields": x["initial"]}
    if m == "answer":
        a = x["turn"]["answer"]
        calc = x.get("calculations", [])
        error = bool(re.search(r"/27.{0,8}(?:可用|能用|可分配).{0,2}32|32个可用", a))
        nums = bool(
            re.search(r"\d|VLAN|DHCP|DNS|网关|掩码|转发|租约|接入|终端|冗余", a, re.I)
        )
        basis = bool(
            re.search(
                r"因为|依据|因此|所以|扣除|保留|广播|隔离|回程|验证|根据|测试|对照|余量|分配",
                a,
            )
        )
        valid = bool(a and a not in ["不知道", "不会", "不清楚"] and (basis or nums))
        act = (
            "修正回答"
            if error
            else "进行计算"
            if calc and x["turn"]["topic"] == "子网划分" and not re.search(r"\d", a)
            else "补充说明"
            if not valid
            else "追问原理"
            if not basis
            else "验证证据"
            if not re.search("测试|验证|访问|观察|记录|截图", a)
            else "下一题"
        )
        return dict(
            relevant=valid,
            correct="存在错误" if error else "待核验",
            parameters=nums,
            basis=basis,
            explained=basis and nums,
            contradiction=error,
            verify="请教师核对实际操作及技术判断",
            missing=[] if basis else [x["turn"]["topic"]],
            comment="演示规则记录了参数与依据线索，正确性须人工确认。"
            if valid
            else "未检出相关设计依据。",
            action=act,
        )
    if m == "plan":
        bs = x["blocks"]
        stage = x["stage"]
        turns = x["turns"]
        text = "\n".join(b["text"] for b in bs)
        net = re.search(r"(?:\d{1,3}\.){3}\d{1,3}/\d{1,2}", text)
        count = re.search(r"(?:共需|需要|合计|共)\s*(\d{1,6})\s*个?地址", text)
        change = x.get("change", "")
        tools = []
        rx = [
            "项目|方案|负责|目标",
            "需求|同时|服务|目标",
            "/\\d+|VLAN|DHCP|无线|汇聚",
            "测试|验证|预算|冗余|路由",
            "/\\d+|无线|DHCP|预算|上联",
            "测试|验证|计划",
        ][x["stageNo"]]
        hits = [b for b in bs if re.search(rx, b["text"], re.I)] or bs
        b = next(
            (b for b in hits if b["id"] not in {t["ref"] for t in turns}),
            hits[len(turns) % len(hits)],
        )
        if x["follow"]:
            b = next(v for v in bs if v["id"] == turns[-1]["ref"])
        if x["stageNo"] == 4 and not change:
            if net:
                delta = (
                    6 if "/27" in net[0] else max(2, int(count[1]) // 4 if count else 4)
                )
                change = (
                    f"使用 {net[0]} 的区域新增 {delta} 台同时在线的终端，其余条件不变。"
                )
                b = next(b for b in bs if net[0] in b["text"])
            elif "无线" in text or "Wi-Fi" in text:
                change = "同一无线教学区的并发终端数增加一半。"
            elif "DHCP" in text.upper():
                change = "将地址分配服务器迁移到独立的服务网段。"
            elif "预算" in text:
                change = "可用预算下调 15%。"
            else:
                change = "该区域需要在一条上联维护时继续提供主要服务。"
        if net and x["stageNo"] in [2, 3, 4]:
            extra = re.search(r"新增 (\d+)", change)
            tools = [
                dict(
                    tool="子网",
                    network=net[0],
                    required=(int(count[1]) if count else 0)
                    + (int(extra[1]) if extra else 0),
                )
            ]
        topic = next(
            (
                k
                for k, r in [
                    ("子网划分", r"/\d+|地址"),
                    ("DHCP 中继", "DHCP"),
                    ("无线接入", "无线|AP"),
                    ("VLAN 划分", "VLAN"),
                    ("模拟验证", "测试|验证"),
                    ("分层互联", "拓扑|汇聚|交换机"),
                ]
                if re.search(r, b["text"], re.I)
            ),
            stage,
        )
        return dict(ref=b["id"], topic=topic, change=change, tools=tools)
    if m == "question":
        n = x["stageNo"]
        action = x["action"]
        prev = x["turns"][-1]["answer"] if x["turns"] else ""
        if x["follow"]:
            q = {
                "补充说明": "你能用一项本人方案中的具体参数支持这个判断吗",
                "进行计算": "请按实际占用接口逐项核算需要多少地址",
                "修正回答": "重新区分地址总数与可分配给接口的数量后，你会怎样修正判断",
                "追问原理": "这一判断依赖的网络原理是什么",
                "验证证据": "你会用哪一次对照测试检验这个判断",
            }.get(action, "你准备如何验证这个结论")
            phrase = prev[:36].rstrip("。？！,.，")
            if n == 4 and action == "进行计算":
                q = "请把新增加的设备计入后，原有的地址余量会怎样变化"
            elif x["turns"][-1]["depth"] or any(q in v["question"] for v in x["turns"]):
                q = {
                    "进行计算": "在你的计算中，哪些地址不能再分给新增终端",
                    "修正回答": "怎样用边界终端的分配结果核对你修正后的说法",
                    "追问原理": "如果取消这一设计，通信过程的哪一步最先改变",
                    "补充说明": "结合当前材料，哪一项尚未说明的条件会影响你的判断",
                    "验证证据": "以什么现象作为这项复测的通过标准",
                }.get(action, "你准备如何用原稿中的数据复核这个判断")
            if any(q in v["question"] for v in x["turns"]):
                q = f"从{x['role']}的角度，如何核对第{len(x['turns'])}轮判断对{x['choice']['topic']}的影响"
            phrase = re.sub(r"[?？]", "，", phrase)
            return {"question": f"你刚才说“{phrase}”。{q}？"}
        choice = x["choice"]
        topic = choice["topic"]
        detail = {
            "子网划分": "哪些接口与保留地址决定了这里的地址余量",
            "无线接入": "怎样区分无线关联成功与课程服务可用",
            "VLAN 划分": "此处的广播边界怎样影响跨区访问",
            "DHCP 中继": "地址请求怎样到达分配服务",
            "分层互联": "一次业务请求的返回路径经过哪些节点",
        }
        q = [
            "请结合这处设计介绍你本人负责的工作",
            "这里的用户怎样判断服务达到了使用要求",
            detail.get(topic, "选择这项设计时你排除了哪种备选方案"),
            "你如何用一次对照实验验证这里的关键判断",
            "这一变化对原有方案的可行性有什么影响",
            "答辩之后你最想修订哪处设计并怎样复测",
        ][n]
        if sum(t["stage"] == x["stage"] for t in x["turns"]):
            q = {
                "项目预算负责人": "若优先保留主要教学业务，这一处投入如何排序",
                "网络运行维护负责人": "这项调整会影响哪些原有业务",
                "网络技术专家": "这项设计在什么边界条件下会失效",
                "业务使用部门代表": "普通使用者会观察到什么变化",
                "信息化部门负责人": "你如何向使用部门说明这项取舍",
            }[x["role"]]
        if x["difficulty"] == "进阶" and n == 2:
            q += "，请用一个反例检验"
        if any(q in v["question"] for v in x["turns"]):
            q = f"请联系材料 {choice['ref']} 的{topic}说明第 {len(x['turns'])} 轮结论还需要什么验证"
        return {"question": q + "？"}
    if m == "score":
        parts = []
        turns = x["turns"]
        for k, r in enumerate(x["rubric"]):
            regex = [
                "方案|设计|需求|负责",
                "测试|截图|记录|验证",
                "地址|路由|网关|VLAN|DHCP|无线|拓扑",
                "分工|协作|同伴|交接|互评|复核",
                "因为|所以|依据|需要|验证|计划|调整",
            ][min(k, 4)]
            t = next((v for v in turns if re.search(regex, v["answer"], re.I)), None)
            if not t and k in (0, 4) and turns and len(turns) >= 5:
                t = turns[min(k, len(turns) - 1)]
            points = (
                round(
                    r["max"]
                    * (
                        0.8
                        if re.search(r"因为|扣除|对照|依据|所以|验证", t["answer"])
                        else 0.5
                    ),
                    1,
                )
                if t and t["answer"]
                else None
            )
            parts.append(
                dict(
                    name=r["name"],
                    points=points,
                    turn=t["n"] if t else None,
                    quote=t["answer"][:42] if t else "",
                    ref=t["ref"] if t else None,
                    reason="模拟规则按回答中的相关线索演示取证"
                    if t
                    else "未找到可核验证据",
                    deduction="尚需人工核实与量规的符合程度" if t else "",
                    review="仅作流程演示，不作能力判断",
                )
            )
        return dict(parts=parts)
    if m == "feedback":
        topics = list(dict.fromkeys(t["topic"] for t in x["turns"]))
        links = [
            v
            for v in x["labs"]
            if any(t.split()[0] in v or ("无线" in t and "Wi-Fi" in v) for t in topics)
        ]
        return dict(
            mastered="模拟服务未判定掌握程度。已讨论" + "、".join(topics),
            improve="将关键参数与原理逐项对应。",
            issues="对照原始规划表检查未说明项。",
            change=next(
                (t["change"] for t in x["turns"] if t["change"]), "本次未设置变更"
            ),
            verify="记录正常、单一条件变化及恢复后的实际结果，分别核对获址与页面访问。",
            ability="请以教师复核和发布的评价为准。",
            next_step="复现答辩中引用的一个测试并写明与预期的差异。",
            resources=links[:4],
        )
    raise ValueError(m)


@mock.post("/v1/chat/completions")
async def serve(body: dict):
    await asyncio.sleep(float(os.getenv("NDA_MOCK_LATENCY", "0")))
    content = body["messages"][-1]["content"]
    # For multimodal requests, use the text metadata only. No local image recognition.
    obj = json.loads(content[0]["text"] if isinstance(content, list) else content)
    raw = json.dumps(reply(obj["module"], obj["data"]), ensure_ascii=False)
    if body.get("stream"):

        async def frames():
            for j in range(0, len(raw), 20):
                yield (
                    "data: "
                    + json.dumps({"choices": [{"delta": {"content": raw[j : j + 20]}}]})
                    + "\n\n"
                )
            yield "data: [DONE]\n\n"

        return StreamingResponse(frames(), media_type="text/event-stream")
    return {"model": "fixture-1", "choices": [{"message": {"content": raw}}]}
