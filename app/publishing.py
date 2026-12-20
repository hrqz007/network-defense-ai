"""Compare promised inbound services with saved IOS rules, independently of PAT."""

from collections import defaultdict
from dataclasses import dataclass

from . import simulation


def label(p):
    service = (
        {80: "Web", 443: "HTTPS", 25: "邮件", 21: "FTP"}.get(p.insidePort, "")
        if p.protocol == "tcp"
        else ""
    )
    target = f" → {p.insidePort}" if p.insidePort != p.outsidePort else ""
    return f"{service} {p.protocol.upper()} {p.outsidePort}{target}".strip()


@dataclass
class Match:
    status: str
    detail: str
    devices: list[str]
    rule: str


def compare(claim, net):
    """A protocol/port match is a configuration lead, never a successful connection."""
    p, sig = claim.publication, net.signals
    candidates = {c.device for c in sig.checks if c.nat or c.inside or c.outside} | {
        m.device for m in sig.publications
    }
    candidates.update(e.device for e in sig.egress)
    if claim.device:
        candidates = (
            {claim.device} if claim.device in {d.id for d in net.devices} else set()
        )
    devices = sorted(candidates)
    interfaces = {
        (port.device, port.port.lower()): port.address
        for port in sig.ports
        if port.address
    }
    wrong = []
    possible = []
    for m in sig.publications:
        if m.device not in candidates:
            continue
        if m.protocol == "ip":
            if p.insidePort != p.outsidePort:
                continue
        elif m.outsidePort != p.outsidePort:
            continue
        outside = m.outside or interfaces.get((m.device, m.iface.lower()), "")
        if (
            (p.outside and outside and p.outside != outside)
            or (p.inside and p.inside != m.inside)
            or (
                m.protocol != "ip"
                and (m.protocol != p.protocol or m.insidePort != p.insidePort)
            )
        ):
            if m.protocol != "ip":
                wrong.append(m)
            continue
        possible.append(m)
    if possible:
        exact = [m for m in possible if m.protocol != "ip"]
        selected = exact or possible
        devs = list(dict.fromkeys(m.device for m in selected))
        hosts = {m.inside for m in selected}
        devs.extend(
            h.device for h in sig.hosts if h.address in hosts and h.device not in devs
        )
        detail = (
            "读到对应端口的静态映射"
            if exact
            else "有一对一静态地址映射候选，需核对目标服务器"
        )
        if exact and not p.inside:
            detail += "，报告未明确目标地址"
        return Match(
            "部分一致" if exact else "待核对",
            f"{devs[0]} {detail}，外部连接结果待核。",
            devs,
            "CHECK",
        )
    if wrong:
        m = wrong[0]
        detail = (
            f"{m.device} 同外部端口见 {m.protocol.upper()} {m.outsidePort} → "
            f"{m.inside}:{m.insidePort}，与报告的协议、地址或目标端口不符。"
        )
        return Match(
            "待核对",
            detail,
            [m.device] + [d for d in devices if d != m.device],
            "TARGET",
        )
    return Match("待核对", "保存的配置未匹配到该入站静态映射。", devices, "MISSING")


def _outbound(net, device):
    sig = net.signals
    edge = next((e for e in sig.egress if e.device == device), None)
    text = ""
    if (
        edge
        and edge.acl
        and any(
            f.device == device
            and f.number == edge.acl
            and f.nat
            and f.defined
            and not (f.bindings or f.other or f.partial)
            for f in sig.filters
        )
    ):
        text = f"ACL {edge.acl} 仅见用于出站源匹配。"
    sim = net.simulation
    if isinstance(sim, simulation.Simulation) and sim.stable and not sim.truncated:
        n = sum(
            t.device == device and t.via and t.status == "translated_reply"
            for t in sim.nat
        )
        if n:
            text += f"独立仿真有 {n} 个出站样本发生转换且收到回复。"
    return text


def _reliable(x, devices):
    net = x.packet
    sig = net.signals
    if (
        len(devices) != 1
        or sig.omitted
        or len(sig.egress) > 1
        or net.skipped
        or net.other
        or any(d.id.startswith("FW") for d in net.devices)
        or any(c.other for c in sig.checks)
        or any(
            v.kind == "nat" and v.staticCount and v.device in devices
            for v in x.snapshots
        )
    ):
        return False
    c = next((c for c in sig.checks if c.device == devices[0]), None)
    # Older readers sent a static tag without the per-rule projection.
    return bool(
        c
        and c.complete
        and c.inside
        and len(c.outside) == 1
        and c.nat
        and (
            "static" not in c.nat or any(m.device == c.device for m in sig.publications)
        )
    )


def review(x, existing):
    net = x.packet
    if not net or any(f.get("rule", "").startswith("PUBLISH-") for f in existing):
        return []
    groups = defaultdict(list)
    for c in x.claims:
        if not c.publication or c.assertion not in ("设计", "声称成功", "测试记录"):
            continue
        match = compare(c, net)
        local = x.exitPolicy not in ("upstream", "routed")
        rule = match.rule if local and _reliable(x, match.devices) else "CHECK"
        groups[(rule, tuple(match.devices))].append((c, match))
    findings = []
    for (rule, devices), entries in groups.items():
        names = list(dict.fromkeys(label(c.publication) for c, _ in entries))
        services = "、".join(names[:3]) + (
            f" 等 {len(names)} 项" if len(names) > 3 else ""
        )
        sources = "、".join(dict.fromkeys(c.source for c, _ in entries[:3]))
        dev = devices[0] if devices else ""
        detail = " ".join(dict.fromkeys(m.detail for _, m in entries[:2]))
        evidence = f"报告 {sources} 提出静态发布 {services}。{detail}"
        if dev and len(devices) == 1:
            evidence += _outbound(net, dev)
        edges = [d for d in devices if d.startswith(("R", "SW", "FW"))]
        edge = dev if dev.startswith(("R", "SW")) and len(edges) == 1 else "实际出口"
        if x.exitPolicy in ("routed", "upstream"):
            advice = "先确认报告与上游转换或直接路由的分工，再从外部测试服务。"
            verify = "核对实际入口的转发记录与目标服务器响应，勿直接在本地添加映射。"
        elif any(d.startswith("FW") for d in devices):
            advice = "核对实际入口的发布规则、访问策略和目标服务器监听端口。"
            verify = f"从外部主机连接 {services}，查看边界会话和服务器响应。"
        else:
            advice = "先核对同版工程的公网端口、内网服务器地址和监听端口。"
            verify = f"从外部主机逐项连接 {services}，在 {edge} 执行 show ip nat translations，对照服务器响应。"
        title = {
            "MISSING": "未见入站静态映射",
            "TARGET": "入站映射与报告不符",
            "CHECK": "核对入站发布",
        }[rule]
        findings.append(
            {
                "origin": "报告核对",
                "rule": "PUBLISH-" + rule,
                "area": "NAT",
                "level": "待验证" if rule == "CHECK" else "风险",
                "title": (dev + " · " if dev else "") + title + " · " + services,
                "devices": list(devices)[:12],
                "evidence": evidence,
                "impact": "内网能访问外网，不能证明外部用户能主动连到内网服务。",
                "advice": advice,
                "verify": verify,
            }
        )
    return findings
