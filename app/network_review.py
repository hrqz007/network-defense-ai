"""Explain saved network design without claiming to have simulated packets."""

import itertools
import re
from collections import Counter, defaultdict, deque

from . import path_audit, syllabus, topology

DHCP = "DHCP"
BUNDLE = "链路聚合"
STRUCT = "结构核对"
LESSONS = {
    DHCP: ("3-4", "L8", "R8b"),
    BUNDLE: ("R8c", "5-5"),
    STRUCT: topology.STRUCTURE,
}
ROLES = {
    "接入层": "直接连接电脑、打印机或无线接入点，负责让终端接入局域网。",
    "汇聚层": "集中多个接入分支的上联，可在这里划分管理边界或设置网关。",
    "核心层": "连接多个汇聚分支，为区域间通信提供骨干通道。",
    "待核实": "目前的相邻关系不足以单独定层。服务器接入、双上联或多种职责合设都可能出现。",
}


def item(
    kind,
    title,
    devices,
    evidence,
    why,
    check,
    *,
    risk=False,
    commands=(),
    pairs=(),
    action="",
    topic="",
    ready=True,
):
    return {
        "kind": kind,
        "title": title,
        "devices": list(dict.fromkeys(devices)),
        "evidence": evidence,
        "why": why,
        "check": check,
        "risk": risk,
        "commands": list(commands),
        "pairs": list(pairs),
        "action": action,
        "topic": topic,
        "ready": ready,
    }


def short(values, n=4):
    return "、".join(values[:n]) + (" 等" if len(values) > n else "")


def reachable(adj, roots, stop, removed=""):
    # Multi-source reverse BFS. Hosts can originate or terminate, never forward.
    prev = dict.fromkeys(roots)
    q = deque(prev)
    while q:
        a = q.popleft()
        if a in stop and a not in roots:
            continue
        for b in adj[a]:
            if b != removed and b not in prev:
                prev[b] = a
                q.append(b)
    return prev


def trace(prev, v):
    path = []
    while v:
        path.append(v)
        v = prev[v]
    return path


