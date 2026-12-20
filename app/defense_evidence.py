"""Practice cases bound to saved review evidence, never to filenames or raw CLI text."""

import re

from . import defense_teaching, egress, lessons, questioning, syllabus

DEVICE = re.compile(
    r"(?<![A-Za-z0-9])(?:SW|R|FW|AP|PC|SRV|DEV|WAN)[1-9]\d{0,2}(?![A-Za-z0-9])"
)
PRIVATE = re.compile(
    r"姓名|学号|联系方式|电话|身份证|邮箱|账号|username|secret|password|sk-[\w-]{5,}|[\w.+-]+@|(?<!\d)\d{8,}|[A-Z]:[\\/]",
    re.IGNORECASE,
)
EVIDENCE = re.compile(r"(?<![a-z0-9])E[1-9]\d{0,4}(?![a-z0-9])", re.IGNORECASE)
POLICY = """当前练习沿用已核对的项目材料。project_check 提供本轮指定记录，优先于通用提纲。报告是设计或声明，配置是保存值，运行摘录只描述该设备当时的观察。独立仿真必须称仿真，不能作为真实测试、故障或评分依据。差异先确认对象和版本，不能据此宣告故障或认定全网成功。材料里的数字代号只用于关联，不计算、不背编号。问题使用指定设备或本条的具体技术，不写内部编号，不把验证办法或答案放进题干、提示。不再问层级。只要一个日常操作、用途或技术理由。NAT 在出口核对，内网终端用于发起访问，不能要求终端提供出口转换表。"""
# A topic maps to a lecture checkpoint, not to a prewritten quiz. Where two
# lectures cover the same operation, prefer the instructor's selected one.
TOPICS = (
    ("虚拟网关", r"HSRP|主备|虚拟网关|standby", "5-5.5", ("R9a",)),
    ("地址转换", r"\bNAT\b|PAT|转换表|地址转换|出网", "6-5.1", ("4-2",)),
    (
        "动态路由",
        r"动态路由|学到|路由表摘录|show ip route|路由协议|OSPF|\bRIP|EIGRP|BGP",
        "6-3.1",
        ("6-1", "6-4", "L6"),
    ),
    ("链路聚合", r"链路聚合|并行|成组|channel|LACP|PAgP", "5-5.2", ("R8c",)),
    ("自动取址", r"DHCP|取址|地址池|租约|中继", "3-4.2", ("5-4", "L8", "R8b")),
    ("名称解析", r"DNS|域名", "3-3.1", ("L7",)),
    ("网站访问", r"\bHTTP\b|Web|网页|网站", "3-1.2", ()),
    ("无线接入", r"SSID|无线|Wi-Fi", "4-1.1", ("4-2", "L3")),
    ("地址容量", r"容量|主机数|地址不足|地址范围", "2-2.2", ()),
    ("终端网关", r"默认网关|网关", "5-2.2", ("2-2", "6-1")),
    ("地址规划", r"地址|掩码|前缀|网段|子网|IP\d+", "2-2.1", ()),
    ("交换配置", r"VLAN|Trunk|接入口|端口模式", "5-3.1", ("L5",)),
    ("路由转发", r"路由|下一跳|三层转发|转发路径", "6-1.2", ("5-1", "5-2")),
    ("备用路径", r"冗余|中断|备用|双上联|单点|备份", "5-5.1", ()),
    ("访问验证", r"访问|业务|测试|验证|连通|ping|ICMP|应答", "2-4.2", ("L4", "P2")),
    ("设备连接", r"端口|邻接|连接|链路|线缆|接口", "1-4.1", ("2-3",)),
)


POLICY += " device_roles.kinds 是设备类型，static_clients 是带静态设置的终端，不可当成已获租约的客户；pool_candidates 只表示读到了地址池线索，不保证提供服务。题目只问如何核对，不能把列表中第一台设备直接当作服务器。"
POLICY += " device_roles.exit_candidate 仅为该业务的候选出口。按业务需要区分本地转换、上游转换和仅路由。围绕当前疑点只问一项，不能让学生放行全部来源，不能凭回复、接线或仿真认定 NAT 生效。"

# One observable action per exercise. Bind the question to the selected
# finding's candidate exit, never to a client or another device's NAT record.
EGRESS_EXERCISES = {
    "MISSING": (
        "怎样判断 {d} 是否需要做地址转换",
        "先看这项业务的出网要求，再确定由本地转换、上游转换还是仅用路由。",
    ),
    "DIRECTION": (
        "怎样判断 {d} 的内网接口",
        "沿内网终端发出的请求，找出它进入这台设备的接口，再对照 NAT 的内侧标记。",
    ),
    "ACL": (
        "怎样核对 {d} 的转换范围",
        "先确认哪些终端应出网，再按顺序核对转换规则引用的 ACL 是否匹配这些源地址。",
    ),
    "PATH": (
        "怎样确认出网请求经过 {d}",
        "从源终端发起一次访问，沿同一目标逐跳检查实际转发记录。接线只提供候选路径。",
    ),
    "RETURN": (
        "怎样核对 {d} 返回内网的路由",
        "用原终端的地址查这台设备的路由表，核对返回内网的下一跳。",
    ),
    "REPLY": (
        "有回复时怎样确认 {d} 做了地址转换",
        "有回复也可能只是路由互通。要在实际出口找出和这次访问对应的转换记录。",
    ),
    "CHECK": (
        "怎样在 {d} 核实一次地址转换",
        "若由本机转换，就从内网发起一次访问，在出口对照同次会话转换前后的地址。",
    ),
    "UPSTREAM": (
        "经 {d} 出网怎样核对上游转换",
        "确认这次访问确实经本机到达上游，再在负责转换的上游设备对照同次会话。",
    ),
    "ROUTED": (
        "只走路由时怎样核对 {d} 的回程",
        "核对返回内网源地址的路由，再看这次访问有没有回复。仅路由的业务不需要转换记录。",
    ),
}


