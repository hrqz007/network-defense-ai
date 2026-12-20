"""Join typed project evidence within a single saved revision, without device access."""

import re
from collections import Counter, defaultdict

from .proof import PROT

DEVICE = re.compile(
    r"(?<![A-Za-z0-9])(?:SW|R|FW|AP|PC|SRV|DEV|WAN)[1-9]\d{0,2}(?![A-Za-z0-9])",
    re.IGNORECASE,
)
REF = re.compile(r"(?<![A-Za-z0-9])E[1-9]\d{0,4}(?![A-Za-z0-9])", re.IGNORECASE)
GROUPS = (
    r"地址|IP 规划|VLAN|掩码|网关|接入|Trunk|DHCP|中继|租约|HSRP|备用|主备",
    r"RIP|OSPF|EIGRP|BGP|动态路由|静态路由|路由表|默认路由|前缀|回程|下一跳|NAT|PAT|出口|外网|ACL|转换",
    r"聚合|LACP|PAgP|并行|冗余|上联|中断|核心|汇聚|STP|链路",
)


def identifiers(text):
    return list(dict.fromkeys(DEVICE.findall(text.upper())))


def terms(text):
    return {i for i, g in enumerate(GROUPS) if re.search(g, text, re.IGNORECASE)}


def evidence_text(item):
    return " ".join(item.get(k, "") for k in ("area", "title", "evidence"))


def unique(values):
    return list(dict.fromkeys(values))