def structure(net, s, adj, devices):
    observations = s["network"]["observations"]
    roles = {r["device"]: r for r in observations if r["target"] != "接入位置"}
    hosts = {n for n in adj if n.startswith(("PC", "AP"))}
    switches = [n for n in adj if n.startswith("SW")]
    servers = {n for n in adj if n.startswith("SRV")}
    border = {n for n in adj if n.startswith(("R", "FW"))}
    stop = hosts | servers | {n for n in adj if n.startswith(("DEV", "WAN"))}
    groups = {k: [] for k in ROLES}
    cards = []
    interfaces = defaultdict(list)
    for p in net.signals.ports:
        if p.net and p.port.lower().startswith("vlan"):
            interfaces[p.device].append(p.port)
    for sw in switches:
        row = roles.get(sw, {})
        role = row.get("role", "待核实")
        near = row.get("neighbors", []) or list(adj[sw])
        basis = row.get("reason", "相邻设备" if near else "没有读到有线邻居")
        basis += (" · " + short(near)) if near else ""
        extras = [f for f in devices[sw].features if f in ("三层转发", "Trunk")]
        if interfaces[sw]:
            extras.append("有地址的接口 " + short(interfaces[sw]))
        groups[role].append({"id": sw, "basis": basis, "config": "、".join(extras)})
        clients = [n for n in adj[sw] if n in hosts]
        if role in ("汇聚层", "核心层") and clients:
            cards.append(
                item(
                    STRUCT,
                    sw + " 同时接入终端或 AP",
                    [sw, *clients[:3]],
                    f"{sw} 集中分支，还直连 {short(clients)}。",
                    "若是普通办公终端，接入维护可能牵涉骨干。小规模合设或专用管理终端可以有合理用途。",
                    "先核对终端用途和 VLAN 隔离。普通用户可考虑接入交换机，对比调整前后的业务访问。",
                    risk=True,
                    pairs=[f"{sw} — {clients[0]}"],
                    topic="placement",
                )
            )
    paths = []
    cuts = []
    # A cut counts clients that lose *all* paths to a given target class.
    for label, targets in [("服务器", servers), ("路由器或防火墙", border)]:
        if not targets:
            continue
        roots = sorted(targets)
        before = reachable(adj, roots, stop)
        active = [h for h in adj if h in hosts and h in before]
        if not active:
            continue
        best = max((trace(before, h) for h in active), key=len)
        paths.append(
            {"label": label, "path": best, "count": len(active), "targets": len(roots)}
        )
        for sw in switches:
            if len(adj[sw]) < 2 or sw not in before:
                continue
            after = reachable(adj, roots, stop, sw)
            lost = [h for h in active if h not in after]
            if not lost:
                continue
            path = trace(before, lost[0])
            cuts.append(
                (
                    len(lost),
                    item(
                        STRUCT,
                        f"{sw} 中断的影响 · {label}",
                        [sw, *path],
                        f"从已读连线中移除 {sw} 后，原有路径的 {len(active)} 台终端或 AP 中，{len(lost)} 台找不到任何通向{label}的路径。例：{' → '.join(path)}。",
                        f"这些分支共同依赖 {sw}。即使同一对设备有多条线，也无法绕过整台设备停机。",
                        "先核对是否要求持续服务。若需要，考虑不同设备的备用路径。在工程副本中停用该节点，对比同一业务前后结果，再恢复。",
                        risk=True,
                        pairs=[f"{a} — {b}" for a, b in itertools.pairwise(path)],
                        topic="cut",
                    ),
                )
            )
    if not paths and hosts:
        for h in adj:
            if h in hosts and adj[h]:
                before = reachable(adj, [h], stop)
                path = max(
                    (trace(before, v) for v in before if v in switches),
                    key=len,
                    default=[],
                )
                if path:
                    paths.append({"label": "接入分支", "path": path[::-1]})
                break
    seen = set()
    parts = []
    for n, near in adj.items():
        if near and n not in seen:
            part = reachable(adj, [n], set())
            seen.update(part)
            parts.append(len(part))
    loose = [k for k, v in adj.items() if not v]
    if len(parts) > 1 or loose or net.skipped or net.other:
        cards.append(
            item(
                STRUCT,
                "连线覆盖范围",
                loose[:5],
                f"有线部分分为 {len(parts)} 片，另有 {len(loose)} 台设备未见数据线"
                + ("，如 " + short(loose) if loose else "")
                + f"。未纳入 {net.skipped + net.other} 条连接。",
                "可能存在独立实验区或无线终端。不能直接判为设计错误。",
                "对照工程中预期互通的区域，核对无线关联、未识别端口和跨区链路。",
                risk=len(parts) > 1,
                ready=False,
            )
        )
    selected = []
    for _, c in sorted(cuts, key=lambda x: -x[0]):
        if c["devices"][0] not in selected:
            selected.append(c["devices"][0])
            cards.append(c)
            if len(selected) == 4:
                break
    design = (
        "看到了接入、汇聚和核心的分工依据"
        if groups["核心层"] and groups["汇聚层"]
        else "接入与汇聚有分工，未确认独立核心"
        if groups["汇聚层"]
        else "能识别终端接入，暂不能确定完整分层"
        if groups["接入层"]
        else "分层证据不足"
    )
    rationale = (
        "分支集中上联，跨区连接有明确的骨干候选。要判断是否满足需求，还需核对业务规模、隔离和故障影响。"
        if groups["核心层"]
        else "规模较小时可将汇聚与核心合设。先核对需要互通的区域、网关和备用路径，不因少一层判错。"
    )
    return {
        "design": design,
        "rationale": rationale,
        "roles": [
            {"name": k, "meaning": ROLES[k], "nodes": rows}
            for k, rows in groups.items()
            if rows or k != "待核实"
        ],
        "paths": paths,
        "components": len(parts),
        "unwired": len(loose),
        "cards": cards,
    }