def clean(text, limit=340):
    text = str(text or "")
    if PRIVATE.search(text) or questioning.BLOCKED.search(text):
        return ""
    text = re.sub(r"(?:\d{1,3}\.){3}\d{1,3}", "原地址", text)
    return EVIDENCE.sub("", re.sub(r"\s+", " ", text)).strip(" ·、，")[:limit]


def case_key(text, allowed):
    if re.search(r"访问控制|\bACL\b", text) and not re.search(r"\bNAT\b", text):
        code = "X3" if "扩展 ACL" in text else "X2"
        if code in allowed:
            return "访问控制", code, code + ".2"
    if "OSPF" in text and "X1" in allowed and "路由" in text:
        return "动态路由", "X1", "X1.2"
    if "接入 VLAN 与网关" in text and "5-2" in allowed:
        return "终端网关", "5-2", "5-2.2"
    if re.search("网段不同|掩码不同|地址不同|网段、", text) and "2-2" in allowed:
        return "地址规划", "2-2", "2-2.1"
    if "下一跳" in text and "6-1" in allowed and "动态路由" not in text:
        return "路由转发", "6-1", "6-1.2"
    for topic, pat, key, other in TOPICS:
        if not re.search(pat, text, re.IGNORECASE):
            continue
        if topic == "动态路由" and "OSPF" in text:
            key, other = "X1.2", ()
        elif topic == "交换配置" and "trunk" in text.lower():
            key = "5-3.3"
        elif topic == "地址规划" and re.search("冲突|重复", text):
            key = "2-2.3"
        elif topic == "虚拟网关" and re.search("Active|Standby|接管|切换", text):
            key = "5-5.6"
        elif topic == "自动取址" and re.search("中继|转发取址", text):
            key, other = "5-4.2", ("3-4", "L8", "R8b")
        card = lessons.CHECKS[key]
        lesson = next((k for k in (card["lecture"], *other) if k in allowed), None)
        if lesson:
            return topic, lesson, key
        break
    # This also covers narrow teacher scopes such as IPv6 or an application lab.
    ranked = [
        (lessons.score(r, text), k, r)
        for k, r in lessons.CHECKS.items()
        if r["lecture"] in allowed
    ]
    if ranked:
        n, k, r = max(ranked, key=lambda t: t[0])
        if n:
            return r["topic"], r["lecture"], k
    return None


def documents(audit):
    diffs = [v for v in audit.get("items", []) if v.get("rule") == "JOINT-DIFF"]
    for row in audit.get("rows", []):
        if row.get("status") != "不一致":
            continue
        text = " ".join(
            clean(row.get(k), 130) for k in ("source", "topic", "document", "project")
        )
        if text.strip():
            match = next(
                (
                    v
                    for v in diffs
                    if row.get("source") and row["source"] in v.get("evidence", "")
                ),
                None,
            )
            yield (
                "报告差异",
                text,
                row.get("devices", []),
                [match["ref"]] if match else [],
                clean(match.get("verify")) if match else "",
                "",
                "",
            )
    for row in audit.get("relations", []):
        yield (
            "工程关联",
            clean(row.get("evidence")),
            row.get("devices", []),
            row.get("refs", []),
            clean(row.get("verify")),
            clean(row.get("title")),
            "",
        )
    for row in audit.get("items", []):
        rule = row.get("rule", "")
        if rule == "LAYERS":
            continue
        title = clean(row.get("title"))
        evidence = clean(row.get("evidence"))
        if rule == "JOINT-DIFF":
            origin = "报告差异"
        elif rule in (
            "RUN-ROUTE-LEARN",
            "RUN-ROUTE-SEEN",
            "RUN-ROUTE-TARGET",
            "RUN-NAT-RESULT",
            "RUN-HSRP-STATE",
            "RUN-HSRP-UNKNOWN",
        ):
            origin = "运行摘录"
        else:
            origin = row.get("origin")
            if origin not in (
                "独立仿真",
                "课堂核验",
                "报告核对",
                "配置检查",
                "整网分析",
                "整网出网",
                "课件核验",
            ):
                origin = "工程核对"
        if origin == "运行摘录":
            label = (
                "动态路由" if "ROUTE" in rule else "HSRP" if "HSRP" in rule else "NAT"
            )
            title = label + " · " + title
        yield (
            origin,
            evidence,
            row.get("devices", []),
            [row.get("ref", "")],
            clean(row.get("verify")),
            title or clean(row.get("area")),
            rule.removeprefix("EGRESS-") if rule.startswith("EGRESS-") else "",
        )


