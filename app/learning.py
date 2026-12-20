"""Turn a course objective into an evidence check, without treating a ping as proof."""

import re
from collections import defaultdict

from . import lessons, simulation

# A focus filters the syllabus. Only explicit implementation targets, goals or
# design statements describe what the student actually intended to build.
TARGETS = {
    "VLAN": ("5-3.1",),
    "Trunk": ("5-3.3",),
    "DHCP": ("3-4.2",),
    "中继": ("5-4.2",),
    "DNS": ("3-3.1",),
    "Web": ("3-1.2",),
    "无线接入": ("4-1.1",),
    "链路聚合": ("5-5.2",),
    "LACP": ("5-5.2",),
    "PAgP": ("5-5.2",),
    "HSRP": ("5-5.5", "5-5.6"),
    "静态路由": ("6-1.2",),
    "RIP": ("6-3.1",),
    "OSPF": ("X1.2", "X1.1"),
    "EIGRP": ("6-1.2",),
    "NAT": ("6-5.1",),
    "ACL": ("X2.2", "X3.2"),
    "STP": ("5-5.1",),
    "IPv6": ("X6.1",),
    "VPN": ("X7.1",),
    "AAA": ("X8.1",),
    "RADIUS": ("X8.1",),
    "IPSec": ("X10.2",),
}
# Read-only checks double as visible success criteria. The default for the
# remaining course topics is their individual verification card.
TEST = {
    "5-3.1": (
        "show vlan brief",
        "接入交换机",
        "找到终端实际连接的端口，检查它是否属于设计的 VLAN。",
    ),
    "5-3.3": (
        "show interfaces trunk",
        "上联两端",
        "检查业务 VLAN 在两端均被允许，且在实际转发的路径上未被阻塞。",
    ),
    "5-5.1": (
        "show spanning-tree",
        "冗余链路两端",
        "核对目标 VLAN 的转发与备用端口，在副本断开主路径后再复测。",
    ),
    "5-5.2": (
        "show etherchannel summary",
        "聚合两端",
        "两端都看逻辑口 U 和实际成员 P。指定 LACP 时还要看到 LACP。一条链路通不能证明多条成组。",
    ),
    "5-5.5": (
        "show standby brief",
        "两台网关",
        "核实同组虚拟地址一致、主备不同，并核对终端实际使用的网关。",
    ),
    "5-5.6": (
        "show standby brief",
        "两台网关",
        "在副本中切换主节点，对比两次角色变化和同一业务是否恢复。",
    ),
    "3-4.2": (
        "ipconfig /all",
        "支持命令行的客户端",
        "重新申请地址，核对 DHCP 应答者和服务器上的同一笔租约。手填地址也能通信。",
    ),
    "5-4.1": (
        "show ip dhcp binding",
        "提供 DHCP 的 IOS 设备",
        "核对新租约与测试终端一致。若使用图形服务器，请查看分配记录。",
    ),
    "5-4.2": (
        "",
        "客户端与远端服务器",
        "从另一个网段重新申请，跟踪中继和 ACK，确认由预期服务器提供租约。",
    ),
    "6-1.2": (
        "show ip route",
        "转发设备",
        "对照目标前缀的实际选路及回程。若要求静态路由，查是否选中 S 项。",
    ),
    "6-1.3": (
        "show ip route",
        "出口及其下一跳",
        "对同一个外部目标查最长匹配，排除更具体路由后再判断默认路由。",
    ),
    "6-3.1": (
        "show ip route",
        "接收路由器",
        "选对端非直连前缀，查 R 项。只有 C 或 S 项不能说明通过 RIP 学到。",
    ),
    "X1.1": (
        "show ip ospf neighbor",
        "OSPF 互联两侧",
        "核对预期邻居与状态。广播网络上两个普通路由器之间可能仅为 2-Way。",
    ),
    "X1.2": (
        "show ip route",
        "接收路由器",
        "找指定非直连前缀的 O 类条目。邻居已建立或存在其他 O 项，均不能证明目标路由已学到。",
    ),
    "6-5.1": (
        "show ip nat translations",
        "实际转换的 IOS 出口",
        "从内网新建一次访问，对照同一次连接的地址转换和回复。",
    ),
    "6-5.2": (
        "show ip nat translations",
        "实际做静态映射的 IOS 出口",
        "从外部实验终端访问发布地址，核对固定映射和服务器响应。出站 PAT 不能证明入站可用。",
    ),
    "6-5.4": (
        "show access-lists",
        "实际转换的 IOS 出口",
        "核对 NAT 规则所引用的源范围，抽查应该匹配和不该匹配的终端。",
    ),
    "X2.2": (
        "show access-lists",
        "过滤设备",
        "对照绑定接口、方向和规则顺序。选一台应放行和一台应拒绝的终端分别测试。",
    ),
    "X3.2": (
        "show access-lists",
        "过滤设备",
        "同一终端访问同一服务器的两个已开启服务，对照一项应允许、一项应拒绝的结果。",
    ),
    "3-3.1": (
        "",
        "客户端",
        "先查域名实际解析到的地址，再与服务地址对照。直接访问 IP 绕过了 DNS。",
    ),
    "3-1.2": (
        "",
        "客户端浏览器",
        "先用服务器 IP 打开指定页面，再用域名访问同一页，分别检查 Web 和 DNS。",
    ),
    "4-1.1": (
        "",
        "无线客户端",
        "核对当前关联的接入点与认证状态，排除有线连接和历史租约后测试。",
    ),
    "X6.1": (
        "show ipv6 route",
        "IPv6 网关",
        "使用 IPv6 地址做跨网段测试，并核对双向前缀。IPv4 通信不证明 IPv6 已生效。",
    ),
}
for _key in ("5-5.3", "5-5.4"):
    TEST[_key] = TEST["5-5.2"]