def dhcp(net, adj):
    fabric = path_audit.Fabric(net)
    ports = net.signals.ports
    pools = net.signals.pools
    cards = []
    off = sorted({x.device for x in pools if x.enabled is False})
    seen_relays = set()
    cache = {}
    stop = {n for n in adj if not n.startswith(("SW", "R", "FW"))}
    for i, x in enumerate(pools, 1):
        if x.enabled is False:
            continue
        ios = x.type == "IOS"
        own = {
            v.address
            for v in ports
            if v.device == x.device and v.address and not v.shutdown and not v.isolated
        }
        segment = [
            p
            for p in ports
            if x.net and p.net == x.net and p.port != "Server" and not p.isolated
        ]
        gw = [p for p in segment if x.gateway and x.gateway in [p.address, *p.virtual]]
        relays = [p for p in segment if own.intersection(p.helpers)]
        local = [p for p in segment if ios and p.device == x.device]
        entry = relays or local or gw
        evidence = [
            f"{x.device} · "
            + (
                "IOS 地址池"
                if ios
                else "Server-PT 服务" + ("已开启" if x.enabled else "开关待查")
            )
            + " · "
            + (x.net or "网段待查"),
            "网关 " + (x.gateway or "未列出") + "，DNS " + (x.dns or "未列出"),
        ]
        risks = []
        if ios:
            evidence.append(f"有 {x.excluded} 段排除地址与池重合")
            if x.gatewayExcluded:
                evidence.append("网关在排除范围内")
            elif x.gatewayExcluded is False:
                evidence.append("未见单独排除网关，需结合接口保留地址核实")
        else:
            if x.start:
                evidence.append("起始 " + x.start + "，结束 " + (x.end or "未列出"))
            if x.capacity is not None:
                evidence.append(f"最多 {x.capacity} 个地址")
        if x.enabled is None and not ios:
            risks.append("服务开关未确认")
        if x.rangeOK is False:
            risks.append("起止范围、掩码或数量不一致")
        if x.gatewayOK is False:
            risks.append("网关不在池的可用主机范围")
        if x.collision:
            risks.append("分配范围覆盖了网关或服务器自身地址")
        if not x.net:
            risks.append("缺少有效网段")
        if relays and gw and not any(p in gw for p in relays):
            evidence.append("中继接口与池中默认网关不同，需核对虚拟网关或多网关设计")

        def name(p):
            return f"{p.device} {p.port}"

        if gw:
            evidence.append("网关与 " + short([name(p) for p in gw]) + " 地址一致")
        if entry and all(p.shutdown for p in entry):
            risks.append("对应接口有 shutdown")
        if relays:
            evidence.append(
                short([name(p) for p in relays])
                + " 的 ip helper-address 指向 "
                + x.device
                + " 的接口地址"
            )
            for p in relays:
                for ip in own.intersection(p.helpers):
                    seen_relays.add((p.device, p.port, ip))
        if local:
            evidence.append("本机同网段接口 " + short([p.port for p in local]))
        pairs = []
        branch = []
        options = []
        for p in entry:
            m = re.fullmatch(r"Vlan(\d+)", p.port, re.IGNORECASE)
            if not m or p.shutdown or p.isolated:
                continue
            vid = int(m[1])
            for dev in list(fabric.ends):
                if not dev.startswith(("PC", "AP")):
                    continue
                stem, _, explicit = fabric.branch(dev, p.device, vid)
                if not stem:
                    continue
                rec = fabric.hosts[dev]
                if rec and rec[0].net and rec[0].net != x.net:
                    continue
                mode = rec[0].dhcp if rec else None
                priority = 0 if mode is True else 1 if mode is False else 2
                options.append(((not explicit, priority, len(stem)), stem, vid, mode))
        if options:
            _, branch, vid, mode = min(options, key=lambda option: option[0])
            pairs = [f"{u} — {v}" for u, v in itertools.pairwise(branch)]
            evidence.append(
                f"VLAN {vid} 的候选接入路径 "
                + " → ".join(branch)
                + "，沿途是否放行待验"
            )
            if mode is False:
                desc = f"{branch[0]} 保存的是静态地址，不能当作 DHCP 租约"
                if x.device in fabric.hosts[branch[0]][0].excludedBy:
                    desc += "，该地址位于此设备的排除范围内"
                evidence.append(desc)
            elif mode is True:
                evidence.append(
                    f"{branch[0]} 采用自动取址设置，是否收到本池应答仍待验证"
                )
            else:
                evidence.append("未确认该接入点的客户端取址方式")
        if relays:
            gateway = relays[0].device
            if gateway not in cache:
                cache[gateway] = reachable(adj, [gateway], stop)
            if x.device in cache[gateway]:
                route = trace(cache[gateway], x.device)[::-1]
                evidence.append("中继至服务器的候选路径 " + " → ".join(route))
                pairs.extend(f"{a} — {b}" for a, b in itertools.pairwise(route))
            else:
                risks.append("未读到中继至服务器的有线通路")
        if risks:
            evidence.append("需核对：" + "、".join(risks))
        why = (
            "终端广播请求地址，网关侧接口可把请求转给 "
            + x.device
            + "，服务器根据中继提供的网段信息选池。"
            if relays
            else f"{x.device} 在该网段有本地接口，可为同一广播域的终端自动分配地址。"
            if local
            else f"{x.device} 可用于自动分配地址。若客户端与它不在同一广播域，要另查客户端网关上的中继。"
        )
        why += (
            "终端还可从该池获取默认网关。"
            if x.gateway
            else "若要跨网段访问，还需核对默认网关。"
        )
        check = (
            "核对 network、default-router 和排除范围，用 show ip dhcp binding 查租约。"
            if ios
            else "在 Services → DHCP 核对开关、掩码、起始地址与数量。"
        )
        check += "在副本中另选同 VLAN 的自动取址客户端重新申请地址，对照网络设置中的地址、网关和 DNS，并在模拟模式确认谁应答。"
        cards.append(
            item(
                DHCP,
                f"{x.device} · {x.net or '池 ' + str(i)}",
                [x.device, *[p.device for p in entry[:4]], *branch],
                "。".join(evidence) + "。",
                why,
                check,
                risk=bool(risks),
                pairs=pairs,
                topic="relay" if relays else "pool",
                action="检查地址范围" if risks else "说明自动取址",
                ready=bool(x.net),
            )
        )
    # Distinguish a wrong destination from a known destination with no pool
    # for this relay. One helper can serve several different client subnets.
    owners = defaultdict(set)
    for endpoint in ports:
        if endpoint.address and not endpoint.shutdown and not endpoint.isolated:
            owners[endpoint.address].add(endpoint.device)
    for p in ports:
        pending = [ip for ip in p.helpers if (p.device, p.port, ip) not in seen_relays]
        if not pending:
            continue
        evidence, steps, targets = [], [], []
        for target in dict.fromkeys(pending):
            matches = owners[target]
            if len(matches) != 1:
                evidence.append(
                    f"中继目标 {target} 未能唯一对应工程内的可用接口，可能在工程外或地址重复。"
                )
                steps.append(
                    "先确认提供 DHCP 服务的设备地址。仅在设计明确且地址填错时，才替换该接口的中继目标。"
                )
                continue
            server = next(iter(matches))
            targets.append(server)
            pools_here = [x for x in pools if x.device == server]
            match = [x for x in pools_here if p.net and x.net == p.net]
            interface = f"{p.device} 的 {p.port}"
            prefix = f"{interface} 中继目标 {target} 与 {server} 的接口地址一致。"
            if not p.net or p.isolated:
                evidence.append(prefix + "尚不能确定客户端网段。")
                steps.append(
                    "先根据接入 VLAN 和网关接口的地址、掩码确定客户端网段，再选对应地址池。"
                )
            elif not pools_here:
                evidence.append(
                    prefix + f"未读到 {server} 的地址池记录，需确认它是否负责供址。"
                )
                steps.append(
                    "先确定供址设备和服务开关。若使用该服务器集中供址，按客户端网段设置地址池。"
                )
            elif match and all(x.enabled is False for x in match):
                evidence.append(prefix + f"读到 {p.net} 的池，但服务处于关闭状态。")
                steps.append(
                    "若此池负责供址，先确认没有其他 DHCP 服务器冲突，再启用对应服务。"
                )
            else:
                evidence.append(
                    prefix + f"已读地址池中未匹配到客户端网段 {p.net} 的可用池。"
                )
                steps.append(
                    f"先保留中继目标。若需自动取址，在 {server} 为 {p.net} 补齐或修正地址池，网关按该网段设计填写，主备网关使用虚拟地址。"
                )
        cards.append(
            item(
                DHCP,
                p.device + " · " + p.port + " 的中继目标",
                [p.device, *targets],
                "".join(evidence),
                "中继负责转交请求。服务器还需要根据客户端来源网段选择地址池。",
                "".join(dict.fromkeys(steps))
                + "在该网段用新客户端重新取址，确认收到预期服务器的 ACK，租约网段和网关均符合设计。",
                risk=True,
                topic="helper",
            )
        )
    if off:
        cards.append(
            item(
                DHCP,
                "已关闭的服务",
                off,
                "、".join(off) + " 的 DHCP 服务为关闭状态。",
                "保存的默认池不能证明设备在分配地址。",
                "先核对预期由哪台设备提供服务，再对照客户端租约。",
                ready=False,
            )
        )
    return sorted(
        cards, key=lambda c: (not c["ready"], c["risk"], c["topic"] != "relay")
    )