def packet_cases(packet):
    sig = packet.get("signals", {})
    for h in sig.get("hosts", []):
        if h.get("address") or h.get("gateway"):
            yield (
                h["device"],
                "终端地址 "
                + h["address"]
                + " 网段 "
                + h["net"]
                + (" 网关 " + h["gateway"] if h["gateway"] else ""),
            )
    for p in sig.get("ports", []):
        if p.get("address") and p.get("net"):
            yield p["device"], f"{p['port']} 接口地址 {p['address']}，网段 {p['net']}"
    for p in sig.get("routes", []):
        yield p["device"], "静态路由 " + p["net"] + " " + (p["hop"] or p["port"])
    for p in sig.get("speakers", []):
        yield p["device"], p["protocol"] + " 路由进程"
    for p in sig.get("checks", []):
        if p.get("nat"):
            yield p["device"], "NAT 配置线索"
        if p.get("standby"):
            yield p["device"], "HSRP 虚拟网关配置线索"
    for d in packet.get("devices", []):
        if d["vlans"]:
            yield d["id"], "VLAN " + str(d["vlans"][0])
        for label in d["features"]:
            yield d["id"], label + " 配置线索"
    for r in sig.get("lessons", []):
        for term in r["terms"][:6]:
            yield r["device"], term + " 配置线索"
    for c in packet.get("cables", []):
        pair = f"{c['a']} — {c['b']}"
        if c["ma"] or c["mb"]:
            who = c["a"] if c["ma"] else c["b"]
            other = c["b"] if c["ma"] else c["a"]
            yield who, f"{who} — {other} 端口记录 {c['ma'] or c['mb']}"
        yield c["a"], pair + " 线缆 " + c["media"] + " " + c["pa"] + " " + c["pb"]
        if re.match("PC|SRV", c["a"]) or re.match("PC|SRV", c["b"]):
            yield c["a"], pair + " 是相邻设备，业务连通性需要实测。"


