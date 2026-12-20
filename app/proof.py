"""Configuration evidence versus optional user supplied show snapshots. No CLI execution."""

from collections import Counter, defaultdict
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Device = Annotated[str, Field(pattern=r"^(?:SW|R|FW|AP|PC|SRV|DEV|WAN)[1-9]\d{0,2}$")]
Port = Annotated[
    str,
    Field(
        pattern=r"(?i)^(?:Vlan|Loopback|FastEthernet|GigabitEthernet|TenGigabitEthernet|Ethernet|Serial|Port-channel)\d{1,4}(?:/\d{1,4}){0,3}(?:\.\d{1,4})?$"
    ),
]
IP = Annotated[str, Field(pattern=r"^(?:IP[1-9][0-9]{0,4})?$")]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Group(Strict):
    port: Port
    group: int = Field(ge=0, le=4095)
    version: int = Field(ge=1, le=2)
    vip: IP
    priority: int = Field(ge=0, le=255)
    preempt: bool
    track: bool


class Check(Strict):
    device: Device
    nat: list[Literal["static", "dynamic", "pat"]] = Field(max_length=3)
    inside: list[Port] = Field(max_length=128)
    outside: list[Port] = Field(max_length=128)
    missingACL: bool
    complete: bool
    other: bool
    standby: list[Group] = Field(max_length=128)


ProofSignals = Annotated[list[Check], Field(max_length=512)]


class Learned(Strict):
    code: Literal["C", "L", "S", "R", "O", "D", "B", "I"]
    net: str = Field(
        pattern=r"^(?:default|N[1-9][0-9]{0,4}/(?:[1-9]|[12][0-9]|3[0-2]))?$"
    )


class State(Strict):
    group: int = Field(ge=0, le=4095)
    state: Literal["active", "standby", "init", "learn", "listen", "speak"]
    vip: IP


class PortChannel(Strict):
    group: int = Field(ge=1, le=65535)
    protocol: Literal["LACP", "PAgP", "-"]
    up: bool
    joined: int = Field(ge=0, le=256)
    members: int = Field(ge=0, le=256)
    suspended: int = Field(ge=0, le=256)

    @model_validator(mode="after")
    def member_count(self):
        if self.joined + self.suspended > self.members:
            raise ValueError("聚合成员数不一致")
        return self


PacketCount = Annotated[int, Field(ge=0, le=999_999_999_999_999)]


class Tunnel(Strict):
    """One user-reported IOS IKEv1 / ESP pair. Session is a per-preview label."""

    port: Port
    local: IP
    remote: IP
    session: str = Field(pattern=r"^[0-9a-f]{32}$")
    esp: Literal["aes128", "aes192", "aes256", "3des", "des", "unknown"] = "unknown"
    integrity: Literal["sha1", "sha256", "sha384", "sha512", "md5", "unknown"] = (
        "unknown"
    )
    encaps: PacketCount
    encrypt: PacketCount
    decaps: PacketCount
    decrypt: PacketCount

    @model_validator(mode="after")
    def distinct_ends(self):
        if not self.local or self.local == self.remote:
            raise ValueError("隧道端点缺失或冲突")
        return self


class Snapshot(Strict):
    device: Device
    phase: Literal["before", "after"] = "before"
    kind: Literal["route", "nat", "hsrp", "channel", "vpn"]
    tunnel: Tunnel | None = None
    channels: list[PortChannel] = Field(default_factory=list, max_length=128)
    routes: list[Learned] = Field(default_factory=list, max_length=512)
    groups: list[State] = Field(default_factory=list, max_length=128)
    partial: bool = False
    translations: int = Field(default=0, ge=0, le=10000)
    staticCount: int = Field(default=0, ge=0, le=10000)

    @model_validator(mode="after")
    def correct_type(self):
        if (
            (self.routes and self.kind != "route")
            or ((self.tunnel is not None) != (self.kind == "vpn"))
            or (self.channels and self.kind != "channel")
            or len({c.group for c in self.channels}) != len(self.channels)
            or (self.groups and self.kind != "hsrp")
            or ((self.staticCount or self.translations) and self.kind != "nat")
        ):
            raise ValueError("运行记录与命令不一致")
        return self


