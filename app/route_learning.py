"""Compare a named IPv4 routing objective to the receiving device's own table.

A connected network, a configured process, a Full adjacency and a selected
route are different observations. Neither the report nor a working ping can
stand in for the exact prefix. Never merge a simulator row with a user excerpt.
"""

from collections import defaultdict

from . import proof, simulation

_CODES = {p: proof.PROT[p] for p in ("OSPF", "RIP", "EIGRP")}
_NAMES = {"C": "直连", "L": "本地", "S": "静态", "I": "其他协议"} | {
    code: p for p, code in proof.PROT.items()
}
_PHASE = {"before": "操作前", "after": "操作后"}


def _codes(values):
    return "、".join(f"{code}（{_NAMES[code]}）" for code in sorted(values))


def _finding(
    kind, protocol, devices, title, evidence, advice, *, simulated=False, level="待验证"
):
    code = _CODES[protocol]
    verify = (
        f"在接收端执行 show ip route，查目标前缀是否标为 {code}（{protocol}）。"
        "用 show ip protocols 核对参与范围，再查对端回程。"
    )
    if protocol == "OSPF":
        verify += "用 show ip ospf neighbor 核对邻接。"
    return {
        "rule": "LEARN-ROUTE-" + kind,
        "area": "动态路由",
        "origin": "独立仿真" if simulated else "课堂核验",
        "level": level,
        "title": title,
        "devices": devices,
        "evidence": evidence,
        "impact": f"能通信也可能走直连、静态或默认路由。{protocol} 的其他路由不能证明这个目标由它提供。",
        "advice": advice,
        "verify": verify,
    }


def _target(claim, snapshot, table, sim, saved, existing):
    """Use one evidence source, and one device/protocol/prefix/phase tuple."""
    dev, prefix, protocol = claim.device, claim.net, claim.token
    code = _CODES[protocol]
    label = "默认路由" if prefix == "default" else prefix
    heading = f"{dev} · {protocol} · {label}"
    start = (
        f"报告{claim.source}将 {dev} 的{label}来源标为 {protocol}。"
        if getattr(claim, "source", None)
        else f"本次目标是让 {dev} 通过 {protocol} 学到{label}。"
    )
    limited = False
    level = "待验证"
    objective = "在同一时点、同一设备核对精确前缀和下一跳，确认是否使用了汇总路由。"
    if snapshot:
        phase = _PHASE[snapshot.phase]
        exact = {r.code for r in snapshot.routes if r.net == prefix}
        if (
            getattr(claim, "source", None)
            and code not in exact
            and any(
                f["rule"] == "RUN-ROUTE-TARGET"
                and dev in f["devices"]
                and phase in f["title"]
                and f"{prefix} 使用 {protocol}" in f["evidence"]
                for f in existing
            )
        ):
            return None  # proof.review already reports this exact discrepancy.
        source = start + f"{phase}的 show ip route 摘录"
        source += "可能不完整，" if snapshot.partial else "中，"
        if exact == {code} and not snapshot.partial:
            level = "合理"
        elif exact and code not in exact and not snapshot.partial:
            level = "风险"
    elif table:
        exact = {r.code for r in table.sample if r.net == prefix}
        path = (
            next((p for p in table.adj.paths if p.net == prefix), None)
            if table.adj
            else None
        )
        if path and path.installed:
            exact.add("O")
        source = start + "独立仿真中，"
        if protocol == "OSPF" and path:
            source += (
                f"此前缀 OSPF 候选 {path.candidates} 条、入表 {path.installed} 条。"
            )
        count = getattr(table, protocol.lower())
        if count and code not in exact:
            source += f"全表有 {count} 条 {protocol}，"
        limited = sim.unsupported or sim.boundary or sim.clipped or sim.limited
        # A truncated prefix sample cannot disprove a route that might have
        # been omitted, even if it contains another source for this prefix.
        complete = sum(r.code == code and bool(r.net) for r in table.sample) == count
        if exact and code not in exact and complete and not limited:
            level = "风险"
    else:
        source = start
        exact = set()
    if code in exact:
        title = heading + " 的来源有对应记录"
        source += f"同前缀可见 {_codes(exact)}。"
        objective = "对照下一跳和反向路由，再从业务终端验证。这个结果只对应本次记录。"
    elif exact:
        title = heading + " 的来源需核实"
        source += f"同前缀只见 {_codes(exact)}。"
        objective = (
            "若是本机直连网段，请换到需要学习它的远端设备查表。"
            if exact & {"C", "L"}
            else "先确认这条路由是否应优先，再核对动态通告和同前缀的管理距离。"
        )
    else:
        title = heading + " 尚缺对应的入表依据"
        if snapshot or table:
            source += "未在已读条目中匹配该前缀。"
        else:
            source += "缺少该设备的有效路由表记录。"
        if saved:
            source += (
                "工程另有同前缀的" + "、".join(sorted(saved)) + "线索，需看实际选路。"
            )
    if limited:
        source += "仿真覆盖有限，请核对实际路由表。"
    return _finding(
        "TARGET",
        protocol,
        [dev],
        title,
        source,
        objective,
        simulated=bool(table and not snapshot),
        level=level,
    )


