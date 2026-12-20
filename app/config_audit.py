"""Static, pseudonymized network checks. Does not infer runtime convergence.

Each finding has independent evidence and a falsifiable verification step.
Unknown switch settings are preserved as possibilities in reachability checks.
"""

import re
from collections import Counter, defaultdict, deque

from . import path_audit, simulation
from .packet import Network
from .path_audit import allows as _allows

IP = "IP 地址规划"
L2 = "VLAN 与交换"
RT = "路由与转发"


def _vlan(p):
    if p.vlan:
        return p.vlan
    m = re.fullmatch(r"Vlan(\d+)", p.port, re.IGNORECASE)
    return int(m[1]) if m and 1 <= int(m[1]) <= 4094 else None


def _access(mode):
    return int(mode[5:]) if mode.startswith("VLAN ") else None


def _capacity(net):
    if not net:
        return None
    prefix = int(net.split("/")[1])
    # /31 and /32 are meaningful for point-to-point and host addresses.
    return (1 << (32 - prefix)) - (2 if prefix < 31 else 0)


def _ports(cfg):
    return [
        {
            "device": p.device,
            "port": p.port,
            "net": p.net,
            "address": p.address,
            "capacity": _capacity(p.net),
            "vlan": _vlan(p),
            "shutdown": p.shutdown,
            "virtual": p.virtual,
            "isolated": p.isolated,
        }
        for p in cfg.ports
        if p.port != "Server" and p.address
    ]


def _list(values, n=4):
    values = list(dict.fromkeys(values))
    return "、".join(values[:n]) + (" 等" if len(values) > n else "")


def _interface(p):
    return f"{p.device} {p.port}"


