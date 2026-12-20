"""Adapt verified network evidence to a student's level and current learning task."""

import re
from typing import Literal

from . import design_review

Help = Literal["", "simple", "example", "walk", "start", "fix", "next", "stuck"]
Level = Literal["入门", "基础应用", "提高"]
TOPICS = frozenset(
    [
        "IP 地址",
        "子网掩码",
        "默认网关",
        "VLAN",
        "Trunk",
        "DHCP",
        "DNS",
        "静态路由",
        "默认路由",
        "OSPF",
        "RIP",
        "NAT",
        "ACL",
        "HSRP",
        "链路聚合",
        "生成树",
        "无线网络",
        "交换机",
        "路由器",
        "网络分层",
        "备用线路",
        "网站访问",
        "连通性测试",
        "服务器",
        "VPN",
    ]
)
ACTIONS = {
    "simple": "换一种说法。用生活化的语言解释上轮最难的一处，不重复术语。",
    "example": "只举一个上轮话题的小例子，优先用本次工程的设备。没有材料则标明是假设。",
    "start": "从零开始。先说上轮涉及的一个概念能解决什么困难，再给它取专业名称。",
    "walk": "从刚才的问题开始，给第一步。讲明在哪台设备、点什么、能看到什么。",
    "next": "继续上一步。不把“下一步”当完成证明。还没有观察结果就问一个简单问题，有结果再前进一步。",
    "stuck": "学生卡在上一步。换成更小的动作，如找哪个按钮、在哪看结果，不跳到后面。",
    "fix": "只教怎么改当前问题。先说在哪里改、哪一项改成什么。缺证据先给一个只读动作。",
}
STYLE = {
    "入门": "面前的同学没学过这些术语。先讲哪台电脑会遇到什么现象。每次只教一个概念，每句话只说一件事。先讲用途，再在括号内给术语。不堆放协议和接口编号。",
    "基础应用": "让学生把一个课堂概念和自己的一处配置联系起来，再讲它对一次实际通信有什么用。",
    "提高": "围绕一个具体设计选择，区分预期、证据和例外，给出对照办法。不要罗列无关协议。",
}


def action(request, question, memory):
    if request.help_action:
        return request.help_action
    if len(question) > 48:
        return ""
    for kind, pattern in (
        ("start", "没学过|零基础|第一次学"),
        ("example", "举.{0,3}例"),
        ("walk", "一步一步|一步步|手把手"),
        ("stuck", "找不到|不会操作|卡住了|没找到"),
        ("simple", "听不懂|没听懂|看不懂|没看懂|不明白|再简单|说人话|简单点|说简单"),
        ("next", "^下一步|^继续|^然后呢|^接下来"),
        ("fix", "怎么改|怎么修"),
    ):
        if not memory and kind in {"next", "stuck", "fix"}:
            continue
        if re.search(pattern, question):
            return kind
    return ""


def teaching(request, kind, memory):
    weak = [t for t in request.need_topics if t in TOPICS]
    trouble = (
        kind in {"start", "simple", "stuck"}
        or len(
            re.findall(
                r"提问 [^｜\n]{0,40}(?:听不懂|看不懂|没学过|说简单|我没懂)",
                memory[-1000:],
            )
        )
        >= 2
    )
    level = "入门" if trouble else request.student_level or "入门"
    lesson = {"level": level, "extra_practice": weak, "help": kind}
    rules = (
        "\n你坐在刚学网络的同学旁边。"
        + STYLE[level]
        + ACTIONS.get(kind, "")
        + " teaching.extra_practice 记录学生主动求助过的知识，只有与当前问题有关时才作解释。"
        "先直接回答学生正在问的事，不把读配置变成排错。把“网段不匹配”讲成“这根网线两头的地址不在同一组”，"
        "把“上联冗余未接管”讲成“一条线断开后，另一条线没能让电脑继续访问服务器”。保持原证据的条件、样本和不确定性。"
        "问操作时，nextStep 只给一个现在能完成的小动作和判断标准，verify 第一条说看哪里、看到什么算符合预期。"
        "分步时一轮只教这一步，不先发后续步骤。不要在只是解释概念、没学过或举例时给配置命令。"
        "先用本次选择的设备和上轮问题，不能把旧建议当实测或在没有新图片时声称重新看过截图。"
    )
    if not request.context and not request.image and level == "入门":
        rules += (
            "当前没有工程或截图。学生问如何起步或点击操作时，brief 直接说第一个可执行动作，nextStep 给出 Packet Tracer 的菜单或图标、操作和可见结果。"
            "没有现成地址或设备时，标明在新建空白练习中举例，不要把练习参数当小组工程事实。只需默认设置就能开始时让 missing 为空，不反问地址。"
            "若学生说没学过，先用一句话说明刚才这个动作的用途，然后给一个更小的动作。"
            "问两台电脑互通时可以用一台交换机作为入门示例，不要说必须是同一台交换机。不要用地址前三段相同判断任意网段。"
        )
    return lesson, rules