def _neighbor_networks(net):
    """Yield possible teaching targets, never inferred obligations.

    Require a physical link, two enabled participating ports on the same
    subnet, and another non-local subnet participating on the peer. A
    network statement alone cannot establish that routing updates were sent.
    """
    ports = {
        (p.device, p.port.lower()): p.net
        for p in net.signals.ports
        if p.net and p.address and not p.badMask and not p.shutdown
    }
    members = defaultdict(set)
    advertised = defaultdict(set)
    for s in net.signals.speakers:
        for port in s.ports:
            key = (s.device, port.lower())
            if key in ports and ports[key] in s.nets:
                members[key].add((s.protocol, s.area if s.protocol == "OSPF" else None))
                advertised[s.device, s.protocol].add(ports[key])
    for wire in net.cables:
        a, b = (wire.a, wire.pa.lower()), (wire.b, wire.pb.lower())
        if a == b or not ports.get(a) or ports.get(a) != ports.get(b):
            continue
        for protocol, _ in sorted(members[a] & members[b], key=lambda item: item[0]):
            for recv, peer in ((wire.a, wire.b), (wire.b, wire.a)):
                yield recv, peer, protocol, advertised[peer, protocol]


def _process(dev, protocol, table):
    adj = table.adj if protocol == "OSPF" else None
    text = f"独立仿真中 {dev} 有 {table.connected} 条直连、{table.staticCount} 条静态，{protocol} 入表 0 条。"
    if adj and adj.full:
        text += f"已见 {adj.full} 个 Full 邻接。"
        title = "有 Full 邻接，未见该协议入表"
        advice = "先选一个非直连网段，核对邻居是否通告，再查本机选中了哪条路由。"
    elif not any(
        (table.connected, table.staticCount, table.ospf, table.rip, table.eigrp)
    ):
        title = "路由表采样未见条目"
        advice = (
            "先执行 show ip interface brief，核对接口地址和状态，再查协议参与范围。"
        )
    elif table.staticCount:
        title = "有静态路由，未见该协议入表"
        advice = (
            "选一个应动态学习的远端网段，核对是否实际使用静态或默认路由。先保留原配置。"
        )
    else:
        title = "未见该协议的路由条目"
        advice = (
            "先选一个应由该协议学习的远端网段。若两端只需直连，可能无需学习其他路由。"
        )
    return _finding(
        "PROCESS",
        protocol,
        [dev],
        f"{dev} · {protocol} · {title}",
        text,
        advice,
        simulated=True,
    )


