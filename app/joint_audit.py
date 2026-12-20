"""Cross-check only typed document claims with saved packet evidence.

The browser keeps all original text, device names and numeric IP addresses.
A report cannot add an interface to a project or certify live network behavior.
"""

from collections import Counter
from typing import Annotated, Literal

from pydantic import Field, model_validator

from . import publishing
from .packet import Id, Network, Strict

Address = Annotated[str, Field(pattern=r"^(?:IP|DI)[1-9][0-9]{0,4}$")]
Subnet = Annotated[
    str, Field(pattern=r"^(?:N|DN)[1-9][0-9]{0,4}/(?:[1-9]|[12][0-9]|3[0-2])$")
]


class ServicePublication(Strict):
    protocol: Literal["tcp", "udp"]
    insidePort: int = Field(ge=1, le=65535)
    outsidePort: int = Field(ge=1, le=65535)
    inside: Address | Literal[""] = ""
    outside: Address | Literal[""] = ""


class Claim(Strict):
    publication: ServicePublication | None = None
    source: str = Field(
        max_length=72,
        pattern=r"^(?:表 *[0-9]{1,4} *· *第 *[0-9]{1,5} *行|第 *[0-9]{1,6} *[段页行]|幻灯片 *[0-9]{1,4} *· *对象 *[0-9]{1,4}(?: *· *表行 *[0-9]{1,4})?)$",
    )
    kind: Literal[
        "subnet", "host", "interface", "route", "service", "test", "structure"
    ]
    device: Id | None = None
    record: str | None = Field(default=None, pattern=r"^D[1-9][0-9]{0,4}$")
    port: str = Field(
        default="",
        pattern=r"(?i)^(?:(?:TenGigabitEthernet|GigabitEthernet|FastEthernet|Ethernet|Serial|Port-channel|Vlan)\d{1,4}(?:/\d{1,4}){0,3}(?:\.\d{1,4})?)?$",
    )
    vlan: int | None = Field(default=None, ge=1, le=4094)
    net: Subnet | Literal["default"] | None = None
    address: Address | None = None
    gateway: Address | None = None
    hop: Address | None = None
    count: int | None = Field(default=None, ge=1, le=999999)
    virtual: bool = False
    edge: bool = False
    token: (
        Literal[
            "OSPF",
            "RIP",
            "EIGRP",
            "BGP",
            "动态路由",
            "静态路由",
            "HSRP",
            "NAT",
            "DHCP",
            "中继",
            "DNS",
            "LACP",
            "PAgP",
            "链路聚合",
            "Trunk",
            "ACL",
            "冗余",
            "三层架构",
            "两层架构",
            "测试计划",
            "测试记录",
        ]
        | None
    ) = None
    assertion: Literal["提及", "设计", "声称成功", "验证计划", "测试记录"] = "提及"
    issue: (
        Literal["mask", "address", "mismatch", "gateway", "reserved", "vlan", "range"]
        | None
    ) = None
    overlap: Subnet | None = None

    @model_validator(mode="after")
    def publication_is_nat(self):
        if self.publication and (self.kind != "service" or self.token != "NAT"):
            raise ValueError("入站发布必须对应 NAT 服务声明")
        return self


ISSUES = {
    "mask": "子网掩码不符合常规 IPv4 掩码格式",
    "address": "IPv4 地址格式有误",
    "mismatch": "前缀长度与点分掩码不一致",
    "gateway": "默认网关与本行网段不匹配",
    "reserved": "默认网关落在网络地址或广播地址上",
    "vlan": "VLAN 编号超出常用可分配范围",
    "range": "地址范围跨越了本行的子网边界",
}
TOPICS = {
    "subnet": "地址规划",
    "host": "终端与服务器",
    "interface": "接口配置",
    "route": "静态路由",
    "test": "测试证据",
    "service": "服务与协议",
    "structure": "网络架构",
}
VERIFY = {
    "OSPF": "检查邻居状态和两端实际路由表，核实目标前缀的学习来源及返回路径。",
    "RIP": "查看路由协议参与接口和路由表，核对目的网段及回程路由。",
    "动态路由": "在相关三层设备核对实际路由表中目的前缀、学习来源及下一跳。",
    "静态路由": "在路由表核对目的前缀、下一跳及回程路径。",
    "NAT": "对照出口内外接口与转换规则，用指定内网终端访问外部服务并核对转换表。",
    "HSRP": "核对虚拟地址和主备状态，在副本中中断主设备后观察同一业务并恢复。",
    "DHCP": "让客户端重新获取地址，对照租约中的地址、网关及应答设备。",
    "中继": "核对客户端网关的中继目标和服务器地址，观察请求和应答。",
    "DNS": "分别使用地址和域名访问同一服务，对照解析结果。",
    "ACL": "在相同条件下分别验证一组允许的访问和一组受限制的访问。",
    "Trunk": "核对每段上联两端的模式和所需 VLAN 的放行情况。",
    "冗余": "在副本中模拟单点中断，对比同一业务变化并恢复。",
}
for _key in ("LACP", "PAgP", "链路聚合"):
    VERIFY[_key] = "在两端核对实际成组状态，在副本中断开一条成员线并复测。"