def followup(audit, ref, graph, kind, question):
    """Reject stale references after a change of project, topic or device."""
    if not (kind and ref and audit and graph.packet and graph.focus):
        return None
    named = set(
        re.findall(r"(?<![A-Z0-9])(?:SW|PC|AP|SRV|R|FW)\d+(?!\d)", question.upper())
    )
    for f in audit.get("findings", []):
        d = f.get("design")
        if (
            d
            and f.get("ref") == ref
            and d["device"] == graph.focus[0]
            and (not named or named.issubset(f["devices"]))
        ):
            return f
    return None


def _step(text, check, *ids):
    return {"text": text, "check": check, "devices": list(ids)}


def _placement(f, audit):
    d = f["design"]
    sw = d["device"]
    match = re.match(r"\S+ (\S+) 直连(.+?) ((?:PC|AP)\d+)", d["basis"])
    if not match:
        return None
    port, kind, host = match.groups()
    bad = any(
        x["rule"] in ("IP-03", "IP-02") and host in x["devices"]
        for x in audit["findings"]
    )
    title = f"{kind} {host} 直接接在 {sw} 上，" + (
        "可以先保留这条线。" if d["figureRefs"] else "要看谁需要使用它。"
    )
    evidence = "只看它接在哪一层，不能判断接错了。"
    if bad:
        evidence = f"更要紧的是 {host} 的地址或网关有问题，其他网段可能访问不到它。"
    steps = [
        _step(
            f"在图上找到 {host} 和 {sw} 之间的线。",
            f"看 {sw} 这一头，工程里接的是 {port}。",
            sw,
            host,
        )
    ]
    if bad:
        steps.append(
            _step(
                f"先打开 {host} 的 IP 设置，找到地址、子网掩码和默认网关。",
                "默认网关是去其他网络要先经过的设备地址。核对它和这台终端是否在同一个网段。",
                host,
            )
        )
        steps.append(
            _step(
                "回到工程检查的修复验证，找到这台终端的地址问题。",
                "只用副本验证通过的参数。修改前另存文件，地址、掩码和网关一起核对。",
                host,
            )
        )
    steps.append(
        _step(
            f"选一台有权限的电脑访问 {host}。",
            "再实际打印一页，能联系到打印机不代表打印成功。"
            if kind == "打印机"
            else "还要试试能否真正使用这项服务。",
            host,
        )
    )
    return {
        "title": title,
        "plain": f"先想清楚谁要用这台{kind}。再拿那个人的电脑试一试，看能不能用。",
        "meaning": evidence,
        "steps": steps,
        "example": f"比如同一部门能使用{kind}，其他部门却连不上。这时要查去别的网络走哪条路，不能只看网线。",
        "basic": "网络分层是让设备各有分工。少量终端直接接到上层交换机，也可能符合使用需求。",
    }


def _rows(d, design):
    """Only retell the observations on which the assessment was based."""
    for index, sentence in enumerate(d.get("observations", [])):
        unmatched = True
        for i in d["trialIndexes"]:
            t = design["trials"][i]
            if t["state"] != "tested" or t["device"] != d["device"]:
                continue
            peer = t.get("peer")
            if peer and f"{t['device']}—{peer}" not in sentence:
                continue
            if not peer and "整机" not in sentence:
                continue
            for m in t["metrics"]:
                tag = (
                    design_review.METRIC[m["kind"]] + " " + (m.get("target") or "")
                ).strip()
                if (
                    m["total"]
                    and f"{tag} 通过 {m['down']}/{m['total']}，复接 {m['restored']}/{m['total']}"
                    in sentence
                ):
                    unmatched = False
                    yield t, m
                    break
            if not unmatched:
                break
        if unmatched and index == 0:
            # Never substitute a secondary result for an unverified primary trial.
            return


def _impact(t, m):
    event = (
        f"断开 {t['device']} 到 {t['peer']} 的一条线"
        if t.get("peer")
        else f"让 {t['device']} 整台停止转发"
    )
    count = m["total"] - m["down"]
    service = {
        "gateway": "自己的网关",
        "internal": "内网服务器",
        "external": "模拟外网服务器",
    }.get(m["kind"])
    if not service:
        return ""
    target = service + (" " + m["target"] if m.get("target") else "")
    total = m["total"]
    if count == total:
        after = f"原来能联系到{target} 的 {total} 台设备都没通过测试"
    elif count:
        after = f"原来能联系到{target} 的 {total} 台设备里有 {count} 台没通过测试"
    else:
        after = f"测的 {total} 台设备仍能收到{target} 的回复"
    return f"{event}后，{after}。"


