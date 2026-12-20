"""Traceable project report reading for both student applications. No model or I/O."""

from collections import Counter, defaultdict
import ipaddress
import re
from . import questioning, topology

LIMIT = 220000
READ = """输入 material 为按原文位置检索的技术段落与表格。题目用业务场景，不写人名、学号、课程、班级和分工。按业务需求、分层连接、地址与 VLAN、服务、配置、验收选出 5 至 10 条具体事实，短材料可少。文字事实的 location 用【】内的原位置，detail 只复制该行连续原话，保留部门名和参数。明确区分计划、配置示例、作者自述、测试观察。不要把分工表和目录当技术依据。表格按给定列名理解。简述一条可核对的设计选择及尚需验证的条件。
只有用户勾选图片才有图像依据。图示事实 kind=图示，location 必须恰为图1、图2等实际序号。仅对清晰可辨的相邻连接提供 links，逐对在同一 detail 里写 A — B，严禁按分层顺序、同名设备、路径经过或设备清单补线。文字和图示不可混写，不能把预期效果写成测试。"""
DESIGN = """先按需求、设计选择、验证记录核对项目。report_review 来自本机解析，引用位置与数字，若有待核对项给出核对办法，不直接判错。说明一处合理选择及适用前提、一处值得改进的安排和可操作的仿真测试。区分正文、表格、示意图和测试现象。未取得明确直连时仍可按报告说明讨论分工，不可补画连接。图中的 SW 编号是临时代号，不能自动与正文同名设备合并。如图文不符请分别指出出处并要求核对。directions 尽量分散到不同证据与技术点。anchor 只摘一个词，如部门名或服务名，最多 12 字，严禁复制整行地址表。"""
EXAM = """请结合指定证据的业务对象和具体做法，只问一个学生能用一句话回答的作用、理由或检查方法。不要抄表、背编号、问地址数值或照搬测试结论。不要把报告声称的结果当作已经验证的事实。"""
PRIVATE = re.compile(
    r"姓\s*名|学\s*号|成员名单|成员分工|项目分工|小组分工|人员分工|组员|组长|指导教[师员]|任课教师|学生姓名|作者[:：]|联系电话|专业班级|学生班级|签名|身份证|答辩成绩|贡献[率度]|得分|评分标准|(?<![\d.])\d{9,18}(?![\d.])"
)
SECRET = re.compile(
    r"(?i)(?:enable\s+(?:password|secret)|password|username|crypto\s+isakmp\s+key|snmp-server\s+community|wpa-psk|pre-shared-key|(?:登录|管理|无线|连接|访问|认证)?(?:密钥|密码|口令|账号)\s*[:：=为是])"
)
MARK = re.compile(r"^【([^】\n]{1,80})】\s*(.*)$")
TABLE = re.compile(r"(.+?)\s*·\s*第\s*(\d+)\s*行$")
IP = re.compile(r"(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?:/\d{1,2})?(?![\d.])")
TECH = re.compile(
    r"VLAN|交换|路由|网关|网络|拓扑|网段|地址|服务器|服务区|无线|业务|上联|汇聚|核心|终端|互通|冗余|备份|DNS|DHCP|NAT|ACL|STP|HTTP|WiFi|Trunk|ping|验证|连通|隔离|连接|通信|设备|接入|防火墙|访问|链路|SW\d|PC\d",
    re.I,
)
SEGMENTS = (
    (
        "测试记录",
        r"(?:reply from|bytes=|TTL=|收到.{0,8}回复|丢失[率 ]*[=:：]|成功率|请求超时|测试结果|测试现象|实际结果|验证结果|测试表明|测试成功|测试失败|测试通过|ping.{1,50}(?:通|成功|失败|超时)|成功访问|实验结果|实测)",
    ),
    ("验证计划", r"测试|验证|预期|验收|\bping\b|连通性|检查"),
    (
        "配置片段",
        r"^(?:[\w.-]+(?:\(config[^)]*\))?[>#]\s*)?(?:interface\s|ip\s+(?:address|route|helper|dhcp|nat)|switchport\s|router\s|network\s|access-list\s|encapsulation\s|show\s|standby\s)",
    ),
    ("需求", r"需求|满足|用户需要|希望|要求|建设目标|业务场景|并发"),
    ("结构", r"接入层|汇聚|核心|分层|三层架构|星型|拓扑|直连|上联|交换机|连接到|—|→"),
    ("服务", r"DHCP|DNS|HTTP|FTP|网页|网站|域名|邮件|自动分配|无线|Wi-?Fi|服务器"),
    (
        "可靠性与策略",
        r"ACL|冗余|备份|防火墙|可靠性|访问控制|端口聚合|链路聚合|STP|HSRP|隔离|NAT",
    ),
    ("地址规划", r"VLAN|网段|IP\s*地址|掩码|网关|子网|地址池|(?:\d+[.]){3}\d+"),
    ("路由", r"路由|OSPF|RIP|下一跳"),
)
PATTERNS = [(k, re.compile(p, re.I)) for k, p in SEGMENTS]
IMAGE = re.compile(
    r"网络总?拓扑|拓扑(结构)?图|总体结构图|网络架构图|逻辑结构图|网络结构图|组网图|拓扑结构",
    re.I,
)
TEST = re.compile(r"测试|连通|验证|ping|访问结果|回显|获取地址", re.I)


