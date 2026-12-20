"""Packet Tracer browser import. No binary, file paths, arbitrary CLI or device names."""

from collections import Counter
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from . import simulation as sim
from . import topology
from .proof import ProofSignals

Id = Annotated[str, Field(pattern=r"^(SW|R|FW|AP|PC|SRV|DEV|WAN)[1-9][0-9]{0,2}$")]
Port = Annotated[
    str,
    Field(
        max_length=42,
        pattern=r"(?i)^(?:(?:FastEthernet|GigabitEthernet|TenGigabitEthernet|Serial|Ethernet|Port|Switch|USB|Coaxial|Modem|Fiber) ?[0-9]{1,4}(?:/[0-9]{1,4}){0,3}|Backbone|Internet|Switch|PC|FastEthernet|Ethernet|GigabitEthernet|Serial)?$",
    ),
]
Setting = Annotated[str, Field(pattern=r"^(?:Trunk|Access|VLAN [1-9][0-9]{0,3})?$")]
Feature = Literal[
    "三层转发",
    "静态路由",
    "DHCP地址池",
    "RIP",
    "OSPF",
    "EIGRP",
    "BGP",
    "ACL",
    "链路聚合",
    "Trunk",
]
TYPES = {
    "交换机": ("SW", "交换机"),
    "三层交换机": ("SW", "交换机"),
    "路由器": ("R", "路由器"),
    "无线路由器": ("R", "路由器"),
    "防火墙": ("FW", "防火墙"),
    "无线AP": ("AP", "无线AP"),
    "终端": ("PC", "终端"),
    "笔记本": ("PC", "终端"),
    "打印机": ("PC", "终端"),
    "IP电话": ("PC", "终端"),
    "服务器": ("SRV", "服务器"),
    "广域网云": ("WAN", "其他"),
    "其他": ("DEV", "其他"),
}
INSTRUCTION = """本次依据为学生的 Packet Tracer 工程摘要。设备代号由系统分配。只使用提供的直连端点、端口和已保存的配置线索。并行线缆不自动代表聚合、负载均衡或故障切换。没列出的配置和无线关联保持未知。独立仿真只反映 OpenPacketLab 教学模型的样本，不能声称亲自运行过 Packet Tracer 或已证实真实业务成功。先问一项真实连接能支持什么网络职责，再结合学生水平讨论接入位置、配置用途或验证方法。不得考设备编号、端口号背诵、图标或方位。遵守所选知识范围。先读 whole_network 整网摘要，按终端、分支、骨干、服务的实际连接理解设计。路径是物理候选，不能当作报文经过的路径。设备可兼任多层。对照 evidence、why、check 和设备依赖解释设计的好处、适用条件、影响及可做的小实验。命令仅引用所给设备已摘录配置，代号不是实际 IP。讨论聚合需区分并行线、双方配置与运行结果。讨论 DHCP 要区分提供者、网关及中继。出题时只问当前目标，不泄露结论。直接提供设备代号，问其技术作用、分层依据或验证办法，不要求学生找出或回答代号。"""


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Device(Strict):
    id: Id
    kind: str = Field(max_length=10)
    features: list[Feature] = Field(max_length=10)
    vlans: list[Annotated[int, Field(ge=1, le=4094)]] = Field(max_length=128)


class Cable(Strict):
    a: Id
    b: Id
    pa: Port
    pb: Port
    ma: Setting
    mb: Setting
    media: Literal["铜缆", "光纤", "串口"]

    @property
    def pair(self):
        return tuple(sorted((self.a, self.b)))


Ip = Annotated[str, Field(pattern=r"^(?:IP[1-9][0-9]{0,4})?$")]
Subnet = Annotated[
    str, Field(pattern=r"^(?:N[1-9][0-9]{0,4}/(?:[1-9]|[12][0-9]|3[0-2]))?$")
]