def _addresses(net, segments, add):
    cfg = net.signals
    connections = defaultdict(list)
    for wire in net.cables:
        for host, sw, mode in [(wire.a, wire.b, wire.mb), (wire.b, wire.a, wire.ma)]:
            if host.startswith(("PC", "SRV")) and sw.startswith("SW"):
                connections[host].append((sw, _access(mode)))
    hosts = []
    occupants = defaultdict(list)
    networks = defaultdict(list)
    vlans = defaultdict(set)
    for p in cfg.ports:
        if not p.address or p.isolated or p.port == "Server":
            continue
        label = _interface(p)
        if not p.shutdown:
            occupants[p.address].append((p.device, label, p.net))
            if p.net:
                networks[p.net].append(p.device)
                if _vlan(p):
                    vlans[p.net].add(_vlan(p))
        if p.boundary or p.badMask:
            why = "掩码不连续或无法解析" if p.badMask else "使用了网络地址或广播地址"
            add(
                "IP-01",
                "风险" if p.badMask else "问题",
                IP,
                f"{label} 的接口地址需更正",
                f"{p.address} {p.net}，{why}。",
                "该地址不能作为普通子网的有效主机地址。",
                "对照地址表和子网掩码，改用可用主机地址。",
                "查看实际接口的 IP、掩码和状态。",
                [p.device],
            )
    counts = Counter(h.device for h in cfg.hosts)
    linked = Counter(d for wire in net.cables for d in (wire.a, wire.b))
    for h in cfg.hosts:
        multi = counts[h.device] > 1 or linked[h.device] > 1
        one = [] if multi else connections[h.device]
        access, vlan = one[0] if len(one) == 1 else ("", None)
        hosts.append({**h.model_dump(), "vlan": vlan, "switch": access})
        if not h.address:
            continue  # A DHCP client can be saved without a lease.
        occupants[h.address].append((h.device, h.device, h.net))
        if h.net:
            networks[h.net].append(h.device)
            if vlan:
                vlans[h.net].add(vlan)
        if h.boundary or h.badMask:
            why = "子网掩码待核实" if h.badMask else "地址落在网络或广播边界"
            add(
                "IP-02",
                "风险" if h.badMask or h.dhcp else "问题",
                IP,
                f"{h.device} 地址与掩码不匹配",
                f"{h.address} {h.net}，{why}。",
                "普通终端使用该地址可能无法正常通信。",
                "在本机核对终端掩码和地址，若为自动取址还要查地址池。",
                "重新查看终端 IP 参数并测试网关。",
                [h.device],
            )
        if (
            not multi
            and h.gateway
            and (h.gateway == h.address or (h.gatewayOK is False and not h.badMask))
        ):
            why = "与自身地址相同" if h.gateway == h.address else "不在该网段的可用范围"
            add(
                "IP-03",
                "风险" if h.dhcp else "问题",
                IP,
                f"{h.device} 的默认网关不匹配",
                f"{h.device} 使用 {h.address} {h.net}，网关 {h.gateway} {why}。",
                "终端跨网段通信可能失败。",
                (
                    f"对照 VLAN {vlan} 的地址规划，核对终端 IP、掩码和网关。"
                    if vlan
                    else "核对终端 IP、掩码和网关。"
                ),
                "在终端的网络设置中核对掩码和默认网关，再从其他网段测试到该终端的业务。",
                [h.device],
            )
    for address, seen in occupants.items():
        if len(seen) < 2:
            continue
        add(
            "IP-04",
            "风险",
            IP,
            f"{address} 在多处出现",
            f"{_list(n for _, n, _ in seen)} 记录了相同地址 {address}。",
            "若位于同一通信域且同时使用，可能造成地址冲突。",
            "核对独立路由域、虚拟地址、租约是否过期及接口状态。只调整确实冲突的静态地址。",
            "分别核对当前地址和网关 ARP 表，检查地址与设备的对应关系。",
            [d for d, _, _ in seen],
        )
    for overlap in cfg.overlaps:
        a, b = overlap.a, overlap.b
        if not networks[a] or not networks[b]:
            continue
        add(
            "IP-05",
            "风险",
            IP,
            f"{a} 与 {b} 的地址范围相交",
            f"{a} 见于 {_list(networks[a])}，{b} 见于 {_list(networks[b])}。两者来自接口或主机掩码。",
            "同一路由域内可能出现子网边界矛盾或终端对本地范围判断不一致。",
            "先确认两者是否属独立网络，再核对掩码及各 VLAN 的规划边界。",
            "对照接口和终端参数，核实各网关实际连接的网段。",
            networks[a] + networks[b],
        )
    for subnet, vnums in vlans.items():
        if len(vnums) > 1:
            add(
                "IP-06",
                "风险",
                IP,
                f"{subnet} 对应多个 VLAN",
                f"{_list(networks[subnet])} 的接口或接入配置涉及 VLAN {_list(map(str, sorted(vnums)))}。",
                "若这些 VLAN 相互隔离却使用同一子网，终端可能在本地寻找本应跨网段的目标。",
                "核对是否有二层延伸、VLAN 映射或独立路由域。对需要路由互通的独立业务网段分别规划。",
                "对照 VLAN 表和网关路由表，再用两台不同区域的终端互测。",
                networks[subnet],
            )
    # Count distinct addresses actually observed, not every device in a drawing.
    for seg in segments:
        subnet = seg["net"]
        if subnet and not seg["isolated"]:
            seg["observed"] = len(
                {
                    addr
                    for addr, items in occupants.items()
                    if any(n == subnet for _, _, n in items)
                }
            )
    return hosts