def clean(text):
    """Drop roster tables as a unit, including rows with only names and duties."""
    private_tables = set()
    kept = []
    for raw in text.splitlines():
        m = MARK.match(raw.strip())
        loc, line = m.groups() if m else ("", raw.strip())
        table = TABLE.fullmatch(loc)
        if PRIVATE.search(line) or SECRET.search(line):
            if table and PRIVATE.search(line):
                private_tables.add(table[1].strip())
            continue
        if line:
            kept.append((loc, line, table[1].strip() if table else ""))
    return "\n".join(
        (f"【{loc}】" if loc else "") + line
        for loc, line, table in kept
        if table not in private_tables
    )


def previews(blocks, pictures):
    """Choose nearby captions, not the first ten figures or the first ten pages."""
    ranked = []
    for i, b in enumerate(blocks):
        if not b.get("img"):
            continue
        around = [blocks[k]["text"] for k in (i, i + 1, i - 1) if 0 <= k < len(blocks)]
        labels = [s for s in around if s and len(s) <= 95 and not PRIVATE.search(s)]
        topo = next((s for s in labels if IMAGE.search(s)), None)
        test = next((s for s in labels if TEST.search(s)), None)
        score = 0
        if topo or IMAGE.search(b["text"]):
            score = 80 if topo else 55
            if topo and re.search("总|整体|全网|全院|全校|全局", topo):
                score += 40
        elif test or TEST.search(b["text"]):
            score = 40
        elif not b["text"] and i < 4:
            score = -1
        item = pictures[b["img"] - 1]
        label = "拓扑候选" if score >= 55 else "测试候选" if score else ""
        ranked.append((score, i, item | {"tag": label if score > 0 else ""}))
    ranked.sort(key=lambda v: (-v[0], v[1]))
    # Keep at least one likely verification page even in reports with many diagrams.
    if len(ranked) > 8:
        test = next((v for v in ranked if v[0] == 40), None)
        if test and test not in ranked[:8]:
            ranked.remove(test)
            ranked.insert(7, test)
    result = []
    used = 0
    for _, _, p in ranked:
        if result and used + len(p["url"]) > 24_000_000:
            continue
        result.append(p)
        used += len(p["url"])
        if len(result) >= 12:
            break
    return result


def section(line):
    if re.search("预期|拟测试|计划验证|待测试|未测试|测试目标", line):
        return "验证计划"
    return next((k for k, p in PATTERNS if p.search(line)), "其他")