ROUTE = "动态路由"
NAT = "NAT"
HSRP = "HSRP"
VPN = "VPN"
COMMANDS = {
    VPN: "连接 VPN，在受保护的访问前后分别采集 show crypto isakmp sa 和 show crypto ipsec sa。",
    ROUTE: "在目标路由器执行 show ip route 和 show ip protocols。对照目标网段、路由来源与下一跳，在对端复查回程。OSPF 再核对 show ip ospf neighbor。",
    NAT: "记录转换前的表。从内网终端向预期外网服务发起新访问，立即在实际出口执行 show ip nat translations 和 show ip nat statistics，对照本次内外地址及命中变化。",
    HSRP: "在同一时刻对两台网关执行 show standby brief，检查同组同虚拟地址的 Active、Standby。仅在副本中停用主网关，复测角色和相同业务，再恢复。",
}
WHY = {
    VPN: "只有能关联到本工程的同一组会话，才可以比较业务前后的双向计数。",
    ROUTE: "能访问还可能依赖直连、静态或默认路由。配置了进程不能证明预期前缀已经学到。",
    NAT: "模拟外网可能有返回内网的路由。能打开网页不能证明这次流量完成了地址转换。",
    HSRP: "网关正常时业务可用，不能证明故障时能接替。主机若指向真实接口地址，还可能绕过虚拟网关。",
}
ASK = {
    VPN: "怎么用前后两次的记录说明隧道承载了双向流量？",
    ROUTE: "你怎么确认目标网段是动态学到的？",
    NAT: "怎样证明这次访问真的做了地址转换？",
    HSRP: "怎样验证备用网关能接替主网关？",
}
PROT = {"RIP": "R", "OSPF": "O", "EIGRP": "D", "BGP": "B"}


def _bindings(net, device):
    access = getattr(getattr(net, "simulation", None), "access", None)
    return [v for v in access.vpn if v.applied and v.device == device] if access else []


def vpn_result(
    net, snapshots, device: str, port: str | None
) -> tuple[bool, str] | None:
    """Compare submitted observations only. Cannot attest origin or traffic identity."""
    rows = [s for s in snapshots if s.kind == "vpn" and s.device == device]
    if not rows:
        return None
    by_phase = {s.phase: s.tunnel for s in rows}
    if len(rows) != 2 or len(by_phase) != 2 or any(s.partial for s in rows):
        return False, "需同一次访问前、后各一组完整的 IKE 和 IPsec 记录。"
    a, b = by_phase["before"], by_phase["after"]
    if (a.session, a.port, a.local, a.remote) != (b.session, b.port, b.local, b.remote):
        return False, "两组记录的设备、端点、会话或选流范围有变化，请在同一会话内重测。"
    candidates = _bindings(net, device)
    bound = [v for v in candidates if v.port and v.port.lower() == a.port.lower()]
    if (
        not port
        or port.lower() != a.port.lower()
        or len(bound) != 1
        or any(not v.port for v in candidates)
        or net.simulation.access.limited
    ):
        return False, "记录未能唯一对应本工程的出口策略，请核对接口和工程版本。"
    ports = net.signals.ports
    owners = [p for p in ports if p.address == a.local]
    if (
        len(owners) != 1
        or any(a.local in getattr(p, "virtual", ()) for p in ports)
        or owners[0].device != device
        or owners[0].port.lower() != port.lower()
        or owners[0].shutdown
    ):
        return False, "本端地址和出口与工程未能唯一对应，请核对采集设备。"
    v = bound[0]
    if not v.ready or v.kind not in ("site", "remote"):
        return False, "工程里的隧道类型或配置依据不完整，请核对工程版本。"
    if (a.esp, a.integrity) != (b.esp, b.integrity) or "unknown" in (
        a.esp,
        a.integrity,
    ):
        return False, "两次记录的 ESP 套件未能对应，请重新采集。"
    profile = getattr(v, "profile", None)
    if profile and (
        profile.esp not in ("unknown", a.esp)
        or profile.integrity not in ("unknown", a.integrity)
    ):
        return False, "运行记录与工程的 ESP 套件不一致，请核对配置版本。"
    if v.kind == "site":
        owners = [p for p in ports if a.remote and p.address == a.remote]
        peers = [
            p
            for p in _bindings(net, v.peer)
            if p.kind == "site" and p.ready and p.port and p.peer == device
        ]
        if (
            not v.peer
            or len(owners) != 1
            or any(a.remote in getattr(p, "virtual", ()) for p in ports)
            or owners[0].device != v.peer
            or owners[0].shutdown
            or len(peers) != 1
            or owners[0].port.lower() != peers[0].port.lower()
        ):
            return False, "站点对端未能与工程两端的出口对应，请核对对端地址。"
    delta = [
        getattr(b, k) - getattr(a, k)
        for k in ("encaps", "encrypt", "decaps", "decrypt")
    ]
    if min(delta) < 0:
        return False, "计数回落，请确认前后顺序，避开会话重建后重新采集。"
    if min(delta) == 0:
        return False, "记录有 IKE 会话，但 ESP 计数未双向增长。请核对选流范围和回程。"
    if delta[0] != delta[1] or delta[2] != delta[3]:
        return False, "封装与加密或解封装与解密增量不一致，请在业务结束后重新采集。"
    return True, (
        f"所交记录显示同一 IKEv1 会话双向传输，ESP 加密增加 {delta[1]} 包、"
        f"解密增加 {delta[3]} 包。仅反映采样时段，仍需核对具体业务。"
    )