def _switching(net, hosts, segments, add):
    cfg = net.signals
    by_key = {(p.device, p.port.lower()): p for p in cfg.switchports}
    group = {(p.device, p.port.lower()): p.group for p in cfg.ports if p.group}

    def policy(device, port):
        key = device, port.lower()
        p = by_key.get(key)
        # Logical interface settings may be inherited by all members.
        agg = (
            by_key.get((device, "port-channel" + str(group[key])))
            if key in group
            else None
        )
        return (
            (agg.allowed if agg else "") or (p.allowed if p else ""),
            (agg.native if agg else None) or (p.native if p else None),
            bool((agg and agg.trunk) or (p and p.trunk)),
        )

    edges = defaultdict(list)
    for wire in net.cables:
        a, b = wire.a, wire.b
        if not (a.startswith("SW") and b.startswith("SW")):
            continue
        left, na, ta = policy(a, wire.pa)
        right, nb, tb = policy(b, wire.pb)
        ta = ta or wire.ma == "Trunk"
        tb = tb or wire.mb == "Trunk"
        desc = f"{a} {wire.pa} ↔ {b} {wire.pb}"
        if ta and tb and na and nb and na != nb:
            add(
                "L2-01",
                "风险",
                L2,
                "Trunk 两端的本征 VLAN 不同",
                f"{desc} 分别配置了 VLAN {na} 和 VLAN {nb}。",
                "无标签流量可能在两端被归入不同业务区域。",
                "核对是否采用有意映射，两端按设计统一 Native VLAN。",
                "在两端用 show interfaces trunk 对比本征 VLAN。",
                [a, b],
            )
        if ta and wire.mb == "Access" or tb and wire.ma == "Access":
            add(
                "L2-02",
                "风险",
                L2,
                "交换机互联端口模式不同",
                f"{desc} 一端为 Trunk，另一端为 Access。",
                "带标签的业务可能无法通过。",
                "按需要承载的 VLAN 数量核对两端模式。",
                "对比互联端口 switchport 模式，并分别验证所需业务。",
                [a, b],
            )
        if ta and tb and left and right:
            diff = [
                v
                for v in sorted({s["vlan"] for s in segments if s["vlan"]})
                if _allows(left, v) != _allows(right, v)
            ]
            if diff:
                add(
                    "L2-03",
                    "风险",
                    L2,
                    "Trunk 两端的显式放行列表不同",
                    f"{desc} 对 VLAN {_list(map(str, diff))} 的放行设置不同。",
                    "这些 VLAN 若要经过此链路，双端配置需要匹配。",
                    "先核实哪些业务确实要经过，再只放行必要的 VLAN。",
                    "用 show interfaces trunk 对照两端与生成树转发状态。",
                    [a, b],
                )
        edge = (left if ta else "", right if tb else "", desc)
        edges[a].append((b, *edge))
        edges[b].append((a, *edge))
    # Traverse an optimistic graph. Missing allowed lists, STP and operational
    # state cannot prove a failure. A cut is reported only for explicit lists.
    visited = set()
    for h in hosts:
        src, v = h["switch"], h["vlan"]
        if not src or not v or (src, v) in visited:
            continue
        visited.add((src, v))
        targets = {
            s["device"]
            for s in segments
            if s["vlan"] == v
            and not s["isolated"]
            and not s["shutdown"]
            and s["device"].startswith("SW")
            and (not h["gateway"] or h["gateway"] in [s["address"], *s["virtual"]])
        }
        if not targets or src in targets:
            continue

        def walk(respect, source=src, vlan=v):
            q = deque([source])
            seen = {source}
            blocked = []
            while q:
                node = q.popleft()
                for name, left, right, desc in edges[node]:
                    if name in seen:
                        continue
                    if respect and (
                        not _allows(left, vlan) or not _allows(right, vlan)
                    ):
                        blocked.append(desc)
                        continue
                    q.append(name)
                    seen.add(name)
            return seen, blocked

        passing, blocked = walk(True)
        if not blocked or targets & passing or not targets & walk(False)[0]:
            continue
        add(
            "L2-04",
            "风险",
            L2,
            f"VLAN {v} 的候选上联受限",
            f"{h['device']} 连接 {src}。前往 {_list(sorted(targets))} 的已识别交换路径均受到显式放行列表限制，先查 {_list(blocked, 2)}。",
            "该接入分支可能到不了相应的三层接口。",
            "核对业务网关及沿途设备，只在需要的链路放行该 VLAN。",
            "逐跳检查 show interfaces trunk 和生成树状态，在模拟模式观察网关响应。",
            [h["device"], src, *sorted(targets)],
        )