def columns(header, line):
    cells = [v.strip() for v in line.split("|")]
    if len(cells) != len(header):
        return {}
    result = {}
    for h, c in zip(header, cells):
        h = re.sub(r"\s+", "", h).upper()
        for key, rx in (
            ("gateway", "网关"),
            ("mask", "掩码"),
            ("vlan", "VLAN|虚拟局域网"),
            (
                "addr",
                "^(?:业务网段|静态IP地址|IP|IP地址|IP地址段|IP地址范围|网段|网段地址|网络号|网络地址|子网|子网地址|网段号|地址段|网段规划|IP网段|IP地址规划|主机地址|IP范围)(?:[（(].*)?$",
            ),
            ("peer", "对端设备|连接设备|直连设备"),
            ("name", "^交换机名称$|^设备名(?:称)?$|^本端设备$"),
        ):
            if re.search(rx, h) and c:
                result.setdefault(key, c)
    return result


def audit(items, counts):
    """Only compare explicit fields. Never infer mask, gateway or VLAN from a label."""
    checks = []
    seen = set()

    def note(msg, *rows):
        if len(checks) < 10:
            checks.append(dict(message=msg, locations=[r["location"] for r in rows]))

    networks = {}
    mapped = 0
    for row in items:
        cols = row.get("values", {})
        addr = IP.search(cols.get("addr", ""))
        mask = IP.search(cols.get("mask", ""))
        gw = IP.fullmatch(cols.get("gateway", ""))
        if not addr or not (mask or "/" in addr[0]):
            continue
        label = addr[0]
        try:
            if mask and not mask[0].startswith(("255.", "0.0.0.0")):
                continue
            net = ipaddress.IPv4Network(
                label if "/" in label else label + "/" + mask[0], strict=False
            )
            if mask and mask[0] != str(net.netmask):
                note("地址前缀与掩码不一致，请核对采用的前缀长度。", row)
                continue
            mapped += 1
            if gw:
                gateway = ipaddress.IPv4Address(gw[0])
                if gateway.is_unspecified:
                    note(
                        "网关列为 0.0.0.0，可能是未填或无需网关，请结合是否要访问其他网段核对。",
                        row,
                    )
                elif gateway not in net:
                    note(
                        f"网关 {gateway} 不在 {net} 内，请核对主机掩码、网关和对应接口。",
                        row,
                    )
                elif net.prefixlen < 31 and gateway in (
                    net.network_address,
                    net.broadcast_address,
                ):
                    note(f"网关 {gateway} 是 {net} 的网络地址或广播地址，请核对。", row)
        except ValueError:
            note("地址或掩码格式需要核对，请回到原表确认。", row)
            continue
        vid = re.fullmatch(r"(?:VLAN\s*)?(\d{1,4})", cols.get("vlan", ""), re.I)
        if not vid:
            continue
        vlan = int(vid[1])
        if not 1 <= vlan <= 4094:
            note(f"请核对 VLAN {vlan}，常规可分配编号为 1 到 4094。", row)
            continue
        for other, (v, prior) in networks.items():
            if v != vlan and net.overlaps(other) and (other, net) not in seen:
                note(
                    f"VLAN {v} 的 {other} 与 VLAN {vlan} 的 {net} 重叠。先确认是否属于同一路由域和同一版方案。",
                    prior,
                    row,
                )
                seen.add((other, net))
                break
        networks.setdefault(net, (vlan, row))
    checks.sort(key=lambda x: len(x["locations"]))
    coverage = []
    for focus, pattern, verify in (
        (
            "自动取址",
            r"DHCP|自动(?:取址|获取地址|分配)",
            "让一台终端重新取址，核对地址、掩码与网关。",
        ),
        (
            "名称解析",
            r"DNS|域名|解析记录",
            "对同一服务分别用域名和 IP 地址访问，核对解析结果。",
        ),
        (
            "业务隔离",
            r"隔离|访问控制|ACL",
            "选择一对允许访问和一对限制访问的终端，分别记录结果。",
        ),
        (
            "备用链路",
            r"双上联|冗余|链路备份|备用链路",
            "在模拟器副本中断开一条上联，记录原业务能否恢复。",
        ),
        (
            "应用访问",
            r"网站|网页|HTTP|FTP|邮件",
            "用客户端实际访问服务，记录能否完成一次业务操作。",
        ),
    ):
        relevant = [r for r in items if re.search(pattern, r["detail"], re.I)]
        design = next(
            (
                r
                for r in relevant
                if r["category"] not in ("测试记录", "验证计划", "其他")
            ),
            None,
        )
        if not design:
            continue
        observed = next(
            (
                r
                for r in relevant
                if r["category"] == "测试记录"
                and re.search(
                    r"成功|失败|超时|正常|能够|无法|实际获得|丢失|收到|返回|不通|通过|拒绝|阻断|可达|不可达",
                    r["detail"],
                )
                and not re.search(
                    r"计划|预计|预期|应当|将要|待测|未测试|假设|若|如果", r["detail"]
                )
            ),
            None,
        )
        coverage.append(
            dict(
                focus=focus,
                design=design["location"],
                record=observed["location"] if observed else "",
                verify=verify,
            )
        )
    return dict(
        sections=dict(counts), address_rows=mapped, checks=checks[:5], coverage=coverage
    )