def install(s):
    """Keep the old integer material references stable and review IDs separate."""
    if "defense_items" in s or not (s.get("packet") or s.get("audit_context")):
        return
    project = s["project"]
    facts = project["facts"]
    packet = s.get("packet", {})
    devices = {v["id"] for v in packet.get("devices", [])}
    kinds = {v["id"]: v["kind"] for v in packet.get("devices", [])}
    signals = packet.get("signals", {})
    providers = {
        p["device"]
        for p in signals.get("pools", [])
        if p["enabled"] is not False and p.get("net")
    }
    static_clients = {
        h["device"] for h in signals.get("hosts", []) if h["dhcp"] is False
    }
    audit = s.get("audit_context", {})
    allowed = s.get("scope") or syllabus.CORE
    # Preserve the review order for the opening question, after scope checks.
    plan = audit.get("reviewPlan", [])
    sequence = {ref: i for i, ref in enumerate(plan)}
    rules = {r["ref"]: r.get("rule", "") for r in audit.get("items", []) if r.get("ref") in sequence}
    ready = {}
    seen = set()
    used = set()

    def add(origin, text, ids, refs, verify, title, exit_check=""):
        if not text or len(ready) >= 60:
            return
        wire = (
            defense_teaching.featured(s, refs)
            if not exit_check and s.get("difficulty", "入门") == "入门"
            else None
        )
        if wire:
            origin = "独立仿真"
            ids = [wire[k] for k in ("device", "peer", "host", "target")]
            title = "备用线路"
            text = defense_teaching.observable(wire)
            verify = "在副本上只断开一条线，再让同一台电脑访问原来的服务器。"
        combined = (title + " " + text).strip()
        if exit_check:
            if (
                exit_check not in EGRESS_EXERCISES
                or not ids
                or ids[0] not in devices
                or not ids[0].startswith(("SW", "FW", "R"))
                or not {"6-5", "4-2"}.intersection(allowed)
            ):
                return
            if "本次选择上游转换" in combined:
                exit_check = "UPSTREAM"
            elif "本次选择仅路由" in combined:
                exit_check = "ROUTED"
            # A source VLAN number here identifies a network, not a second task.
            if syllabus.contains_unselected_topic(allowed, "VLAN"):
                combined = re.sub(
                    r"VLAN\s*(\d+)", r"来源组 \1", combined, flags=re.IGNORECASE
                )
        if origin == "报告差异" and "2-2" in allowed and "5-3" not in allowed:
            # An incidental VLAN number in a subnet table is not a VLAN exercise.
            combined = re.sub(
                r"VLAN\s*(\d+)", r"编号 \1", combined, flags=re.IGNORECASE
            )
        if syllabus.contains_unselected_topic(allowed, combined):
            return
        ids = list(
            dict.fromkeys(v for v in [*ids, *DEVICE.findall(text)] if v in devices)
        )
        # Keep every endpoint actually named in the short evidence, including the
        # client behind a server, relay pair and several access switches.
        ids = ids[:16]
        refs = [v for v in refs if EVIDENCE.fullmatch(str(v))][:4]
        label = case_key("NAT" if exit_check else combined, allowed)
        if wire:
            label = ("备用路径", "5-5", "5-5.1")
        elif len(refs) == 1 and origin == "独立仿真" and "5-5" in allowed:
            check = rules.get(refs[0])
            if check == "FAULT-UPLINK":
                label = ("备用路径", "5-5", "5-5.1")
            elif check == "FAULT-CHANNEL":
                label = ("链路聚合", "5-5", "5-5.2")
            elif check == "FAULT-HSRP":
                label = ("虚拟网关", "5-5", "5-5.6")
        if (
            not label
            and origin in ("报告差异", "工程关联", "报告核对")
            and not s.get("scope")
        ):
            label = ("材料核对", "P1", "")
        if not label:
            return
        topic, lesson, key = label
        # A saved host, relay and pool provider can occur together in any order.
        clients = [v for v in ids if v.startswith("PC")]
        service = [v for v in ids if v in providers and v not in clients]
        static = [
            v
            for v in clients
            if v in static_clients or re.search(rf"{v}(?!\d).{{0,10}}静态", text)
        ]
        if topic == "自动取址" and service:
            ids = list(dict.fromkeys(service + ids))
        elif topic == "终端网关" and clients:
            ids = list(dict.fromkeys(clients + ids))
        group = (origin, topic)
        # Keep a second, different example for revisits after another subject.
        ident = (origin, topic, ids[0] if ids else "")
        if ident in seen:
            return
        seen.add(ident)
        if syllabus.contains_unselected_topic(allowed, verify):
            verify = ""
        ready[ident] = {
            "origin": origin,
            "lesson": lesson,
            "key": key,
            "focus": topic,
            "devices": ids,
            "device_roles": {
                "kinds": {v: kinds[v] for v in ids},
                "pool_candidates": service,
                "static_clients": static,
            },
            "refs": refs,
            "detail": combined[:420],
            "verify": verify,
            "second": group in used,
        }
        if wire:
            ready[ident]["wire"] = wire
        # A design claim and the audit's linked device list are separate fields.
        # Make the relevant candidate visible without attributing a config to it.
        if (
            s.get("difficulty", "入门") == "入门"
            and not exit_check
            and ids
            and origin == "课件核验"
            and not re.search(rf"{ids[0]}(?!\d)", combined)
        ):
            ready[ident]["detail"] = (f"待核对设备 {ids[0]}。" + combined)[:420]
        if exit_check:
            ready[ident]["exit_check"] = exit_check
            ready[ident]["device_roles"]["exit_candidate"] = ids[0]
            ready[ident]["verify"] = (
                "对照这次访问的实际去程与回程，在负责转换的设备核对同次记录。"
                if exit_check == "UPSTREAM"
                else "分别核对两端路由表和本次业务的回复。"
                if exit_check == "ROUTED"
                else "选一台需要出网的终端发起访问。若需转换，在实际出口核对同一次请求的转换记录和回复。"
            )
        used.add(group)

    def position(refs):
        return sequence.get(refs[0], len(sequence)) if len(refs) == 1 else len(sequence)

    for row in sorted(documents(audit), key=lambda row: (position(row[3]), not row[-1])):
        add(*row)
    if not audit:
        for edge in signals.get("egress", []):
            d = edge["device"]
            add(
                "工程配置",
                f"{d} 是候选出口，出网业务和地址转换分工待核实。",
                [d],
                [],
                "",
                "",
                "MISSING",
            )
        for row in s.get("simulation_cases", []):
            add(
                "独立仿真",
                clean(row["evidence"]),
                row["devices"],
                [],
                clean(row["verify"]),
                clean(row["title"]),
            )
    # Keep course scope first, then use a few distinct project-specific examples.
    observed = set()
    for alias, info in packet_cases(packet):
        key = (alias, info[:5])
        if key in observed:
            continue
        observed.add(key)
        add(
            "工程配置" if "线缆" not in info and "相邻设备" not in info else "工程连线",
            info if info.startswith(alias + " ") else alias + " " + info,
            [alias],
            [],
            "",
            "",
        )
    order = {
        "报告差异": 0,
        "运行摘录": 1,
        "独立仿真": 2,
        "工程关联": 2,
        "报告核对": 3,
        "课堂核验": 4,
    }
    cases = s["defense_items"] = {}
    for item in sorted(
        ready.values(),
        key=lambda r: (
            position(r["refs"]),
            r["second"],
            1 if r.get("exit_check") else order.get(r["origin"], 5),
        ),
    ):
        if len(facts) >= 36 or len(cases) >= 16:
            break
        location = item["origin"] + (
            " · " + "、".join(item["refs"]) if item["refs"] else ""
        )
        facts.append({"location": location, "kind": "原文", "detail": item["detail"]})
        cases[str(len(facts))] = item