def attached(view, net, snapshots, paths):
    """Build independently verifiable joins, never link by an address alias alone."""
    if not net:
        return []
    sig = net.signals
    by_id = {d.id: d for d in net.devices}
    neighbors = defaultdict(set)
    for c in net.cables:
        neighbors[c.a].add(c.b)
        neighbors[c.b].add(c.a)
    findings = view["findings"]
    items = []

    def add(title, devices, evidence, verify, rules, extra=()):
        dev = unique(d for d in devices if d in by_id)
        candidates = [
            f
            for f in findings
            if f["rule"].startswith(rules)
            and (not f["devices"] or set(dev).intersection(f["devices"]))
        ]
        candidates.sort(
            key=lambda f: (
                not set(dev).intersection(f["devices"]),
                f["rule"] == "RUN-ROUTE-CHECK",
            )
        )
        refs = unique([*extra, *(f["ref"] for f in candidates)])[:7]
        if not dev or not refs:
            return
        items.append(
            {
                "title": title,
                "devices": dev[:16],
                "evidence": evidence[:690],
                "verify": verify,
                "refs": refs,
            }
        )

    exits = set()
    for f in findings:
        if (
            f["rule"].startswith("EGRESS-")
            and f["devices"]
            and f["devices"][0] not in exits
        ):
            exits.add(f["devices"][0])
            add(
                f["title"],
                f["devices"],
                f["evidence"],
                f["verify"],
                ("EGRESS-", "RUN-NAT-", "SIM-NAT", "PATH-", "RT-"),
                [f["ref"]],
            )

    by_role = {
        v["id"]: role["name"]
        for role in view["overview"].get("roles", [])
        for v in role["nodes"]
    }
    hosts = defaultdict(list)
    for h in sig.hosts:
        hosts[h.device].append(h)
    known = defaultdict(set)
    for p in sig.ports:
        if p.address and not p.shutdown:
            known[p.address].add(p.device)
    defaults = defaultdict(list)
    for route in sig.routes:
        if route.net == "default":
            defaults[route.device].append(route)
    nat = {c.device: c for c in sig.checks if c.nat or c.inside or c.outside}
    # Keep phases separate. One observation with a missing opposite end is not a failed test.
    for phase, label in (("after", "操作后"), ("before", "操作前")):
        phase_data = [x for x in snapshots if x.phase == phase]
        tables = {x.device: x for x in phase_data if x.kind == "route"}

        def describe(d, tables=tables):
            v = tables[d]
            counts = Counter(r.code for r in v.routes)
            text = (
                "、".join(f"{k} 类 {n} 条" for k, n in counts.items())
                or "未读到路由条目"
            )
            protocols = [p for p in by_id[d].features if p in PROT]
            return f"{d}（{'/'.join(protocols) or '未见动态进程线索'}）{text}" + (
                "，可能不完整" if v.partial else ""
            )

        for d, table in tables.items():
            peers = [p for p in sorted(neighbors[d]) if p in tables]
            for other in peers:
                if other < d:
                    continue
                shared = sorted(
                    {v.net for v in table.routes if v.net not in ("", "default")}
                    & {v.net for v in tables[other].routes}
                )
                details = []
                for netid in shared[:4]:
                    codes = lambda rows, netid=netid: "/".join(
                        sorted({v.code for v in rows if v.net == netid})
                    )
                    details.append(
                        f"{netid} 在 {d} 为 {codes(table.routes)}，在 {other} 为 {codes(tables[other].routes)}"
                    )
                add(
                    f"{d} 与 {other} · 相邻设备路由对照（{label}）",
                    [d, other],
                    "。".join([describe(d), describe(other), *details])
                    + "。同一操作阶段的摘录不保证同时采集。直连外部设备未必需要运行内部协议。",
                    "先确定各自的路由职责，再查同一目标前缀的来源与下一跳，换到对端检查回程。",
                    ("RUN-ROUTE",),
                )
            for n in sorted({d, *neighbors[d]}.intersection(nat)):
                records = [x for x in phase_data if x.device == n and x.kind == "nat"]
                tx = (
                    f"转换表有 {records[0].translations} 条会话记录"
                    + ("，可能不完整" if records[0].partial else "")
                    if records
                    else "缺少本阶段转换表"
                )
                add(
                    f"{d} 路由与 {n} 出口转换（{label}）",
                    [d, n],
                    f"{describe(d)}。{n} 有 NAT 配置线索，{tx}。仅凭路由存在不能推断流量已发生转换。",
                    "按内网源和目标查正反向路由。发起同一笔测试，再比对转换前后的内外地址和端口。",
                    ("RUN-ROUTE", "RUN-NAT", "NAT-"),
                )
    # Bind default next hops only to unique addresses on directly cabled devices.
    exits = []
    for start in defaults:
        route_path = [start]
        while len(route_path) < 10:
            last = route_path[-1]
            opts = defaults.get(last, [])
            if len(opts) != 1 or not opts[0].hop or len(known[opts[0].hop]) != 1:
                break
            nxt = next(iter(known[opts[0].hop]))
            if nxt not in neighbors[last]:
                break
            route_path.append(nxt)
            if nxt in route_path[:-1]:
                break
        if len(route_path) > 1:
            exits.append(route_path)
    for path in sorted(exits, key=len, reverse=True)[:4]:
        if any(
            set(path) <= set(x["devices"]) and "默认下一跳" in x["title"] for x in items
        ):
            continue
        note = (
            "。出现重复设备，只有各跳都实际选择默认路由时才有回送风险"
            if path[-1] in path[:-1]
            else ""
        )
        nodes = unique(path)
        nat_nodes = [n for n in nodes if n in nat]
        if nat_nodes:
            note += f"。沿线 {'、'.join(nat_nodes)} 有 NAT 线索，需用转换记录核实"
        add(
            "默认下一跳与出口选择",
            nodes,
            "保存配置的默认下一跳候选为 "
            + " → ".join(path)
            + note
            + "。实际业务可能命中更具体路由。",
            "逐跳查询同一目的的最长匹配和回程。需要转换的业务还要核对实际出口和转换记录。",
            ("RT-", "RUN-ROUTE", "RUN-NAT", "JOINT-STATIC", "NAT-"),
        )
    for f in findings:
        if f["rule"] != "JOINT-DIFF":
            continue
        vlans = set(re.findall(r"VLAN\s*(\d+)", f["evidence"], re.IGNORECASE))
        rows = [
            r
            for r in view["rows"]
            if r["status"] in ("不一致", "一致", "部分一致")
            and vlans.intersection(
                re.findall(r"VLAN\s*(\d+)", r["document"], re.IGNORECASE)
            )
        ]
        rows.sort(key=lambda x: x["status"] != "不一致")
        if rows:
            add(
                "报告地址表与三层接口",
                f["devices"],
                "。".join(
                    r["source"] + " " + r["document"] + "（" + r["status"] + "）"
                    for r in rows[:4]
                )
                + "。"
                + f["evidence"],
                "分清每行的区域和路由域，结合接入 VLAN、网关接口和虚拟地址逐项核对。",
                ("JOINT-DIFF", "IP-"),
                [f["ref"]],
            )
    for path in paths:
        host = path["device"]
        matches = [
            f
            for f in findings
            if host in f["devices"] and f["rule"].startswith(("IP-", "PATH-"))
        ]
        if not matches:
            continue
        nodes = [
            host,
            path["switch"],
            *path["hops"],
            *(c["device"] for c in path["candidates"]),
            *path["pools"],
        ]
        add(
            f"{host} · 接入 VLAN 与网关",
            nodes,
            path["evidence"],
            "按终端接口、接入端口、VLAN、上联放行范围、三层接口逐项检查。动态取址再查地址池和租约。",
            ("IP-", "PATH-", "GRAPH-pool", "RUN-HSRP"),
            [f["ref"] for f in matches],
        )
    for check in sig.checks:
        for g in check.standby:
            if not g.vip:
                continue
            tied = [
                p for p in sig.pools if p.gateway == g.vip and p.enabled is not False
            ]
            users = unique(h.device for h in sig.hosts if h.gateway == g.vip)
            if tied or users:
                add(
                    f"{check.device} · 主备网关与客户端",
                    [check.device, *users[:5], *(p.device for p in tied)],
                    f"{check.device} {g.port} 的 HSRP 组 {g.group} 使用 {g.vip}。{len(tied)} 个候选池和 {len(users)} 台终端的网关字段引用该地址。地址相同仍需核对 VLAN 与接口。",
                    "核对两端同组、同虚拟地址、主备角色，检查客户端实际网关。在工程副本中复测切换前后的同一业务。",
                    ("RUN-HSRP", "HSRP", "GRAPH-pool", "PATH-", "IP-"),
                )
    for f in findings:
        if f["rule"] not in (
            "GRAPH-pool",
            "GRAPH-relay",
            "GRAPH-helper",
            "GRAPH-parallel",
            "GRAPH-group",
            "GRAPH-partial",
        ):
            continue
        ds = f["devices"]
        if f["area"] == "DHCP" or f["rule"] in (
            "GRAPH-pool",
            "GRAPH-relay",
            "GRAPH-helper",
        ):
            static = [d for d in ds if len(hosts[d]) == 1 and hosts[d][0].dhcp is False]
            note = (
                f" {'、'.join(static[:4])} 为静态地址，不能作为取得租约的证据。"
                if static and "静态地址" not in f["evidence"]
                else ""
            )
            add(
                "DHCP 与接入路径",
                ds,
                f["evidence"] + note,
                "从选用了 DHCP 的接口核对租约、接入 VLAN、网关与地址池。跨网段时再检查中继及回程。",
                ("GRAPH-pool", "GRAPH-relay", "GRAPH-helper", "JOINT-DHCP", "PATH-"),
                [f["ref"]],
            )
        else:
            role = "、".join(f"{d}（{by_role[d]}候选）" for d in ds if d in by_role)
            add(
                "并行链路与设备冗余",
                ds,
                (role + "。" if role else "")
                + f["evidence"].rstrip("。")
                + "。成员链路冗余与设备冗余需分别验证。",
                "对照两端成员、协商模式和聚合口的 VLAN，观察成员状态。再在副本中区分断一根线和设备中断的影响。",
                ("GRAPH-parallel", "GRAPH-group", "GRAPH-cut", "JOINT-BUNDLE"),
                [f["ref"]],
            )
    for row in view["overview"].get("paths", []):
        path = row["path"]
        roles = "，".join(
            d + " 可能承担" + by_role[d] + "职责"
            for d in path
            if by_role.get(d) and by_role[d] != "待核实"
        )
        add(
            "通往" + row["label"] + "的候选路径",
            path,
            " → ".join(path) + "。" + roles + "。仅为线缆图候选，不保证实际转发。",
            "先核对接入 VLAN 与上联，再查网关、目的路由、回程和具体服务。",
            ("GRAPH-cut", "RT-", "RUN-ROUTE", "LAYERS"),
        )
    # Bounded coverage prevents a campus with many hosts from burying other topics.
    grouped = defaultdict(list)
    for item in items:
        key = DEVICE.sub("", item["title"])
        grouped[key].append(item)
    return [g[i] for i in range(6) for g in grouped.values() if i < len(g)][:28]


