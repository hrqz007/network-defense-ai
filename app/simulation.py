"""Structured browser observations. Never CLI records, authorisation or grading input."""

from collections import Counter
from typing import Annotated, Literal

from pydantic import Field, model_validator

from .access_study import AccessEvidence
from .proof import IP, Device, Port, Strict

Count = Annotated[int, Field(ge=0, le=512)]
Size = Annotated[int, Field(ge=0, le=1_800_000)]
Prefix = Annotated[
    str, Field(pattern=r"^(?:default|N[1-9][0-9]{0,4}/(?:[1-9]|[12][0-9]|3[0-2]))?$")
]


class Path(Strict):
    net: Prefix
    candidates: Size
    selected: Size
    installed: Size
    metric: int = Field(ge=0, le=4294967295)


class Peer(Strict):
    device: Device
    local: Port | Literal[""]
    remote: Port | Literal[""]


class Ospf(Strict):
    full: Size
    distinct: Size
    peers: list[Peer] = Field(max_length=8)
    limit: Size
    explicit: bool
    area: Size
    mask: Size
    subnet: Size
    timers: Size
    duplicateRouterId: Size
    paths: list[Path] = Field(max_length=8)


class Route(Strict):
    code: Literal["R", "O", "D", "S"]
    net: Prefix
    hop: IP
    out: Port | Literal[""]


class Table(Strict):
    device: Device
    powered: bool
    forwarding: bool
    connected: Size
    staticCount: Size
    rip: Size
    ospf: Size
    eigrp: Size
    sample: list[Route] = Field(max_length=12)
    adj: Ospf | None = None


class Restore(Strict):
    tried: Count
    verified: Count


class Lease(Strict):
    device: Device
    server: Device | None = None
    status: Literal["verified", "bound", "incomplete", "unbound"]
    conflict: bool
    gateway: IP
    relay: bool = False
    dora: bool = False


class Wireless(Strict):
    device: Device
    ap: Device | None = None
    state: Literal[
        "bridged",
        "local",
        "powered-off",
        "no-match",
        "incompatible",
        "ambiguous",
        "unsupported",
    ]
    reason: (
        Literal[
            "power",
            "radio",
            "ssid",
            "security",
            "policy",
            "pool",
            "hardware",
            "uplink",
            "ambiguous",
        ]
        | None
    ) = None
    savedLease: bool


class RelayFirewall(Strict):
    device: Device
    modeled: bool
    forwarded: Size
    denied: Size


class Dhcp(Strict):
    clients: Count
    ambiguous: Count
    possible: Count
    bound: Count
    unbound: Count
    incomplete: Count
    boundaryLimited: Count
    verified: Count
    restore: Restore | None = None
    sample: list[Lease] = Field(max_length=512)
    wireless: list[Wireless] = Field(default_factory=list, max_length=512)
    firewalls: list[RelayFirewall] = Field(default_factory=list, max_length=512)
    checkpoints: list[Count] = Field(default_factory=list, max_length=4)


class Translation(Strict):
    device: Device
    source: Device
    target: Device
    protocol: Literal["icmp", "http"]
    via: bool
    attempts: int = Field(ge=0, le=5)
    status: Literal[
        "translated_reply", "translated_only", "reply_only", "unverified", "incomplete"
    ]


class Group(Strict):
    device: Device
    port: Port | Literal[""]
    group: int = Field(ge=0, le=65535)


class Standby(Group):
    role: Literal["Active", "Standby", "Init", "Listen"]
    peers: Size
    vip: IP


HS = {
    "vip-equals-local": "虚拟地址与本机接口地址相同",
    "version-mismatch": "收到不同版本的通告",
    "vip-mismatch": "同组通告的虚拟地址不一致",
    "group-mismatch": "收到不同组号的通告",
    "timer-mismatch": "通告计时参数不同",
    "duplicate-interface-address": "接口地址可能重复",
    "no-interface-address": "仿真接口缺少可用的地址或掩码",
    "invalid-vip-subnet": "虚拟地址与接口网段不符",
    "version-group": "组号超出当前版本范围",
    "interface-down": "接口未启动",
    "unresolved-track": "未识别跟踪接口",
    "no-live-peer": "未观察到有效对端",
    "missing-vip": "未读到虚拟地址",
    "unsupported-option": "含暂不支持的选项",
    "other": "运行状态待核对",
}
CH = {
    "trunk-allowed-mismatch": "两端允许的 VLAN 范围不同",
    "native-vlan-mismatch": "两端原生 VLAN 不同",
    "access-vlan-mismatch": "接入 VLAN 不同",
    "mode-mismatch": "协商模式不匹配",
    "single-member": "仅有一个成员",
    "logical-shutdown": "逻辑口已关闭",
    "no-members": "未识别成员口",
    "no-active-members": "未见入组的成员口",
    "degraded": "只有部分成员入组",
    "protocol-mismatch": "协商协议不同",
    "trunk-mismatch": "端口模式不同",
    "speed-mismatch": "速率不一致",
    "duplex-mismatch": "双工不一致",
    "layer-mismatch": "接口层次不同",
    "no-partner": "没有协商对端",
    "link-down": "有链路未启用",
    "other": "成员状态需另查",
}