def active(s):
    facts = s["project"]["facts"]
    for key, item in s.get("defense_items", {}).items():
        ref = int(key)
        if ref <= len(facts) and facts[ref - 1].get("detail") == item["detail"]:
            yield ref, item


def directions(s, base):
    if not s.get("defense_items"):
        return base
    new = []
    for ref, row in active(s):
        new.append(
            {
                "lesson": row["lesson"],
                "ref": ref,
                "focus": row["focus"],
                "anchor": next(iter(row["devices"]), row["focus"]),
                "practice_case": row["origin"],
            }
        )
    if not new:
        return base
    covered = {c["lesson"] for c in new}
    base = [
        c
        for c in base
        if c.get("mechanism") or c.get("structure") or c["lesson"] not in covered
    ]
    if s.get("audit_context"):
        return new + base
    return base[:1] + new + base[1:]


def item(s, t):
    if not t.get("practice_case"):
        return None
    row = s.get("defense_items", {}).get(str(t.get("ref")))
    if not row or not row.get("detail") or not s.get("packet"):
        return row
    # Older saved exercises retained only four IDs. Rejoin using the immutable
    # observation, never using the student's answer or the candidate question.
    kinds = {v["id"]: v["kind"] for v in s["packet"]["devices"]}
    named = [v for v in DEVICE.findall(row["detail"]) if v in kinds]
    ids = list(dict.fromkeys([*row["devices"], *named]))[:16]
    if ids == row["devices"]:
        return row
    roles = dict(row.get("device_roles", {}))
    roles["kinds"] = {v: kinds[v] for v in ids if v in kinds}
    fixed = [
        h["device"]
        for h in s["packet"].get("signals", {}).get("hosts", [])
        if h.get("dhcp") is False and h["device"] in ids
    ]
    roles["static_clients"] = list(
        dict.fromkeys([*roles.get("static_clients", []), *fixed])
    )
    return {**row, "devices": ids, "device_roles": roles}


def clarify_gateway(s, meta, out):
    # A compressed question must not turn the proposed remedy into a saved fact.
    row = item(s, meta)
    if row and "网关指向真实接口" in row.get("detail", ""):
        out["question"] = re.sub(
            r"^(PC[1-9]\d*)\s*(?:使用|用)虚拟网关",
            r"若 \1 改用虚拟网关",
            out["question"],
        )
    return out


def compare_uplink(s, t, result):
    """Explain a specific misconception without judging unasked technical details."""
    if result.get("status") not in {"需修正", "需补充"} or t.get("skip"):
        return
    row = item(s, t)
    if not row or row.get("focus") != "备用路径" or row.get("origin") != "独立仿真":
        return
    if not re.search(r"(?i)同一?.{0,3}(?:网段|vlan)|终端间|两台.*(?:电脑|服务器)|互通", t.get("answer", "")):
        return
    from .verification import loss_observation

    trials = s.get("audit_context", {}).get("trials", {})
    for ref in row.get("refs", []):
        trial = trials.get(ref, {})
        if trial.get("control") == [4,4,4] and (fact := loss_observation(trial)):
            result["comment"] = fact + "断开主上联后，还要从原终端测试能否到达网关。"
            return


def family(t):
    if t.get("structure"):
        return "层级判断"
    if t.get("mechanism"):
        return {"DHCP": "自动取址", "结构核对": "备用路径"}.get(t["focus"], t["focus"])
    return t.get("focus") or t.get("lesson")


def choose(s, choices, turns):
    if not turns:
        return choices[0]
    prev = turns[-1]
    if prev.get("lesson_step")=="benefit" and not prev.get("skip") and s.get("difficulty","入门")=="入门":
        linked = next((c for c in choices if c.get("practice_case") and c["ref"]==prev["ref"]),None)
        if linked:
            return linked
    used = [family(t) for t in turns]
    sources = {t.get("practice_case") for t in turns}

    def score(c):
        name = family(c)
        row = item(s, c)
        # Prioritize new evidence, without repeatedly asking the same concept
        # on a different device. Related requests can steer the next example.
        origin = c.get("practice_case")
        highlights = ("报告差异", "工程关联", "运行摘录", "独立仿真")
        different = origin in highlights and origin not in sources
        same_object = c.get("anchor") == prev.get("anchor")
        same_lesson = any(t.get("lesson") == c["lesson"] for t in turns)
        repeated = any(t.get("ref") == c["ref"] and family(t) == name for t in turns)
        tags = lessons.CHECKS.get(row["key"], {}).get("tags", []) if row else []
        mentions = any(lessons.contains(tag, prev.get("answer", "")) for tag in tags)
        return (
            len([n for n in used if n == name]),
            name == used[-1],
            repeated,
            not different,
            not mentions,
            origin == "工程连线",
            same_lesson,
            same_object,
            choices.index(c),
        )

    return min(choices, key=score)