def route_counts(view):
    """Only statistics actually observed for each device and capture phase."""
    result = []
    for s in view.get("_material", {}).get("snapshots", []):
        if s["kind"] == "route":
            result.append(
                {
                    "device": s["device"],
                    "phase": s["phase"],
                    "partial": s["partial"],
                    "counts": dict(Counter(v["code"] for v in s["routes"])),
                    "defaultCodes": unique(
                        v["code"] for v in s["routes"] if v["net"] == "default"
                    ),
                }
            )
    return result


def inventory(view, requested):
    material = view.get("_material", {}).get("packet") or {}
    devices = {d["id"]: d for d in material.get("devices", [])}
    roles = {
        v["id"]: r["name"]
        for r in view["overview"].get("roles", [])
        for v in r["nodes"]
    }
    direct = defaultdict(list)
    for c in material.get("cables", []):
        direct[c["a"]].append(c["b"])
        direct[c["b"]].append(c["a"])
    facts = []
    for device in requested[:8]:
        if device in devices:
            d = devices[device]
            facts.append(
                {
                    "id": device,
                    "kind": d["kind"],
                    "features": d["features"],
                    "candidate": roles.get(device, ""),
                    "neighbors": unique(direct[device])[:10],
                }
            )
    return facts


def retrieve(view, req, lookup):
    """Only the current review is provided. Never search by name across sessions."""
    anchor = lookup[req.ref]
    recent = view["dialogs"].get(req.ref, {}).get("recent", [])[-1:]
    message = req.message.upper()
    requested = identifiers(message)
    mentioned = set(requested)
    query_refs = set(REF.findall(message))
    remembered = set(recent[0].get("refs", [])) if recent else set()
    domains = terms(message)
    local = set(anchor["devices"])
    topics = terms(evidence_text(anchor))
    pool = list(lookup.values())
    if view.get("focus") and anchor.get("lesson"):
        pool = [f for f in pool if f.get("lesson")]
    allowed = {f["ref"] for f in pool}

    def score(item):
        devices = set(item["devices"])
        text = evidence_text(item)
        actual = terms(text)
        score = (
            48 * bool(devices & mentioned)
            + 13 * bool(domains & actual)
            + 8 * bool(devices & local)
            + 5 * bool(topics & actual)
        )
        if not score:
            return 0
        if item.get("rule") in ("RUN-ROUTE-SEEN", "RUN-ROUTE-LEARN") and (
            1 in domains or "动态路由" == anchor["area"]
        ):
            score += 14
        if item.get("origin") == "课堂核验" and "show " in text:
            score += 4
        if item["ref"] in remembered:
            score += 8
        if item.get("level") == "问题":
            score += 3
        return score

    relations = sorted(
        (r for r in view.get("relations", []) if set(r["refs"]) <= allowed),
        key=lambda v: (
            bool(mentioned.intersection(v["devices"])),
            req.ref in v["refs"],
            bool(domains & terms(v["title"] + v["evidence"])),
            bool(local.intersection(v["devices"])),
        ),
        reverse=True,
    )
    related = [
        r
        for r in relations
        if mentioned.intersection(r["devices"])
        or req.ref in r["refs"]
        or domains & terms(r["title"] + r["evidence"])
        or local.intersection(r["devices"])
    ][:4]
    scored = sorted([(score(f), f["ref"]) for f in pool], key=lambda x: -x[0])
    refs = unique(
        [
            req.ref,
            *(r for r in anchor.get("outcome", {}).get("refs", []) if r in allowed),
            *sorted(query_refs & allowed),
            *(k for value, k in scored if value >= 48),
            *(k for r in related for k in r["refs"]),
            *(k for k in sorted(remembered) if k in allowed),
            *(k for value, k in scored if value > 0),
        ]
    )[:10]
    return [lookup[k] for k in refs], related, requested