for _key in ("X2.1", "X3.1"):
    TEST[_key] = TEST[_key[:-1] + "2"]


def overclaim(text):
    if not isinstance(text, str):
        return False
    return bool(
        re.search(
            r"(?:ping\s*通|能访问|能通信|连通性正常|网页能打开|有了?配置|有了?邻居|有了?地址)(?:了|就|即可|足以|可以|，|所以|因此|\s){0,5}(?:证明|说明|表明|代表|确认|可见).{0,25}(?:生效|配好了|配置成功|没问题|正常|通过|配置正确|工作正常)|仿真.{0,8}(?:证明|确认)实(?:机|际)",
            text,
            re.IGNORECASE,
        )
    )


def intentions(x):
    selected = list(dict.fromkeys([*x.targets, *x.goals]))
    if x.exitPolicy == "local":
        selected.append("NAT")
    goals = {t: "本次目标" for t in selected if t in TARGETS}
    for c in x.claims:
        if (
            not getattr(c, "publication", None)
            and c.token in TARGETS
            and c.assertion in ("设计", "声称成功")
            and c.kind in ("service", "structure", "route")
        ):
            goals.setdefault(c.token, "报告" + c.source)
    return goals


def channel_review(x, existing):
    if not x.packet:
        return []
    sig = x.packet.signals
    results = []

    def add(rule, level, title, body, devices, advice, origin="配置检查"):
        results.append(
            {
                "rule": "LEARN-CHANNEL-" + rule,
                "area": "链路聚合",
                "title": title,
                "evidence": body,
                "devices": list(dict.fromkeys(devices))[:8],
                "level": level,
                "origin": origin,
                "advice": advice,
                "verify": TEST["5-5.2"][2],
                "impact": "业务可能仅靠一条链路或静态聚合转发。",
            }
        )

    members = defaultdict(list)
    goals = intentions(x)
    for p in sig.ports:
        if p.group:
            members[(p.device, p.group)].append(p)
    for expected, modes in (
        ("LACP", {"active", "passive"}),
        ("PAgP", {"auto", "desirable"}),
    ):
        if expected not in goals or not members:
            continue
        relevant = {
            c.device
            for c in x.claims
            if c.token == expected and c.device and c.assertion in ("设计", "声称成功")
        }
        checks = [
            p
            for (device, _), ports in members.items()
            for p in ports
            if not relevant or device in relevant
        ]
        if not checks or any(not p.mode or p.mode in modes for p in checks):
            continue
        if any(
            f["rule"] == "SIM-CHANNEL-DOC" and expected in f["evidence"]
            for f in existing
        ):
            continue
        first = checks[0]
        add(
            "MODE",
            "待验证" if sig.omitted else "风险",
            f"{first.device} · 核对 {expected} 协商方式",
            f"{goals[expected]}涉及 {expected}。已读成员中未见对应协商模式，例如 {first.device} {first.port} 使用 {first.mode}。",
            [p.device for p in checks],
            "先确认目标通道的两端，再用 show etherchannel summary 查看 Protocol 和成员 P 标记。",
        )
    # Historical rows stay visible in the record. Do not promote an old fault over a retest.
    retested = {
        s.device for s in x.snapshots if s.kind == "channel" and s.phase == "after"
    }
    by_mode = {
        "active": "LACP",
        "passive": "LACP",
        "desirable": "PAgP",
        "auto": "PAgP",
        "on": "-",
    }
    for s in x.snapshots:
        if s.kind != "channel" or (s.phase == "before" and s.device in retested):
            continue
        phase = "测试前" if s.phase == "before" else "测试后"
        for c in s.channels:
            current = members.get((s.device, c.group), [])
            mismatch = any(
                p.mode in by_mode and by_mode[p.mode] != c.protocol for p in current
            )
            bad = (
                not c.up
                or c.suspended
                or c.joined < min(2, max(c.members, len(current)))
                or mismatch
            )
            state = "U" if c.up else "未见 U"
            desc = f"{s.device} Po{c.group} {phase}摘录，协议 {c.protocol}，逻辑口 {state}，P 标记 {c.joined}/{c.members}。"
            if s.partial:
                desc += "摘录不完整。"
            if c.joined == 1:
                desc += "只见一个成员入组，不能据此证明多链路工作。"
            missing = [
                t
                for t in ("LACP", "PAgP")
                if t in goals and all(g.protocol != t for g in s.channels)
            ]
            if missing:
                desc += "本机摘录未见" + "、".join(missing) + "，请确认目标通道。"
            if mismatch:
                desc += "与工程中的协商模式不一致，先确认版本。"
            add(
                "TABLE",
                "风险" if bad and not s.partial else "待验证",
                f"{s.device} Po{c.group} · {phase}成员入组",
                desc,
                [s.device],
                "先对应目标通道，查看两端 Protocol 列和成员 P 标记。"
                if missing or mismatch
                else "按实际连线对照另一端的聚合口，核对成员状态。",
                "课堂核验",
            )
        if not s.channels:
            add(
                "EMPTY",
                "待验证",
                f"{s.device} · 聚合表待补证",
                phase + "摘录未读到有效聚合行。",
                [s.device],
                "核对输出是否完整，确认选中实际聚合交换机。",
                "课堂核验",
            )
    # Static assignments are allowed. Only flag the gap if automatic assignment is an explicit exercise.
    if "DHCP" in goals or "中继" in goals:
        clients = {d.id for d in x.packet.devices if d.kind in ("终端", "笔记本")}
        fixed = {
            h.device
            for h in sig.hosts
            if h.device in clients and h.dhcp is False and h.address
        }
        if (
            fixed
            and fixed == clients
            and not any(h.dhcp for h in sig.hosts if h.device in clients)
        ):
            results.append(
                {
                    "rule": "LEARN-DHCP-STATIC",
                    "level": "待验证",
                    "area": "DHCP",
                    "origin": "配置检查",
                    "title": "已读电脑使用静态地址，尚缺自动取址样本",
                    "devices": sorted(fixed)[:5],
                    "evidence": f"已读 {len(fixed)} 台电脑均有手工地址。保存的地址和网关不能证明收到新租约。",
                    "impact": "手工设置也能通信，不能用它证明 DHCP 分配成功。",
                    "advice": "在工程副本选一台应自动取址的电脑重新申请，对照应答服务器和租约。",
                    "verify": TEST["3-4.2"][2],
                }
            )
    return results


