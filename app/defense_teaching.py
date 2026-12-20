"""First-semester teaching grounded in a single project observation."""

import re

from . import syllabus

PLAIN = """你坐在刚学完第一学期网络课程的学生身边。一次只问一件很具体的事，用日常说法，如“电脑、网线、收到回复、打不开网页、再试一次”。只看到配置时，询问配置的用途。不要假设已生效。例如“SW19 配了 DHCP，能帮电脑省掉哪一步？”主语放在前面，尽量 26 字以内，最多一个课内术语。不要求学生背设备名或数字。避免“收敛、承载、上联、对端、接管、去程和回程、单点、基线”等表达。问目的不要说出答案，问观察不要要求解释原因。
给反馈时，能用自己的话说对意思就肯定他。不完整时先说他已理解的一个要点，再补一个小提示。不会时换个生活中的例子，不重复原句。答对即停。"""

TERMS = {
    "IP 地址": "IP 地址|静态地址|地址规划",
    "子网掩码": "掩码|网段",
    "默认网关": "网关",
    "VLAN": "VLAN|交换配置",
    "Trunk": "Trunk",
    "DHCP": "DHCP|自动取址",
    "DNS": "DNS|名称解析",
    "静态路由": "静态路由",
    "默认路由": "默认路由",
    "OSPF": "OSPF",
    "RIP": "RIP",
    "NAT": "NAT|地址转换",
    "ACL": "ACL|访问控制",
    "HSRP": "HSRP|虚拟网关",
    "链路聚合": "链路聚合|EtherChannel",
    "生成树": "生成树|STP",
    "无线网络": "无线|Wi-Fi",
    "交换机": "交换机|SW[0-9]",
    "路由器": r"路由器|\bR[0-9]",
    "网络分层": "接入层|汇聚层|核心层|分层|层级",
    "备用线路": "备用|冗余|双上联",
    "网站访问": "网站访问|网页|网站|HTTP",
    "连通性测试": "连通|访问验证|ping",
    "服务器": "服务器|SRV[0-9]",
    "VPN": "VPN",
}
HARD = re.compile(
    "收敛|基线|接管|业务承载|直连网段|去程|回程|三层接口|断开上联|验收|单点故障|对端"
)


def extra_prompt(s, meta):
    if meta.get("tier", 0) > 0:
        return ""
    note = PLAIN
    focus = " ".join(
        str(meta.get(k, "")) for k in ("focus", "anchor", "phase", "topic", "question")
    )
    for term in s.get("need_topics", []):
        if (
            term in TERMS
            and re.search(TERMS[term], focus, re.IGNORECASE)
            and not syllabus.contains_unselected_topic(s.get("scope"), term)
        ):
            note += f"\n学生对本题涉及的{term}还不熟悉。用通俗说法代替新术语，不谈学习记录，不改变范围。"
            break
    if meta.get("support"):
        note += "\n学生需要帮助，改为能想到的一次操作或使用体验。"
    if meta.get("lesson_step") and meta.get("goal"):
        note += "\nscene 已在屏幕展示。以本题 goal 为准，保留设备代号。" + meta.get(
            "goal", ""
        )
    return note


def snapshots(view, allowed):
    """One restored single-line trial per finding, no document text or host names."""
    found = {}
    trials = (view.get("design") or {}).get("trials", [])
    for f in view["findings"]:
        if f["ref"] not in allowed or not (d := f.get("design")):
            continue
        for i in d.get("trialIndexes", []):
            if not isinstance(i, int) or not 0 <= i < len(trials):
                continue
            t = trials[i]
            if (
                not d.get("device")
                or t.get("device") != d["device"]
                or not t.get("peer")
                or t["state"] != "tested"
                or t["removed"] != 1
            ):
                continue
            options = [
                m
                for m in t["metrics"]
                if m["kind"] in ("external", "internal")
                and m.get("target")
                and str(m["target"]).startswith("SRV")
                and 0 <= m["down"] < m["total"] == m["restored"]
                and m.get("lost")
            ]
            if not options:
                continue
            m = max(options, key=lambda x: x["total"] - x["down"])
            found[f["ref"]] = {
                "device": t["device"],
                "peer": t["peer"],
                "host": m["lost"][0],
                "target": m["target"],
                "service": "外网" if m["kind"] == "external" else "内网",
                "wait": t["wait"],
            }
            break
    return found