def scope(c):
    return " · ".join(
        str(x)
        for x in [
            c.device or c.record,
            c.port,
            f"VLAN {c.vlan}" if c.vlan else "",
            c.net,
            c.address,
            "网关 " + c.gateway if c.gateway else "",
            "下一跳 " + c.hop if c.hop else "",
            f"{c.count} 台" if c.count else "",
        ]
        if x
    )


def compare_dynamic(c, net, config):
    """Running-table evidence is checked separately by proof.review."""
    device = next((d for d in net.devices if d.id == c.device), None)
    if not device or not c.net:
        return "待核对", "请先关联报告设备并确认目标前缀。", []
    features = [v for v in device.features if v in ("OSPF", "RIP", "EIGRP", "BGP")]
    configured = (
        "发现 " + "、".join(features) + " 配置"
        if features
        else "暂无可识别的动态路由进程"
    )
    if any(
        r.get("device") == c.device and r.get("net") == c.net
        for r in config.get("routes", [])
    ):
        configured += "，同一前缀还存在静态配置"
    msg = f"{c.device} {configured}。请对照 show ip route 中 {c.net} 的来源代码与回程路径。"
    return "待核对", msg, [c.device]


def compare_table(c, config):
    """Match direct evidence only. A VLAN number can occur in several sites."""
    host = c.kind == "host"
    route = c.kind == "route"
    rows = config.get("hosts" if host else "routes" if route else "segments", [])
    if c.device:
        rows = [r for r in rows if r.get("device") == c.device]
    if c.port and not host:
        rows = [r for r in rows if r.get("port", "").lower() == c.port.lower()]
    if route:
        rows = [r for r in rows if c.net and r.get("net") == c.net]
    elif host and not c.device or not c.device and c.kind == "interface":
        rows = [r for r in rows if c.address and r.get("address") == c.address]
    elif c.vlan is not None:
        rows = [r for r in rows if r.get("vlan") == c.vlan]
    elif not (c.device and c.port):
        rows = [r for r in rows if c.net and r.get("net") == c.net]
    # A match by address alone is evidence of an address, not of device identity.
    if c.net and any(r.get("net") == c.net for r in rows):
        rows = [r for r in rows if r.get("net") == c.net]
    elif (
        c.net
        and not c.device
        and c.kind == "subnet"
        and c.vlan
        and len({r.get("net") for r in rows}) != 1
    ):
        return "待核对", "该 VLAN 尚未唯一关联到工程网段。", []
    if not rows:
        return "待核对", "未定位到对应记录，请确认设备关联和工程提取范围。", []
    names = sorted({r["device"] for r in rows})
    clues = []
    for r in rows[:3]:
        clues.append(
            " ".join(
                str(k)
                for k in [
                    r["device"],
                    r.get("port"),
                    r.get("net"),
                    r.get("address"),
                    r.get("hop"),
                    "虚拟 " + " ".join(r["virtual"]) if r.get("virtual") else "",
                ]
                if k
            )
        )
    detail = "，".join(clues)
    if c.record and not c.device:
        detail += "（设备名尚未确认）"
    different = []
    missing = []
    attrs = [("net", "网段"), ("address", "地址"), ("vlan", "VLAN"), ("hop", "下一跳")]
    for attr, label in attrs:
        expected = getattr(c, attr)
        if expected is None:
            continue
        values = {r.get(attr) for r in rows if r.get(attr)}
        if not values:
            missing.append(label)
        elif expected not in values:
            different.append(label)
    if c.gateway:
        key = "gateway" if host else "address"
        gateways = {r.get(key) for r in rows if r.get(key)}
        virtual = {v for r in rows for v in r.get("virtual", [])}
        if c.gateway not in (virtual if c.virtual else gateways | virtual):
            # Another router may provide the gateway, even for a subnet with a saved SVI.
            if (host and gateways) or (c.virtual and virtual):
                different.append("网关")
            else:
                missing.append("网关")
        if host and gateways:
            detail += " 网关 " + "、".join(sorted(gateways)[:3])
    if different:
        note = "、".join(different) + "不同。" + detail
        if (
            c.device
            and len(rows) == 1
            or (not c.record and c.kind == "subnet" and c.vlan and len(rows) == 1)
        ):
            return "不一致", note, names
        return "待核对", note, names
    if missing:
        detail += "。缺少可对应的" + "、".join(missing)
    if (
        missing
        or (c.record and not c.device)
        or len(rows) > 1
        or any(r.get("shutdown") for r in rows)
    ):
        return "部分一致", detail, names
    return "一致", detail, names