def index(text):
    items = []
    headers = {}
    counts = Counter()
    for no, raw in enumerate(text.splitlines(), 1):
        m = MARK.match(raw)
        loc, line = m.groups() if m else (f"原文第 {no} 行", raw)
        if (
            not line
            or questioning.BLOCKED.search(line)
            or PRIVATE.search(line)
            or SECRET.search(line)
        ):
            continue
        if re.search(r"(?:\.{3,}|…{2,}|\t)\s*\d{1,3}$", line):
            continue
        table = TABLE.fullmatch(loc)
        hdr = []
        if table and "|" in line:
            key = table[1].strip()
            if int(table[2]) == 1 or key not in headers:
                headers[key] = [c.strip() for c in line.split("|")]
                continue
            hdr = headers[key]
        # Long pasted paragraphs and PDF pages are separated at sentence boundaries.
        for piece in (
            [line] if hdr or len(line) <= 340 else re.split(r"(?<=[。；])", line)
        ):
            for start in range(0, len(piece), 350):
                part = piece[start : start + 350].strip()
                if not part:
                    continue
                values = columns(hdr, part) if hdr else {}
                kind = (
                    "结构"
                    if "peer" in values and "name" in values
                    else "地址规划"
                    if "addr" in values
                    else section(part)
                )
                if kind == "其他" and (not TECH.search(part) or len(part) < 5):
                    continue
                if len(part) < 5 and not IP.search(part) and not values:
                    continue
                if hdr and re.search("测试|预期|实际结果", "".join(hdr)):
                    cells = part.split("|")
                    observed = [
                        c
                        for h, c in zip(hdr, cells)
                        if re.search("实际|实测|测试结果", h)
                    ]
                    kind = (
                        "测试记录"
                        if any(
                            c.strip() not in ("", "-", "未测", "待测") for c in observed
                        )
                        else "验证计划"
                    )
                row = dict(location=loc, detail=part, category=kind, values=values)
                if hdr:
                    row["header"] = " | ".join(hdr)[:180]
                counts[kind] += 1
                items.append(row)
    review = audit(items, counts)
    issues = {loc for v in review["checks"] for loc in v["locations"]}
    groups = defaultdict(list)
    for r in items:
        t = r["detail"]
        score = (
            (12 if r["location"] in issues else 0)
            + (4 if r["values"] else 0)
            + (2 if 14 <= len(t) <= 165 else 0)
            + (2 if TECH.search(t) else 0)
            + (
                2
                if re.search(
                    "以便|用于|实现|部署|采用|需要|访问|负责|提供|上联|连接|分配|成功|返回|失败|—|→",
                    t,
                )
                else 0
            )
        )
        if re.match(r"^(?:图|表)\s*\d", t) or len(t) < 10:
            score -= 4
        groups[r["category"]].append((score, r))
    pool = []
    for group in groups.values():
        group.sort(key=lambda v: -v[0])
    for rank in range(10):
        for group in groups.values():
            if len(group) > rank:
                pool.append(group[rank][1])
    # Full local checks run before the bounded cloud context is built.
    selected = []
    size = 0
    for row in pool:
        rec = (
            f"【{row['location']}】"
            + (f"列名 {row['header']}　原行 " if row.get("header") else "")
            + row["detail"]
        )
        if size + len(rec) <= 9500:
            selected.append(rec)
            size += len(rec) + 1
    review["indexed"] = len(items)
    review["selected"] = len(selected)
    return items, review, "\n".join(selected)