Vlan = Annotated[int, Field(ge=1, le=4094)]
InterfaceName = Annotated[
    str,
    Field(
        pattern=r"(?i)^(?:Vlan|Loopback|FastEthernet|GigabitEthernet|TenGigabitEthernet|Ethernet|Serial|Port-channel)\d{1,4}(?:/\d{1,4}){0,3}(?:\.\d{1,4})?$"
    ),
]


class Interface(Strict):
    vlan: Vlan | None = None
    virtual: list[Ip] = Field(default_factory=list, max_length=16)
    badMask: bool = False
    boundary: bool = False
    isolated: bool = False
    device: Id
    port: str = Field(
        pattern=r"(?i)^(?:Server|(?:Vlan|Loopback|FastEthernet|GigabitEthernet|TenGigabitEthernet|Ethernet|Serial|Port-channel)\d{1,4}(?:/\d{1,4}){0,3}(?:\.\d{1,4})?)$"
    )
    address: Ip
    net: Subnet
    helpers: list[Ip] = Field(max_length=16)
    shutdown: bool
    setting: str = Field(pattern=r"^(?:Trunk|Access|VLAN [1-9][0-9]{0,3}|三层口)?$")
    group: int = Field(ge=0, le=9999)
    mode: Literal["", "on", "active", "passive", "desirable", "auto"]


class Pool(Strict):
    device: Id
    type: Literal["IOS", "Server"]
    enabled: bool | None
    net: Subnet
    gateway: Ip
    dns: Ip
    start: Ip
    end: Ip
    excluded: int = Field(ge=0, le=100000)
    gatewayExcluded: bool | None
    capacity: int | None = Field(ge=0, le=99999999)
    rangeOK: bool | None
    gatewayOK: bool | None
    collision: bool


class Host(Strict):
    device: Id
    address: Ip
    net: Subnet
    gateway: Ip
    gatewayOK: bool | None
    gatewayNet: Subnet = ""
    excludedBy: list[Id] = Field(default_factory=list, max_length=16)
    dhcp: bool | None
    boundary: bool = False
    badMask: bool = False


class Route(Strict):
    device: Id
    net: Subnet | Literal["default"]
    hop: Ip
    port: InterfaceName | Literal["", "Null0", "null0"]
    distance: int = Field(ge=0, le=255, default=1)
    direct: list[InterfaceName] = Field(default_factory=list, max_length=16)
    recursive: list[Subnet] = Field(default_factory=list, max_length=8)
    misaligned: bool = False


class Speaker(Strict):
    device: Id
    protocol: Literal["RIP", "OSPF", "EIGRP"]
    area: int | None = Field(default=None, ge=0, le=4294967295)
    ports: list[InterfaceName] = Field(default_factory=list, max_length=128)
    nets: list[Subnet] = Field(default_factory=list, max_length=128)


class SwitchPort(Strict):
    device: Id
    port: InterfaceName
    # Empty means unknown. Never assume that an omitted list passes every VLAN.
    allowed: str = Field(
        default="",
        max_length=512,
        pattern=r"^(?:all|none|\d{1,4}(?:-\d{1,4})?(?:,\d{1,4}(?:-\d{1,4})?)*)?$",
    )
    native: Vlan | None = None
    shutdown: bool = False
    trunk: bool = False

    @model_validator(mode="after")
    def valid_ranges(self) -> Self:
        if self.allowed not in ("", "all", "none"):
            for part in self.allowed.split(","):
                a, _, b = part.partition("-")
                if not 1 <= int(a) <= int(b or a) <= 4094:
                    raise ValueError("Trunk 放行范围无效")
        return self


class Overlap(Strict):
    a: Subnet
    b: Subnet