def compare_topic(c, net, config, overview):
    key = c.token
    if c.kind == "test":
        return "待验证", "报告的测试叙述需对照同版本仿真记录。", []
    if c.kind == "structure":
        roles = [
            g["name"]
            for g in overview.get("roles", [])
            if g["nodes"] and g["name"] != "待核实"
        ]
        return (
            "待核对",
            "可见分层候选：" + "、".join(roles) if roles else "暂时没有独立分层依据。",
            [],
        )
    members = set()
    if key == "NAT":
        members = {r.device for r in net.signals.checks if r.nat}
    elif key == "DHCP":
        members = {
            x.device for x in net.signals.pools if x.enabled is not False and x.net
        }
    elif key == "中继":
        members = {x.device for x in net.signals.ports if x.helpers}
    elif key in ("LACP", "PAgP", "链路聚合"):
        for card in overview.get("cards", []):
            if card["topic"] == "group" and (key == "链路聚合" or key in card["title"]):
                members.update(card["devices"])
    elif key == "HSRP":
        members = {r["device"] for r in config.get("segments", []) if r.get("virtual")}
    elif key == "动态路由":
        members = {r["device"] for r in config.get("speakers", [])}
    else:
        members = {d.id for d in net.devices if key in d.features}
    if c.edge and key in ("OSPF", "EIGRP", "BGP", "RIP"):
        edge = {d.id for d in net.devices if d.kind == "路由器"}
        if edge and members and not (members & edge):
            return (
                "待核对",
                "仅在 "
                + "、".join(sorted(members)[:5])
                + " 读到 "
                + key
                + "，路由器 "
                + "、".join(sorted(edge)[:5])
                + " 未匹配该协议的进程。",
                sorted(edge),
            )
    if c.device:
        members.intersection_update([c.device])
    if members:
        names = sorted(members)
        return (
            "部分一致",
            "、".join(names[:5])
            + (" 等" if len(names) > 5 else "")
            + " 有对应配置线索，运行结果待核。",
            names,
        )
    return "待核对", "摘要未定位到相应配置，不能据此判定未配置。", []