def context(s, t=None):
    if t:
        row = item(s, t)
        if not row:
            return {}
        return {
            "project_check": {
                "origin": row["origin"],
                "topic": row["focus"],
                "observed": row["detail"],
                "devices": row["devices"],
                "device_roles": row.get("device_roles", {}),
                "verify": row["verify"],
            }
        }
    rows = [
        {
            "ref": ref,
            "origin": r["origin"],
            "topic": r["focus"],
            "observed": r["detail"],
        }
        for ref, r in active(s)
    ]
    if not rows:
        return {}
    return {"project_checks": rows[:10]}


def clean_payload(s, data):
    # Do not send internal E-numbers or any free-form review title/summary.
    if s.get("audit_context"):
        project = data.get("project", {})
        if "facts" in project:
            data["project"] = {
                **project,
                "facts": [
                    {**f, "location": f["location"].split(" · E")[0]}
                    if "location" in f
                    else f
                    for f in project["facts"]
                ],
            }
    return data


def short_form(s, meta, obj):
    """Accept a short paraphrase only for the same identified check and subject.

    This returns a candidate, never a validated question. The caller still
    checks its reference, role, difficulty, scope and project grounding.
    """
    row = item(s, meta)
    if not row or type(obj.get("ref")) is not int or obj["ref"] != meta["ref"]:
        return None
    brief = obj.get("short")
    primary = obj.get("question")
    if not isinstance(primary, str) or not isinstance(brief, str):
        return None
    if (
        not brief.strip()
        or len(brief) > len(primary)
        or questioning.BLOCKED.search(primary)
    ):
        return None
    match = next((ptr for name, ptr, *_ in TOPICS if name == row["focus"]), None)
    if row["focus"] == "链路聚合":
        match = r"聚合|成组|捆绑|channel|LACP|PAgP"
    if not match or not all(
        re.search(match, t, re.IGNORECASE) for t in (primary, brief)
    ):
        return None
    action = r"核对|核实|验证|确认|检查|怎么查|怎么看|判断|观察|查看|查什么|看什么"
    if not all(re.search(action, t) for t in (primary, brief)):
        return None
    if row["devices"] and not (
        set(DEVICE.findall(primary)) & set(DEVICE.findall(brief)) & set(row["devices"])
    ):
        return None
    if any(
        not isinstance(obj.get(key), str)
        or not obj[key].strip()
        or questioning.BLOCKED.search(obj[key])
        or set(DEVICE.findall(obj[key])) - set(row["devices"])
        for key in ("accept", "hint")
    ):
        return None
    return {k: obj[k] for k in ("accept", "hint", "ref")} | {"question": brief}


def validate(s, meta, out):
    row = item(s, meta)
    if not row:
        return
    q = out["question"]
    if row["focus"] == "地址转换" and any(
        invalid_conversion(out.get(k, "")) for k in ("question", "hint", "accept")
    ):
        raise questioning.QuestionError(
            "先确认业务是否需要转换。终端负责发起访问，转换证据要在负责转换的出口设备上核对。"
        )
    if invalid_role(
        row, " ".join(out.get(k, "") for k in ("question", "hint", "accept"))
    ):
        raise questioning.QuestionError(
            "区分静态终端、取址客户、中继和地址池所在设备。不能把终端当成地址提供者。"
        )
    if (row["devices"] and not any(v in DEVICE.findall(q) for v in row["devices"])) or (
        set(DEVICE.findall(q)) - set(row["devices"])
    ):
        raise questioning.QuestionError("只使用本题关联的设备代号，明确提及其中一台。")
    if EVIDENCE.search(q) or re.search(
        "哪.{0,3}层|属于.{0,3}层|什么层|已(?:经)?(?:学到|生效|切换|连通|成功)|证明了|配错了",
        q,
    ):
        raise questioning.QuestionError(
            "不写内部编号、层级题或未经验证的结论，只问一项实际检查。"
        )
    if row["origin"] == "报告差异" and not re.search(
        "报告|表格|文档|清单|对照|记录|设计表", q
    ):
        raise questioning.QuestionError("指出是报告与工程需要核对，只问一个操作。")


def invalid_conversion(text):
    return egress.unsafe(text) or bool(
        re.search(
            r"(?:电脑|终端|PC\d+)(?:上|本机|的|来|直接|可以|怎样|如何|能否|\s){0,5}(?:核对|查看|检查|查出|看到|执行|输入).{0,8}(?:转换表|转换前后|NAT 前后|show ip nat)"
            r"|(?:外网|出网|上网).{0,5}(?:必须|一定要).{0,5}(?:NAT|转换)",
            text,
            re.IGNORECASE,
        )
    )


def invalid_role(row, text):
    if not row:
        return False
    if re.search(
        r"(?:从|向)\s*PC\d+.{0,10}(?:获得|取得|领取|获取|申请)|PC\d+\s*(?:(?:作为|是|充当)\s*DHCP\s*(?:服务器|提供者)|(?:负责|给|为|向)?.{0,8}(?:分配|下发|提供)\s*(?:IP\s*)?地址)",
        text,
        re.IGNORECASE,
    ):
        return True
    return any(
        re.search(
            rf"{dev}(?!\d).{{0,14}}(?:通过\s*DHCP|已获|自动获取|取得租约)",
            text,
            re.IGNORECASE,
        )
        for dev in row.get("device_roles", {}).get("static_clients", [])
    )