def _routing(net, add):
    cfg = net.signals
    ports = {
        (p.device, p.port.lower()): p
        for p in cfg.ports
        if p.port != "Server" and not p.isolated
    }
    owners = defaultdict(list)
    for p in ports.values():
        if p.address:
            owners[p.address].append(p)
    routes = []
    # Require a unique peer on the actual link before inferring mutual hops.
    links = {
        (a, pa.lower(), b, pb.lower())
        for w in net.cables
        for a, pa, b, pb in ((w.a, w.pa, w.b, w.pb), (w.b, w.pb, w.a, w.pa))
    }
    next_hops = {}
    local = {(p.device, p.net) for p in ports.values() if p.net and not p.shutdown}
    for r in cfg.routes:
        d = r.device
        via = ports.get((d, r.port.lower()))
        direct = [ports[(d, k.lower())] for k in r.direct if (d, k.lower()) in ports]
        dest = "默认路由" if r.net == "default" else f"到 {r.net} 的静态路由"
        src = (
            f"{d} {dest}"
            + (" 指向 " + r.hop if r.hop else "")
            + (" 出口 " + r.port if r.port else "")
        )
        peers = sorted(
            {
                p.device
                for p in owners[r.hop]
                if p.device != d and p.net and p.net in {x.net for x in direct}
            }
        )
        status = (
            "直连网段候选"
            if direct
            else "仅指定出接口"
            if not r.hop
            else "下一跳需要解析"
        )
        if r.port.lower() == "null0":
            status = "丢弃路由"
        elif r.misaligned:
            status = "目的网络需核对"
            add(
                "RT-01",
                "风险",
                RT,
                f"{d} 路由目标边界需核对",
                src + "，目的地址含有主机位。",
                "目的掩码可能与规划前缀不符。",
                "重新计算目的网段并对照路由命令。",
                "查看运行路由表中实际安装的前缀。",
                [d],
            )
        elif r.hop and any(p.device == d for p in owners[r.hop]):
            status = "下一跳指回本机"
            add(
                "RT-02",
                "问题",
                RT,
                f"{d} 静态路由的下一跳指向本机",
                src + "，该地址已配置在本机接口上。",
                "不能依靠本机地址把该流量转交邻居。",
                "核对设计中的下一跳设备和互联接口地址。",
                "对照 show ip interface brief 与 show ip route，再验证对端和返回路径。",
                [d],
            )
        elif (via and via.shutdown) or (direct and all(p.shutdown for p in direct)):
            status = "出口配置关闭"
            add(
                "RT-03",
                "风险",
                RT,
                f"{d} 静态路由涉及已关闭接口",
                src + "，已读候选接口存在 shutdown。",
                "该方向可能无法转发，也可能是预留的备用路由。",
                "确认接口是否计划投入使用，再检查地址和启用状态。",
                "比较 show ip interface brief 与 show ip route 中的实际出接口。",
                [d],
            )
        elif r.hop and not direct:
            status = "可能递归解析" if r.recursive else "下一跳需验证"
            via_text = (
                "，可进一步核对 " + _list(r.recursive) + " 的递归解析"
                if r.recursive
                else ""
            )
            add(
                "RT-04",
                "待验证",
                RT,
                f"{d} 下一跳需要进一步解析",
                src + "，未匹配已读取的本机直连网段" + via_text + "。",
                "动态学习或其他路由可能提供递归路径，缺少直连证据无法断言转发失败。",
                "在原设备查看下一跳所匹配的实际路由，再检查返回路径。",
                "用 show ip route 核实下一跳对应前缀和出接口，并测试目标业务。",
                [d],
            )
        elif (
            r.port
            and r.hop
            and direct
            and not any(p.port.lower() == r.port.lower() for p in direct)
        ):
            status = "出接口需核对"
            add(
                "RT-05",
                "风险",
                RT,
                f"{d} 指定的出口与下一跳网段不一致",
                src + "，下一跳位于 " + _list(p.port for p in direct) + " 的网段。",
                "指定接口可能与实际到达下一跳的方向不符。",
                "核对指定出口和对端设备互联地址。",
                "对照路由表与接口表检查实际转发方向。",
                [d],
            )
        elif not r.hop and "ethernet" in r.port.lower():
            add(
                "RT-06",
                "优化",
                RT,
                f"{d} 的静态路由只指定了以太网出接口",
                src + "，未给出下一跳。",
                "在多点以太网中可能增加地址解析开销。",
                "确认对端和链路类型，按需明确下一跳地址。",
                "检查 ARP 表和目标网段的实际路由。",
                [d],
            )
        if (
            status == "直连网段候选"
            and r.distance < 255
            and len(peers) == 1
            and len(owners[r.hop]) == 1
            and (d, r.net) not in local
        ):
            peer = owners[r.hop][0]
            if not peer.shutdown and any(
                not p.shutdown
                and p.net == peer.net
                and (not r.port or p.port.lower() == r.port.lower())
                and (d, p.port.lower(), peer.device, peer.port.lower()) in links
                for p in direct
            ):
                next_hops[(d, peer.device, r.net)] = r.hop
        routes.append({**r.model_dump(), "peers": peers, "status": status})
    observed = simulation.sampled_static_hops(net)
    for (d, peer, subnet), hop in next_hops.items():
        back = next_hops.get((peer, d, subnet))
        if back and d < peer:
            label = "默认路由" if subnet == "default" else f"到 {subnet} 的静态路由"
            both = (d, subnet, hop) in observed and (peer, subnet, back) in observed
            sample = "独立仿真路由表也有这两条记录。" if both else ""
            add(
                "RT-07",
                "风险",
                RT,
                f"两台设备的{label}互指",
                f"{d} 指向 {peer} 的 {hop}，{peer} 指回 {d} 的 {back}。" + sample,
                "同一目标在两端都选中这两条路由时，报文才可能往返。命中更具体路由的业务仍可能正常。",
                "选一个目标地址，在两端用 show ip route 核对最长匹配与下一跳。",
                "检查同一目标的逐跳路径能否重复回到这两台设备。仅超时不足以认定存在环路。",
                [d, peer],
            )
    areas = defaultdict(set)
    unmatched = defaultdict(int)
    for s in cfg.speakers:
        if not s.ports:
            unmatched[s.device, s.protocol] += 1
        if s.protocol == "OSPF" and s.area is not None:
            for name in s.ports:
                areas[s.device, name.lower()].add(s.area)
    for (device, protocol), n in unmatched.items():
        add(
            "RT-08",
            "待验证",
            RT,
            f"{device} 的 {protocol} 参与范围待核实",
            f"{n} 条配置未匹配到已读的本地三层接口。",
            "可能是接口地址缺失、预留网段或选择范围不匹配，不能据此认定没有学到路由。",
            "核对协议的 network 语句与当前接口地址，OSPF 还要检查区域。",
            "查看 show ip protocols 与 show ip route；若使用 OSPF，再查看邻居表。",
            [device],
        )
    for wire in net.cables:
        a, b = (wire.a, wire.pa.lower()), (wire.b, wire.pb.lower())
        pa, pb = ports.get(a), ports.get(b)
        if not pa or not pb or pa.shutdown or pb.shutdown or not pa.net or not pb.net:
            continue
        if pa.net != pb.net:
            add(
                "RT-09",
                "风险",
                RT,
                "直连接口的地址范围不同",
                f"{_interface(pa)} 为 {pa.net}，{_interface(pb)} 为 {pb.net}。",
                "若两端需要直接建立三层邻接，地址或掩码不一致可能影响通信。",
                "核对该链路是否为常规 IP 互联，串口和特殊点到点设计单独确认。",
                "对比接口掩码，并验证互联对端和路由邻居。",
                [pa.device, pb.device],
            )
        elif areas[a] and areas[b] and areas[a].isdisjoint(areas[b]):
            add(
                "RT-10",
                "风险",
                RT,
                "直连两端 OSPF 区域不同",
                f"{_interface(pa)} 匹配区域 {sorted(areas[a])}，{_interface(pb)} 匹配区域 {sorted(areas[b])}。",
                "若计划在这条链路建立 OSPF 邻居，区域不匹配会影响邻接。",
                "核对两端实际参与的接口及区域，不要求本地进程号相同。",
                "对照 show ip ospf interface、show ip ospf neighbor 和路由表。",
                [pa.device, pb.device],
            )
    return routes