PROTOCOL = {
    "active": "LACP",
    "passive": "LACP",
    "auto": "PAgP",
    "desirable": "PAgP",
    "on": "静态",
}


def channels(net, adj, groups):
    ports = net.signals.ports
    index = {(p.device, p.port.lower()): p for p in ports}
    members = defaultdict(list)
    logical = {}
    for p in ports:
        if p.group:
            members[p.device, p.group].append(p)
        m = re.fullmatch(r"Port-channel(\d+)", p.port, re.IGNORECASE)
        if m:
            logical[p.device, int(m[1])] = p
    wires = defaultdict(list)
    pairs = Counter()
    for c in net.cables:
        pairs[c.pair] += 1
        for a, b, pa, pb in [(c.a, c.b, c.pa, c.pb), (c.b, c.a, c.pb, c.pa)]:
            wires[a, pa.lower()].append((b, pb.lower()))
    seen = set()
    addressed = set()
    role = {n["id"]: group["name"] for group in groups for n in group["nodes"]}
    cards = []
    for key, left in members.items():
        if key in seen:
            continue
        a, number = key
        notes = []
        lines = []
        dest = []
        right = []
        rivals = set()
        for p in left:
            links = wires[a, p.port.lower()]
            if len(links) != 1:
                notes.append("成员口与线缆无法一一对应")
                continue
            b, pb = links[0]
            if len(wires[b, pb]) != 1:
                notes.append("对端端口被重复使用")
            if b not in dest:
                dest.append(b)
            addressed.add(tuple(sorted((a, b))))
            q = index.get((b, pb))
            lines.append(f"{p.port} ↔ {b} {q.port if q else pb}")
            if not q or not q.group:
                notes.append("未读到对端成员配置")
                continue
            right.append(q)
            rivals.add((b, q.group))
            if PROTOCOL[p.mode] != PROTOCOL[q.mode]:
                notes.append("协商方式不匹配")
            elif p.mode == q.mode and p.mode in ("auto", "passive"):
                notes.append("两端都在等待对方发起协商")
        if len(dest) > 1:
            notes.append("成员通往不同设备，需核对是否统一为同一逻辑对端")
        if len(rivals) > 1:
            notes.append("对端端口分属不同组")
        if len(left) < 2:
            notes.append("本组只读到一个成员")
        keys = [key]
        if len(rivals) == 1 and len(dest) == 1:
            other = next(iter(rivals))
            if len(members[other]) != len(right):
                notes.append("两端成员不能完整配对")
            elif len(left) == len(right):
                keys.append(other)
                seen.add(other)
        all_ports = left + right + [logical[k] for k in keys if k in logical]
        if any(p.shutdown for p in all_ports):
            notes.append("接口存在 shutdown")
        settings = {p.setting for p in all_ports if p.setting}
        vlans = {v for v in settings if v.startswith("VLAN ")}
        if len(vlans) > 1 or len({"Access" if v in vlans else v for v in settings}) > 1:
            notes.append("显式端口模式或接入 VLAN 不一致")
        protocols = {PROTOCOL[p.mode] for p in left + right}
        protocol = "、".join(sorted(protocols))
        if len(protocols) > 1:
            notes.append("组内聚合方式不同")
        cmds = []
        for v in left + right:
            cmds.append(
                f"{v.device} · interface {v.port}\n channel-group {v.group} mode {v.mode}"
            )
        for k in keys:
            if k in logical:
                cmds.append(f"{k[0]} · interface {logical[k].port}")
        objs = [a, *dest]

        def impact(d, objs=objs):
            others = [n for n in adj[d] if n not in objs]
            purpose = role.get(d, "职责待核实")
            return f"{d}（{purpose}）" + (
                f"还连接 {short(others, 3)}" if others else "未见其他邻居"
            )

        zone = "，".join(impact(d) for d in objs[:2])
        if len(dest) == 1:
            b = dest[0]
            shared = [n for n in adj[a] if n in adj[b] and n.startswith("SW")]
            if shared:
                zone += "。共同相邻的交换机有 " + short(shared)
        evidence = f"{a} 第 {number} 组 · {protocol} · {len(left)} 个成员。" + (
            "；".join(lines[:8]) + "。" if lines else ""
        )
        if notes:
            evidence += "需核对：" + "、".join(dict.fromkeys(notes)) + "。"
        else:
            evidence += "两端成员与模式可配对，运行状态待测。"
        reason = (
            zone
            + "。"
            + ("若能成组，" if notes else "设计意图可能是")
            + "让分支之间的多条流分担带宽，成员中断时由余下链路承载。单条流不保证提速，整台设备故障仍需其他路径。"
        )
        cards.append(
            item(
                BUNDLE,
                " ↔ ".join(objs[:3]) + f" · {protocol}",
                objs,
                evidence,
                reason,
                "两端查看 show etherchannel summary，核对成员是否捆绑、逻辑口和 VLAN 是否一致。在副本断开一根成员线，观察同一业务并恢复。",
                risk=bool(notes),
                commands=cmds,
                pairs=[f"{a} — {b}" for b in dest],
                topic="group" if not notes else "partial",
            )
        )
    for pair, count in pairs.items():
        if count < 2 or pair in addressed:
            continue
        a, b = pair
        cards.append(
            item(
                BUNDLE,
                f"{a} ↔ {b} · {count} 条线",
                pair,
                f"{a} 与 {b} 并行接线，未匹配到这些端口上的 channel-group 配置。",
                "多条物理线可能独立使用、作为备用或受生成树控制，不能直接算作带宽叠加。",
                "先核对线缆两端接口，再查看 show etherchannel summary 和 show spanning-tree。",
                pairs=[f"{a} — {b}"],
                topic="parallel",
            )
        )
    for (a, num), p in logical.items():
        if (a, num) not in members:
            cards.append(
                item(
                    BUNDLE,
                    f"{a} · {p.port}",
                    [a],
                    f"{a} 有逻辑口 {p.port}，未找到对应成员。",
                    "仅有逻辑接口不能说明哪些物理链路一起工作。",
                    "核对该设备的成员口和对端配置。",
                    risk=True,
                    ready=False,
                )
            )
    return cards