def _alternate(d, device):
    """Describe just the alternate path selected by the engineering review."""
    advice = " ".join(d.get("steps", []))
    border = re.search(
        r"核对 (\w+) (\S+) 至 (R\d+|FW\d+) (\S+)，评估由另一核心（如 (SW\d+)）", advice
    )
    if border:
        _, port, router, _, other = border.groups()
        return [
            _step(
                f"看 {device} 的 {port} 端口连向哪里。",
                f"它连向出口设备 {router}。停机后，这条路也会断开。",
                device,
                router,
            ),
            _step(
                f"从 {other} 试着找一条到 {router} 的路。",
                f"这条路要绕过 {device}。如果找不到，再和组员商量加一条独立的线，让数据能过去也能回来。",
                other,
                router,
            ),
        ]
    pair = re.search(
        r"(SW\d+) (\S+) 至 (SW\d+) ([A-Za-z0-9/]+) (绕行|能否绕过|未见两端)", advice
    )
    if pair:
        a, p, b, q, status = pair.groups()
        expect = f"工程图中，两头分别是 {p} 和 {q}。"
        if status == "未见两端":
            expect += "还没读到这两个口的网络地址。先问组员是否打算让这条线转发不同网络间的数据。"
        return [
            _step(f"在图上再找一条线，从 {a} 到 {b}。", expect, a, b),
            _step(
                "对照小组方案，看看这条线是不是打算用来备用的。",
                "如果是，去服务器的数据和服务器发回的回复都要有路可走。可以在工程副本里试。",
                a,
                b,
            ),
        ]
    return [
        _step(
            "在拓扑图上找另一条能走的路。",
            "备用的路要能避开这次模拟的故障。找不到时，先和组员确认是否需要加线。",
            device,
        )
    ]


def walkthrough(f, audit):
    """Only validated, measured facts may back a portable walkthrough."""
    d = f["design"]
    if f["rule"] == "GRAPH-placement":
        return _placement(f, audit)
    rows = list(_rows(d, audit["design"]))
    if not rows:
        return None
    trial, m = rows[0]
    title = _impact(trial, m)
    if not title:
        return None
    device = trial["device"]
    peer = trial.get("peer")
    line = next((t for t, _ in rows if t.get("peer")), None)
    meaning = next(
        (
            _impact(t, n)
            for t, n in rows[1:]
            if n["kind"] == m["kind"] and n.get("target") == m.get("target")
        ),
        "",
    )
    if d["verdict"] == "目标冲突":
        meaning += (
            "报告要求断一条线后能自动换路，这次没全部做到。"
            if peer
            else "报告要求这类设备停机时能自动切换，这次没全部做到。"
        )
    if f"未提取到针对 {device} 整机的明确容错承诺" in d["basis"]:
        meaning += "暂时没从报告读到整台停机也要能用的要求。"
    if not meaning:
        meaning = "只测了这些设备和业务，其他线路还需要分别测试。"
    steps = []
    if line and peer:
        steps.append(
            _step(
                f"先找到 {device} 和 {line['peer']} 之间的线。",
                f"看 {device} 这一头，端口是 {design_review.port(line.get('port'))}。先别拔线。",
                device,
                line["peer"],
            )
        )
    else:
        steps.append(
            _step(
                f"先在图上找到 {device}。",
                "看看哪些设备经过它访问目标，先不要修改配置。",
                device,
            )
        )
    mismatches = [
        x
        for x in audit["findings"]
        if x["rule"] == "RT-09"
        and device in x["devices"]
        and len(set(x["devices"])) == 2
    ]
    bypass = re.search(
        r"若要求整机容错，给 (SW\d+) 规划绕过 " + re.escape(device) + r" 的上联",
        " ".join(d["steps"]),
    )
    if not peer and bypass:
        terminal = bypass[1]
        steps.extend(
            [
                _step(
                    f"沿着 {terminal} 的线，找一条完全不经过 {device} 的路。",
                    f"如果所有线最后都要经过 {device}，多接一根到它的线也没有用。",
                    terminal,
                    device,
                ),
                _step(
                    "问组员，这台设备整台停机时，方案要求大家还能继续用吗？",
                    f"如果要求，就要让 {terminal} 还能连到另一台交换机，并确保它能接替原来的网关。",
                    terminal,
                ),
            ]
        )
    elif mismatches and d["role"] == "汇聚层":
        fault = mismatches[0]
        alt = next(z for z in fault["devices"] if z != device)
        steps.append(
            _step(
                f"再看 {device} 到 {alt} 的线。",
                "这根线两端的接口地址不在同一网段。先对照地址表，确认两头原本应该怎样接。",
                device,
                alt,
            )
        )
        steps.append(
            _step(
                f"在工程检查里找到 {device} 和 {alt} 的地址问题，点「带我一步一步改」或「带我一步一步查」。",
                "只在工程副本使用通过验证的方案。两端能互相联系后，还要复测原来的业务。",
                device,
                alt,
            )
            | {"reviewRef": fault["ref"]}
        )
    else:
        steps.extend(_alternate(d, device))
    witness = (m["lost"] or m["path"] or ["原来测试过的终端"])[0]
    goal = (
        m.get("target")
        or {"gateway": "网关", "external": "模拟外网服务器", "internal": "内网服务器"}[
            m["kind"]
        ]
    )
    steps.append(
        _step(
            "重新导入修改后的工程和报告，再做一次联合检查。",
            f"看 {witness} 是否能收到 {goal} 的回复。若报告要求故障时仍能用，恢复后才通过就不够。",
        )
    )
    example = "假设两台电脑都能访问服务器。一条线断了，只有一台还能访问。能继续用的那台不能代表另一台。"
    if m["lost"]:
        example = f"这次仿真里，{witness} 原先能收到 {goal} 的回复，故障时没通过。"
        if m["restored"] == m["total"]:
            example += "接回线路后又通过了。" if peer else "设备恢复后又通过了。"
    return {
        "title": "仿真中，" + title,
        "plain": (
            f"{witness} 平时能联系到 {goal}。这次模拟故障时，它没通过测试。"
            if m["lost"]
            else (
                "平时能用，遇到这次故障就有设备没通过测试。"
                if m["down"] < m["total"]
                else "这次模拟故障时，刚才测试的设备还能用。"
            )
        ),
        "meaning": meaning,
        "example": example,
        "basic": "备用线路就是平时的路断了，数据还有别的路走。线接上了，数据也得知道往哪里走、怎么回来。",
        "steps": steps,
    }