def context(view, req, selected, related, requested):
    selected_ids = unique([*requested, *(d for v in selected for d in v["devices"])])
    counts = [v for v in route_counts(view) if v["device"] in selected_ids][:12]
    if view.get("focus") and (req.mode == "review" or selected[0].get("lesson")):
        return {}
    sim = view["overview"].get("simulation")
    return {
        **(
            {
                "teachingSimulation": {
                    "scope": sim["summary"],
                    "tables": [
                        line for line in sim["lines"] if line.split()[0] in selected_ids
                    ][:10],
                }
            }
            if sim
            else {}
        ),
        "faults": [
            t
            for t in view.get("faults", [])
            if t["ref"] in {r["ref"] for r in selected} or t["device"] in selected_ids
        ],
        "pat": view.get("patStudy")
        if view.get("patStudy", {}).get("device") in selected_ids
        else None,
        "relations": related,
        "devices": inventory(view, selected_ids),
        "routeCounts": counts,
        "target": req.ref,
        "requested": requested[:8],
    }


def summary(view):
    counts = view["overview"].get("counts", {})
    components = []
    if counts:
        components.append(f"{counts['devices']} 台设备、{counts['links']} 条线缆")
    if view["claims"]:
        components.append(f"{view['claims']} 条报告记录")
    if view.get("proofs"):
        components.append(f"{len(view['proofs'])} 组运行摘录")
    if view["overview"].get("simulation"):
        components.append(view["overview"]["simulation"]["summary"].rstrip("。"))
    if view.get("termCount"):
        components.append(f"{view['termCount']} 项报告线索")
    return (
        "，".join(components)
        + "。"
        + (
            "运行摘录只代表已采集的设备和时点。"
            if view.get("proofs")
            else "仿真仅供定位，业务是否正常仍需实测。"
            if view["overview"].get("simulation")
            else "只有材料证据，业务是否正常仍需实测。"
        )
    )