# Saved configuration terms, not a claim about design goals or runtime results.
# Only IDs in course_knowledge.json are used. Never carry raw IOS, SSIDs or addresses.
LESSON_TERMS: dict[str, tuple[str, ...]] = {
    "1-2": ("带宽",),
    "2-1": (
        "端口速率",
        "双工",
    ),
    "2-2": ("IPv4地址",),
    "2-3": (
        "端口安全",
        "静态MAC",
    ),
    "2-4": (
        "默认网关",
        "静态ARP",
        "ICMP",
    ),
    "2-5": (
        "TCP",
        "UDP",
    ),
    "3-1": (
        "HTTP",
        "HTTPS",
    ),
    "3-2": ("FTP",),
    "3-3": (
        "DNS",
        "DNS记录",
        "DNS客户端",
    ),
    "3-4": (
        "DHCP",
        "DHCP地址池",
        "DHCP客户端",
    ),
    "3-5": (
        "SMTP",
        "POP3",
        "邮件域",
        "邮件客户端",
    ),
    "4-1": (
        "SSID",
        "无线认证",
    ),
    "4-2": ("无线路由器",),
    "5-1": ("三层转发",),
    "5-2": ("路由口",),
    "5-3": (
        "VLAN",
        "Access",
        "Trunk",
        "SVI",
        "802.1Q",
        "单臂路由",
    ),
    "5-4": ("DHCP中继",),
    "5-5": (
        "STP",
        "RSTP",
        "PortFast",
        "BPDU防护",
        "链路聚合",
        "LACP",
        "PAgP",
        "静态聚合",
        "HSRP",
    ),
    "6-1": (
        "静态路由",
        "默认路由",
        "EIGRP",
        "BGP",
        "路由重分发",
    ),
    "6-2": ("路由汇总",),
    "6-3": (
        "RIP",
        "RIPv2",
    ),
    "6-4": (
        "HDLC",
        "PPP",
        "PAP",
        "CHAP",
        "帧中继",
    ),
    "6-5": (
        "PPPoE",
        "NAT",
        "PAT",
        "静态NAT",
        "NAT匹配ACL",
        "NAT地址池引用",
    ),
    "X1": ("OSPF",),
    "X2": ("标准ACL",),
    "X3": (
        "扩展ACL",
        "ACL应用",
    ),
    "X4": ("IPv6",),
    "X5": (
        "IPv6地址",
        "IPv6静态路由",
        "SLAAC",
        "DHCPv6",
    ),
    "X6": (
        "IPv6路由",
        "OSPFv3",
        "RIPng",
    ),
    "X7": ("隧道",),
    "X8": ("AAA",),
    "X9": ("GRE",),
    "X10": (
        "IPSec",
        "IKE",
    ),
}
_LESSON_VOCABULARY = frozenset(
    term for terms in LESSON_TERMS.values() for term in terms
)


class Lesson(Strict):
    device: Id
    terms: list[Annotated[str, Field(max_length=24)]] = Field(
        min_length=1, max_length=len(_LESSON_VOCABULARY)
    )

    @model_validator(mode="after")
    def known_terms(self) -> Self:
        terms = set(self.terms)
        if len(terms) != len(self.terms) or not terms <= _LESSON_VOCABULARY:
            raise ValueError("课程配置线索未列入白名单或重复")
        return self


class EgressSource(Strict):
    """Only stable aliases and aggregate match counts may cross the browser boundary."""

    net: Subnet
    vlan: Vlan | None = None
    sample: Id | Literal[""] = ""
    missed: Id | Literal[""] = ""
    gateway: Id | Literal[""] = ""
    path: list[Id] = Field(default_factory=list, max_length=16)
    coverage: Literal["all", "some", "none", "unknown"]
    total: int = Field(default=0, ge=0, le=1024)
    matched: int = Field(default=0, ge=0, le=1024)
    route: Literal["candidate", "bypass", "unknown"] = "unknown"
    back: Literal["candidate", "bypass", "unknown"] = "unknown"

    @model_validator(mode="after")
    def counts(self):
        if (
            not self.net
            or (self.coverage == "unknown" and self.matched)
            or (self.missed and self.coverage not in ("some", "none"))
        ):
            raise ValueError("出口来源缺少有效的网段或匹配证据")
        if self.matched > self.total or (
            self.coverage != "unknown"
            and (
                not self.total
                or self.coverage
                != (
                    "none"
                    if not self.matched
                    else "all"
                    if self.matched == self.total
                    else "some"
                )
            )
        ):
            raise ValueError("出口 ACL 核对数量不一致")
        return self