def starter_example(question, memory, help_action):
    """A blank-file lab for the common first task. Never infer project settings."""
    if re.search(
        r"\d+\.\d+\.|VLAN|DHCP|路由器|无线|跨网|已连|配好|已经|连不上|不通|失败|报错|红灯|命令",
        question,
        re.IGNORECASE,
    ):
        return None
    previous = memory.splitlines()[-1] if memory else ""
    marker = re.search(r"空白双机练习第([1-6])步", previous)
    if marker and (
        help_action
        or re.fullmatch(r"(?:好了|继续|连好了|下一步|放好了|变绿了)[。！]?", question)
    ):
        stage = int(marker[1]) - 1
        if help_action == "next" or not help_action:
            stage = min(stage + 1, 5)
    elif (
        re.search(r"(?:两|2)(?:台|个)(?:电脑|主机|PC|计算机)", question, re.IGNORECASE)
        and re.search(
            "互通|互相|互发|通信|发消息|发信息|相互|连起来|ping",
            question,
            re.IGNORECASE,
        )
        and re.search(
            "第一步|怎么开始|点哪|只会拖|刚开始|从零|零基础|先做|没学过|起步", question
        )
    ):
        stage = 0
    else:
        return None
    steps = [
        (
            "先准备两台电脑和一台帮它们传消息的交换机。",
            "在空白文件左下角点 End Devices（终端），拖两台 PC 到画布。",
            "再点 Network Devices → Switches，拖一台 2960 放在中间。",
        ),
        (
            "先让第一台电脑有路可以走。",
            "点左下角闪电图标，选第一项自动连线，再依次点第一台电脑和交换机。",
            "看到两台设备之间出现一条线即可。",
        ),
        (
            "第二台电脑也接到这台交换机。",
            "再点闪电图标选自动连线，依次点第二台电脑和交换机。",
            "等一会儿，看看两条线两端的指示灯是否都变绿。",
        ),
        (
            "给第一台电脑一个地址，方便别人找到它。",
            "点第一台电脑 → Desktop → IP Configuration → Static，IP 填 192.168.1.1。",
            "Subnet Mask 填 255.255.255.0，网关留空。",
        ),
        (
            "第二台电脑需要另一个地址。",
            "点第二台电脑 → Desktop → IP Configuration → Static，IP 填 192.168.1.2。",
            "Subnet Mask 也填 255.255.255.0，网关留空。",
        ),
        (
            "请第一台电脑发消息，看看对方回不回应。",
            "点第一台电脑 → Desktop → Command Prompt，输入 ping 192.168.1.2 并回车。",
            "出现 Reply from 192.168.1.2 表示收到回复。若一直超时，告诉我哪一步和你看到的不同。",
        ),
    ]
    purpose, action, observe = steps[stage]
    if help_action in ("start", "stuck", "simple") and stage == 0:
        purpose = "交换机就像中转站，负责把一台电脑的消息交给另一台。"
    return {"step": stage + 1, "purpose": purpose, "action": action, "observe": observe}
