"""Ground lecture checks in project facts. No inferences of success from a topic match."""

from collections import defaultdict

from fastapi import HTTPException

from . import learning, lessons, packet, syllabus, verification


def catalog():
    return {
        "version": lessons.VERSION,
        "chapters": lessons.CHAPTERS,
        "targets": list(learning.TARGETS),
        "items": [
            {
                "id": code,
                "lecture": c["lecture"],
                "name": syllabus.CARDS[c["lecture"]]["name"],
                "topic": c["topic"],
                "section": c["section"],
                "tags": c["tags"],
            }
            for code, c in lessons.CHECKS.items()
        ],
    }


def validate(focus):
    if len(set(focus)) != len(focus) or set(focus) - lessons.CHECKS.keys():
        raise HTTPException(422, "课件考点已更新，请重新选择核验范围。")


# A lecture is a teaching scope, not a commitment that a project implements every technology in it.
TERMS = {
    "OSPF": "X1",
    "RIP": "6-3",
    "静态路由": "6-1",
    "动态路由": "6-1",
    "HSRP": "5-5",
    "NAT": "6-5",
    "DHCP": "3-4",
    "中继": "5-4",
    "DNS": "3-3",
    "LACP": "5-5",
    "PAgP": "5-5",
    "链路聚合": "5-5",
    "Trunk": "5-3",
    "冗余": "5-5",
    "三层架构": "1-4",
    "两层架构": "1-4",
    "VLAN": "5-3",
    "三层转发": "5-1",
    "DHCP地址池": "3-4",
    "EIGRP": "6-1",
    "BGP": "6-1",
}