class Egress(Strict):
    device: Id
    linkIssue: Literal["", "shutdown", "address"] = ""
    translated: InterfaceName | Literal[""] = ""
    reason: Literal["wan", "serial", "public", "nat", "default", "edge"]
    outside: InterfaceName | Literal[""] = ""
    inside: InterfaceName | Literal[""] = ""
    peer: Id | Literal[""] = ""
    direction: Literal["match", "reversed", "unknown"] = "unknown"
    acl: str = Field(default="", pattern=r"^[0-9]{0,5}$")
    wide: bool = False
    sources: list[EgressSource] = Field(default_factory=list, max_length=64)
    omitted: int = Field(default=0, ge=0, le=65535)

    def valid_ids(self, ids):
        return (
            self.device in ids
            and self.device.startswith(("SW", "FW", "R"))
            and (not self.peer or (self.peer in ids and self.peer != self.device))
            and all(
                (
                    not s.path
                    or (
                        s.path[0] == (s.missed or s.sample)
                        and s.path[-1] == self.device
                        and len(set(s.path)) == len(s.path)
                    )
                )
                and all(
                    not d or d in ids for d in (s.sample, s.missed, s.gateway, *s.path)
                )
                and all(
                    not d or d.startswith(("PC", "SRV")) for d in (s.sample, s.missed)
                )
                for s in self.sources
            )
        )


class FilterBinding(Strict):
    port: InterfaceName
    direction: Literal["in", "out"]


class Filter(Strict):
    """Saved IOS IPv4 list facts only. Named list identifiers stay local."""

    device: Id
    kind: Literal["standard", "extended", "unknown"]
    number: str = Field(pattern=r"^(?:[1-9]\d?|1\d\d|1[3-9]\d\d|2[0-6]\d\d)?$")
    defined: bool
    permit: int = Field(ge=0, le=4096)
    deny: int = Field(ge=0, le=4096)
    nat: bool
    other: bool
    shadow: bool
    icmpOnly: bool
    partial: bool
    bindings: list[FilterBinding] = Field(max_length=32)

    @model_validator(mode="after")
    def consistent(self) -> Self:
        if self.number:
            n = int(self.number)
            kind = "standard" if n < 100 or 1300 <= n < 2000 else "extended"
            if self.kind != kind and not self.partial:
                raise ValueError("ACL 号与类型不一致")
        if (
            not self.device.startswith(("R", "SW"))
            or self.permit + self.deny > 4096
            or not self.defined
            and (self.permit or self.deny or not self.bindings)
            or (self.icmpOnly or self.shadow)
            and (not self.deny or not self.permit or self.partial)
            or self.icmpOnly
            and self.kind != "extended"
        ):
            raise ValueError("ACL 定义与引用线索不一致")
        return self


class Publication(Strict):
    """One saved IOS inside-source rule. No numeric IP, CLI or hostname."""

    device: Id
    protocol: Literal["tcp", "udp", "ip"]
    inside: Ip
    outside: Ip
    iface: InterfaceName | Literal[""] = ""
    insidePort: int = Field(ge=0, le=65535)
    outsidePort: int = Field(ge=0, le=65535)

    @model_validator(mode="after")
    def consistent(self) -> Self:
        if (
            not self.device.startswith(("R", "SW"))
            or not self.inside
            or bool(self.outside) == bool(self.iface)
            or (
                self.protocol == "ip"
                and (self.insidePort or self.outsidePort or self.iface)
            )
            or (self.protocol != "ip" and not (self.insidePort and self.outsidePort))
        ):
            raise ValueError("静态地址映射的地址、接口或端口不一致")
        return self


ReferenceCount = Annotated[int, Field(ge=0, le=1000000, strict=True)]