def _course_checks(net, add):
    for r in net.signals.courseChecks:
        d = r.device
        if r.fallback and (not r.local or not r.radius):
            add(
                "AAA-FALLBACK",
                "待验证",
                "AAA",
                f"{d} · 核对 RADIUS 与本地后备",
                f"含本地后备的 RADIUS 登录列表 {r.fallback} 条，已读服务器声明 {r.radius} 条、本地账户声明 {r.local} 条。",
                "保存的声明不能证明后备登录可用。认证被拒绝与服务器无响应是两种情况。",
                "在工程副本核对登录列表、服务器与本地后备是否配套。",
                "保留当前管理会话，在实验副本分别验证正常认证与服务器无响应时的后备行为。",
                [d],
            )
        items = [
            ("AAA 列表", r.lists),
            ("地址池", r.pools),
            ("转换集", r.transforms),
            ("动态映射", r.dynamic),
            ("ACL", r.filters),
            ("映射策略", r.policies),
            ("接口引用的映射", r.undefinedMaps),
        ]
        detail = [f"{label} {n} 项未匹配定义" for label, n in items if n]
        if r.unapplied:
            detail.append(f"{r.unapplied} 组映射未见接口应用")
        if detail:
            add(
                "VPN-REFERENCES",
                "待验证",
                "VPN",
                f"{d} · 核对 VPN 策略引用",
                f"已读配置核对 {r.checked} 项，" + "，".join(detail) + "。",
                "未匹配项可能属于备用策略，不能据此判断 VPN 是否建连。",
                "从实际出口引用的映射开始，对照对应策略与定义，区分业务配置和未使用的草稿。",
                f"在 {d} 执行 show crypto map 和 show access-lists，核对应用接口与策略引用。",
                [d],
            )