def related(key, f):
    rule = f["rule"]
    text = f["title"] + " " + f["evidence"][:110]
    if rule == "PAT-CONTROL":
        return key == "6-5.1"
    if rule.startswith("PUBLISH-"):
        return key == "6-5.2"
    if rule.startswith("FAULT-"):
        return key == {
            "FAULT-CHANNEL": "5-5.2",
            "FAULT-HSRP": "5-5.6",
            "FAULT-UPLINK": "5-3.3",
        }.get(rule)
    if rule == "LEARN-DHCP-STATIC":
        return key == "3-4.2"
    if rule.startswith("LEARN-ROUTE-"):
        protocol = {"X1.2": "OSPF", "6-3.1": "RIP", "6-1.2": "EIGRP"}.get(key)
        return bool(protocol and f" · {protocol}" in f["title"])
    if rule == "SIM-OSPF-PEER":
        return key == "X1.1"
    if rule.startswith(("RUN-ROUTE-", "SIM-ROUTE", "SIM-OSPF")):
        if key == "X1.1":
            return "OSPF" in text and bool(re.search("邻接|邻居|区域|Full", text))
        term = {"X1.2": "OSPF", "6-3.1": "RIP"}.get(key)
        return bool(term and term in text)
    if rule.startswith("LEARN-ACL-"):
        if key not in ("X2.1", "X2.2", "X3.1", "X3.2"):
            return False
        if "标准 ACL" in text:
            return key.startswith("X2")
        if "扩展 ACL" in text:
            return key.startswith("X3")
        return key == "X2.2"
    if key == "5-5.2" and rule.startswith(("SIM-CHANNEL", "LEARN-CHANNEL")):
        return True
    if key in ("5-5.5", "5-5.6") and rule.startswith(
        ("SIM-HSRP", "SIM-DHCP-HSRP", "RUN-HSRP-MISSING")
    ):
        return True
    if key == "3-4.2" and rule == "SIM-DHCP":
        return True
    if key == "5-4.2" and rule in ("SIM-DHCP-ASA", "GRAPH-helper", "GRAPH-relay"):
        return True
    return bool(key == "5-3.1" and rule == "PATH-VLAN")