class CourseChecks(Strict):
    """Only device-local counts. No authentication or policy names."""

    device: Id
    fallback: ReferenceCount
    radius: ReferenceCount
    local: ReferenceCount
    checked: ReferenceCount
    lists: ReferenceCount
    pools: ReferenceCount
    transforms: ReferenceCount
    dynamic: ReferenceCount
    filters: ReferenceCount
    policies: ReferenceCount
    undefinedMaps: ReferenceCount
    unapplied: ReferenceCount

    @model_validator(mode="after")
    def counts(self) -> Self:
        missing = (
            self.lists
            + self.pools
            + self.transforms
            + self.dynamic
            + self.filters
            + self.policies
            + self.undefinedMaps
            + self.unapplied
        )
        if missing > self.checked or not (self.checked or self.fallback):
            raise ValueError("课程配置引用计数无效")
        return self


class Snooping(Strict):
    """Saved layer-2 DHCP inspection policy, never the client's DHCP lease."""

    device: Id
    enabled: bool
    vlanCount: int = Field(ge=0, le=4094)
    trusted: list[InterfaceName] = Field(max_length=64)
    partial: bool


class Signals(Strict):
    courseChecks: list[CourseChecks] = Field(default_factory=list, max_length=512)
    snooping: list[Snooping] = Field(default_factory=list, max_length=512)
    publications: list[Publication] = Field(default_factory=list, max_length=512)
    filters: list[Filter] = Field(default_factory=list, max_length=512)
    egress: list[Egress] = Field(default_factory=list, max_length=24)
    lessons: list[Lesson] = Field(default_factory=list, max_length=512)
    checks: ProofSignals = Field(default_factory=list)
    hosts: list[Host] = Field(default_factory=list, max_length=1024)
    routes: list[Route] = Field(default_factory=list, max_length=1024)
    speakers: list[Speaker] = Field(default_factory=list, max_length=1024)
    switchports: list[SwitchPort] = Field(default_factory=list, max_length=4096)
    overlaps: list[Overlap] = Field(default_factory=list, max_length=1024)
    omitted: int = Field(default=0, ge=0, le=1800000)
    ports: list[Interface] = Field(default_factory=list, max_length=1024)
    pools: list[Pool] = Field(default_factory=list, max_length=256)