def _snooping(net, add):
    for policy in net.signals.snooping:
        if not policy.enabled or (policy.vlanCount and not policy.partial):
            continue
        trust = (
            "受信接口包括 " + "、".join(policy.trusted[:3]) + "。"
            if policy.trusted
            else ""
        )
        detail = (
            "已读配置不完整，需核实受保护的 VLAN。"
            if policy.partial
            else "已读配置未见指定监听 VLAN。"
        )
        add(
            "DHCP-SNOOPING-SCOPE",
            "待验证",
            "DHCP 监听",
            f"{policy.device} · 核对 DHCP Snooping 的生效范围",
            f"{policy.device} 全局开启 DHCP Snooping。{trust}{detail}",
            "只开启全局开关或设置信任口，不能证明业务 VLAN 正在过滤 DHCP 应答。",
            "先确认需要保护的用户 VLAN 和合法应答的入端口。避免将普通终端口设为受信口。",
            f"在 {policy.device} 执行 show ip dhcp snooping，查业务 VLAN 是否在 operational 列表中，并核对受信口。",
            [policy.device],
        )


def analyze(net: Network) -> dict:
    """Normalize report matching fields, preserving the origin of each claim."""
    findings = []

    def add(rule, level, area, title, evidence, impact, advice, verify, devices):
        findings.append(
            {
                "rule": rule,
                "level": level,
                "area": area,
                "title": title,
                "evidence": evidence,
                "impact": impact,
                "advice": advice,
                "verify": verify,
                "devices": list(dict.fromkeys(devices))[:12],
            }
        )

    cfg = net.signals
    segments = _ports(cfg)
    hosts = _addresses(net, segments, add)
    _switching(net, hosts, segments, add)
    _snooping(net, add)
    _course_checks(net, add)
    routes = _routing(net, add)
    paths = path_audit.analyze(net, findings, add)
    if cfg.omitted:
        add(
            "RT-11",
            "未知",
            RT,
            "部分配置无法完整解析",
            f"有 {cfg.omitted} 项未完整匹配。",
            "路由或接口范围可能存在遗漏。",
            "回看原工程中相应的路由和 Trunk 配置。",
            "补充相关设备运行输出，未解析项不认定为缺少配置。",
            [],
        )
    priorities = ["问题", "风险", "待验证", "优化", "未知", "合理"]
    findings.sort(key=lambda x: priorities.index(x["level"]))
    return {
        "segments": segments,
        "hosts": hosts,
        "paths": paths,
        "routes": routes,
        "speakers": [s.model_dump() for s in cfg.speakers],
        "findings": findings[:120],
        "truncated": max(0, len(findings) - 120),
    }