def review(net, claims, goals, snapshots):
    items = []

    def note(key, area, level, title, evidence, advice, dev=()):
        items.append(
            {
                "rule": "RUN-" + key,
                "area": area,
                "level": level,
                "title": title,
                "evidence": evidence,
                "impact": WHY[area],
                "advice": advice,
                "verify": COMMANDS[area],
                "devices": list(dev),
            }
        )

    requested = set(goals)
    cited = defaultdict(list)
    for c in claims:
        if (
            c.kind == "service"
            and c.token in (*PROT, ROUTE, NAT, HSRP)
            and getattr(c, "assertion", "提及") not in ("提及", "验证计划")
        ):
            k = ROUTE if c.token in PROT else c.token
            cited[k].append(f"{c.source} {c.token}（{c.assertion}）")
            requested.add(k)
    signals = net.signals if net else None
    checks = signals.checks if signals else []

    def intent(k):
        refs = cited[k][:3]
        if k in goals:
            refs.insert(0, "本次选定的检查目标")
        return "；".join(refs) + ("。" if refs else "")

    bydev = (
        {
            d.id: [a for a in d.features if a in PROT]
            for d in net.devices
            if set(d.features) & PROT.keys()
        }
        if net
        else {}
    )
    route = [v for v in snapshots if v.kind == "route"]
    natshots = [v for v in snapshots if v.kind == "nat"]
    hshots = [v for v in snapshots if v.kind == "hsrp"]
    for device in sorted({s.device for s in snapshots if s.kind == "vpn"}):
        # Applied policies present the result on their own VPN card.
        if not _bindings(net, device):
            note(
                "VPN",
                VPN,
                "待验证",
                device + " · 核对 VPN 记录来源",
                "本次提交了运行记录，尚未匹配到该设备的已应用 VPN 策略。",
                "确认工程版本、采集设备和应用策略的出口。",
                [device],
            )
    if ROUTE in requested and not bydev:
        note(
            "ROUTE-MISSING",
            ROUTE,
            "待验证" if net else "未知",
            "尚未核实动态路由配置",
            intent(ROUTE) + "当前材料未读到支持的动态路由进程。",
            "先确定哪两端需要动态学习，检查是否仅依赖静态路由。",
        )
    unsampled = [k for k in bydev if not any(v.device == k for v in route)]
    if unsampled:
        evidence = "；".join(k + " " + "/".join(bydev[k]) for k in unsampled[:8])
        note(
            "ROUTE-CHECK",
            ROUTE,
            "待验证",
            "配置了路由协议，哪些网段真正学到了？",
            intent(ROUTE)
            + evidence
            + f"。共 {len(unsampled)} 台相关设备没有路由表输出。",
            "选一个非直连目标，核对它对应的来源代码。R 对应 RIP，O 对应 OSPF，D 对应 EIGRP，S 是静态路由。",
            unsampled[:8],
        )
    for v in route:
        phase = "操作前" if v.phase == "before" else "操作后"
        codes = Counter(r.code for r in v.routes)
        want = bydev.get(v.device, [])
        learned = [p for p, code in PROT.items() if codes[code]]
        missing = [p for p in want if p not in learned]
        details = (
            "、".join(f"{k} 类 {n} 条" for k, n in codes.items()) or "未识别到路由条目"
        )
        txt = (
            f"{v.device} {phase}的 show ip route 摘录中{details}。"
            + ("已配置 " + "、".join(want) + "。" if want else "")
            + ("摘录可能不完整。" if v.partial else "")
        )
        targets = [
            c
            for c in claims
            if c.kind == "route" and c.device == v.device and c.net and c.token in PROT
        ]
        # A route of the right type on another subnet cannot verify a promised prefix.
        unresolved = False
        for c in targets:
            exact = {r.code for r in v.routes if r.net == c.net}
            if PROT[c.token] in exact:
                continue
            unresolved = True
            detail = (
                "同前缀所见代码为 " + ",".join(sorted(exact))
                if exact
                else "未匹配到该精确前缀"
            )
            uncertain = v.partial or not exact
            if v.partial:
                detail += "，摘录可能不完整"
            if not exact and (
                c.net.startswith("DN") or any(not r.net for r in v.routes)
            ):
                detail += "，有网段或掩码未能与工程对应"
            note(
                "ROUTE-TARGET",
                ROUTE,
                "待验证" if uncertain else "风险",
                f"{v.device} {phase} {c.net} 目标前缀来源需核实",
                f"{c.source} 写明 {c.net} 使用 {c.token}，{detail}。",
                "核对同一时点、路由域和精确前缀，检查汇总路由及优先级更高的静态路由。",
                [v.device],
            )
        if missing or not learned:
            note(
                "ROUTE-LEARN",
                ROUTE,
                "待验证" if v.partial or not want or not v.routes else "风险",
                v.device
                + " "
                + phase
                + "路由表未见"
                + ("、".join(missing) or "动态")
                + "路由",
                txt,
                "先排除输出截断和没有远端网段的情况，再核对宣告接口、掩码、被动接口、相邻设备及静态路由优先级。",
                [v.device],
            )
        else:
            note(
                "ROUTE-SEEN",
                ROUTE,
                "待验证" if v.partial or unresolved or not want else "合理",
                v.device + " " + phase + "读到动态路由条目",
                txt,
                "继续核对指定业务网段的最具体匹配及回程，不能把任一动态条目当成全网验证。",
                [v.device],
            )
    nats = [p for p in checks if p.nat or p.inside or p.outside]
    if NAT in requested and not nats:
        uncertain = (
            not checks
            or any(p.other or not p.complete for p in checks)
            or any(v.translations or v.staticCount for v in natshots)
        )
        level = "未知" if not net else "待验证" if uncertain else "风险"
        note(
            "NAT-MISSING",
            NAT,
            level,
            "出网设计缺少可核对的 NAT 配置",
            intent(NAT) + "未在已支持的 IOS 配置中匹配到常规地址转换规则。",
            "先确认任务是否要求转换，以及是否由上游或防火墙承担。需要本机转换时再核对内外方向、源地址匹配和转换规则。",
        )
    for p in nats:
        problems = [
            name
            for val, name in [
                (p.inside, "inside 接口"),
                (p.outside, "outside 接口"),
                (p.nat, "转换规则"),
            ]
            if not val
        ]
        if p.missingACL:
            problems.append("被引用的访问列表定义")
        if set(p.inside) & set(p.outside):
            problems.append("内外接口方向的一致性")
        info = (
            f"{p.device} 内侧 {len(p.inside)} 个接口、外侧 {len(p.outside)} 个接口，规则类型 "
            + ("、".join(t.upper() for t in p.nat) or "未识别")
            + "。"
        )
        if problems:
            note(
                "NAT-CONFIG",
                NAT,
                "风险" if p.complete and not p.other else "待验证",
                p.device + " 地址转换要素待补核",
                info + "需核对" + "、".join(problems) + "。",
                "检查实际经过的边界及接口方向，核实匹配范围与源网段。特殊转换或上游转换需另行说明。",
                [p.device],
            )
        elif not any(v.device == p.device for v in natshots):
            note(
                "NAT-CHECK",
                NAT,
                "待验证",
                p.device + " 已见 NAT 配置，需核对转换命中",
                info,
                "让一台内网终端发起匹配规则的业务，比较命中前后的记录。",
                [p.device],
            )
    for v in natshots:
        before = next(
            (x for x in natshots if x.device == v.device and x.phase == "before"), None
        )
        phase = "操作前" if v.phase == "before" else "操作后"
        info = f"{v.device} {phase}的转换表识别到 {v.translations} 条带外部端点的协议会话和 {v.staticCount} 条仅映射记录（含静态端口映射）。"
        if v.partial:
            info += "摘录可能不完整。"
        if v.phase == "after" and before:
            info += f"操作前记录有 {before.translations} 条协议会话。" + (
                "操作前摘录可能不完整。" if before.partial else ""
            )
        expected = any(
            p.device == v.device and ("dynamic" in p.nat or "pat" in p.nat)
            for p in nats
        )
        # An empty table after a test warrants investigation for dynamic translation.
        # A static-only design may have a persistent entry even without traffic.
        risk = v.phase == "after" and not v.partial and not v.translations and expected
        note(
            "NAT-RESULT",
            NAT,
            "风险" if risk else "待验证",
            v.device
            + " "
            + phase
            + ("转换记录需匹配本次访问" if v.translations else "未见协议会话"),
            info,
            "仅有静态映射或空表不能断定失败。确认测试源、目标和采集时刻，排除会话老化和走错出口。",
            [v.device],
        )
    groups = defaultdict(list)
    for p in checks:
        for h in p.standby:
            port = next(
                (
                    q
                    for q in signals.ports
                    if q.device == p.device and q.port.lower() == h.port.lower()
                ),
                None,
            )
            subnet = port.net if port else ""
            key = (subnet, port.vlan if port else None)
            if not subnet:
                key = ("unknown-" + p.device, h.port)
            # An SVI with shutdown/no ip address can still carry a standby
            # command. Correlate peers on the same VLAN as candidates only.
            if port and port.vlan and h.port.lower().startswith("vlan"):
                key = (f"VLAN {port.vlan}", port.vlan)
            groups[key].append((p.device, h, port))
    if HSRP in requested and not groups:
        note(
            "HSRP-MISSING",
            HSRP,
            "待验证" if net else "未知",
            "虚拟网关尚无对应配置证据",
            intent(HSRP) + "没有读到可识别的 standby 组。",
            "对照真实网关上的对应 VLAN 接口，确认采用的冗余协议；双设备本身不构成 HSRP。",
        )
    compatible = defaultdict(list)
    for (segment, _), peers in groups.items():
        for group in sorted({h.group for _, h, _ in peers}):
            rows = [x for x in peers if x[1].group == group]
            devs = sorted({d for d, _, _ in rows})
            vips = {h.vip for _, h, _ in rows if h.vip}
            config = "；".join(
                f"{d} {h.port} 组 {group} v{h.version} 虚拟地址 {h.vip or '未列出'} 优先级 {h.priority}"
                + (" 抢占" if h.preempt else "")
                + (" 跟踪" if h.track else "")
                for d, h, _ in rows[:5]
            )
            warn = []
            if len(devs) < 2:
                warn.append("同网段同组只匹配到一台，核对对端组号和网段")
            if len(vips) > 1:
                warn.append("同组虚拟地址不一致")
            if len({h.version for _, h, _ in rows}) > 1:
                warn.append("版本不一致")
            if any(h.group > 255 and h.version == 1 for _, h, _ in rows):
                warn.append("组号超过 v1 范围")
            real = {p.address for _, _, p in rows if p and p.address}
            if real & vips:
                warn.append("虚拟地址与真实接口地址相同")
            down = [d for d, h, p in rows if p and p.shutdown]
            if down:
                warn.append("、".join(down) + " 有 shutdown")
            no_addr = [d for d, h, p in rows if not p or not p.address]
            if no_addr:
                warn.append("、".join(no_addr) + " 未读到真实接口地址")
            ready = [d for d, h, p in rows if p and p.address and not p.shutdown]
            if len(ready) < 2:
                warn.append(f"只读到 {len(ready)} 个具有真实地址且未见关闭的候选口")
            if len({p.net for _, _, p in rows if p and p.net}) > 1:
                warn.append("对应网段不同")
            if (
                not warn
                and len(vips) == 1
                and len(rows) == len(devs)
                and all(h.vip for _, h, _ in rows)
            ):
                compatible[group, next(iter(vips))].append(set(devs))
            if warn:
                note(
                    "HSRP-PAIR",
                    HSRP,
                    "风险",
                    f"{segment} 组 {group} 主备条件需核对",
                    config + "。" + "；".join(warn) + "。",
                    "先确认同一二层广播域和项目分组，排除多组分担或异地同网段设计，再统一配对参数。",
                    devs,
                )
            elif not any(
                v.device in devs
                and any(g.group == group and g.vip in vips for g in v.groups)
                for v in hshots
            ):
                note(
                    "HSRP-CHECK",
                    HSRP,
                    "待验证",
                    f"{segment} 组 {group} 需要主备状态",
                    config + "。",
                    "同优先级或未开抢占不一定错误。若要求主路恢复后抢回，核对优先级与抢占；若仅断上联，还要检查跟踪及降幅。",
                    devs,
                )
            if len(vips) == 1:
                nets = {p.net for _, _, p in rows if p and p.net}
                clients = [
                    h.device
                    for h in signals.hosts
                    if h.net in nets and h.gateway in real - vips
                ]
                pools = [
                    h.device
                    for h in signals.pools
                    if h.net in nets
                    and h.enabled is not False
                    and h.gateway in real - vips
                ]
                if clients or pools:
                    note(
                        "HSRP-GATEWAY",
                        HSRP,
                        "风险",
                        segment + " 的默认网关指向真实接口",
                        config
                        + "。使用真实地址的终端或地址池提供者有 "
                        + "、".join((clients + pools)[:8])
                        + "。",
                        "若这些终端要享受主备保护，对照虚拟网关，检查终端手填地址与 DHCP 下发网关，重新获取租约。",
                        devs,
                    )
    # A snapshot has no interface identifier. Do not combine equal group numbers
    # across VLANs, ambiguous configurations, or duplicate rows on the same device.
    observed = defaultdict(dict)
    uncertain = set()
    for v in hshots:
        label = "操作前" if v.phase == "before" else "操作后"
        if not v.groups:
            note(
                "HSRP-UNKNOWN",
                HSRP,
                "待验证",
                v.device + " " + label + "未识别到主备状态",
                "没有可对应的 HSRP 表格行。",
                "核对命令、设备和采集时点，粘贴完整输出。",
                [v.device],
            )
        for g in v.groups:
            if not g.vip:
                note(
                    "HSRP-UNKNOWN",
                    HSRP,
                    "待验证",
                    v.device + " " + label + "虚拟地址未对应",
                    f"组 {g.group} 的运行虚拟地址未匹配本工程代号。",
                    "核对是否使用相同版本的工程。",
                    [v.device],
                )
                continue
            key = (g.group, g.vip, v.phase)
            if v.partial or v.device in observed[key]:
                uncertain.add(key)
            if v.device in observed[key]:
                observed[key][v.device] = "重复记录"
            else:
                observed[key][v.device] = g.state
    for (num, vip, phase), roles in observed.items():
        a = [d for d, k in roles.items() if k == "active"]
        b = [d for d, k in roles.items() if k == "standby"]
        baseline = (num, vip, "before")
        prev = observed.get(baseline, {})
        candidates = compatible[num, vip]
        matched = len(candidates) == 1 and roles.keys() <= candidates[0]
        reliable = (num, vip, phase) not in uncertain and matched
        previous = Counter(prev.values())
        changed = (
            phase == "after"
            and reliable
            and baseline not in uncertain
            and prev.keys() <= candidates[0]
            and len(a) == 1
            and len(b) <= 1
            and prev.get(a[0]) == "standby"
            and previous["active"] == previous["standby"] == 1
        )
        msg = "；".join(d + " " + k for d, k in roles.items())
        if not matched:
            msg += "。组号、虚拟地址与工程中的有效主备接口未能唯一对应"
        if (num, vip, phase) in uncertain:
            msg += "。输出可能不完整或记录重复"
        if changed:
            msg += "。此前为备用的 " + a[0] + " 在操作后报告为 Active"
        level = "待验证"
        if reliable:
            if len(a) > 1 or len(b) > 1:
                level = "风险"
            elif len(a) == 1 and (len(b) == 1 or changed):
                level = "合理"
        note(
            "HSRP-STATE",
            HSRP,
            level,
            f"组 {num} {vip} "
            + ("操作前" if phase == "before" else "操作后")
            + "主备状态",
            msg + "。",
            "核对是否同一 VLAN、相同时点。两台都为 Active 时优先检查二层隔离、版本、组号及相互可见性。状态变化还需与业务恢复记录对应。",
            list(roles),
        )
    return items