class Network(Strict):
    simulation: sim.Result | None = None
    signals: Signals = Field(default_factory=Signals)
    version: str = Field(pattern=r"^(?:[0-9]{1,4}(?:\.[0-9]{1,5}){1,4})?$")
    devices: list[Device] = Field(min_length=1, max_length=512)
    cables: list[Cable] = Field(min_length=1, max_length=512)
    skipped: int = Field(ge=0, le=512)
    other: int = Field(ge=0, le=512)

    @model_validator(mode="after")
    def validate_graph(self) -> Self:
        ids = set()
        for d in self.devices:
            if (
                d.id in ids
                or d.kind not in TYPES
                or d.id.rstrip("0123456789") != TYPES[d.kind][0]
            ):
                raise ValueError("设备编号冲突或类型不符")
            ids.add(d.id)
        if isinstance(self.simulation, sim.Simulation):
            self.simulation.validate_inventory(
                ids, len(self.cables) + self.skipped + self.other, self.cables
            )
        seen = set()
        for p in self.signals.ports:
            key = (p.device, p.port.lower())
            if (
                p.device not in ids
                or bool(p.group) != bool(p.mode)
                or not all(p.helpers)
                or (key in seen and key[1] != "server")
            ):
                raise ValueError("端口配置与设备记录不符")
            seen.add(key)
        if any(pool.device not in ids for pool in self.signals.pools):
            raise ValueError("地址池设备不存在")
        cfg = self.signals
        checked = {r.device for r in cfg.courseChecks}
        if len(checked) != len(cfg.courseChecks) or any(
            d not in ids or not d.startswith(("R", "SW")) for d in checked
        ):
            raise ValueError("课程配置设备无效")
        inspected = set()
        for policy in cfg.snooping:
            ports = {p.lower() for p in policy.trusted}
            if (
                policy.device not in ids
                or not policy.device.startswith("SW")
                or policy.device in inspected
                or len(ports) != len(policy.trusted)
                or any(
                    p.startswith(("vlan", "loopback", "serial")) or "." in p
                    for p in ports
                )
            ):
                raise ValueError("DHCP 监听设备或受信接口无效")
            inspected.add(policy.device)
        if any(p.device not in ids for p in cfg.publications):
            raise ValueError("静态地址映射引用了工程外的设备")
        if isinstance(self.simulation, sim.Simulation) and self.simulation.pat:
            device = self.simulation.pat.device
            rules = [p for p in cfg.checks if p.nat or p.other]
            if (
                self.simulation.truncated
                or self.simulation.limited
                or cfg.omitted
                or cfg.publications
                or len(cfg.egress) != 1
                or cfg.egress[0].device != device
                or cfg.egress[0].direction != "match"
                or len(rules) != 1
                or rules[0].device != device
                or rules[0].nat != ["pat"]
                or not rules[0].complete
                or rules[0].other
                or rules[0].missingACL
                or not rules[0].inside
                or len(rules[0].outside) != 1
            ):
                raise ValueError("PAT 对照必须对应完整且唯一的本地 PAT 出口")
        if any(not e.valid_ids(ids) for e in cfg.egress):
            raise ValueError("出网路径中的设备与工程不符")
        if any(f.device not in ids for f in cfg.filters):
            raise ValueError("ACL 引用了工程外的设备")
        lesson_ids = {item.device for item in cfg.lessons}
        if len(lesson_ids) != len(cfg.lessons) or not lesson_ids <= ids:
            raise ValueError("课程配置线索引用的设备不存在或重复")
        proof_ids = {item.device for item in cfg.checks}
        if len(proof_ids) != len(cfg.checks) or not proof_ids <= ids:
            raise ValueError("配置核对设备不存在或重复")
        if any(
            v.device not in ids
            for group in (cfg.hosts, cfg.routes, cfg.speakers, cfg.switchports)
            for v in group
        ):
            raise ValueError("配置引用的设备不存在")
        if any(not v.device.startswith(("PC", "SRV")) for v in cfg.hosts):
            raise ValueError("终端地址引用的设备类型不符")
        providers = {
            (p.device, p.net)
            for p in cfg.pools
            if p.type == "IOS" and p.enabled is not False and p.net and p.excluded
        }
        for h in cfg.hosts:
            if h.gatewayNet and (
                not h.gateway
                or not h.net
                or h.gatewayNet.split("/")[1] != h.net.split("/")[1]
            ):
                raise ValueError("网关归属缺少一致的终端掩码")
            if h.excludedBy and (
                h.dhcp is not False
                or not h.address
                or len(h.excludedBy) != len(set(h.excludedBy))
                or any((d, h.net) not in providers for d in h.excludedBy)
            ):
                raise ValueError("静态地址排除关系与已读池不符")
        if len({(p.device, p.port.lower()) for p in cfg.switchports}) != len(
            cfg.switchports
        ):
            raise ValueError("交换端口重复")
        segments = {x.net for group in (cfg.ports, cfg.hosts) for x in group if x.net}
        if any(
            o.a not in segments or o.b not in segments or o.a == o.b
            for o in cfg.overlaps
        ):
            raise ValueError("重叠关系无效")
        if any(
            not r.net
            or not (r.hop or r.port)
            or any((r.device, p.lower()) not in seen for p in r.direct)
            for r in cfg.routes
        ):
            raise ValueError("路由缺少目标、下一跳或有效出接口")
        if any(
            any((s.device, p.lower()) not in seen for p in s.ports)
            or not set(s.nets).issubset(segments)
            for s in cfg.speakers
        ):
            raise ValueError("动态协议引用的接口无效")
        for c in self.cables:
            if c.a == c.b or not {c.a, c.b} <= ids:
                raise ValueError("无效的连接端点")
            if any(m.startswith("VLAN ") and int(m[5:]) > 4094 for m in (c.ma, c.mb)):
                raise ValueError("无效的 VLAN 编号")
        if len(self.cables) + self.skipped + self.other > 512:
            raise ValueError("线缆数超过上限")
        return self