def analyze(claims: list[Claim], net: Network | None, config: dict, overview: dict):
    rows = []
    findings = []
    hosts = {}
    seen = set()
    for raw in claims[:256]:
        c = raw if isinstance(raw, Claim) else Claim.model_validate(raw)
        document = scope(c)
        topic = TOPICS[c.kind]
        if c.publication:
            topic = "入站服务发布"
            document = (
                f"报告{c.assertion} · 静态映射 · {publishing.label(c.publication)}"
            )
        elif c.kind == "route" and c.token:
            topic = c.token
            document = " · ".join(filter(None, [document, c.token]))
        elif c.token:
            topic = c.token
            document = (
                "报告"
                + c.assertion
                + " · "
                + ("边界路由器 " if c.edge else "")
                + c.token
            )
        if not document and not c.issue:
            continue
        if c.publication and net:
            match = publishing.compare(c, net)
            status, project, devices = match.status, match.detail, match.devices
        elif (
            c.kind == "route"
            and c.token in ("OSPF", "RIP", "EIGRP", "BGP", "动态路由")
            and net
        ):
            status, project, devices = compare_dynamic(c, net, config)
        elif c.kind in ("service", "structure", "test"):
            status, project, devices = (
                compare_topic(c, net, config, overview)
                if net
                else ("文档记录", "仅检查报告，工程实现尚未核对。", [])
            )
        else:
            status, project, devices = (
                compare_table(c, config)
                if net
                else ("文档记录", "请导入同版工程核对配置。", [])
            )
        evidence = f"{c.source} · {document or topic}。"

        def note(
            rule,
            level,
            area,
            title,
            impact,
            advice,
            verify,
            detail="",
            *,
            evidence=evidence,
            devices=devices,
            source=c.source,
        ):
            identity = (
                rule,
                "" if rule.startswith("JOINT-") and level == "待验证" else source,
            )
            if identity in seen:
                return
            seen.add(identity)
            findings.append(
                {
                    "rule": rule,
                    "level": level,
                    "area": area,
                    "title": title,
                    "evidence": evidence + detail,
                    "impact": impact,
                    "advice": advice,
                    "verify": verify,
                    "devices": devices[:6],
                }
            )

        if c.issue:
            note(
                "DOC-ADDR",
                "待验证" if c.issue == "range" else "问题",
                "IP 规划",
                ISSUES[c.issue],
                "会影响终端对网段或网关的判断。",
                "核对原表行的分列、掩码与网关归属，按实际网段修正。",
                "重新计算网络地址和可用主机范围，再检查实际接口。",
            )
        if c.overlap:
            note(
                "DOC-OVERLAP",
                "风险",
                "IP 规划",
                "不同 VLAN 对应网段有重叠",
                "同一路由域中存在转发歧义的风险。",
                "先确认是否分属不同园区或独立路由域，排除汇总行，再决定是否重新划分。",
                "按路由域分别核对地址表及网关接口。",
                f"与报告中 {c.overlap} 重叠。",
            )
        if c.count and c.net and c.net != "default":
            bits = int(c.net.split("/")[1])
            if bits <= 30:
                usable = 2 ** (32 - bits) - 2
                if usable < c.count:
                    note(
                        "DOC-CAPACITY",
                        "问题",
                        "IP 规划",
                        "报告中的单子网容量不足",
                        "即便暂不扣除网关等保留地址，仍不能同时满足报告中的数量。",
                        "扩大子网或按业务分区，预留网关、服务器和扩容地址。",
                        "同步复算地址表、接口掩码和地址池。",
                        f"常规 IPv4 子网可用主机地址 {usable} 个。",
                    )
        if c.kind == "host" and c.record and c.address:
            if c.record in hosts and hosts[c.record].address != c.address:
                earlier = hosts[c.record]
                note(
                    "DOC-HOST",
                    "风险",
                    "文档一致性",
                    "报告中同名设备列出不同地址",
                    "同一版本的服务地址可能前后不一致。",
                    "先确认是否存在双网卡、同名设备、多个区域或版本变动。",
                    "核对服务器接口及两处表格。",
                    f"{earlier.source} 使用 {earlier.address}。",
                )
            hosts[c.record] = c
        if c.edge and "未匹配该协议的进程" in project:
            note(
                "JOINT-EDGE",
                "风险",
                "文档一致性",
                "边界路由协议与报告的覆盖范围待核对",
                "核心存在相应进程，无法据此推断边界也在参与同一协议。",
                "核对报告所指的边界设备，检查该设备的协议进程与参与接口，确认是否采用其他路由设计。",
                "在边界和相邻核心核对路由来源、下一跳与回程。",
                project,
            )
        if status == "不一致":
            note(
                "JOINT-DIFF",
                "风险",
                "文档一致性",
                topic + "与已定位的工程记录不同",
                "部署或验收可能使用错误参数。",
                "先确认设备、版本、虚拟网关和路由域，再统一报告或工程。",
                "逐项核对报告原表与工程接口或路由表，修改后复测。",
                project,
            )
        elif (
            c.kind == "service"
            and not c.publication
            and c.token in VERIFY
            and c.assertion in ("设计", "声称成功", "测试记录")
        ):
            note(
                "JOINT-"
                + (
                    {
                        "静态路由": "STATIC",
                        "动态路由": "ROUTE",
                        "中继": "RELAY",
                        "链路聚合": "BUNDLE",
                        "冗余": "BACKUP",
                    }.get(c.token, c.token.upper())
                ),
                "待验证",
                "验证证据",
                c.token + " 的实际效果需要验证",
                "静态记录不能证明实际业务结果。",
                "对照同版工程补充可复核的测试条件、操作和结果。",
                VERIFY[c.token],
                project,
            )
        rows.append(
            {
                "topic": topic,
                "document": document or ISSUES.get(c.issue, ""),
                "source": c.source,
                "project": project,
                "status": status,
                "devices": devices[:6],
            }
        )
    if rows and not any(r["topic"] == "测试记录" for r in rows):
        findings.append(
            {
                "rule": "DOC-TEST",
                "level": "待验证",
                "area": "验证证据",
                "title": "文字中未识别到明确测试结果",
                "evidence": "已提取的报告正文和表格中缺少可识别的结果。",
                "impact": "截图或附录中的测试可能尚未纳入。",
                "advice": "先核对原报告中的截图和附件，再补充关键业务的起点、终点和测试条件。",
                "verify": "在同一版工程中重复测试，对照原报告记录。",
                "devices": [],
            }
        )
    return {
        "rows": rows,
        "findings": findings,
        "counts": dict(Counter(r["status"] for r in rows)),
    }