def facts(x):
    out = defaultdict(list)
    seen = set()

    def add(code, label, device="", source=""):
        key = (code, label, device, source)
        if not code or not label or key in seen:
            return
        seen.add(key)
        out[code].append((label, device, source))

    def term(code, t, dev="", source=""):
        add(code, t, dev, source)
        if t in ("RIPv2", "RIP / RIPv2"):
            add("6-4", "RIPv2", dev, source)
        if t in ("端口速率", "双工"):
            add("1-2", t, dev, source)
        if "RIPng" in t:
            add("X5", "RIPng", dev, source)
        if t == "IPv6地址":
            add("X4", t, dev, source)

    for r in x.lessonSignals:
        term(r.lesson, r.term, source=r.source)
    for c in x.claims:
        dev = c.device or ""
        if c.token:
            term(TERMS.get(c.token), c.token, dev, c.source)
        if c.net and c.net != "default":
            add("2-2", "IP 地址与子网掩码 " + c.net, dev, c.source)
        if c.net == "default" and c.kind == "route":
            add("6-1", "默认路由", dev, c.source)
        if c.vlan:
            add("5-3", f"VLAN {c.vlan}", dev, c.source)
        if c.port and c.port.lower().startswith("vlan"):
            add("5-3", "SVI " + c.port, dev, c.source)
    net = x.packet
    if not net:
        return out
    kinds = {d.id: d.kind for d in net.devices}
    sig = net.signals
    # Default Server-PT pools can exist even when the service is off.
    disabled = {p.device for p in sig.pools if p.enabled is False} - {
        p.device for p in sig.pools if p.enabled is not False
    }

    def saved(t, dev, code):
        if dev in disabled and t in ("DHCP", "DHCP地址池"):
            return
        # An access-group binding alone does not identify the ACL type.
        if t == "ACL应用":
            return
        term(code, t, dev)

    for d in net.devices:
        for t in d.features:
            saved(t, d.id, TERMS.get(t))
        if d.kind == "无线AP":
            add("4-1", "无线接入点 AP", d.id)
        if d.kind == "无线路由器":
            add("4-2", d.kind, d.id)
        if d.kind == "交换机":
            add("2-3", "交换机组网", d.id)
        if d.kind == "三层交换机":
            add("5-1", "三层交换机", d.id)
        if d.kind == "服务器":
            add("1-1", "服务器", d.id)
        if d.vlans:
            add("5-3", "VLAN " + "、".join(map(str, d.vlans[:4])), d.id)
    for c in net.cables:
        for dev, port, peer in ((c.a, c.pa, c.b), (c.b, c.pb, c.a)):
            if c.media == "光纤":
                add("1-4", "光纤连接", dev)
            if c.media == "铜缆" and "Ethernet" in port:
                add("1-4", "以太网铜缆", dev)
            if port.startswith("Serial") or c.media == "串口":
                add("6-4", "串行口连接", dev)
            if port == "Backbone":
                add("4-3", "Backbone 接口", dev)
            if dev.startswith("SW") and peer.startswith(("PC", "AP", "SRV")):
                add("2-1", "交换机直连终端或 AP", dev)
    codes = {t: k for k, terms in packet.LESSON_TERMS.items() for t in terms}
    for row in sig.lessons:
        for t in row.terms:
            local = [
                a
                for a in sig.filters
                if a.device == row.device
                and a.kind == {"标准ACL": "standard", "扩展ACL": "extended"}.get(t)
            ]
            if local and all((a.nat or a.other) and not a.bindings for a in local):
                continue
            saved(t, row.device, codes.get(t))
    for row in sig.filters:
        if not row.bindings:
            continue
        if row.kind == "standard":
            add("X2", "标准访问控制列表", row.device)
        elif row.kind == "extended":
            add("X3", "扩展访问控制列表", row.device)
    for h in sig.hosts:
        if h.dhcp:
            add("3-4", "DHCP客户端", h.device)
    for sp in sig.speakers:
        term(TERMS.get(sp.protocol), sp.protocol, sp.device)
    for route in sig.routes:
        add("6-1", "默认路由" if route.net == "default" else "静态路由", route.device)
    for port in sig.ports:
        if port.group:
            add(
                "5-5",
                {
                    "on": "静态聚合",
                    "active": "LACP",
                    "passive": "LACP",
                    "auto": "PAgP",
                    "desirable": "PAgP",
                }.get(port.mode, "链路聚合"),
                port.device,
            )
        if port.setting == "Trunk":
            add("5-3", "Trunk", port.device)
    for port in sig.switchports:
        if port.trunk:
            add("5-3", "Trunk", port.device)
    for p in sig.pools:
        if p.enabled is False:
            continue
        add("3-4", "DHCP 地址池", p.device)
        if p.type == "IOS" and kinds[p.device] == "三层交换机":
            add("5-4", "ip dhcp pool", p.device)
        if kinds[p.device] == "无线路由器":
            add("4-2", "无线DHCP", p.device)
    for p in sig.ports:
        if p.net:
            add("2-2", "IP 地址与子网掩码 " + p.net, p.device)
        if p.net.endswith(("/30", "/31")):
            add("6-4", "互联地址 " + p.net, p.device)
        if p.helpers:
            add("5-4", "DHCP 中继", p.device)
        if p.port.lower().startswith("port-channel"):
            if p.address or p.setting == "三层口":
                add("5-5", "三层聚合 " + p.port, p.device)
            elif p.setting in ("Access", "Trunk") or p.setting.startswith("VLAN "):
                add("5-5", "二层聚合 " + p.port, p.device)
    for edge in sig.egress:
        add("6-5", "出网边界", edge.device)
        if edge.acl:
            add("6-5", "NAT匹配ACL", edge.device)
    for p in sig.checks:
        if p.standby:
            add("5-5", "HSRP", p.device)
        if p.nat:
            add("6-5", "NAT", p.device)
        if "static" in p.nat:
            add("6-5", "静态NAT", p.device)
        if "pat" in p.nat:
            add("6-5", "PAT", p.device)
    for r in x.snapshots:
        code, what = {
            "vpn": ("X10", "IKE 与 IPsec 运行状态"),
            "channel": ("5-5", "链路聚合"),
            "route": ("6-1", "路由表"),
            "nat": ("6-5", "NAT 转换表"),
            "hsrp": ("5-5", "HSRP 主备状态"),
        }[r.kind]
        add(code, what + "摘录", r.device, "运行记录")
        for route in r.routes:
            token = {
                "O": ("X1", "OSPF"),
                "R": ("6-3", "RIP"),
                "C": ("6-1", "直连路由"),
                "S": ("6-1", "静态路由"),
            }.get(route.code)
            if token:
                add(token[0], token[1] + "条目", r.device, "运行记录")
            if route.net == "default":
                add("6-1", "默认路由条目", r.device, "运行记录")
    return out