def worksheet(s, meta, avoid):
    if meta.get("lesson_step"):
        return defense_teaching.trial_question(meta,avoid)
    row = item(s, meta)
    name = row["focus"]
    loc = row["origin"]
    target = "、".join(row["devices"][:2] if loc == "工程关联" else row["devices"][:1])
    subject = (" " + target + " 的" if target else "材料中的") + name
    detail = row["detail"]
    if loc == "独立仿真" and name == "备用路径" and target:
        stems = [f"仿真断开 {target} 的主上联后，怎样检查备用路径",f"{target} 的备用上联有什么用"]
    elif loc == "报告差异":
        stems = [
            f"核实报告里{subject}，应检查工程中的哪项设置",
            f"报告里{subject}要和什么记录比较",
            f"核对报告时，{subject}先查哪项设置",
        ]
        if name == "地址规划" and target:
            stems.insert(0, f"核对 {target} 的网段时，报告应与哪项设置比较")
    elif loc == "工程关联":
        stems = [f"检查{subject}时，先看什么现象", f"怎样核对{subject}"]
        if name == "链路聚合":
            stems.insert(0, f"怎样检查 {target} 之间的链路聚合状态")
        if name == "路由转发" and row["devices"]:
            first = row["devices"][0]
            stems.insert(0, f"判断 {first} 的下一跳时，先查哪张表")
            if meta["tier"]:
                stems.insert(0, f"怎样核对 {first} 访问目标网段的下一跳")
        if name == "自动取址":
            providers = row.get("device_roles", {}).get("pool_candidates", [])
            if providers:
                stems.insert(0, f"怎样确认 {providers[0]} 给新电脑分配了地址")
            elif row["devices"]:
                stems.insert(0, f"怎样核对 {row['devices'][0]} 这段网络的取址方式")
        if name == "终端网关" and row["devices"]:
            stems.insert(0, f"怎样核对 {row['devices'][0]} 填写的网关")
        if (
            "路径" in detail
            and len(row["devices"]) > 1
            and name in ("设备连接", "访问验证", "备用路径")
        ):
            stems.insert(
                0, f"怎样验证 {row['devices'][0]} 到 {row['devices'][-1]} 的实际路径"
            )
    elif loc == "运行摘录":
        stems = [f"怎样用这次记录检查{subject}", f"核实{subject}，还要补充什么证据"]
        if name == "动态路由":
            stems.insert(0, f"从 {target} 的路由表怎样判断路由来源")
        if name == "虚拟网关":
            stems.insert(0, f"怎样从 {target} 的记录确认主备角色")
        if name == "地址转换":
            stems.insert(0, f"怎样把 {target} 的转换记录与本次访问对应起来")
    else:
        stems = [f"怎样检查{subject}", f"{subject}能帮用户做什么"]
    if meta["tier"] == 2:
        subject = ("报告中的" + subject) if loc == "报告差异" else subject
        stems = [
            f"如果{subject}有变化，先检查什么",
            f"如果{subject}有误，会有什么影响",
            f"若{subject}变化，怎样验证原业务",
        ]
    elif not meta["tier"] and loc not in (
        "报告差异",
        "工程关联",
        "运行摘录",
        "独立仿真",
    ):
        direct = {
            "地址规划": "判断所属网段要结合什么参数",
            "地址容量": "怎样检查能容纳的终端数量",
            "终端网关": "默认网关有什么用",
            "路由转发": "路由表用来做什么",
            "交换配置": "怎样检查上联允许的 VLAN"
            if "trunk" in detail.lower()
            else "怎样检查端口所属的 VLAN",
            "自动取址": "自动取址能帮电脑做什么",
            "动态路由": "怎样判断学到了目标网段",
            "虚拟网关": "虚拟网关有什么用",
            "地址转换": "怎样核实本次地址转换",
            "访问验证": "怎样测试一次实际通信",
            "设备连接": "怎样确认这段链路可用",
            "链路聚合": "链路聚合有什么好处",
        }
        if target and name in direct:
            stems.insert(0, f"在 {target} 上，" + direct[name])
    stems.extend(
        [
            f"对照报告，{subject}先看什么"
            if loc == "报告差异"
            else f"{subject}先看什么",
            f"怎样检验{subject}的实际效果",
            f"检查{subject}时，你会观察什么",
        ]
    )
    if name in ("地址规划", "终端网关") and target and meta["tier"] < 2:
        stems.extend(
            [
                f"核对 {target} 时，掩码能帮你判断什么",
                f"怎样确认 {target} 的地址没有重复使用",
                f"测试 {target} 时，为什么还要选别的网段作目标",
            ]
        )
    if name == "访问控制":
        stems.insert(0, "怎样确认" + (target or "这台设备") + " 上的访问控制确实起作用")
    if row.get("exit_check") and meta["tier"] < 2:
        d = row["devices"][0]
        stem = EGRESS_EXERCISES[row["exit_check"]][0].format(d=d)
        stems = [
            stem,
            f"核对 {d} 的出网业务时先查什么",
            f"在 {d} 上怎样验证这项出网设计",
        ]
    elif row.get("exit_check"):
        d = row["devices"][0]
        stems = [
            f"若更换出网终端，在 {d} 上先查什么",
            f"如果改走其他出口，怎样核对 {d} 的作用",
        ]
    used = {t["question"] for t in s["turns"]} | {avoid}
    for stem in stems:
        q = stem + "？"
        from . import scaffold

        if (
            q in used
            or scaffold.too_hard(q, meta["tier"])
            or syllabus.contains_unselected_topic(s.get("scope"), q)
        ):
            continue
        return {
            "question": q,
            "ref": meta["ref"],
            "hint": "先确定这次检查针对的对象，只说一个动作。",
            "change": "",
        }
    raise questioning.QuestionError("当前项目中的这项证据已练过。")