def handoff(view, priorities):
    """Freeze the selected, already verified evidence. No AI advice becomes a fact."""
    found = view["findings"]
    picks = [
        f
        for f in found
        if f["rule"].startswith(("EGRESS-", "LEARN-", "FAULT-", "PUBLISH-", "PAT-"))
        or f["rule"]
        in (
            "RUN-ROUTE-SEEN",
            "RUN-ROUTE-LEARN",
            "JOINT-DIFF",
            "IP-03",
            "RT-07",
            "PATH-STATIC",
            "PATH-MULTI",
        )
    ]
    first = {}
    probes = [v for v in found if v["origin"] == "独立仿真"]
    for f in [*picks, *probes, *priorities, *found]:
        first.setdefault(f["area"], f)
    intended = [v for v in priorities if v.get("outcome", {}).get("target")]
    order = unique(
        [
            *(
                r
                for r in view.get("reviewPlan", [])[:5]
                if any(f["ref"] == r for f in priorities)
            ),
            *[
                v["ref"]
                for v in [*intended, *first.values(), *picks, *priorities, *found]
            ],
        ]
    )
    lookup = {f["ref"]: f for f in [*priorities, *found]}
    fields = (
        "ref",
        "area",
        "title",
        "evidence",
        "verify",
        "devices",
        "level",
        "origin",
        "rule",
    )
    rows = sorted(
        view["rows"],
        key=lambda r: {"不一致": 0, "部分一致": 1, "一致": 2}.get(r["status"], 3),
    )
    from .defense_teaching import snapshots

    return {
        "wire_observations": snapshots(view, order[:28]),
        "id": view["id"],
        "title": view["title"],
        "mode": view["mode"],
        "claims": view["claims"],
        "levels": view["levels"],
        "features": view["features"],
        "summary": summary(view),
        "reviewPlan": [ref for ref in view.get("reviewPlan", []) if ref in order[:28]],
        "trials": {
            f["ref"]: f["trial"]
            for f in found
            if f.get("trial") and f["ref"] in order[:28]
        },
        "items": [{k: lookup[key][k] for k in fields} for key in order[:28]],
        "relations": view.get("relations", [])[:14],
        "rows": rows[:14],
        "proofs": len(view.get("proofs", [])),
        "routeCounts": route_counts(view),
        "documentSignals": view.get("termCount", 0),
    }