def featured(s, refs):
    if len(refs) != 1 or "5-5" not in (s.get("scope") or syllabus.CORE):
        return None
    x = s.get("audit_context", {}).get("wire_observations", {}).get(refs[0])
    if not x:
        return None
    a, b = x["device"], x["peer"]
    packet = s.get("packet") or {}
    if {a, b, x["host"], x["target"]} - {d["id"] for d in packet.get("devices", [])}:
        return None
    if not any({c["a"], c["b"]} == {a, b} for c in packet.get("cables", [])):
        return None
    return x


def observable(x):
    return f"仿真中，{x['host']} 能收到{x['service']}服务器 {x['target']} 的回复。只断开 {x['device']} 和 {x['peer']} 之间的一条线，仿真运行 {x['wait']:g} 秒后，{x['host']} 没收到回复。接回后又收到了。"


def lesson_plan(s, meta):
    if meta.get("tier") != 0 or not meta.get("practice_case"):
        return meta
    row = s.get("defense_items", {}).get(str(meta["ref"]), {})
    if (
        row.get("focus") == "网站访问"
        and (
            s.get("rewrite")
            or not any(
                t.get("lesson_step") == "website" and t.get("ref") == meta["ref"]
                for t in s["turns"]
            )
        )
        and row["origin"] == "课件核验"
        and row["devices"]
        and row["devices"][0].startswith(("R", "FW", "SW"))
        and re.search("静态发布.{0,12}(?:Web|网页|网站)", row["detail"], re.IGNORECASE)
        and "报告" in row["detail"]
    ):
        a = row["devices"][0]
        return {
            **meta,
            "scene": "报告里写着要让外面的电脑也能打开项目网站。",
            "goal": f"只问怎样从外网测试通过 {a} 访问网站。不要说已发布成功，也不问命令或配置。",
            "map_ids": [a],
            "lesson_step": "website",
        }
    x = row.get("wire")
    if not x:
        return meta
    prev = [
        t for t in s["turns"] if t.get("ref") == meta["ref"] and t.get("lesson_step")
    ]
    if len(prev) >= 2:
        return meta
    step = s.get("rewrite", {}).get("lesson_step") or (
        "benefit" if not prev else "result"
    )
    a, b = x["device"], x["peer"]
    if step == "benefit":
        scene = f"仿真中，{x['host']} 能收到{x['service']}服务器 {x['target']} 的回复。假设给 {a} 多留一条路。"
        goal = f"只问给 {a} 留一条备用线路有什么用。包含 {a} 和“备用”，不要问怎么测，不暗示已配置成功。"
    else:
        scene = observable(x)
        goal = f"根据仿真现象，问断开 {a} 和 {b} 间的这条线有什么影响。包含“仿真”和 {a}，不要问原因和数量。"
    return {
        **meta,
        "lesson_step": step,
        "scene": scene,
        "goal": goal,
        "map_ids": [a, b, x["host"], x["target"]],
    }


def trial_question(meta, avoid=""):
    if meta["lesson_step"] == "website":
        a = meta["map_ids"][0]
        q = f"从外网通过 {a} 打开网站，你会怎么试？"
        return {
            "question": q if q != avoid else f"怎样用外网电脑测试 {a} 这边的网站？",
            "ref": meta["ref"],
            "hint": "想想平时用电脑上的什么软件打开网站。",
            "accept": "说出在外网电脑上用浏览器访问对外公布的网址或地址即可。",
            "change": "",
        }
    a, b, host, target = meta["map_ids"]
    if meta["lesson_step"] == "benefit":
        options = [f"给 {a} 留一条备用线路有什么用？", f"为什么给 {a} 留一条备用线？"]
        hint = f"想想 {a} 和 {b} 间的线突然坏了会怎么样。"
        accept = "说出减少断网的影响或坏了一条线还有别的路即可。"
    else:
        options = [
            f"仿真中，{a} 这条线断了，{host} 有什么变化？",
            f"仿真断开 {a} 的线，对 {host} 有什么影响？",
        ]
        hint = f"只比较断线前和断线后，{host} 收到的回复有什么变化。"
        accept = f"说明断线后 {host} 收不到 {target} 的回复即可。不能据此断言所有电脑都断网。"
    return {
        "question": next((q for q in options if q != avoid), options[0]),
        "ref": meta["ref"],
        "hint": hint,
        "accept": accept,
        "change": "",
    }