def endpoint(device, port, mode):
    return device + (
        "（" + " · ".join(x for x in [port, mode] if x) + "）" if port or mode else ""
    )


def project(net: Network, note: str):
    """Preserve parallel physical cables but let the graph count each neighbour once."""
    types = {d.id: TYPES[d.kind][1] for d in net.devices}
    pairs = Counter(c.pair for c in net.cables)
    facts = []
    # Up to 20 link groups and 4 configuration groups leave room for notes and edits.
    step = max(4, (len(net.cables) + 19) // 20)
    for start in range(0, len(net.cables), step):
        group = net.cables[start : start + step]
        detail = "；".join(
            f"{endpoint(c.a, c.pa, c.ma)} — {endpoint(c.b, c.pb, c.mb)}" for c in group
        )
        links = [
            {"a": c.a, "kind_a": types[c.a], "b": c.b, "kind_b": types[c.b]}
            for c in group
        ]
        facts.append(
            {
                "location": f"工程线缆 {start + 1}–{start + len(group)}",
                "kind": "原文",
                "detail": detail,
                "links": links,
            }
        )
    rows = []
    for d in net.devices:
        info = [*d.features]
        if d.vlans:
            info.append(
                "VLAN "
                + "、".join(map(str, d.vlans[:12]))
                + (" 等" if len(d.vlans) > 12 else "")
            )
        if info:
            rows.append(f"{d.id}（{d.kind}）" + "、".join(info))
    group = max(6, (len(rows) + 3) // 4)
    for start in range(0, len(rows), group):
        facts.append(
            {
                "location": f"工程配置 {start // group + 1}",
                "kind": "原文",
                "detail": "；".join(rows[start : start + group]),
            }
        )
    if note:
        facts.append({"location": "学生说明", "kind": "意图", "detail": note})
    uncertain = ["静态记录不能证明端口正在转发、无线终端已关联或业务已连通。"]
    if net.skipped or net.other:
        uncertain.append(
            f"{net.skipped} 条端点未核实，另有 {net.other} 条其他连接，均未用于推断直连。"
        )
    multi = sum(n > 1 for n in pairs.values())
    return {
        "title": f"Packet Tracer 工程 · {len(net.devices)} 台设备",
        "brief": f"读取 {len(net.devices)} 台设备、{len(net.cables)} 条数据线缆，对应 {len(pairs)} 对相邻设备。"
        + (f"其中 {multi} 对有多条线缆，是否聚合或冗余需验证。" if multi else "")
        + "代号按工程设备顺序分配。层级是根据相邻关系作出的判断。",
        "facts": facts,
        "unknown": uncertain,
        "steps": [
            "先说一个终端接在哪台设备上。",
            "沿实际连接比较接入、汇聚和骨干的职责。",
            "在工程副本中验证一条业务路径，记录结果。",
        ],
    }


def compact(s, context, op):
    """Pass only this question's evidence and the device types it uses."""
    context["mode"] = "Packet Tracer 工程"
    if op == "diagnose":
        context.pop("connections", None)
        context["structure_candidates"] = topology.summary(s["network"])
    if op in ("diagnose", "report"):
        context["project"] = {
            **s["project"],
            "facts": [
                {
                    "ref": i,
                    "location": f["location"],
                    "detail": f["detail"],
                    "kind": f["kind"],
                }
                for i, f in enumerate(s["project"]["facts"], 1)
            ],
        }
        context["devices"] = {v["id"]: v["kind"] for v in s["packet"]["devices"]}
    if op in ("evaluate", "resolve"):
        turn = s["turns"][-1]
        refs = turn.get("structure", {}).get("refs") or [turn.get("ref")]
        context["project"] = {
            "title": s["project"]["title"],
            "facts": [
                {"ref": i, "detail": s["project"]["facts"][i - 1]["detail"]}
                for i in refs
                if i
            ],
        }
        context.pop("current_fact", None)
        context["goal"] = turn.get("goal", "")