def anchors(s, directions):
    """Directions are suggestions. Select one existing cell, never invent a quote."""
    kept = []
    facts = s.get("project", {}).get("facts", [])
    for d in directions:
        if not isinstance(d, dict):
            continue
        a = d.get("anchor")
        ref = d.get("ref")
        if isinstance(a, str) and ("|" in a or len(a) > 45):
            if not isinstance(ref, int) or not 1 <= ref <= len(facts):
                continue
            source = facts[ref - 1]["detail"]
            terms = [v.strip() for v in a.split("|")]
            label = next(
                (
                    v
                    for v in terms
                    if 1 < len(v) <= 45 and v in source and TECH.search(v)
                ),
                None,
            )
            if not label:
                label = next(
                    (
                        v
                        for v in terms
                        if 1 < len(v) <= 45
                        and v in source
                        and re.search(r"[一-龥a-zA-Z]", v)
                    ),
                    None,
                )
            if not label:
                continue
            d = d | {"anchor": label}
        kept.append(d)
    return kept[:4]


def prepare(s, payload):
    items, review, excerpts = index(s["text"])
    # Preserve short free-form submissions. Do not send the cover and the rest
    # of an uploaded report just because it happens to fit a model context.
    if items and ("【" in s["text"] or len(s["text"]) > 2000):
        payload["material"] = excerpts
    elif not items and "【" in s["text"]:
        payload["material"] = ""
    else:
        payload["material"] = s["text"][:9500]
    payload["report_review"] = review
    payload["figures"] = s.get("figure_locations", [])
    return payload