def install(s, net):
    devices = {d.id: d for d in net.devices}
    adj = {k: {} for k in devices}
    for c in net.cables:
        adj[c.a][c.b] = adj[c.b][c.a] = True
    view = structure(net, s, adj, devices)
    cards = view["cards"]
    cards.extend(dhcp(net, adj))
    cards.extend(channels(net, adj, view["roles"]))
    warnings = sum(c["risk"] for c in cards)
    view.update(
        counts={
            "devices": len(devices),
            "links": len(net.cables),
            "neighbors": len(s["network"]["links"]),
        },
        warnings=warnings,
        verdict=(
            "建议优先核对配置"
            if any(x["risk"] and x["kind"] != STRUCT for x in cards)
            else "分层有依据，可靠性待核实"
            if warnings and any(r["nodes"] for r in view["roles"][1:3])
            else "需结合业务目标核实"
            if warnings or not view["roles"][1]["nodes"]
            else "分支组织基本合理，运行效果待测"
        ),
    )
    if net.simulation:
        from . import simulation

        view["simulation"] = simulation.describe(net)
        s["simulation_cases"] = simulation.review(net)
    s["overview"] = view
    # Keep material indices stable, even when students append a correction.
    for kind in (DHCP, BUNDLE, STRUCT):
        choices = [
            c
            for c in cards
            if c["kind"] == kind
            and c["ready"]
            and (kind != STRUCT or c["topic"] == "cut")
        ]
        for c in choices[:2]:
            facts = s["project"]["facts"]
            facts.append(
                {
                    "location": "工程核对 · " + c["title"],
                    "kind": "原文",
                    "detail": kind + " · " + c["evidence"],
                }
            )
            c["ref"] = len(facts)