def report_text(view):
    lines = [r["source"] + "　" + r["document"] for r in view["rows"]]
    lines.extend(f["evidence"] for f in view.get("lessons", []) if f.get("evidence"))
    return "\n".join(unique(lines))[:14000]


def support(data, reply, stated):
    rows = data["evidence"]
    anchor = rows[0]
    cited = unique([anchor["ref"], *REF.findall(reply.upper()), *stated])
    # A device name alone is not a citation for every card mentioning that device.
    for device in identifiers(reply):
        matches = [r for r in rows if device in r["deviceKinds"]]
        if not matches:
            continue
        if "路由" in reply or "RIP" in reply or "R 类" in reply:
            route = next((r for r in matches if "show ip route" in r["evidence"]), None)
            if route:
                cited.append(route["ref"])
        if not any(r["ref"] in cited for r in matches):
            cited.append(matches[0]["ref"])
    return unique(cited)[:5]


def measured_answer(data):
    """Ground numerical questions in the imported tables, even if prose miscounts."""
    network = data.get("whole_network", {})
    asked = network.get("requested", [])
    text = data["message"]
    if len(asked) != 1 or not re.search("多少|几条|数量|条数", text):
        return None
    if not re.search(r"路由|前缀|RIP|OSPF|EIGRP|BGP", text, re.IGNORECASE):
        return None
    records = [v for v in network.get("routeCounts", []) if v["device"] == asked[0]]
    if not records:
        return None
    out = []
    for v in records:
        label = "操作后" if v["phase"] == "after" else "操作前"
        codes = (
            "、".join(f"{k} 类 {n} 条" for k, n in v["counts"].items()) or "未识别条目"
        )
        out.append(
            f"{asked[0]} {label}的路由表摘录中，{codes}。"
            + ("该摘录可能不完整。" if v["partial"] else "")
        )
    return (
        "".join(out)
        + "R 表示通过 RIP 学到的路由。要判断业务能否往返，还要检查指定目标前缀、下一跳和对端回程。"
    )


def check_counts(data, reply):
    confirmed = measured_answer(data)
    if not confirmed:
        return reply
    network = data["whole_network"]
    asked = network["requested"][0]
    recs = [v for v in network["routeCounts"] if v["device"] == asked]
    if len(recs) != 1 or asked not in reply.upper():
        return confirmed
    counts = recs[0]["counts"]
    pairs = re.findall(r"(\d+)\s*条\s*(RIP|OSPF|EIGRP|BGP|[RCLSDOB])", reply.upper())
    pairs += [
        (n, c)
        for c, n in re.findall(
            r"(?<![A-Z])(RIP|OSPF|EIGRP|BGP|[RCLSDOB])(?:\s*类|\s*路由|条目|共有|共|为|有|是|约|\s|[:：])*(\d+)\s*条",
            reply.upper(),
        )
    ]
    if not pairs or any(counts.get(PROT.get(c, c), 0) != int(n) for n, c in pairs):
        return confirmed
    return reply