class Diagnostic(Group):
    issue: Literal[tuple(HS)]


class Channel(Strict):
    device: Device
    group: int = Field(ge=0, le=65535)
    up: bool
    protocol: Literal["-", "LACP", "PAgP", "mixed", "unknown"]
    members: Count
    joined: Count
    reserve: Count
    peer: Device | None = None
    issues: list[Literal[tuple(CH)]] = Field(max_length=20)


Trial = Annotated[
    list[Annotated[int, Field(ge=0, le=20)]], Field(min_length=3, max_length=3)
]


class PatFlow(Strict):
    source: Device
    target: Device
    protocol: Literal["icmp", "http"]
    reply: bool


class PatStudy(Strict):
    device: Device
    samples: list[PatFlow] = Field(min_length=1, max_length=12)


class Fault(Strict):
    """Only aggregate measurements from an isolated copy. No device commands."""

    kind: Literal["uplink", "channel", "hsrp"]
    action: Literal["link", "power"] = "link"
    device: Device
    port: Port
    peer: Device
    remote: Port
    alternate: Device | None = None
    altPort: Port | None = None
    altRemote: Port | None = None
    sources: list[Device] = Field(min_length=1, max_length=5)
    gateway: Device
    vlan: int | None = Field(default=None, ge=1, le=4094)
    replies: Trial
    control: Trial | None = None
    group: int | None = Field(default=None, ge=0, le=65535)
    joined: list[Count] | None = Field(default=None, min_length=3, max_length=3)
    active: list[Device | Literal[""]] | None = Field(
        default=None, min_length=3, max_length=3
    )

    @model_validator(mode="after")
    def consistent(self):
        if (
            len(set(self.sources)) != len(self.sources)
            or any(not d.startswith(("SRV", "PC")) for d in self.sources)
            or max(self.replies) > 4 * len(self.sources)
            or self.device == self.peer
            or (self.action == "power") != (self.kind == "hsrp")
            or self.action == "power"
            and (
                self.gateway != self.peer
                or not self.active
                or self.active[0] != self.gateway
            )
            or self.control
            and (max(self.control) > 4 or len(self.sources) < 2)
            or self.device in self.sources
            or self.gateway in self.sources
            or self.joined is not None
            and self.kind != "channel"
            or self.active is not None
            and self.kind != "hsrp"
            or bool(self.altPort) != bool(self.alternate)
            or self.altRemote
            and not self.alternate
            or self.altPort
            and self.altPort.lower() == self.port.lower()
        ):
            raise ValueError("故障试验对象、阶段或应答数不一致")
        return self

    def check_links(self, ids, edges):
        involved = {
            self.device,
            self.peer,
            self.gateway,
            *self.sources,
            self.alternate,
            *(self.active or []),
        }
        if not involved - {None, ""} <= ids:
            raise ValueError("故障试验包含工程外的设备")
        if edges is None:
            return
        if (
            self.device,
            self.port.lower(),
            self.peer,
            self.remote.lower(),
        ) not in edges:
            raise ValueError("试验断开的端口与工程线缆不一致")
        if self.alternate and not any(
            a == self.device
            and pa == self.altPort.lower()
            and b == self.alternate
            and (not self.altRemote or pb == self.altRemote.lower())
            for a, pa, b, pb in edges
        ):
            raise ValueError("备用端口与工程线缆不一致")


class Unavailable(Strict):
    state: Literal["unsupported", "timeout"]


COVERAGE = {
    "identity": "账户与认证",
    "vpn": "VPN",
    "telephony": "IP 电话",
    "platform": "平台设置",
    "ospfv3": "OSPFv3",
    "qos": "QoS",
    "other": "其他",
}


class CommandCoverage(Strict):
    cefOff: Size
    pvstIdle: Size
    identity: Size
    vpn: Size
    telephony: Size
    platform: Size
    ospfv3: Size
    qos: Size
    other: Size

    def notes(self):
        pending = [
            f"{label} {getattr(self, key)} 行"
            for key, label in COVERAGE.items()
            if getattr(self, key)
        ]
        if pending:
            yield "未模拟命令涉及" + "、".join(pending) + "，请在原工程核实。"
        if self.cefOff:
            yield f"已记录 {self.cefOff} 行 no ipv6 cef。未模拟 IPv6 CEF 转发。"
        if self.pvstIdle:
            yield f"{self.pvstIdle} 行 PVST 设置无适用交换模块，未参与生成树计算。"