# These canonical labels name a topic more precisely than a loose substring.
# In particular a generic NAT, DNS or EtherChannel label is not evidence of a subtype.
SPECIFIC = {
    "以太网铜缆": "1-4.1",
    "交换机直连终端或 AP": "2-1.1",
    "端口速率": "1-2.2",
    "双工": "1-2.3",
    "三层转发": "5-1.1",
    "IPv4地址": "2-2.1",
    "HTTPS": "3-1.2",
    "DNS缓存与转发": "3-3.3",
    "无线路由器": "4-2.1",
    "DHCP客户端": "3-4.2",
    "DHCP 中继": "5-4.2",
    "中继": "5-4.2",
    "RSTP": "5-5.1",
    "PortFast": "5-5.1",
    "BPDU防护": "5-5.1",
    "配置备份": "5-5.7",
    "链路聚合": "5-5.2",
    "静态聚合": "5-5.2",
    "LACP": "5-5.2",
    "PAgP": "5-5.2",
    "三层聚合": "5-5.4",
    "802.1Q": "5-3.3",
    "单臂路由": "5-3.3",
    "出网边界": "6-5.1",
    "NAT": "6-5.1",
    "静态NAT": "6-5.2",
    "动态NAT": "6-5.3",
    "NAT地址池引用": "6-5.3",
    "NAT匹配ACL": "6-5.4",
    "NAT匹配": "6-5.4",
    "双重NAT": "6-5.6",
    "IKE": "X10.2",
}


def score_fact(card, label):
    # Exact aliases take priority. Never search for a broad label inside the
    # section heading, which would turn e.g. 'DNS' into evidence of forwarding.
    key = SPECIFIC.get(label)
    if label == "VLAN" or label.startswith("VLAN "):
        key = "5-3.1"
    if label.startswith("二层聚合 "):
        key = "5-5.3"
    if label.startswith("三层聚合 "):
        key = "5-5.4"
    if key:
        target = lessons.CHECKS[key]
        return 16 if card["topic"] == target["topic"] else 0
    return lessons.score(card, label) + (10 if label == card["section"] else 0)


# Only relate diagnostics about the same technical issue. A server mentioned
# in an address warning should not promote a general question about its role.
RELATED = {
    "2-1.1": ("GRAPH-placement", "LAYERS"),
    "2-2.1": ("IP-01", "IP-02", "IP-05", "IP-06"),
    "2-4.1": ("IP-03",),
    "3-4.1": ("GRAPH-pool",),
    "5-4.1": ("GRAPH-pool",),
    "5-4.2": ("GRAPH-helper", "GRAPH-relay"),
    "5-3.3": ("L2-",),
    "5-5.2": ("GRAPH-group", "GRAPH-partial", "GRAPH-链路聚合"),
    "5-5.5": ("RUN-HSRP-PAIR", "RUN-HSRP-GATEWAY"),
    "5-5.6": ("RUN-HSRP-STATE", "RUN-HSRP-CHECK"),
    "6-1.2": ("RT-01", "RT-02", "RT-03", "RT-04", "RT-05", "RT-07"),
    "6-1.3": ("RT-07",),
    "6-4.2": ("RT-09",),
    "6-5.1": ("EGRESS-", "RUN-NAT-"),
    "6-5.4": ("EGRESS-ACL",),
    "X1.1": ("RT-10",),
    "X8.1": ("ACCESS-RADIUS",),
    "X10.2": ("ACCESS-IPSEC",),
    "X10.1": ("ACCESS-IPSEC",),
    "X7.1": ("ACCESS-IPSEC",),
}