def attributed(s, project):
    """Re-anchor text even when pictures were submitted in the same practice."""
    items, review, _ = index(s["text"])
    s["report_review"] = review
    if (
        not items
        and not s.get("images")
        and "【" not in s["text"]
        and len(s["text"]) < 2000
    ):
        items = [
            dict(location=f"原文第 {j} 行", detail=line[:350], category="其他")
            for j, line in enumerate(s["text"].splitlines(), 1)
            if line.strip() and not questioning.BLOCKED.search(line)
        ][:16]
    attached = []
    chosen = []

    def add(item):
        if item and not any(
            item["detail"] == r["detail"] and item["location"] == r["location"]
            for r in chosen
        ):
            chosen.append(item)

    for f in project["facts"]:
        detail = f["detail"].strip()
        match = next(
            (
                r
                for r in items
                if detail in r["detail"]
                and f["location"].strip("【】") == r["location"]
            ),
            None,
        )
        if not match:
            match = next(
                (r for r in items if detail in r["detail"] and len(detail) >= 4), None
            )
        if match:
            add(match)
            continue
        if (
            f.get("kind") == "图示"
            and (n := re.fullmatch(r"图\s*([1-3])", f["location"]))
            and int(n[1]) <= len(s.get("images", []))
        ):
            if (
                not questioning.BLOCKED.search(detail)
                and not PRIVATE.search(detail)
                and not SECRET.search(detail)
            ):
                attached.append(f | dict(category="图示", location="图" + n[1]))
    # Include concrete source rows even if a model paraphrased them or missed a
    # discrepancy. Omit an unmatched quotation rather than transfer its claim.
    for check in review["checks"][:2]:
        for loc in check["locations"]:
            add(next((r for r in items if r["location"] == loc), None))
    for kind in (
        "需求",
        "结构",
        "地址规划",
        "服务",
        "可靠性与策略",
        "测试记录",
        "验证计划",
        "路由",
        "配置片段",
        "其他",
    ):
        if not any(r["category"] == kind for r in chosen):
            group = [r for r in items if r["category"] == kind]
            add(
                max(
                    group,
                    key=lambda r: (
                        bool(r.get("values")),
                        bool(
                            re.search(
                                "连接|—|→|上联|负责|用于|采用|提供|访问|成功",
                                r["detail"],
                            )
                        ),
                        min(120, len(r["detail"])),
                    ),
                    default=None,
                )
            )
    if not chosen:
        for r in items[:4]:
            add(r)

    def fact(row):
        f = {k: row[k] for k in ("location", "detail", "category")}
        if row.get("header"):
            f["header"] = row["header"]
        f["kind"] = {"需求": "意图", "验证计划": "意图", "测试记录": "测试"}.get(
            row["category"], "原文"
        )
        return f

    # Keep explicit endpoint evidence paired, never infer a cable from a cable
    # inventory, a list of locations or a route/hop list.
    exact = []
    for r in items:
        if r["category"] != "结构":
            continue
        if r.get("values", {}).get("peer"):
            v = r["values"]
            peer = re.sub(
                r"\s*(?:Gig(?:abitEthernet)?|Gi|Fa(?:stEthernet)?|Eth|Te|F|G)\s*\d+(?:/\d+)+\s*$",
                "",
                v["peer"],
                flags=re.I,
            ).strip()
            name = v.get("name", "")
            if (
                name
                and all(re.fullmatch(r"[\w\-]{2,22}", x) for x in (name, peer))
                and name != peer
            ):
                f = fact(r)

                def device(x):
                    return (
                        "交换机"
                        if re.fullmatch(r"(?:汇聚层?|接入层?|核心层?)\d+", x)
                        else topology.kind(x)
                    )

                if "其他" not in (device(name), device(peer)):
                    f["links"] = [
                        dict(a=name, kind_a=device(name), b=peer, kind_b=device(peer))
                    ]
                    f["peer_table"] = True
                    exact.append(f)
        elif re.search(
            "直接连接|直连|上联到|上联至|连接到|—|↔|-->|→", r["detail"]
        ) and list(topology.annotations(r)):
            exact.append(fact(r))
        if len(exact) >= 60:
            break
    grouped = []
    for f in exact:
        last = grouped[-1] if grouped else None
        if (
            last
            and f.get("peer_table")
            and last.get("peer_table")
            and f["location"].split("·")[0] == last["location"].split("·")[0]
            and len(last["links"]) < 6
            and len(last["detail"]) + len(f["detail"]) < 385
        ):
            last["links"].extend(f["links"])
            last["rows"].append(f["location"])
            last["detail"] += "；" + f["detail"]
            last["location"] = (
                last["rows"][0] + " 等 " + str(len(last["links"])) + " 行"
            )
        else:
            if f.get("peer_table"):
                f["rows"] = [f["location"]]
            grouped.append(f)
    review["declared_pairs"] = sum(len(f.get("links", [])) for f in grouped[:12])
    if len(grouped) > 12 or len(exact) == 60:
        project["unknown"].append("接口或链路记录较多，当前只纳入部分明示的连接。")

    dense = s.pop("_figure", None)
    figures = []
    if dense:
        figures = dense["facts"]
        s["layout"] = dense["layout"]
        review["figure"] = dense["index"] + 1
        project["unknown"] = project["unknown"][:5] + dense["unknown"][:3]
        project["brief"] = (
            project["brief"][:340]
            + " 图中 SW 加数字是临时代号，不与报告中的同名设备自动合并。"
        )
    elif attached:
        figures = attached[:12]
    # Use one graph authority at a time. Other diagrams are independently
    # citable in the text review, never joined by same-name labels.
    if figures and (dense or not review["declared_pairs"]):
        group = Counter()
        for f in figures:
            group[f["location"]] += len(list(topology.annotations(f)))
        primary = max(group, key=group.get)
        review["graph_source"] = primary if group[primary] else "报告明示的连接"
    else:
        primary = ""
        review["graph_source"] = "报告明示的连接"
    text_rows = [fact(row) for row in chosen[:16]]
    # Follow-up and quiz evidence should include an explicitly linked test
    # record when one was found in a later section.
    for item in review["coverage"]:
        if item["record"] and not any(
            v["location"] == item["record"] for v in text_rows
        ):
            observed = next(
                (
                    r
                    for r in items
                    if r["location"] == item["record"] and r["category"] == "测试记录"
                ),
                None,
            )
            if observed and len(text_rows) < 16:
                text_rows.append(fact(observed))
    if exact:
        locs = {f["location"] for f in exact}
        text_rows = [f for f in text_rows if f["location"] not in locs] + grouped[:12]
        if len(text_rows) + len(figures) > 32:
            keep = 32 - len(figures) - len(grouped[:12])
            text_rows = [f for f in text_rows if not f.get("peer_table")][
                :keep
            ] + grouped[:12]
    for f in figures:
        f["category"] = "图示"
        n = int(f["location"][1:]) - 1
        if n < len(s.get("figure_locations", [])):
            f["origin"] = s["figure_locations"][n]
    project["facts"] = (text_rows + figures)[:32]
    if not project["facts"]:
        project["brief"] = (
            "暂未获得可核对的技术材料，请粘贴一段设计说明或选择一张清晰的拓扑图。"
        )
    return project