class Simulation(Strict):
    state: Literal["completed"]
    engine: Literal["opl/0.3", "opl/0.4", "opl/0.5", "opl/0.6"]
    devices: Count
    links: Count
    boundary: Count
    unsupported: Size
    coverage: CommandCoverage | None = None
    access: AccessEvidence | None = None
    stable: bool
    truncated: bool
    limited: bool
    clipped: bool
    seconds: int = Field(ge=0, le=240)
    routes: list[Table] = Field(max_length=128)
    dhcp: Dhcp | None = None
    nat: list[Translation] = Field(max_length=12)
    natSkipped: Count
    pat: PatStudy | None = None
    standby: list[Standby] = Field(max_length=128)
    diagnostics: list[Diagnostic] = Field(max_length=128)
    channels: list[Channel] = Field(max_length=128)
    faults: list[Fault] = Field(default_factory=list, max_length=3)
    faultScope: (
        Literal["none", "sampled", "limited", "baseline", "unsupported"] | None
    ) = None

    @model_validator(mode="after")
    def consistent(self):
        if self.access and (
            self.engine != "opl/0.6"
            or (not self.stable and (self.access.radius or self.access.vpn))
        ):
            raise ValueError("接入验证缺少稳定基线")
        if self.engine in ("opl/0.5", "opl/0.6") and self.coverage is None:
            raise ValueError("缺少命令覆盖分类")
        if (
            self.coverage
            and sum(getattr(self.coverage, k) for k in COVERAGE) != self.unsupported
        ):
            raise ValueError("未模拟命令分类与总数不符")
        if self.boundary > self.devices or (
            self.stable and (self.truncated or self.seconds != 240)
        ):
            raise ValueError("仿真覆盖范围与采样状态不符")
        if self.truncated and (not self.limited or self.dhcp or self.nat):
            raise ValueError("未完成收敛采样，不能附加服务结果")
        if len({x.device for x in self.routes}) != len(self.routes):
            raise ValueError("同一轮仿真路由设备重复")
        for row in self.routes:
            counts = Counter(x.code for x in row.sample)
            if (
                counts["R"] > row.rip
                or counts["O"] > row.ospf
                or counts["D"] > row.eigrp
                or counts["S"] > row.staticCount
                or (
                    row.adj
                    and (
                        row.adj.distinct > row.adj.full
                        or sum(x.installed for x in row.adj.paths) > row.ospf
                        or any(
                            not x.installed
                            <= x.selected
                            <= min(row.adj.limit, x.candidates)
                            for x in row.adj.paths
                        )
                    )
                )
            ):
                raise ValueError("路由样本与汇总不符")
        if any(x.joined + x.reserve > x.members for x in self.channels):
            raise ValueError("聚合成员数不符")
        if any(t.status.startswith("translated") and not t.via for t in self.nat):
            raise ValueError("转换缺少经过出口的记录")
        d = self.dhcp
        if d and (
            d.bound + d.unbound + d.incomplete != d.clients
            or d.boundaryLimited > d.incomplete
            or not d.verified <= d.bound <= d.clients <= self.devices
            or d.possible > d.ambiguous
            or len(d.sample) > d.clients
            or len({r.device for r in d.sample}) != len(d.sample)
            or sum(x.status == "verified" for x in d.sample) > d.verified
            or sum(x.status == "unbound" for x in d.sample) > d.unbound
            or sum(x.status == "incomplete" for x in d.sample) > d.incomplete
            or sum(x.status == "bound" for x in d.sample) > d.bound - d.verified
            or any(bool(r.server) != (r.status == "verified") for r in d.sample)
            or (d.restore and not d.restore.verified <= d.restore.tried <= d.possible)
        ):
            raise ValueError("取址统计不一致")
        if d:
            if self.engine in ("opl/0.4", "opl/0.5", "opl/0.6") and (
                len(d.sample) != d.clients or len(d.checkpoints) != 4
            ):
                raise ValueError("缺少逐台取址记录或收敛采样")
            if self.engine == "opl/0.3" and (
                d.wireless or d.firewalls or d.checkpoints
            ):
                raise ValueError("旧版引擎不含无线与中继观测")
            leases = {x.device: x for x in d.sample}
            if (
                any(n > d.clients for n in d.checkpoints)
                or len({x.device for x in d.wireless}) != len(d.wireless)
                or len({x.device for x in d.firewalls}) != len(d.firewalls)
                or len(d.firewalls) > self.boundary
                or any(not x.device.startswith("FW") for x in d.firewalls)
                or any(not x.modeled and (x.forwarded or x.denied) for x in d.firewalls)
                or any(
                    w.device not in leases
                    or w.ap == w.device
                    or (w.ap and not w.ap.startswith(("AP", "R")))
                    or (w.state in ("bridged", "local") and not w.ap)
                    or (
                        w.state == "local"
                        and leases[w.device].server
                        and leases[w.device].server != w.ap
                    )
                    or (
                        w.state not in ("bridged", "local")
                        and leases[w.device].status != "incomplete"
                    )
                    or (w.reason == "security" and w.state != "incompatible")
                    for w in d.wireless
                )
            ):
                raise ValueError("无线或中继观测与租约不一致")
        return self

    def validate_inventory(self, ids, links, cables=None):
        if self.access:
            self.access.check_ids(ids)
        if self.pat:
            matched = {
                (r.source, r.target, r.protocol)
                for r in self.nat
                if r.device == self.pat.device
                and r.via
                and r.status == "translated_reply"
            }
            offered = {(r.source, r.target, r.protocol) for r in self.pat.samples}
            if (
                not self.stable
                or len(offered) != len(self.pat.samples)
                or not offered <= matched
            ):
                raise ValueError("PAT 对照缺少同一源、目标、出口和协议的稳定基线")
        if (
            self.faults
            and (self.truncated or self.faultScope not in ("sampled", "limited"))
            or self.faultScope == "sampled"
            and not self.faults
        ):
            raise ValueError("故障试验与覆盖状态不一致")
        if self.faults:
            edges = (
                None
                if cables is None
                else {
                    (a, pa.lower(), b, pb.lower())
                    for c in cables
                    for a, pa, b, pb in [(c.a, c.pa, c.b, c.pb), (c.b, c.pb, c.a, c.pa)]
                }
            )
            for test in self.faults:
                test.check_links(ids, edges)
        if self.devices > len(ids) or self.links > links:
            raise ValueError("仿真拓扑与原工程不符")
        if any(
            not {p.device for p in t.adj.peers} <= ids for t in self.routes if t.adj
        ):
            raise ValueError("OSPF 对端不属于当前工程")
        for rows in (
            self.routes,
            self.nat,
            self.channels,
            self.diagnostics,
            self.standby,
            self.dhcp.sample if self.dhcp else [],
            self.dhcp.wireless if self.dhcp else [],
            self.dhcp.firewalls if self.dhcp else [],
        ):
            for row in rows:
                for key in ("device", "source", "target", "server", "peer", "ap"):
                    val = getattr(row, key, None)
                    if val and val not in ids:
                        raise ValueError("仿真设备不属于当前工程")