def review(x, existing):
    """Additional evidence for engineering_review.build; existing remains immutable."""
    net = x.packet
    if not net:
        return []
    configured = {d.id: set(d.features) & _CODES.keys() for d in net.devices}
    for s in net.signals.speakers:
        configured[s.device].add(s.protocol)
    saved = defaultdict(set)
    for p in net.signals.ports:
        if p.net and p.address and not p.badMask and not p.shutdown:
            saved[p.device, p.net].add("直连接口")
    for route in net.signals.routes:
        if route.net and route.distance < 255 and not route.misaligned:
            saved[route.device, route.net].add("静态配置")
    snapshots = {}
    for snap in x.snapshots:
        if snap.kind == "route" and (
            snap.device not in snapshots or snap.phase == "after"
        ):
            snapshots[snap.device] = snap
    sim = net.simulation
    tables = {}
    if isinstance(sim, simulation.Simulation) and sim.stable and not sim.truncated:
        tables = {t.device: t for t in sim.routes if t.powered and t.forwarding}
    out = []
    seen = set()
    explicit = set()
    objectives = {
        ("", p): "本次选择核对" for p in getattr(x, "targets", ()) if p in _CODES
    }
    goal = getattr(x, "routeGoal", None)
    if goal:
        seen.add((goal.device, goal.net, goal.token))
        explicit.add((goal.device, goal.token))
        item = _target(
            goal,
            snapshots.get(goal.device),
            tables.get(goal.device),
            sim,
            saved[goal.device, goal.net],
            existing,
        )
        if item:
            out.append(item)
    for c in x.claims:
        if (
            c.token not in _CODES
            or c.issue
            or (c.device and c.device not in configured)
        ):
            continue
        if (
            c.kind == "service"
            and c.assertion in ("设计", "声称成功", "测试记录")
            and (not c.edge or c.device)
        ):
            objectives[c.device or "", c.token] = f"报告{c.source}（{c.assertion}）提到"
        if c.kind != "route" or not (c.device and c.net) or c.net.startswith("DN"):
            continue
        key = (c.device, c.net, c.token)
        if key in seen:
            continue
        seen.add(key)
        explicit.add((c.device, c.token))
        item = _target(
            c,
            snapshots.get(c.device),
            tables.get(c.device),
            sim,
            saved[c.device, c.net],
            existing,
        )
        if item:
            out.append(item)

    for (dev, p), intent in objectives.items():
        scope = [dev] if dev else list(configured)
        if any(p in configured[d] for d in scope):
            continue
        if any(
            any(r.code == _CODES[p] for r in snapshots[d].routes)
            for d in scope
            if d in snapshots
        ):
            continue
        if any(getattr(tables[d], p.lower()) for d in scope if d in tables):
            continue
        other = sorted({q for d in scope for q in configured[d]})
        where = dev or "工程"
        detail = f"{intent} {p}。{where}的配置摘要未匹配到该协议。"
        if other:
            detail += "已读到 " + "、".join(other) + " 配置。"
        out.append(
            _finding(
                "INTENT",
                p,
                [dev] if dev else [],
                f"{where} · {p} 参与设备待定位",
                detail,
                "先在计划学习路由的设备执行 show ip protocols，核对所选协议及参与接口。",
            )
        )

    # Without a destination in the report, only suggest a *possible* target
    # when a neighbouring network demonstrably has a different table source.
    covered = set(explicit)
    for dev, peer, p, nets in _neighbor_networks(net):
        if (dev, p) in covered:
            continue
        snap = snapshots.get(dev)
        table = tables.get(dev)
        if not snap and not table:
            continue
        entries = snap.routes if snap else table.sample
        for r in entries:
            if r.net not in nets or r.code == _CODES[p] or (dev, r.net, p) in seen:
                continue
            if "直连接口" in saved.get((dev, r.net), ()) or any(
                t.net == r.net and t.code in ("C", "L", _CODES[p]) for t in entries
            ):
                continue
            if (
                not snap
                and p == "OSPF"
                and table.adj
                and any(g.net == r.net and g.installed for g in table.adj.paths)
            ):
                continue
            source = f"{_PHASE[snap.phase]}路由摘录" if snap else "独立仿真样本"
            out.append(
                _finding(
                    "TARGET",
                    p,
                    [dev, peer],
                    f"{dev} · {p} · 核对到 {r.net} 的实际来源",
                    f"{dev} 与 {peer} 有 {p} 参与接口。{peer} 的 {r.net} 也在参与范围。{source}中 {dev} 对该前缀可见 {_codes({r.code})}。",
                    "先确认这条路径是否应由动态协议提供，再查同一前缀的通告和路由优先级。",
                    simulated=not snap,
                )
            )
            covered.add((dev, p))
            break

    for dev, table in tables.items():
        if dev in snapshots:
            continue
        for p in sorted(configured[dev]):
            if (dev, p) in covered or getattr(table, p.lower()):
                continue
            # Keep the ordinary count summary in simulation.review. Only
            # surface high-value distinctions or a student's chosen objective.
            full = p == "OSPF" and table.adj and table.adj.full
            empty = not any(
                (table.connected, table.staticCount, table.ospf, table.rip, table.eigrp)
            )
            if (
                full
                or empty
                or table.staticCount
                or (dev, p) in objectives
                or ("", p) in objectives
            ):
                out.append(_process(dev, p, table))
    return out