def lesson(c, allowed):
    return next((k for k in LESSONS[c["kind"]] if k in allowed), None)


def directions(s, allowed, selected):
    extra = []
    seen = set()
    for i, c in enumerate(s["overview"]["cards"], 1):
        key = lesson(c, allowed)
        if not c.get("ref") or not key:
            continue
        if c["kind"] == STRUCT and c["topic"] != "cut":
            continue
        kind = c["kind"]
        priority = (
            {DHCP: 0, BUNDLE: 1, STRUCT: 2}[kind] if c["topic"] != "parallel" else 3
        )
        choice = {
            "lesson": key,
            "ref": c["ref"],
            "anchor": c["devices"][0],
            "focus": kind,
            "mechanism": i,
        }
        extra.append((kind in seen, priority, i, choice))
        seen.add(kind)
    extra = [v[-1] for v in sorted(extra)]
    n = min(
        3,
        len(
            {
                t["structure"]["target"]
                for t in selected
                if t["structure"]["target"] != "接入位置"
            }
        ),
    )
    return selected[:n] + extra + selected[n:]


def get_card(s, t):
    return s["overview"]["cards"][t["mechanism"] - 1]


def context(s, t=None, message=""):
    v = s.get("overview")
    if not v:
        return {}
    allowed = s.get("scope") or syllabus.CORE
    items = [c for c in v["cards"] if lesson(c, allowed)]
    row = get_card(s, t) if t and t.get("mechanism") else None
    ids = set(aliases(message))
    kind = (
        DHCP
        if re.search("dhcp|取址|分配地址|中继|地址池", message, re.IGNORECASE)
        else BUNDLE
        if re.search("聚合|集合|lacp|pagp|channel|捆绑|多条线", message, re.IGNORECASE)
        else None
    )
    if not message and not ids and t and t.get("structure"):
        ids.add(t["structure"]["device"])

    def score(c):
        return (
            int(kind == c["kind"]),
            len(ids.intersection(c["devices"])),
            int(c is row),
            int(c["ready"]),
            int(c["topic"] in ("group", "relay")),
        )

    if kind or ids or row:
        pool = items
        if message and ids:
            pool = [c for c in pool if ids.issubset(c["devices"])]
            row = None
        best = max(pool, key=score, default=None)
        if (
            best
            and (not kind or best["kind"] == kind)
            and (message or row or ids.intersection(best["devices"]))
        ):
            row = best
        elif kind:
            row = None
    d = {"counts": v["counts"], "components": v["components"], "unwired": v["unwired"]}
    if set(topology.STRUCTURE).intersection(allowed):
        d.update(
            design=v["design"],
            verdict=v["verdict"],
            paths=v["paths"],
            roles={r["name"]: [n["id"] for n in r["nodes"]] for r in v["roles"]},
        )
    if row:
        d["focus"] = {**row, "commands": row["commands"][:8]}
    if kind and not row:
        d["missing"] = "没有可匹配的工程配置，请说明缺少什么证据。"
    d["checks"] = (
        []
        if message and (ids or kind)
        else [
            {k: c[k] for k in ("title", "evidence", "check")}
            for c in [
                next((x for x in items if x["kind"] == k and x is not row), None)
                for k in (STRUCT, DHCP, BUNDLE)
            ]
            if c
        ]
    )
    return {"whole_network": d}


def objective(s, meta, level):
    c = get_card(s, meta)
    label = short(c["devices"], 2) if c["kind"] == BUNDLE else c["devices"][0]
    what = {
        DHCP: "如何给终端自动分配地址",
        BUNDLE: "为何在这两台设备之间考虑聚合",
        STRUCT: "哪些终端依赖这台设备",
    }[c["kind"]]
    if c["topic"] in ("parallel", "partial"):
        what = "如何判断多条线能否一起工作，不假设已经聚合"
    if c["topic"] == "helper":
        what = "转发取址请求的用途"
    return f"用 {label} 定位本工程。针对{what}。" + (
        "只问一个简单作用，不考协议和命令。"
        if level == 0
        else "只问一个设计理由或验证动作。"
        if level == 1
        else "假设一处状态改变，只问一个影响。"
    )