def evaluate(x, findings):
    observed = facts(x)
    goals = learning.intentions(x)
    intended = {key for t in goals for key in learning.TARGETS[t]}
    if "ACL" in goals and not x.packet:
        intended.discard("X3.2")
    if "ACL" in goals and x.packet:
        kinds = {
            a.kind
            for a in x.packet.signals.filters
            if a.bindings or not (a.nat or a.other)
        }
        if "extended" not in kinds:
            intended.discard("X3.2")
        if kinds == {"extended"}:
            intended.discard("X2.2")
    roles = verification.classify_filters(x.packet)
    if roles:
        # A design mentioning an ACL as the NAT selector does not promise a filter.
        if "ACL" not in x.targets:
            intended.difference_update(("X2.2", "X3.2"))
        elif roles[0].kind == "extended":
            intended.discard("X2.2")
            intended.add("X3.2")
        intended.add("6-5.4")
    if any(f["rule"].startswith("PUBLISH-") for f in findings):
        intended.add("6-5.2")
    types = {d.id: d.kind for d in x.packet.devices} if x.packet else {}
    if any(f["rule"] == "ACCESS-RADIUS" for f in findings):
        intended.add("X8.1")
    if any(f["rule"] == "ACCESS-IPSEC" for f in findings):
        intended.add("X10.2")
    checks = []
    for key in x.focus or lessons.CHECKS:
        card = lessons.CHECKS[key]
        code = card["lecture"]
        name = syllabus.CARDS[code]["name"]
        records = observed[code]
        # Rank distinct terms once, even for hundreds of identical switchports.
        scores = {
            term: score_fact(card, term)
            for term in dict.fromkeys(r[0] for r in records)
        }
        matches = [r for r in records if scores[r[0]] > 0]
        if (
            roles
            and key in ("X2.1", "X2.2", "X3.1", "X3.2")
            and not x.focus
            and key not in intended
            and not any(
                r[2] and r[0] not in ("标准ACL", "扩展ACL", "ACL应用", "ACL")
                for r in matches
            )
        ):
            continue
        if (
            not matches
            and not x.focus
            and key not in intended
            and not any(
                f["rule"].startswith("LEARN-") and learning.related(key, f)
                for f in findings
            )
        ):
            continue
        matches = sorted(matches, key=lambda r: -scores[r[0]])
        docs = [r for r in matches if r[2] and r[2] != "运行记录"]
        configs = [r for r in matches if not r[2]]
        live = [r for r in matches if r[2] == "运行记录"]
        devices = list(dict.fromkeys(r[1] for r in matches if r[1]))[:5]
        anchor = []
        if docs:
            anchor.append("报告" + docs[0][2] + "提到" + docs[0][0])
        if configs:
            names = list(dict.fromkeys(r[1] for r in configs if r[0] == configs[0][0]))[
                :3
            ]
            anchor.append("工程中 " + "、".join(names) + " 有" + configs[0][0] + "线索")
        if live:
            anchor.append("有 " + live[0][1] + " 的" + live[0][0])
        evidence = (
            "。".join(anchor) + "。"
            if anchor
            else "本次选择了这个考点，材料中暂未找到对应线索。请先说明项目是否用到这项技术。"
        )
        refs = []
        # Check every matching device before applying the display limit. Otherwise
        # a risk on the sixth device is silently attributed to another device.
        relevant = {r[1] for r in matches if r[1]}
        if (
            matches
            or key in intended
            or x.focus
            or any(f["rule"].startswith("LEARN-") for f in findings)
        ):
            for f in findings:
                if not (
                    learning.related(key, f)
                    or f["rule"].startswith(RELATED.get(key, ()))
                ):
                    continue
                if (
                    key in ("X10.1", "X7.1")
                    and f.get("study")
                    and "远程接入" not in f["title"]
                ):
                    continue
                if key == "6-1.3" and "默认路由" not in f["title"]:
                    continue
                if (
                    key == "6-1.2"
                    and "默认路由" in f["title"]
                    and not f["rule"].startswith("LEARN-ROUTE-")
                ):
                    continue
                if (
                    relevant
                    and f["devices"]
                    and relevant.isdisjoint(f["devices"])
                    and not f["rule"].startswith(("LEARN-", "PUBLISH-", "FAULT-"))
                ):
                    continue
                if f["level"] not in ("问题", "风险", "待验证") and not f[
                    "rule"
                ].startswith("LEARN-"):
                    continue
                refs.append(f)
        refs.sort(
            key=lambda f: (
                not (f["rule"] == "LEARN-ROUTE-TARGET" and "本次目标" in f["evidence"]),
                f["rule"] not in ("LEARN-ROUTE-TARGET", "RUN-ROUTE-TARGET"),
                not f["rule"].startswith(
                    ("PUBLISH-", "LEARN-CHANNEL-GAP", "RUN-HSRP-MISSING", "FAULT-")
                ),
                f["level"] not in ("问题", "风险"),
                f["rule"]
                not in (
                    "LEARN-CHANNEL-TABLE",
                    "LEARN-CHANNEL-MODE",
                    "SIM-CHANNEL-DOC",
                    "SIM-DHCP-HSRP",
                    "SIM-OSPF-PEER",
                    "LEARN-ACL-MISSING",
                    "LEARN-ACL-SHADOW",
                ),
                not f["rule"].startswith("LEARN-"),
                f["origin"] == "独立仿真",
            )
        )
        refs = refs[:2]
        if refs:
            if not matches:
                evidence = "检查记录中有相关线索。"
            evidence += (
                " 可对照 " + refs[0]["ref"] + " 的记录。" + refs[0]["evidence"][:180]
            )
            devices = list(dict.fromkeys([*refs[0]["devices"], *devices]))[:10]
        where = (docs[0][2] if docs else "、".join(devices[:2])) if matches else ""
        ask = (("结合" + where + "，") if where else "") + card["question"]
        if not matches and not refs:
            ask = "如果项目需要" + card["topic"] + "，你会先补充哪项设计或测试依据？"
        risk = bool(refs and refs[0]["level"] in ("风险", "问题"))
        specificity = 0
        if matches:
            if key in ("1-1.1", "1-4.1", "2-3.1", "5-1.1") and not (docs or live):
                specificity = -1
            elif key in (
                "5-5.3",
                "5-5.4",
                "5-4.1",
                "5-4.2",
                "6-4.3",
                "6-5.2",
                "6-5.3",
                "6-5.4",
                "6-5.5",
                "X1.1",
                "X2.1",
                "X3.1",
            ):
                specificity = 2
            elif key in ("5-3.3", "5-5.2", "5-5.5", "6-1.3", "6-3.1", "4-1.1", "3-3.1"):
                specificity = 1
        checks.append(
            {
                "key": key,
                "lesson": code,
                "area": code + " " + name,
                "section": card["section"],
                "rule": "LESSON-" + key,
                "origin": "课件核验",
                "title": card["topic"],
                "level": "待验证" if matches or refs else "未知",
                "evidence": evidence,
                "impact": card["pitfall"],
                "advice": card["verify"]
                if matches
                else "确认适用范围后再做实验，不能根据材料缺失判断配置错误。",
                "verify": card["verify"],
                "question": ask,
                "answer": card["answer"],
                "devices": devices,
                "deviceKinds": {d: types[d] for d in devices if d in types},
                "reading": [],
                "rank": (8 if risk else 0)
                + (
                    5
                    if docs and configs
                    else 3
                    if docs
                    else 2
                    if live
                    else 1
                    if configs
                    else 0
                )
                + specificity
                + (1 if refs else 0),
            }
        )
        learning.enrich(checks[-1], x, refs, configs, docs, live, goals)
        verification.enrich(checks[-1], x, refs, roles, types)
    checks.sort(key=lambda c: -c["rank"])
    for i, f in enumerate(checks, len(findings) + 1):
        f["ref"] = "E" + str(i)
    return checks


def pick(checks):
    # Give a range of lectures a turn before adding more from the same lecture.
    first = {}
    for item in checks:
        first.setdefault(item["lesson"], item)
    return list(first.values()) + [v for v in checks if first[v["lesson"]] is not v]