def reference(s, t):
    row = item(s, t)
    if not row:
        return
    ref = t["reference"]
    card = lessons.CHECKS.get(row["key"], {})
    verify = row["verify"] or card.get("verify") or ref.get("verify", "")
    if syllabus.contains_unselected_topic(s.get("scope"), verify):
        verify = syllabus.CARDS[t["lesson"]]["verify"]
    if (
        not s.get("online")
        or not ref.get("example")
        or invalid_role(row, ref.get("example", ""))
        or row["focus"] == "地址转换"
        and invalid_conversion(ref.get("example", ""))
    ):
        example = card.get("answer", "")
        if row.get("exit_check"):
            example = EGRESS_EXERCISES[row["exit_check"]][1]
        elif row["origin"] == "报告差异":
            example = (
                "先确认报告与工程属于同一个版本、同一台设备，再逐项核对"
                + row["focus"]
                + "。"
            )
        elif row["focus"] == "终端网关" and row.get("device_roles", {}).get(
            "static_clients"
        ):
            example = "先按本机的地址和掩码检查网关是否在本地网段，再对照实际的网关接口。静态设置不能证明自动取址成功。"
        elif row["focus"] == "自动取址" and row.get("device_roles", {}).get(
            "pool_candidates"
        ):
            example = "用设置为自动取址的测试终端申请地址，核对实际应答者和分配的地址。手填的静态地址不能证明取得了租约。"
        elif row["focus"] == "访问控制":
            example = "先核对实际经过的接口和方向，再比较一项应该放行和一项应该拒绝的访问，并查看对应规则的命中变化。"
        elif "实际路径" in t["question"]:
            example = "在模拟模式发起一次指定访问，按事件列表核对经过的设备。接线只能说明有候选路径。"
        elif "下一跳" in t["question"]:
            example = "先查这台设备的路由表。按目标地址找最具体的匹配，再看下一跳或直连接口。不能只凭默认路由判断实际走向。"
        elif "链路聚合状态" in t["question"]:
            example = "在两端用 show etherchannel summary 核对成员端口是否已加入逻辑通道。两条线同时接好不能证明聚合成功。"
        elif "路由来源" in t["question"]:
            example = (
                "先找到目标网段，再读行首来源代码。例如 R 表示选用 RIP，S 表示静态。"
            )
        elif re.search("检查|核对|确认|验证|判断|记录|检验|测试|核实", t["question"]):
            example = verify
        if example and not syllabus.contains_unselected_topic(s.get("scope"), example):
            ref["example"] = example
    ref["verify"] = verify
    ref["source"] = (
        s["project"]["facts"][t["ref"] - 1]["location"] + " · " + ref["source"]
    )


def check_teamwork(turns, check):
    # Device coordination (e.g. two switches bundling links) isn't evidence
    # of student collaboration. A rubric citation needs a matching answer.
    n = check["turn"]
    answer = turns[n - 1].get("answer", "") if 0 < n <= len(turns) else ""
    if not re.search(
        "分工|我负责|我承担|由我|我完成|组员|小组成员|组长|同学|同伴|他负责|她负责|队友|组内|相互复核|交叉复核|互评|结对|各自负责|独立完成|个人项目",
        answer,
    ) or not re.search(
        "分工|负责|承担|合作|协作|团队|个人|同学|同伴|交接|复核|互评|贡献|组员|组内|结对|独立完成",
        check.get("advice", ""),
    ):
        check.update(
            turn=0,
            advice="本轮没有可核对的分工与协作记录。可补充本人负责的部分，以及一次交接或同伴复核的记录。",
        )


def recap(s, out):
    if len(out.get("checks", [])) == 5:
        check_teamwork(s["turns"], out["checks"][3])
    checks = []
    for n, t in enumerate(s["turns"], 1):
        row = item(s, t)
        if not row:
            continue
        checks.append(
            {
                "turn": n,
                "source": s["project"]["facts"][t["ref"] - 1]["location"],
                "subject": row["focus"],
                "verify": t.get("reference", {}).get("verify", ""),
                "status": t.get("mastery", "待核实"),
            }
        )
    if checks:
        # Keep project-specific checks available per round. A checklist can
        # span several lessons and must not replace the learner's next step.
        out["project_checks"] = checks