def enrich(check, x, refs, configs, docs, live, goals):
    key = check["key"]
    wanted = [t for t in goals if key in TARGETS[t]]
    target = "、".join(wanted)
    card = lessons.CHECKS[key]
    command, where, expected = TEST.get(key, ("", "", card["acceptance"]))
    if key.startswith("6-5.") and x.exitPolicy in ("routed", "upstream"):
        command, where = "show ip route", "内网网关"
        expected = (
            "核对上游转换及回程。"
            if x.exitPolicy == "upstream"
            else "仅路由项目先核对双向路由，不要求本机做 NAT。"
        )
    ids = [r[1] for r in configs if r[1]]
    if key == "6-1.2" and "EIGRP" in wanted:
        expected = "核对目标非直连前缀的 D 类条目，不能用静态路由代替协议学习。"
    anchor = refs[0]["devices"][0] if refs and refs[0]["devices"] else ""
    label = next(
        (r[0] for r in configs if r[1] == anchor), configs[0][0] if configs else ""
    )
    names = list(dict.fromkeys(r[1] for r in configs if r[0] == label and r[1]))
    if anchor in names:
        names = [anchor] + [i for i in names if i != anchor]
    observed_ids = [anchor] if anchor else ids
    sample = ""
    logged = ""
    # Bind a summary to the same channel as the selected finding, even on multi-channel devices.
    group = None
    if refs and refs[0]["rule"] == "LEARN-CHANNEL-TABLE":
        match = re.search(r"\bPo(\d+)\b", refs[0]["title"])
        if match:
            group = int(match[1])
    sim = (
        x.packet.simulation
        if x.packet and isinstance(x.packet.simulation, simulation.Simulation)
        else None
    )
    if sim and not sim.truncated:
        if key in ("3-4.2", "5-4.2") and sim.dhcp:
            leases = [
                lease for lease in sim.dhcp.sample if key != "5-4.2" or lease.relay
            ]
            good = [
                lease
                for lease in leases
                if lease.status == "verified" and not lease.conflict and lease.server
            ]
            if leases:
                sample = f"仿真抽样 {len(leases)} 台，核实租约来源 {len(good)} 台。"
                if good:
                    sample += f"例如 {good[0].device} 由 {good[0].server} 供址。"
        if key in ("5-5.2", "5-5.3", "5-5.4"):
            channels = [
                c
                for c in sim.channels
                if (not observed_ids or c.device in observed_ids)
                and (group is None or c.group == group)
            ]
            if channels:
                c = min(channels, key=lambda a: (a.up and a.joined >= 2, not a.issues))
                sample = (
                    f"仿真中 {c.device} Po{c.group} 的 {c.members} 个成员中 {c.joined} 个入组。"
                    if c.members
                    else f"仿真未识别 {c.device} Po{c.group} 的有效成员，须核对连线和端口。"
                )
        if key in ("5-5.5", "5-5.6") and sim.standby:
            r = next(
                (
                    a
                    for a in sim.standby
                    if not observed_ids or a.device in observed_ids
                ),
                None,
            )
            if r:
                sample = f"仿真中 {r.device} 组 {r.group} 为 {r.role}，仍要对照同组对端和切换结果。"
        if key == "6-5.1" and sim.nat:
            seen = sum(p.via and p.status == "translated_reply" for p in sim.nat)
            sample = (
                f"仿真 {len(sim.nat)} 项中 {seen} 项同时观察到转换和回复，仅限样本。"
            )
        if key in ("6-3.1", "X1.1", "X1.2"):
            tables = [
                t
                for t in sim.routes
                if sim.stable and t.powered and t.device in observed_ids
            ]
            if key == "X1.1":
                tables = [t for t in tables if t.adj]
            if tables:
                t = tables[0]
                if key == "X1.1":
                    sample = f"仿真中 {t.device} 有 {t.adj.full} 个 Full 邻接。"
                else:
                    sample = f"仿真中 {t.device} 有 {t.ospf if key == 'X1.2' else t.rip} 条 {'OSPF' if key == 'X1.2' else 'RIP'} 路由，需核对目标前缀。"
    kind = {
        "5-5.2": "channel",
        "5-5.3": "channel",
        "5-5.4": "channel",
        "5-5.5": "hsrp",
        "5-5.6": "hsrp",
        "6-5.1": "nat",
        "X1.2": "route",
        "6-3.1": "route",
        "6-1.2": "route",
        "6-1.3": "route",
    }.get(key)
    shots = [
        s
        for s in x.snapshots
        if kind and s.kind == kind and (not observed_ids or s.device in observed_ids)
    ]
    if shots:
        s = min(shots, key=lambda s: s.phase != "after")
        logged = (
            f"{s.device} "
            + ("测试后" if s.phase == "after" else "测试前")
            + ("摘录不完整。" if s.partial else "有运行摘录。")
        )
        if kind == "channel" and s.channels:
            c = next((ch for ch in s.channels if ch.group == group), s.channels[0])
            logged += f"Po{c.group} 协议 {c.protocol}，入组 {c.joined}/{c.members}。"
        if kind == "route" and key in ("6-3.1", "X1.2"):
            proto = "O" if key == "X1.2" else "R"
            logged += (
                f"其中 {proto} 类条目 {sum(r.code == proto for r in s.routes)} 条。"
            )
    evidence = refs[0] if refs else None
    risk = evidence and evidence["level"] in ("风险", "问题")
    objective = (
        "、".join(dict.fromkeys(goals[t] for t in wanted)) + " · " + target
        if wanted
        else ("报告线索" if docs else "按作品匹配")
    )
    state = (
        "有疑点"
        if risk
        else "有运行摘录"
        if logged
        else "有仿真样本"
        if sample
        else "需补配置依据"
        if not configs and target
        else "待验证"
        if configs or docs
        else "待补材料"
    )
    if (
        not configs
        and not refs
        and not logged
        and not sample
        and not target
        and not docs
    ):
        state = "待补材料"
    if (
        not risk
        and evidence
        and evidence["rule"].startswith(
            (
                "LEARN-ROUTE-INTENT",
                "LEARN-ROUTE-PROCESS",
                "LEARN-ACL-TARGET",
                "LEARN-ACL-MISSING",
                "LEARN-CHANNEL-EMPTY",
            )
        )
    ):
        state = "待核对"
    if (
        evidence
        and evidence["rule"] == "LEARN-ROUTE-TARGET"
        and not risk
        and "有对应记录" not in evidence["title"]
    ):
        state = "待核对"
    pick = check["devices"]
    info = {
        "goal": card["goal"],
        "mistake": card["misconception"],
        "acceptance": card["acceptance"],
        "state": state,
        "objective": objective,
        "target": target,
        "command": command,
        "where": where,
        "config": ("、".join(names[:3]) + " · " + label)
        if names
        else "未定位到对应的工程配置",
        "observed": " ".join(filter(None, [logged, sample]))
        or "还缺能区分这项技术是否生效的运行证据。",
        "next": expected,
        "refs": [r["ref"] for r in refs],
    }
    if evidence:
        info["reason"] = evidence["evidence"][:205]
        if evidence["rule"].startswith("LEARN-") or risk:
            info["next"] = evidence["advice"]
    if evidence and evidence["rule"].startswith("LEARN-ROUTE-") and anchor:
        info["where"] = where = anchor
        info["config"] = (
            anchor + " · " + (label if anchor in ids else "未定位对应协议的工程配置")
        )
        check["devices"] = [anchor]
        check["deviceKinds"] = {
            d: t for d, t in check["deviceKinds"].items() if d == anchor
        }
        if evidence["rule"] == "LEARN-ROUTE-TARGET":
            protocol, code = {
                "X1.2": ("OSPF", "O"),
                "6-3.1": ("RIP", "R"),
                "6-1.2": ("EIGRP", "D"),
            }[key]
            if x.routeGoal and "本次目标" in evidence["evidence"]:
                prefix = "默认路由" if x.routeGoal.net == "default" else x.routeGoal.net
                info["goal"] = f"{anchor} 的{prefix}是通过 {protocol} 学到的吗？"
            if (
                "S（静态）" in evidence["evidence"]
                and f"{code}（{protocol}）" not in evidence["evidence"]
            ):
                info["next"] = (
                    f"找同一前缀的行首标记。{code} 表示 {protocol}，S 表示静态。若设计要求静态优先，可以保留。"
                )
            if "独立仿真" in evidence["evidence"] and sample:
                info["observed"] = "仅有仿真结果，请在同一台设备上查表复核。"
    if (
        evidence
        and evidence["rule"] == "LEARN-CHANNEL-TABLE"
        and not risk
        and any(t in evidence["evidence"] for t in ("未见", "只见一个", "不完整"))
    ):
        info["state"] = "待核对"
    if evidence and evidence["rule"] == "LEARN-DHCP-STATIC":
        info["state"] = "待核对"
    if key == "5-5.2" and "PAgP" in wanted and "LACP" not in wanted:
        info["next"] = expected = expected.replace("LACP", "PAgP")
    if evidence and evidence["rule"] in ("SIM-CHANNEL-DOC", "LEARN-CHANNEL-MODE"):
        protocol = "PAgP" if "PAgP" in evidence["evidence"] else "LACP"
        info["next"] = (
            f"在链路两端查看 Protocol 列，确认是 {protocol}，再查成员是否标为 P。静态 on 不会协商。"
        )
    if key == "5-5.2" and "LACP" not in target and "PAgP" not in target:
        info["next"] = info["next"].replace("指定 LACP 时还要看到 LACP。", "")
    if key == "6-1.2" and (
        "EIGRP" in wanted or evidence and evidence["rule"].startswith("LEARN-ROUTE-")
    ):
        if info["goal"] == card["goal"]:
            info["goal"] = "核对目标前缀是否通过 EIGRP 学到"
        info["mistake"] = "静态路由也能提供连通性"
        info["acceptance"] = expected
    check["outcome"] = info
    if target:
        check["rank"] += 20
    if (
        x.routeGoal
        and evidence
        and evidence["rule"] == "LEARN-ROUTE-TARGET"
        and "本次目标" in evidence["evidence"]
    ):
        check["rank"] += 50
    if risk:
        check["rank"] += 4
    if logged or sample:
        check["rank"] += 1
    if not configs and target and not refs:
        check["evidence"] = (
            objective
            + "。"
            + ("已读取相关报告，" if docs else "")
            + "未定位对应的配置，需补充设备和测试依据。"
        )
    if command or target:
        check["advice"] = info["next"]
        check["verify"] = (
            "在" + where + "执行 " + command + "。" if command else ""
        ) + expected
    if not pick and ids:
        check["devices"] = list(dict.fromkeys(ids))[:5]