def worksheet(s, meta, avoid):
    c = get_card(s, meta)
    a = c["devices"][0]
    if c["kind"] == DHCP:
        if c["topic"] == "helper":
            asks = [
                f"{a} 帮终端转发取址请求有什么用",
                f"为什么让 {a} 转发取址请求",
                f"若 {a} 不转发请求，取址会受什么影响",
            ]
        else:
            asks = [
                f"{a} 的 DHCP 能帮终端做什么",
                f"怎么验证终端从 {a} 获得了地址",
                f"若 {a} 暂停 DHCP，新终端会受什么影响",
            ]
        asks.extend(
            [
                f"有了 {a} 的 DHCP，电脑能少填什么",
                f"用 {a} 自动取址有什么好处",
                f"怎么检查 {a} 分配的地址",
            ]
        )
        hint = "想想新电脑接入时，哪些参数原本需要自己填写。"
    elif c["kind"] == BUNDLE:
        label = " 和 ".join(c["devices"][:2])
        if c["topic"] == "group":
            asks = [
                f"{label} 做链路聚合有什么好处",
                f"怎么验证 {label} 的链路聚合",
                f"若 {label} 间断一根线，先检查什么",
            ]
        else:
            asks = [
                f"{label} 的多条线为何要核对两端设置",
                f"怎么检查 {label} 的聚合状态",
                f"若 {label} 的线无法成组，先检查什么",
            ]
        asks.extend(
            [
                f"{label} 把链路合在一起有什么用",
                f"{label} 的聚合有什么好处",
                f"如何检查 {label} 的成员端口",
            ]
        )
        hint = "想想几条线分别使用和作为一个逻辑接口使用的区别。"
    else:
        b = c["devices"][1]
        target = "服务器" if "服务器" in c["title"] else "路由器或防火墙"
        asks = [
            f"在这段连线中，{a} 对 {b} 接入{target}有什么用",
            f"为什么要给 {a} 考虑备用路径",
            f"若 {a} 停机，{b} 的通信会受什么影响",
            f"{b} 为什么依赖 {a}",
            f"如何验证 {a} 有备用路径",
        ]
        hint = "沿终端到目标的连线走一遍，看看能不能绕开它。"
    used = {t["question"] for t in s["turns"]} | {
        avoid,
        s.get("rewrite", {}).get("question"),
    }
    for j in [meta["tier"] if meta["index"] == 1 else 1, 3, 4, 0, 1]:
        q = asks[j] + "？"
        if q not in used:
            return {"question": q, "hint": hint, "ref": meta["ref"], "change": ""}
    return None


def grade(s, t, out):
    c = get_card(s, t)
    # Match only affirmative claims. "不一定翻倍" is a correct qualification.
    answer = re.sub(
        r"(?:并非|并不|不|未必|不能说|不是说|不能保证)(?:一定|必然|肯定|直接|就是)",
        "未必",
        t["answer"],
    )
    error = ""
    if c["kind"] == BUNDLE and re.search(
        "单(个|条)?(流|连接|下载).{0,8}(必然|一定|肯定|直接).{0,5}(翻倍|加倍|叠加)|两(条|根)线.{0,4}(一定|就是|必然).{0,4}聚合",
        answer,
    ):
        error = "多条线不能证明已捆绑。聚合可以分担多条流，单条流不一定提速。"
    if c["kind"] == DHCP and re.search(
        "(配了|配置了|有了|只要有).{0,8}(地址池|DHCP).{0,5}(一定|肯定|必然).{0,8}(成功|取到|获取|拿到|分到)",
        answer,
        re.IGNORECASE,
    ):
        error = "配置只说明设计意图，还要检查终端实际租约。"
    if error and not t.get("skip"):
        out.update(
            status="需修正",
            action="推进" if t.get("depth") else "追问",
            comment=error,
            gap="再说一个能实际检查的结果。",
            quote="",
        )
    t["reference"].update(example=c["why"], verify=c["check"])


_DEVICE = r"(?<![A-Z0-9])(?:SW|SRV|AP|PC|FW|R|DEV|WAN)[0-9]+(?![A-Z0-9])"


def aliases(text):
    return list(dict.fromkeys(re.findall(_DEVICE, text.upper())))