Result = Annotated[Simulation | Unavailable, Field(discriminator="state")]

RADIO_NOTES = {
    "bridged": "按已保存参数模拟无线桥接",
    "local": "仅模拟无线路由器的本地地址池",
    "powered-off": "终端或无线口未通电，请先核对电源和接口开关",
    "no-match": "未找到同名无线网络，请核对接入目标",
    "incompatible": "终端和接入点的无线安全设置不一致，请在本机核对",
    "ambiguous": "同名接入点不唯一，需查看实际关联对象",
    "unsupported": "无线条件未能完整建模，需在原软件中复测",
}


def lease_rows(d):
    radios = {r.device: r for r in d.wireless}
    rows = []
    for x in d.sample:
        w = radios.get(x.device)
        path = "有线中继" if x.relay else "有线"
        notes = []
        if w:
            path = (
                "无线" + (f" · {w.ap}" if w.ap else "") + (" · 中继" if x.relay else "")
            )
            notes.append(RADIO_NOTES[w.state])
            if w.savedLease:
                notes.append("存档有匹配租约")
        if x.server:
            notes.append(f"本次绑定 {x.server}")
        if x.dora:
            notes.append("完成 DHCP 四步交换")
        if x.gateway:
            notes.append(f"网关 {x.gateway}")
        status = {
            "verified": "绑定一致",
            "bound": "仅客户端有租约",
            "incomplete": "待核实",
            "unbound": "本轮未取址",
        }[x.status]
        rows.append(
            {
                "device": x.device,
                "path": path,
                "status": "疑似地址冲突" if x.conflict else status,
                "verified": x.status == "verified" and not x.conflict,
                "detail": "。".join(notes) or "请复查端口、地址池和返回路径。",
            }
        )
    return sorted(rows, key=lambda row: row["verified"])


def sampled_static_hops(net):
    """Only count an observed prefix and next hop on that forwarding device."""
    s = net.simulation
    if not isinstance(s, Simulation) or s.truncated or not s.stable:
        return set()
    return {
        (table.device, row.net, row.hop)
        for table in s.routes
        if table.powered and table.forwarding
        for row in table.sample
        if row.code == "S" and row.net and row.hop
    }


def describe(net):
    s = net.simulation
    if not s:
        return None
    if isinstance(s, Unavailable):
        return {
            "state": s.state,
            "summary": "本机仿真超时，已保留静态材料。"
            if s.state == "timeout"
            else "当前工程未完成本机仿真，已保留静态材料。",
            "lines": [],
        }
    links = len(net.cables) + net.skipped + net.other
    parts = [
        f"仿真纳入 {s.devices}/{len(net.devices)} 台设备、{s.links}/{links} 条连接"
    ]
    if s.truncated:
        parts.append("事件预算用尽，未完成采样")
    else:
        parts.append(
            f"路由采样至 {s.seconds} 秒，末三次" + ("一致" if s.stable else "有变化")
        )
    if s.boundary:
        parts.append(f"{s.boundary} 台设备仅模拟部分功能")
    if s.unsupported:
        parts.append(f"{s.unsupported} 条命令未支持")
    if s.limited:
        parts.append("服务探测未完整执行")
    if s.clipped:
        parts.append("仅展示部分设备或路径")
    lines = list(s.coverage.notes()) if s.coverage else []
    if s.access:
        parts.append(
            f"接入对照涉及 {len(s.access.radius)} 个认证列表、{len(s.access.vpn)} 项 VPN 策略"
        )
        if s.access.limited:
            parts.append("接入对照受限，未测项需另核对")
        lines.insert(
            0,
            "认证和 VPN 使用独立教学模型。命令未支持数按通用命令行导入器统计，不含专项模型的验证结果。",
        )
    for r in s.routes:
        text = f"{r.device}　" + (
            "未通电"
            if not r.powered
            else "未启用三层转发"
            if not r.forwarding
            else f"直连 {r.connected} · 静态 {r.staticCount} · RIP {r.rip} · OSPF {r.ospf} · EIGRP {r.eigrp}"
        )
        if r.adj:
            text += f" · Full {r.adj.full}"
        lines.append(text)
    partial = (
        s.truncated
        or s.limited
        or not s.stable
        or s.clipped
        or s.unsupported
        or s.boundary
        or (s.access and s.access.limited)
        or s.devices < len(net.devices)
        or s.links < links
    )
    out = {
        "state": "partial" if partial else "complete",
        "summary": "，".join(parts) + "。",
        "lines": lines,
    }
    if s.dhcp and s.dhcp.sample:
        d = s.dhcp
        note = []
        if d.checkpoints:
            counts = "、".join(map(str, d.checkpoints))
            note.append(
                f"第 45、120、180、240 秒有租约的客户端分别为 {counts} 台。最终结果另核对服务端绑定。"
            )
        elif len(d.sample) < d.clients:
            note.append(
                f"旧版记录仅保留 {len(d.sample)}/{d.clients} 台样本，请重新导入原件。"
            )
        if d.wireless:
            note.append("无线按存档配置模拟，覆盖范围和干扰需实测。")
        if d.firewalls:
            note.append("防火墙仅核对受支持的 DHCP 中继路径。")
        out.update(leases=lease_rows(d), leaseNote=" ".join(note))
    return out