def clear_question(s, meta, out):
    if not meta.get("lesson_step"):
        return out
    q = out["question"]
    a = meta["map_ids"][0]
    matching = (
        "备用" in q
        and re.search(
            "作用|好处|干什么|做什么|为什么|用来|帮|用处|什么用|目的|为了|有何用", q
        )
        and not re.search("切换|不断|断网|防止|有了|已经|故障|中断", q)
        if meta["lesson_step"] == "benefit"
        else "仿真" in q
        and re.search("影响|说明|看出|结果|意味|看出来|发现|结论|变化", q)
        and "断" in q
        and not re.search("收不到|不通|无法|没收到|失去|为什么|原因", q)
    )
    if meta["lesson_step"] == "website":
        matching = (
            "外网" in q
            and re.search("网页|网站", q)
            and re.search("测试|怎么试|验证|检查|怎样", q)
            and not re.search("浏览器|NAT|命令|配置|原因|映射", q, re.IGNORECASE)
        )
    drafted = trial_question(meta, s.get("rewrite", {}).get("question", ""))
    if (
        matching
        and a in q
        and len(q) <= 31
        and not HARD.search(q)
        and not re.search("哪|核对|检查|验证|核实|多少", q)
    ):
        drafted["question"] = q
    else:
        drafted["source"] = "experience"
    return drafted


def improve_feedback(s, t, out):
    if t.get("tier", 0) > 0:
        return
    from . import scaffold

    stuck = t.get("skip") or scaffold.stuck(t)
    step = t.get("lesson_step")
    if step == "website":
        example = "在外网选一台电脑，用浏览器打开对外公布的地址，看看能否显示项目网页。"
        t["reference"].update(
            example=example, verify="确认电脑在外网，再核对打开的是你们自己的页面。"
        )
        if stuck:
            out.update(comment="可以这样试。" + example, gap="")
        return
    if step:
        a, b, host, target = t["map_ids"]
        benefit = step == "benefit"
        example = (
            "一条线坏了，电脑还有机会通过另一条路联系服务器。需要实际测试这条路能不能用。"
            if benefit
            else f"在这次仿真中，断线后 {host} 收不到 {target} 的回复。接回后通信恢复了。"
        )
        t["reference"].update(
            example=example,
            verify=f"只在工程副本断开 {a} 和 {b} 间的这条线，再用 {host} 测试 {target}。",
        )
        if stuck:
            out.update(comment="先学这一点。" + example.split("。")[0] + "。", gap="")
            return
        if not s.get("online"):
            return
        simple = re.sub(r"[，。！、,.!？?\s]", "", t["answer"])
        if benefit and re.fullmatch(
            r"(?:为了)?(?:(?:防止|避免|防|减少|以防|怕)(?:断网|掉线|网络中断|断线|网络断开|网络断了)|有备份|容错|冗余|有条备用的路|一条线坏了还有一条|坏了还有另一条|一条线坏了走另一条|主线坏了用备用线)",
            simple,
        ):
            out.update(status="已说明", action="推进", gap="", quote=t["answer"][:96])
        if not benefit and re.fullmatch(
            rf"(?:在这次仿真中|仿真中)?(?:断开后|断线后|拔掉线后)?(?:{host}|这台电脑|这台设备|它)?(?:就|暂时)?(?:没有收到|没收到|收不到|没了|没有)(?:来自)?(?:{target}的?)?(?:回复|回应|回包|响应|答复)(?:了)?",
            simple,
            re.IGNORECASE,
        ):
            out.update(status="已说明", action="推进", gap="", quote=t["answer"][:96])
        if out["status"] == "已说明":
            out["comment"] = (
                "你说到了备用线路的用途。" if benefit else "你抓住了断线前后的变化。"
            ) + example
        elif out["status"] == "需补充":
            out.update(comment="还差一点。" + t["hint"], gap="")
    elif stuck:
        out["comment"] = (
            "先试着想这一步。" + t["hint"]
            if t.get("hint")
            else "没关系，先看这道题的例子。"
        )
    elif (
        out.get("status") == "已说明"
        and len(out["comment"]) > 58
        and "。" in out["comment"]
    ):
        t["lead_feedback"] = out["comment"].split("。")[0] + "。"