def query(s, text, previous):
    """Answer a named path or device query. Only graph identifiers survive a follow-up."""
    ids = aliases(text)
    if not ids:
        if re.search(
            "哪.{0,5}(核心|汇聚|接入)|分层|核心层|汇聚层|接入层|整网|网络结构|设计.{0,5}合理",
            text,
        ):
            v = s["overview"]
            evidence = "。".join(
                g["name"]
                + "候选有 "
                + short([n["id"] for n in g["nodes"]], 6)
                + "。"
                + g["meaning"]
                for g in v["roles"]
                if g["nodes"] and g["name"] != "待核实"
            )
            return {"result": v["verdict"] + "。" + v["rationale"] + evidence}
        return {}
    adj = {d["id"]: {} for d in s["packet"]["devices"]}
    for wire in s["packet"]["cables"]:
        a, b = wire["a"], wire["b"]
        adj[a][b] = adj[b][a] = True
    missing = [k for k in ids if k not in adj]
    if missing:
        return {
            "result": "工程摘要中没有 "
            + short(missing)
            + "。请先对照工程明细中的代号。",
            "missing": True,
        }
    stop = {n for n in adj if not n.startswith(("SW", "FW", "R"))}
    failed = re.search(
        "("
        + _DEVICE
        + ")\\s*(?:停|断电|宕|故障|失效|坏|关机|瘫痪)|(?:移除|关掉|断开|关闭|绕开|绕过)\\s*("
        + _DEVICE
        + ")",
        text.upper(),
    )
    removed = (failed[1] or failed[2]) if failed else ""
    targets = [k for k in ids if k != removed]
    if (
        removed
        and not targets
        and len(previous) == 2
        and not re.search("更正|撤回|纠正", text)
    ):
        targets = previous
    if len(targets) == 2 and (
        removed
        or re.search(
            "经过|路径|业务|通信|连接|连通|几跳|哪条|之间|怎么走|访问|到|绕|直连|相连",
            text,
        )
    ):
        a, b = targets
        before = reachable(adj, [b], stop)
        if a in before:
            result = "一条候选物理路径为 " + " → ".join(trace(before, a)) + "。"
        else:
            result = f"已读有线图中找不到 {a} 到 {b} 的路径。"
        if removed:
            after = reachable(adj, [b], stop, removed)
            if removed in targets:
                result += "停用的是路径端点，不能绕过端点继续同一通信。"
            elif a in after:
                result += (
                    f"移除 {removed} 后，仍有候选路径 "
                    + " → ".join(trace(after, a))
                    + "。"
                )
            else:
                result += f"移除 {removed} 后，图上找不到这两个端点间的路径。"
        return {"endpoints": targets, "result": result + "请在模拟模式核对实际转发。"}
    if removed and not targets:
        clients = {n for n in adj if n.startswith(("PC", "AP"))}
        impact = []
        for prefix, goal in [(("SRV",), "服务器"), (("FW", "R"), "路由器或防火墙")]:
            roots = [n for n in adj if n.startswith(prefix)]
            if not roots:
                continue
            before = reachable(adj, roots, stop)
            after = reachable(adj, [k for k in roots if k != removed], stop, removed)
            lost = [
                n
                for n in adj
                if n in clients and n in before and n not in after and n != removed
            ]
            impact.append(
                f"失去通往任一{goal}有线候选路径的终端或 AP 有 {len(lost)} 台"
                + ("，如 " + short(lost) if lost else "")
            )
        if impact:
            return {
                "result": f"在图上移除 {removed} 后，"
                + "。".join(impact)
                + "。此检查不代表实际切换结果。"
            }
    explanations = []
    for k in ids[:3]:
        r = next(
            (
                (g["name"], n)
                for g in s["overview"]["roles"]
                for n in g["nodes"]
                if n["id"] == k
            ),
            None,
        )
        if r:
            explanations.append(
                f"{k} 的分层判断为{r[0]}，{r[1]['basis']}。"
                + (r[1]["config"] + "。" if r[1]["config"] else "")
            )
        else:
            explanations.append(
                k
                + (
                    " 直连 " + short(list(adj[k])) + "。"
                    if adj[k]
                    else " 未读到有线邻居。"
                )
            )
    return {"result": "".join(explanations)}


def discussion(s, t, message, memory):
    if not s.get("overview"):
        return {}
    last = memory.get("endpoints", [])
    if not aliases(message) and not re.search("更正|撤回|纠正", message):
        if last and re.search("绕行|换条|还能|还有其他|这两|这条", message):
            message += " " + " ".join(last)
        elif re.search("命令|为什么|它们|这两|这台|怎么配|怎么做|这些", message) and (
            previous := memory.get("focus")
        ):
            message += " " + previous
    data = context(s, t, message)
    view = data["whole_network"]
    if set(topology.STRUCTURE).intersection(s.get("scope") or syllabus.CORE):
        lookup = query(s, message, last)
        if lookup:
            view["lookup"] = lookup
    return data


def reply_for(view, student):
    query = view.get("lookup", {})
    focus = view.get("focus", {})
    if query.get("missing"):
        return query["result"]
    if view.get("missing"):
        return view["missing"]
    if query and (
        not focus
        or not re.search(
            "聚合|集合|中继|地址池|DHCP|LACP|PAgP|命令|配置|怎么配|怎么做|这两",
            student,
            re.IGNORECASE,
        )
    ):
        return query["result"]
    if focus and re.search(
        r"聚合|集合|中继|地址池|DHCP|LACP|PAgP|命令|如何配置|怎么配|为什么|怎么做",
        student,
        re.IGNORECASE,
    ):
        reply = focus["evidence"] + " " + focus["why"] + " " + focus["check"]
        if focus["commands"] and re.search("命令|设置|配置|怎么做", student):
            reply += "\n工程摘录\n" + "\n".join(focus["commands"][:6])
        return reply[:1100]
    return ""