def review(net, claims=(), snapshots=()):
    """Relate a saved run to the design, without promoting absence to a failure."""
    s = net.simulation if net else None
    if not isinstance(s, Simulation) or s.truncated:
        return []
    result = []
    features = {v.id: v.features for v in net.devices}

    def add(
        rule,
        topic,
        title,
        detail,
        why,
        verify,
        ids,
        *,
        risk=False,
        tokens=None,
        advice="请在原工程副本中对照同一设备、网段和测试条件。",
    ):
        devices = list(dict.fromkeys(x for x in ids if x))
        match = next(
            (
                c
                for c in claims
                if c.token in ((topic,) if tokens is None else tokens)
                and (not c.device or c.device in devices)
                and c.assertion != "提及"
            ),
            None,
        )
        if match:
            detail += f" 报告{match.source}（{match.assertion}）涉及{match.token}，需确认测试对象一致。"
        result.append(
            {
                "rule": "SIM-" + rule,
                "area": topic,
                "level": "风险" if risk and s.stable else "待验证",
                "title": title,
                "evidence": "OpenPacketLab 仿真 · " + detail,
                "impact": why,
                "advice": advice,
                "verify": verify,
                "devices": devices,
                "origin": "独立仿真",
            }
        )

    route_check = "核对 show ip route 的目的前缀、来源与下一跳，在对端查回程。OSPF 还要核对 show ip ospf neighbor。"
    checked_links = set()
    route_msgs = []
    for t in s.routes:
        dev = t.device
        if not t.powered or not t.forwarding:
            if any(p in features[dev] for p in ("OSPF", "RIP", "EIGRP")):
                add(
                    "L3",
                    "动态路由",
                    dev + " 的转发前提需确认",
                    dev + " 有动态路由配置线索，仿真中设备未通电或三层转发未启用。",
                    "需先核对设备型号、运行状态和路由开关。",
                    route_check,
                    [dev],
                )
            continue
        for protocol, count, code in (
            ("RIP", t.rip, "R"),
            ("OSPF", t.ospf, "O"),
            ("EIGRP", t.eigrp, "D"),
        ):
            if not count and protocol not in features[dev]:
                continue
            first = next((x for x in t.sample if x.code == code and x.net), None)
            detail = f"{dev} 的 {protocol} 入表 {count} 条（按下一跳），直连 {t.connected} 条、静态 {t.staticCount} 条。"
            if first:
                detail += (
                    "示例为"
                    + ("默认路由" if first.net == "default" else first.net)
                    + ("，下一跳 " + first.hop if first.hop else "")
                    + "。"
                )
            if protocol == "OSPF" and t.adj:
                a = t.adj
                detail += (
                    f" Full 邻接 {a.full} 个，对应 {a.distinct} 个不同的路由器 ID。"
                )
                for notice in a.peers:
                    peer = notice.device
                    if not (a.subnet and notice.local and notice.remote):
                        continue
                    for c in net.cables:
                        key = frozenset(((c.a, c.pa.lower()), (c.b, c.pb.lower())))
                        if key in checked_links or key != frozenset(
                            ((dev, notice.local.lower()), (peer, notice.remote.lower()))
                        ):
                            continue
                        checked_links.add(key)
                        ends = [
                            next(
                                (
                                    p
                                    for p in net.signals.ports
                                    if p.device == node
                                    and p.port.lower() == port.lower()
                                    and p.net
                                    and not p.badMask
                                ),
                                None,
                            )
                            for node, port in ((c.a, c.pa), (c.b, c.pb))
                        ]
                        left, right = ends
                        if (
                            left
                            and right
                            and left.net != right.net
                            and left.net.split("/")[-1] == right.net.split("/")[-1]
                        ):
                            add(
                                "OSPF-PEER",
                                "动态路由",
                                f"{c.a} 与 {c.b} 的 OSPF 直连口分属不同网段",
                                f"{c.a} {c.pa} 使用 {left.net}，对端 {c.b} {c.pb} 使用 {right.net}。{dev} 从 {peer} 收到不同子网的 Hello，同时有 {a.full} 个 Full 邻接。",
                                "其他链路可能仍能转发。整机有邻居不能证明这条直连链路已建立邻接。",
                                route_check,
                                [dev, peer],
                                risk=True,
                                tokens=("OSPF", "动态路由"),
                                advice="先核对同一根线两端的地址和掩码。调整子网后，还要复查 OSPF 的 network 匹配或接口启用方式、邻接及默认路由。",
                            )
                            break
                mismatches = [
                    f"{k} {n}"
                    for k, n in (
                        ("区域", a.area),
                        ("掩码", a.mask),
                        ("网段", a.subnet),
                        ("定时器", a.timers),
                        ("路由器 ID 重复", a.duplicateRouterId),
                    )
                    if n
                ]
                if mismatches:
                    detail += (
                        "收到不匹配的 Hello 线索（" + "、".join(mismatches) + "）。"
                    )
                if a.paths:
                    x = max(a.paths, key=lambda r: r.candidates)
                    prefix = (
                        "默认路由" if x.net == "default" else x.net or "一个目的网段"
                    )
                    detail += f" {prefix} 的等价候选 {x.candidates} 条，按{'配置' if a.explicit else '教学默认'}上限 {a.limit} 选中 {x.selected} 条，实际入表 {x.installed} 条。"
            for snap in snapshots:
                if snap.kind == "route" and snap.device == dev and not snap.partial:
                    detail += f" 用户提交的{'测试前' if snap.phase == 'before' else '测试后'}路由摘录含 {sum(v.code == code for v in snap.routes)} 条 {protocol}，需按同一前缀和时点复查。"
            route_msgs.append((count, dev, protocol, detail))
    for n, dev, protocol, detail in sorted(route_msgs, key=lambda x: x[0])[:12]:
        add(
            "ROUTE-" + protocol,
            "动态路由",
            dev + " · " + protocol + (" 的选路依据" if n else " 进程与入表结果需对照"),
            detail,
            "已配置进程不保证有远端路由。路径数还受同成本候选、最大路径数和其他来源的优先级影响。",
            route_check,
            [dev],
            tokens=(protocol, "动态路由"),
            advice="选一个需要动态学习的远端网段。先核对邻接、通告与过滤，再比较同一前缀的来源。",
        )
    if s.dhcp:
        d = s.dhcp
        lease_by_device = {lease.device: lease for lease in d.sample}
        # One diagnostic per condition. Keep all clients in the local table.
        for state in (
            "powered-off",
            "incompatible",
            "no-match",
            "ambiguous",
            "unsupported",
        ):
            affected = [w for w in d.wireless if w.state == state]
            if not affected:
                continue
            w = affected[0]
            peer = f" 与 {w.ap}" if w.ap else ""
            detail = f"{w.device}{peer}。{RADIO_NOTES[state]}。本轮未确认租约。"
            if len(affected) > 1:
                detail += f" 同类条件涉及 {len(affected)} 台终端。"
            if w.savedLease:
                detail += " 存档中有旧租约，不代表当前仍能关联。"
            add(
                "WLAN-" + state,
                "DHCP",
                w.device + " 的无线接入条件待核对",
                detail,
                "无线终端需先接入目标网络才能取址。此观察无法判定服务器本身有故障。",
                "核对终端电源、无线口和预期接入点，在本机查看关联状态，再重新取址并比对服务器绑定。",
                [w.device, w.ap],
                risk=state == "incompatible" and w.reason == "security",
                tokens=("无线", "DHCP"),
                advice="先确认该终端是否应上线，不要在答辩中提供口令。",
            )
        for fw in d.firewalls:
            if not fw.modeled or not (fw.forwarded or fw.denied):
                continue
            add(
                "DHCP-ASA",
                "DHCP",
                fw.device + " 的 DHCP 中继与回程",
                f"{fw.device} 的双区模型中转发 {fw.forwarded} 个 DHCP 中继报文，按规则拒绝 {fw.denied} 个。仅覆盖有明确策略的 UDP 67 中继流量，报文数不等于成功终端数。",
                "中继请求有去路，服务器回应还需要回程路由和反向放行规则。",
                "选一台终端续租，在仿真模式检查请求与回复经过的接口，对照地址池和终端绑定。",
                [fw.device],
                tokens=("中继", "DHCP"),
            )
        # Correlate the actual ACK with a unique pool, both saved gateways and a live
        # pair. Do not infer a redundancy failure from the existence of HSRP alone.
        reported = set()
        for lease in d.sample:
            if (
                lease.status != "verified"
                or lease.conflict
                or not lease.gateway
                or s.limited
            ):
                continue
            pools = {
                p.net
                for p in net.signals.pools
                if p.enabled is not False
                and p.device == lease.server
                and p.gateway == lease.gateway
                and p.net
            }
            if len(pools) != 1:
                continue
            subnet = next(iter(pools))
            ports = [
                p
                for p in net.signals.ports
                if p.net == subnet and p.address == lease.gateway and p.virtual
            ]
            if len(ports) != 1 or subnet in reported:
                continue
            p = ports[0]
            groups = [
                g
                for g in s.standby
                if g.device == p.device
                and g.port.lower() == p.port.lower()
                and g.vip in p.virtual
                and g.vip != lease.gateway
                and g.peers
                and g.role in ("Active", "Standby")
            ]
            if len(groups) != 1:
                continue
            g = groups[0]
            others = [
                t
                for t in s.standby
                if t.device != g.device
                and t.group == g.group
                and t.vip == g.vip
                and t.peers
                and {t.role, g.role} == {"Active", "Standby"}
                and any(
                    v.device == t.device
                    and v.port.lower() == t.port.lower()
                    and v.net == subnet
                    and t.vip in v.virtual
                    for v in net.signals.ports
                )
            ]
            if len(others) != 1:
                continue
            other = others[0]
            reported.add(subnet)
            report = next(
                (c for c in claims if c.net == subnet and c.gateway == lease.gateway),
                None,
            )
            detail = f"{lease.device} 从 {lease.server} 获得的网关 {lease.gateway} 对应 {p.device} {p.port} 的接口地址。{p.device} 与 {other.device} 在 {subnet} 的 HSRP 组 {g.group} 使用虚拟地址 {g.vip}。"
            if report:
                detail += f" 报告{report.source}也采用 {lease.gateway}。"
            add(
                "DHCP-HSRP",
                "HSRP",
                f"{lease.device} 的 DHCP 网关指向真实接口",
                detail,
                "如果这个网段要求网关冗余，客户端可能绕过虚拟网关，主备角色正常时也可能在故障后中断。",
                "核对客户端默认网关、地址池和两端 show standby brief，在副本停用该接口所在网关，再从同一终端复测跨网段访问。",
                [lease.device, lease.server, p.device, other.device],
                risk=True,
                advice="先确认业务是否要求使用虚拟网关。若需要，核对地址池网关、更新租约后再测切换。",
            )
        if d.clients or d.ambiguous:
            sample = sorted(
                d.sample,
                key=lambda v: (
                    not v.conflict,
                    v.status != "unbound",
                    v.status != "verified",
                ),
            )[:3]
            text = f"存档中明确启用的 {d.clients} 台终端中，{d.bound} 台获得租约，{d.verified} 台与服务端绑定相符，{d.unbound} 台在线未取址，{d.incomplete} 台未完成验证。"
            if d.checkpoints and min(d.checkpoints) < d.bound:
                text += " 启动期租约较少，收敛后才增加。请等待链路和路由稳定后复测。"
            associated = [w for w in d.wireless if w.state in ("bridged", "local")]
            if associated:
                ok = sum(
                    lease_by_device[w.device].status == "verified" for w in associated
                )
                text += f" 按无线配置模拟关联 {len(associated)} 台，{ok} 台匹配服务器绑定。无线覆盖与干扰需另测。"
            labels = {
                "verified": "与服务端绑定一致",
                "unbound": "本轮未取址",
                "incomplete": "未完成验证",
                "bound": "仅观察到客户端租约",
            }
            for x in sample:
                text += (
                    f" {x.device} "
                    + (f"与 {x.server} 的绑定一致" if x.server else labels[x.status])
                    + ("，有地址冲突信号" if x.conflict else "")
                    + "。"
                )
            if d.boundaryLimited:
                text += f" 其中 {d.boundaryLimited} 台的中继路径涉及仿真边界，无法据此确认取址失败。"
            if d.ambiguous:
                text += f" 另有 {d.ambiguous} 台取址标记不明确，未计入存档取址结果。"
                if d.restore:
                    text += f" 独立恢复试验中，{d.restore.tried} 台有网关和 DNS 等线索的终端中 {d.restore.verified} 台的绑定、网关与 DNS 吻合。仅为假设。"
                elif d.possible:
                    text += " 恢复试验未取得稳定结果。"
            add(
                "DHCP",
                "DHCP",
                "自动取址与服务器绑定",
                text,
                "未取得租约可能与链路、服务开关、地址池、中继或未支持的设备有关。标记有歧义时应回到客户端核对。",
                "选择一台明确启用 DHCP 的终端重新取址，对照租约与 show ip dhcp binding 或服务器分配记录，再查网关和 DNS。",
                [a for x in sample for a in [x.device, x.server]],
                tokens=("DHCP", "中继"),
            )
    for x in s.nat:
        actions = {
            "translated_reply": "观察到转换和回复",
            "translated_only": "观察到转换，未见匹配回复",
            "reply_only": "有回复，未确认同次转换",
            "unverified": "未确认转换或回复",
            "incomplete": "未完成",
        }
        via = "经过" if x.via else "未确认经过"
        add(
            "NAT",
            "NAT",
            f"{x.source} 到 {x.target} 的 {x.protocol.upper()} 出口探测",
            f"{x.source} → {x.target}，{via} {x.device}。"
            + (f"共尝试 {x.attempts} 次。" if x.attempts else "")
            + actions[x.status]
            + "。",
            "探测针对仿真内选定端点。能通信不保证经过指定转换，出现表项也不保证回程可达。",
            "在同一源端发起符合规则的新访问，比对出口 show ip nat translations 前后地址和端口，并核对目的侧回程。",
            [x.device, x.source, x.target],
            advice="确认报告要求哪类流量使用地址转换，再检查内外侧接口、匹配规则和返回路由。",
        )
    if s.natSkipped:
        add(
            "NAT-SKIP",
            "NAT",
            "部分出口未完成配对",
            f"{s.natSkipped} 个出口未取得有效探测样本。",
            "可能缺少匹配的内外侧端点或已达到探测上限。",
            "从指定终端访问目标，核对转换前后的地址。",
            [],
        )
    for key, n in Counter(x.issue for x in s.diagnostics).most_common():
        entries = [x for x in s.diagnostics if x.issue == key]
        specific = next(
            (
                x
                for x in entries
                if key == "vip-equals-local"
                and x.port
                and any(
                    p.device == x.device
                    and p.port.lower() == x.port.lower()
                    and p.address
                    and p.address in p.virtual
                    for p in net.signals.ports
                )
            ),
            None,
        )
        x = specific or entries[0]
        detail = f"{x.device} {x.port} 组 {x.group} 等 {n} 条诊断显示{HS[key]}。"
        if specific:
            detail += " 保存的接口地址与虚拟地址代号也一致。"
        add(
            "HSRP-" + key,
            "HSRP",
            x.device + " · " + HS[key],
            detail,
            "需要先核实同一二层域的接口和组配置。单机 Active 不能证明另一台能接管。",
            "分别查看两端接口配置和 show standby brief，对照组号、真实地址、虚拟地址与角色，再在副本测试接管。",
            [x.device],
            risk=bool(specific),
            advice="先按 VLAN 配对两台网关，区分各自的接口地址和终端共用的虚拟网关。",
        )
    if s.standby:
        counts = Counter(x.role for x in s.standby)
        x = s.standby[0]
        add(
            "HSRP",
            "HSRP",
            "主备角色与对端",
            f"共 {len(s.standby)} 条接口组记录，Active {counts['Active']} 条、Standby {counts['Standby']} 条。{x.device} {x.port} 组 {x.group} 为 {x.role}，观察到 {x.peers} 个对端。",
            "这些是接口组状态，不能按总数判断同组双机或切换成功。",
            "两端用 show standby brief 核对同一虚拟地址，检查终端网关，再在副本停用主网关并复测业务。",
            [x.device],
        )
    # A mention of aggregation alone does not specify a negotiation protocol.
    members = [p for p in net.signals.ports if p.group]
    if members and all(p.mode == "on" for p in members) and not net.signals.omitted:
        for expected in ("LACP", "PAgP"):
            promise = next(
                (
                    c
                    for c in claims
                    if c.token == expected
                    and c.assertion in ("设计", "声称成功")
                    and not c.device
                ),
                None,
            )
            if not promise:
                continue
            groups = {(p.device, p.group) for p in members}
            observed = [x for x in s.channels if (x.device, x.group) in groups]
            if len(observed) != len(groups) or any(x.protocol != "-" for x in observed):
                continue
            wired = {
                (dev, port.lower())
                for c in net.cables
                for dev, port in ((c.a, c.pa), (c.b, c.pb))
                if port
            }
            linked = sum((p.device, p.port.lower()) in wired for p in members)
            detail = f"报告{promise.source}涉及 {expected}。已识别的 {len(members)} 个成员口均使用静态 on，{linked} 个与已识别线缆匹配。仿真中相应的 {len(observed)} 个聚合口共 {sum(x.joined for x in observed)} 个成员入组。"
            add(
                "CHANNEL-DOC",
                "链路聚合",
                f"报告中的 {expected} 与已读到的静态聚合需对照",
                detail,
                "静态聚合不会协商。报告可能描述了另一版工程，端口号或接线也可能变化。",
                "按实际线缆两端查看 show etherchannel summary，核对成员及协商协议。",
                [p.device for p in members][:8],
                risk=True,
                advice="先把报告中的端口逐一对应到实际连接。确认设计要求后，再核对两端的协议与模式。",
                tokens=(),
            )
    for x in sorted(s.channels, key=lambda x: (not x.members, not x.issues, x.up))[:8]:
        detail = (
            f"{x.device} Po{x.group}（"
            + {"-": "静态", "mixed": "模式混合", "unknown": "模式未知"}.get(
                x.protocol, x.protocol
            )
            + f"）入组 {x.joined}/{x.members}，逻辑口"
            + ("已启用" if x.up else "未起链")
            + "。"
        )
        if x.reserve:
            detail += f" 另有 {x.reserve} 个备用成员。"
        if x.issues:
            detail += "、".join(CH[k] for k in x.issues) + "。"
        add(
            "CHANNEL",
            "链路聚合",
            f"{x.device} 的聚合口 Po{x.group}",
            detail,
            "仅凭并行线和端口数量无法判断带宽或容错。备用成员不一定是故障。",
            "在两端执行 show etherchannel summary，核对模式、成员标记与放行 VLAN，在副本断开一个成员后复测。",
            [x.device, x.peer],
            tokens=("链路聚合", "LACP", "PAgP"),
        )
    return result