def graph(s):
    src = s.get("report_review", {}).get("graph_source", "")

    def accepted(f):
        if f["location"].startswith("学生"):
            return f
        if src.startswith("图"):
            return f if f["location"] == src and f.get("kind") == "图示" else None
        if f.get("kind") == "图示" or f.get("category") != "结构":
            return None
        if f.get("peer_table") or re.search(
            "直连|直接连接|上联到|上联至|连接到|—|↔|-->|→", f["detail"]
        ):
            if not re.search(
                "路径|流量|测试|经过|经由|转发|示例|计划|建议|假设|数据包|可能|如果|tracert|ping",
                f["detail"],
                re.I,
            ):
                return f

    facts = s["project"]["facts"]
    result = topology.build(
        [accepted(f) or {"kind": "未知", "detail": ""} for f in facts]
    )
    # Names assigned by the report author are declarations. Only ask about
    # the choice of multiple uplinks, never ask students to repeat a label.
    if src == "报告明示的连接":
        upstream = defaultdict(dict)
        for edge in result["links"]:
            if not facts[edge["ref"] - 1].get("peer_table"):
                continue
            for x, y in ((edge["a"], edge["b"]), (edge["b"], edge["a"])):
                if re.fullmatch(r"汇聚层?\d+", x) and re.fullmatch(r"核心层?\d+", y):
                    upstream[x][y] = edge["ref"]
        for x, near in upstream.items():
            if len(near) < 2:
                continue
            pair = list(near)[:2]
            result["observations"].append(
                dict(
                    device=x,
                    neighbors=pair,
                    target="接入位置",
                    role="需核对",
                    aspect="双上联",
                    reason="报告列出了不同的上联对象，具备备用路径的可能，需验证切换条件。",
                    refs=list(dict.fromkeys([near[y] for y in pair])),
                    connections=[f"{x} — {y}" for y in pair],
                )
            )
            break
    return result


def interleave(s, structure, topics):
    """Prioritize an explainable branch, then different choices in the report."""
    facts = s["project"]["facts"]
    picks = []
    used = set()
    for row in topics:
        f = facts[row["ref"] - 1]
        if f.get("kind") == "图示" or f.get("peer_table"):
            continue
        group = f.get("category", "其他")
        if group == "其他" or group in used:
            continue
        if any(p["lesson"] == row["lesson"] for p in picks):
            continue
        used.add(group)
        picks.append(row)
    if s.get("report_review", {}).get("indexed", 0) <= 1 and not structure:
        return topics[:5]
    if not picks and not structure:
        return topics[:5]
    if not picks:
        return structure[:6]
    # An explicit customer need and a verification are more useful than a
    # string of configuration fragments. Keep the fifth question observable.
    verification = next(
        (
            p
            for p in picks
            if facts[p["ref"] - 1].get("category") in ("测试记录", "验证计划")
        ),
        None,
    )
    if verification is not None:
        picks.remove(verification)
        picks.insert(2, verification)
    plan = structure[:1] + picks[:2] + structure[1:2] + picks[2:] + structure[2:]
    for candidate in topics:
        if not any(p["ref"] == candidate["ref"] for p in plan):
            plan.append(candidate)
    return plan[:10]
