"""Topology evidence for both editions. No packet probes or simulator state."""

from collections import defaultdict, deque
from typing import Literal
import re
from pydantic import BaseModel, ConfigDict, Field
from .questioning import BLOCKED, QuestionError

STRUCTURE = ("2-3", "L5", "P3", "1-1", "D2")
DEVICE = Literal["终端", "交换机", "路由器", "服务器", "无线AP", "防火墙", "其他"]


class Link(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)
    a: str = Field(min_length=1, max_length=30)
    kind_a: DEVICE
    b: str = Field(min_length=1, max_length=30)
    kind_b: DEVICE


READ = """最多16条事实，同一区域的多条相邻关系分号隔开。请按连接关系重建设备图。每个可辨设备取唯一、短的称呼，同一设备在不同事实中保持一致。原名清楚可用原名，否则用业务名加设备类型，必要时用临时代号并在 unknown 注明。每条 fact.detail 要写清实际可见的两端，links 用 a、kind_a、b、kind_b 逐条列出这一条事实中直接相连的设备，a 和 b 必须逐字出现在本条原文。尽量先覆盖各区域的典型终端接入，再写交换机之间的上联、跨区骨干和服务器或出口接入。禁止将沿途经过的设备省略成直连。两条线交叉、设备靠得近、同名或仅有文字说明均不能证明直连。不确定的线不填，写入 unknown。不要靠坐标判定层级。"""
PRINCIPLE = "终端通常由接入层接入，汇聚层集中多台接入设备的流量，核心层负责区域间骨干转发。小型网络可以合并汇聚与核心，设备型号和摆放坐标不能证明职责。"
CHECK = "从一个终端沿连接逐跳核对实际下一台设备，比较各区域上联和业务路径。图上没画出的备用链路仍需确认。"
DESIGN = (
    "若有结构候选，按实际连接给出接入、汇聚、核心各自具体的候选设备例子。不同代号是不同设备。列出实际的相邻出口链，逐段核对，不能漏过防火墙、云或交换机。说明一处合理接法和一处需权衡的设备位置，结合业务说明影响。双上联是可能的备用路径，不等于已实现切换，不凭线条说一定有环路。"
    + "检查接入、区域汇集和骨干之间的连接。分开说明可见连接、可能的职责和需要核实的设计意图。优先评议终端直挂骨干、部门间多级串接、共用服务器接入范围或出口依赖等有依据的问题。不要求所有作品都做三层，不能凭图面位置推断层级或说设计错误。"
)
ASK = (
    "结构题用给出的设备编号，写成一句自然的口语，入门建议不超过36字。只问层级时 accept 只要求层级，不额外要求理由。"
    + "提问只用 structure 里列出的可见关系。问设备在这套拓扑中的层级、连接依据或接入位置是否合适，一次一个目标。只写名称不能作为判断层级的理由。学生可在题目下方查看相关连线。入门可指定一台具体设备问属于哪一层，或给出层级让学生找合适的设备。不要把推测的层级作为题干事实。基础应用只问判断理由或放置理由。提高题假设一条已知连接发生变化，只问一个直接影响。若目标是接入位置，必须点出实际的两个端点，讨论它的适用条件或风险，不说屏幕上、下、左、右。不要在问句或提示里透露本题候选答案。"
)
GRADE = (
    "只问层级且答对时必须给已说明。请在示范中就这台设备给一条具体连接理由，不能只重复层级，评语不能再称缺理由。注意方向，汇聚设备上联核心，核心连接不同汇聚分支，不把分支说成核心的上联。两端上下级不明就用相连。"
    + "structure 是从材料连接推断的候选职责，并非唯一正确分层。按当前问题的目标评阅。若只问层级，简答接入层、汇聚层、核心层可达标；若只问匹配的设备，可答匹配的代号。允许解释核心与汇聚合并、服务器独立分区等合理方案。涉及位置时从业务影响和接入选择点评，不以画面整齐为依据。证据不足允许学生指出缺失的连接。参考回答要用已给出的邻接关系说明理由。"
)
UNCERTAIN = re.compile(
    r"模糊|看不清|无法|不确定|不清晰|未知|可能|疑似|待确认|待核实|未连接|不连|没有连接|没有直连|没接|并未|交叉|假设|如果|拟接|计划"
)
CODE = re.compile(
    r"(?<![a-z0-9])(?:SW|S|PC|AP|R|FW|L2SW|L3SW|SERVER|SRV|DSW|ASW|CSW|A|D|C)[-_]?\d+\b",
    re.I | re.ASCII,
)
ROLE = re.compile(
    r"层级|哪.{0,2}层|什么层|接入层|汇聚层|核心层|分层|骨干|汇集|汇聚|层次|接入设备|接入角色|接入交换机"
)
POSITION = re.compile(
    "直连|直挂|放在|部署|直接|连到|相连|连接|连着|接着|接到|接入|接在|放置|位置|隐患|风险|上联|串接|挂在|挂到"
)
ENDS = re.compile(r"^[\w\u4e00-\u9fff .()（）/-]{1,30}$")


def kind(label):
    for k, p in (
        ("交换机", r"交换机|^(?:[LCDAS]?\d?SW|S|A|C|D|L[23]SW)[-_]?\d+$"),
        ("服务器", r"服务器|^(?:SERVER|SRV)[-_]?\d+$"),
        ("无线AP", r"无线接入点|^AP[-_]?\d*$"),
        ("路由器", r"路由器|^R[-_]?\d+$"),
        ("防火墙", r"防火墙|^FW[-_]?\d+$"),
        ("终端", r"电脑|终端|工作站|手机|打印机|摄像头|^PC[-_]?\d*$"),
    ):
        if re.search(p, label, re.I):
            return k
    return "其他"


def annotations(f):
    """Consume typed direct edges. For notes also understand explicit path notation."""
    text = f["detail"]
    parts = [
        part.strip()
        for part in re.split(r"[；;。\n]", text)
        if part and not UNCERTAIN.search(part)
    ]
    if f.get("kind") == "未知" or BLOCKED.search(text):
        return
    for link in f.get("links", []):
        a, b = link["a"], link["b"]
        if not all(
            ENDS.fullmatch(v) and not re.search("左上|右上|左下|右下|中间|上方|下方", v)
            for v in (a, b)
        ):
            continue

        # A path diagram gives adjacency, not a clique. A mere equipment inventory
        # or an explicitly uncertain connection cannot substantiate an edge.
        def supports(p):
            if any(CODE.fullmatch(v) and v not in CODE.findall(p) for v in (a, b)):
                return False
            if not (a in p and b in p):
                return False
            path = re.split(r"\s*(?:—+|→|↔|--+>?|->)\s*", p)
            if len(path) > 2:
                return any(
                    (a in x and b in y) or (b in x and a in y)
                    for x, y in zip(path, path[1:])
                )
            if re.search(r"通过|经由", p) and len(CODE.findall(p)) >= 3:
                return False
            return bool(
                re.search(
                    "接|连|相通|上联|下联|联到|链路|线缆|互联|汇入|—|→|↔|->|--", p
                )
            )

        # Only local parsing of an explicit peer-column row may assert this flag.
        table = f.get("peer_table") and any(a in p and b in p for p in parts)
        if not table and not any(supports(p) for p in parts):
            continue
        yield a, link["kind_a"], b, link["kind_b"]
    if f.get("links"):
        return
    for p in parts:
        # Only parse explicit chains; never infer an edge from a list of devices.
        names = [
            n.strip()
            for n in re.split(
                r"\s*(?:—+|→|↔|--+>?|->|直连|直接连接|上联至|连接到|上联到|接到|连到|连接|接入)\s*",
                p,
            )
        ]
        if (
            len(names) < 2
            or len(names) > 20
            or not all(ENDS.fullmatch(n) and kind(n) != "其他" for n in names)
        ):
            continue
        for a, b in zip(names, names[1:]):
            yield a, kind(a), b, kind(b)


def build(facts):
    """Direct adjacency and supporting evidence. Role heuristics are deliberately conservative."""
    kinds = defaultdict(set)
    edges = {}

    def node(label, k, ref):
        # Repeated generic labels must never bridge two separate observations.
        key = label.upper() if label.isascii() else label
        if key in (
            "交换机",
            "电脑",
            "终端",
            "服务器",
            "打印机",
            "三层交换机",
            "路由器",
            "防火墙",
            "PC",
            "AP",
            "SW",
            "其他",
        ):
            key += f"（依据{ref}）"
        kinds[key].add(k)
        return key

    for ref, f in enumerate(facts, 1):
        for a, ak, b, bk in annotations(f):
            if a.upper() == b.upper():
                continue
            a, b = node(a, ak, ref), node(b, bk, ref)
            edges.setdefault(tuple(sorted((a, b))), ref)
    invalid = {k for k, v in kinds.items() if len(v - {"其他"}) > 1}
    adj = defaultdict(dict)
    links = []
    for (a, b), ref in edges.items():
        if a in invalid or b in invalid:
            continue
        adj[a][b] = adj[b][a] = ref
        links.append(dict(a=a, b=b, ref=ref))
    devices = {k: next(iter(kinds[k] - {"其他"}), "其他") for k in adj}
    switches = [k for k in adj if devices[k] == "交换机"]
    endpoints = {k for k in adj if devices[k] in ("终端", "无线AP")}
    tasks = {}

    def evidence(hub, near, key, role, reason, parents=None):
        pairs = [(hub, n) for n in near[:3]]
        if parents:
            for n in near[:3]:
                pairs.extend(parents[n]["pairs"])
        tasks[hub] = dict(
            device=hub,
            neighbors=near[:3],
            target=key,
            role=role,
            reason=reason,
            pairs=pairs,
        )

    for sw in switches:
        near = [n for n in adj[sw] if n in endpoints]
        if near:
            evidence(sw, near, "接入判断", "接入层", "直接连接终端或无线接入点")
    access = tasks.copy()
    # Avoid using a branch's own upstream hub as evidence for that branch.
    # Multi-homed terminal-facing switches remain access candidates but cannot
    # prove the existence of an independent distribution branch by themselves.
    leaves = {v for v in access if sum(devices[n] == "交换机" for n in adj[v]) == 1}
    for sw in switches:
        near = [n for n in adj[sw] if n in leaves]
        if len(near) >= 2:
            evidence(
                sw, near, "汇聚判断", "汇聚层", "集中多台终端接入设备的上联", access
            )
    dist = {k: v for k, v in tasks.items() if v["target"] == "汇聚判断"}
    for sw in switches:
        near = [n for n in adj[sw] if n in dist]
        if len(near) >= 2 and sw not in dist:
            evidence(
                sw,
                near,
                "骨干判断",
                "核心层",
                "连通多个汇聚分支，可能承担区域间转发，也需核实是否为双上联接入设备"
                if sw in access
                else "连通多个汇聚分支，可能承担区域间转发",
                dist,
            )
    # Keep the placement check as a separate conditional judgment, not a fault.
    placements = []
    for sw, t in tasks.items():
        clients = [n for n in adj[sw] if devices[n] == "终端"]
        if clients and t["target"] != "接入判断":
            placements.append(
                dict(
                    device=sw,
                    neighbors=[clients[0]],
                    target="接入位置",
                    role="需核对",
                    reason="终端直接连到同时承担分支转发的设备。需核实用途、规模和接入隔离，不能直接判错。",
                    pairs=[(sw, clients[0]), *t["pairs"]],
                )
            )
    if not placements:
        for sw in switches:
            services = [n for n in adj[sw] if devices[n] == "服务器"]
            if services and sw in access:
                placements.append(
                    dict(
                        device=sw,
                        neighbors=[services[0]],
                        target="接入位置",
                        role="需核对",
                        reason="服务器与终端共用接入设备。先核实服务对象和可用性需求。",
                        pairs=[(sw, services[0]), *access[sw]["pairs"]],
                    )
                )
                break
    if not placements:
        for sw in access:
            upstream = [
                n
                for n in adj[sw]
                if devices[n] in ("交换机", "路由器", "防火墙") and n not in access
            ]
            if upstream:
                placements.append(
                    dict(
                        device=sw,
                        neighbors=upstream[:1],
                        target="接入位置",
                        role="需核对",
                        reason="从接入设备的上联选择和服务范围说明设计理由。",
                        pairs=[(sw, upstream[0]), *access[sw]["pairs"]],
                    )
                )
                break
    backbone = {k for k, v in tasks.items() if v["role"] == "核心层"}
    # Look for two observed alternatives or one visible shared dependency.
    for sw in dist:
        ups = [k for k in adj[sw] if k in backbone]
        if len(ups) >= 2:
            placements.append(
                dict(
                    device=sw,
                    neighbors=ups[:2],
                    target="接入位置",
                    role="需核对",
                    aspect="双上联",
                    reason="同一区域有两个不同的上联对象，可讨论备用路径。是否能自动切换要看配置与测试。",
                    pairs=[(sw, k) for k in ups[:2]],
                )
            )
            break
    for sw in switches:
        gates = [k for k in adj[sw] if devices[k] in ("路由器", "防火墙")]
        service = next(
            (
                (a, b)
                for a in adj[sw]
                if devices[a] == "交换机"
                for b in adj[a]
                if devices[b] == "服务器"
            ),
            None,
        )
        if gates and service:
            a, b = service
            placements.append(
                dict(
                    device=sw,
                    neighbors=[gates[0], a],
                    target="接入位置",
                    role="需核对",
                    aspect="出口位置",
                    reason=f"服务器接入设备 {a} 和{devices[gates[0]]} {gates[0]} 都连接 {sw}。如无其他可用路径，此处中断可能影响两类业务。应核对备用路径。",
                    pairs=[(sw, gates[0]), (sw, a), (a, b)],
                )
            )
            break
    # One sample shortest path in the drawing. This is not a packet trace.
    paths = []

    def trace(start):
        queue = deque([[start]])
        seen = {start}
        while queue:
            path = queue.popleft()
            u = path[-1]
            if (
                devices[u] in ("路由器", "防火墙", "服务器")
                or tasks.get(u, {}).get("target") == "骨干判断"
            ):
                return path
            for v in adj[u]:
                if v not in seen and (
                    v in switches or devices[v] in ("路由器", "防火墙", "服务器")
                ):
                    seen.add(v)
                    queue.append(path + [v])

    for start in sorted(endpoints):
        path = trace(start)
        if path and len(path) > 2:
            paths.append(path)
        if len(paths) == 4:
            break
    observations = []
    for t in list(tasks.values()) + placements:
        pairs = list(dict.fromkeys(t["pairs"]))
        refs = list(dict.fromkeys(adj[a][b] for a, b in pairs))
        observations.append(
            {k: v for k, v in t.items() if k != "pairs"}
            | dict(refs=refs, connections=[f"{a} — {b}" for a, b in pairs])
        )
    return dict(
        devices=devices,
        links=links,
        paths=paths,
        observations=observations,
        boundary_paths=boundary_paths(adj, devices),
        conflicts=sorted(invalid),
    )


def boundary_paths(adj, devices):
    """Enumerate short physical chains across a drawn firewall, never L3 reachability."""
    paths = []
    for gate in devices:
        if devices[gate] != "防火墙":
            continue
        inside = [n for n in adj[gate] if devices[n] == "交换机"]
        outside = [n for n in adj[gate] if devices[n] == "路由器"]
        for sw in inside[:2]:
            for r in outside[:2]:
                path = [sw, gate, r]
                while len(path) < 9:
                    peers = [n for n in adj[path[-1]] if n not in path]
                    if len(peers) != 1 or devices[path[-1]] not in ("路由器", "其他"):
                        break
                    path.append(peers[0])
                paths.append(path)
                if len(paths) >= 4:
                    return paths
    return paths


def impact(network):
    """Compare the drawing before/after removal. Do not assume any IP reachability."""
    devices = network.get("devices", {})
    edge = next(
        (t for t in network.get("observations", []) if t.get("aspect") == "出口位置"),
        None,
    )
    if not edge:
        return
    hub = edge["device"]
    gate, service = edge["neighbors"]
    path = next(
        (p for p in network.get("boundary_paths", []) if p[:2] == [hub, gate]), None
    )
    if not path:
        return
    adj = defaultdict(set)
    for row in network["links"]:
        a, b = row["a"], row["b"]
        adj[a].add(b)
        adj[b].add(a)
    servers = sorted(k for k in adj[service] if devices[k] == "服务器")
    if not servers:
        return
    srv = next((v for v in servers if "web" in v.lower()), servers[0])

    def reach(start, skip=None):
        visited = {start}
        q = deque([start])
        while q:
            u = q.popleft()
            for v in adj[u]:
                if v in visited or v == skip:
                    continue
                visited.add(v)
                if devices[v] in ("路由器", "交换机", "防火墙") or v in path[2:-1]:
                    q.append(v)
        return visited

    # Pick one observed, non-server branch sharing the drawn route to both targets.
    connected = reach(hub)
    start = next(
        (
            r["device"]
            for r in network["observations"]
            if r["role"] == "汇聚层"
            and r["device"] in connected
            and r["device"] not in (hub, service, gate)
        ),
        None,
    )
    if not start or hub in {service, gate}:
        return
    targets = [srv, path[2]]
    if not set(targets) <= reach(start):
        return
    rows = []
    for skip in (hub, gate, service):
        left = reach(start, skip)
        rows.append(
            dict(
                removed=skip,
                missing=[t for t in targets if t not in left],
                remaining=[t for t in targets if t in left],
            )
        )
    return dict(start=start, server=srv, external=path[2], cases=rows)


def apply_review(network, out):
    """Use the computed cut test for claims about this specific shared edge."""
    test = impact(network)
    if not test:
        return
    roles = [c["removed"] for c in test["cases"]]
    statements = []
    for case in test["cases"]:
        missing, remaining = case["missing"], case["remaining"]
        item = "移除 " + case["removed"] + " 后，"
        if missing:
            item += "到 " + " 和 ".join(missing) + " 的路径消失"
        if remaining:
            item += (
                ("，" if missing else "") + "到 " + " 和 ".join(remaining) + " 仍有路径"
            )
        statements.append(item + "。")
    note = (
        "仅按已识别连线，从 "
        + test["start"]
        + " 出发分别模拟。"
        + "".join(statements)
        + "真实影响还要看配置和备用路径。"
    )
    other = [
        v
        for v in out["risks"]
        if not (
            any(name.upper() in v.upper() for name in roles)
            and re.search("故障|中断|停机|失效|单点|影响|断开|不可用", v)
        )
    ]
    out["risks"] = [note, *other[:4]]


def learning_record(turns):
    """Do not award independent mastery to a correct answer after a hint or follow-up."""
    if not turns or not all(t.get("structure") and t.get("mastery") for t in turns):
        return ""
    groups = defaultdict(list)
    last = {}
    for t in turns:
        z = t["structure"]
        label = z["device"] + " 的" + z.get("aspect", z["target"])
        last[label] = t["mastery"]
    for name, value in last.items():
        groups[value if value in ("独立说明", "引导后说明") else "再练"].append(name)
    return "".join(
        prefix + "、".join(groups[k]) + "。"
        for k, prefix in [
            ("独立说明", "你独立完成了 "),
            ("引导后说明", "经提示或追问后，你说明了 "),
            ("再练", "建议再练习"),
        ]
        if groups[k]
    )[:420]


def summary(network):
    """Compact role evidence for the design review; not sent to a student as a key."""
    rows = network["observations"]
    return dict(
        roles={
            role: [r["device"] for r in rows if r["role"] == role]
            for role in ("接入层", "汇聚层", "核心层")
        },
        placement=[
            {k: r[k] for k in ("device", "neighbors", "connections", "reason")}
            for r in rows
            if r["target"] == "接入位置"
        ][:4],
        examples=network["paths"][:2],
        boundary_paths=network.get("boundary_paths", []),
        removal_test=impact(network),
        conflicts=network["conflicts"],
        boundary={
            k: kind
            for k, kind in network["devices"].items()
            if kind in ("路由器", "防火墙", "其他", "服务器")
        },
    )


def directions(network, allowed):
    key = next((k for k in STRUCTURE if k in allowed), None)
    if not key:
        return []
    pool = network.get("observations", [])
    chosen = []
    for target in ("接入判断", "汇聚判断", "骨干判断", "接入位置"):
        row = next((t for t in pool if t["target"] == target), None)
        if row:
            chosen.append(row)
    # For rich diagrams, follow a coherent branch from one host to its uplinks.
    if len(network.get("links", [])) >= 14:
        access = {t["device"]: t for t in pool if t["target"] == "接入判断"}
        paths = [
            (access[n], d, b)
            for b in pool
            if b["target"] == "骨干判断"
            for d in pool
            if d["target"] == "汇聚判断" and d["device"] in b["neighbors"]
            for n in d["neighbors"]
            if n in access
        ]
        if paths:

            def readable(path):
                hosts = path[0]["neighbors"]
                return (
                    any(re.search("工作站|电脑|计算机|打印机", n) for n in hosts),
                    sum(bool(re.search("[一-龥]{3}", n)) for n in hosts),
                )

            best = max(paths, key=readable)
            chosen = list(best) + [t for t in chosen if t["target"] == "接入位置"]
    chosen.extend(t for t in pool if t.get("aspect") and t not in chosen)
    chosen.extend(t for t in pool if t not in chosen)
    return [
        dict(
            lesson=key,
            ref=t["refs"][0],
            anchor=t["device"],
            focus=t["target"],
            structure=t,
        )
        for t in chosen[:6]
    ]


def guide(t, level, follow):
    if follow:
        return "沿用同一台设备的直接连接，只追问判断所缺的一点。"
    if level == 2:
        return "明确假设一条已列出的连接断开，只问对哪项接入或转发有影响。"
    if t.get("aspect") == "双上联":
        return "点出本设备和两个上联代号。只问这样连接有什么好处，不要要求配置或证明。"
    if t.get("aspect") == "出口位置":
        return "题干使用设备和第一位邻居的代号。只问把防火墙或路由器接在这个出口处的一个用途，不考协议。"
    if t["target"] == "接入位置":
        return "只给出本设备代号和第一位邻居名称，问这样接有什么好处或需要注意的一点。不要列举其余设备，不能预设放错位置。"
    if level == 1:
        return "根据直接相连的对象，只问判断设备层级的一个理由。"
    clue = {
        "接入判断": "给出一个可读的终端名称。",
        "汇聚判断": "说明它把若干接入交换机连在一起，别只罗列编号。",
        "骨干判断": "说明它连接了多个区域的汇聚交换机，别只罗列编号。",
    }
    return (
        clue.get(t["target"], "")
        + "点出本设备代号，问它更像哪一层，只需要说出一个层级。不追问理由，别要求读标签。"
    )


def example(t, question=""):
    a, b = t["device"], t["neighbors"][0]
    if re.search("如果|若|假设", question) and re.search(
        "断开|暂停转发|链路恢复", question
    ):
        if "链路恢复" in question:
            return f"用原业务做一次通信测试，同时对照 {b} 和 {a} 相邻端口的转发记录，核实流量是否经过这条链路。"
        if "暂停转发" in question:
            return f"原本经 {a} 转发的通信会受到影响。若有备用路径，还需确认业务能否切换过去。"
        return f"{b} 与 {a} 不能再沿这条直连链路传递数据。业务会不会中断，还取决于是否有可用的备用路径。"
    near = "、".join(t["neighbors"])
    if t.get("aspect"):
        return t["reason"]
    if t["target"] == "接入位置":
        advice = (
            "普通终端直接接入会让终端管理和骨干转发集中在一台设备上。可以考虑改接接入交换机，便于分区管理。小型网络需结合用途判断。"
            if "终端直接" in t["reason"]
            else "核对这段连接中断时的影响范围，再决定是否调整接入方式。"
        )
        return f"{near} 和 {t['device']} 相连。" + t["reason"] + advice
    return f"{t['device']} 连接 {near}，{t['reason']}，可按{t['role']}理解。实际职责还要结合设计意图。"


def topic_card(base):
    return dict(
        id=base["id"],
        name="网络分层与设备接入",
        source="项目拓扑分析 · " + base["name"],
        tags=["接入层", "汇聚层", "核心层", "设备接入"],
        principle=PRINCIPLE,
        verify=CHECK,
        pitfall="图上位置、线条交叉、设备型号或连接数量都不足以单独判定层级。",
    )


def validate(t, q, meta):
    labels = [t["device"], *t["neighbors"]]
    normalized = re.sub(r"\s+", "", q.upper())

    def mentioned_in_question(name):
        label = re.sub(r"（依据\d+）", "", name).replace(" ", "").upper()
        if CODE.fullmatch(label):
            return label in [code.upper() for code in CODE.findall(q)]
        return label in normalized

    mentioned = [mentioned_in_question(name) for name in labels]
    asking_device = (
        t["target"] != "接入位置"
        and t["role"] in q
        and re.search("哪(?:些|一?台|一?个)", q)
        and re.search("连接|相连|邻居|支路|分支|上联|结构|接线", q)
    )
    if not any(mentioned) and not asking_device:
        raise QuestionError("用选中设备的可见称呼或邻居提问，不能只背拓扑概念")
    names = {v.upper() for pair in t["connections"] for v in pair.split(" — ")}
    codes = {c.upper() for v in names for c in CODE.findall(v)}
    if any(n.upper() not in codes for n in CODE.findall(q)):
        raise QuestionError("设备代号不在本次选定的连接中")
    if re.search(
        r"肯定|一定是|必须是|就是核心|位置错误|放错|不合理的|接错了|绝对|必然", q
    ):
        raise QuestionError("仅凭示意图不能断言放置错误或强制分成三层")
    if re.search(r"直连|直接连|直接接|直接相连", q):
        codes = list(dict.fromkeys(k.upper() for k in CODE.findall(q)))
        if len(codes) >= 2 and not any(
            all(
                any(
                    {hub, peer} <= set(CODE.findall(line.upper()))
                    for line in t["connections"]
                )
                for peer in codes
                if peer != hub
            )
            for hub in codes
        ):
            raise QuestionError("只有相邻设备才能说是直连")
    if t["target"] == "接入位置":
        if (
            t.get("aspect") == "双上联"
            and not meta["follow"]
            and meta["tier"] < 2
            and not all(mentioned)
        ):
            raise QuestionError("请给出两台上联设备的代号，让学生判断双上联的用途")
        if not all(mentioned[:2]) or not POSITION.search(q):
            raise QuestionError("请点出这两个相邻设备，围绕接入位置或上联选择提问")
    elif not meta["follow"] and meta["tier"] < 2 and not ROLE.search(q):
        raise QuestionError("当前应根据设备之间的连接判断分层职责")
    if (
        meta["tier"] == 0
        and not meta["follow"]
        and t["target"] != "接入位置"
        and t["role"] in q
        and mentioned[0]
        and not re.search(r"还是|或是", q)
    ):
        raise QuestionError("本题只给出层级或设备之一，不能在问题中同时透露两者")
    return True


def worksheet(meta, used):
    t = meta["structure"]
    a = t["device"]
    b = t["neighbors"][0]
    if meta["follow"] and t["target"] == "接入位置":
        prompts = [
            f"{a} 与 {b} 之间的连接有什么用途",
            f"如果 {b} 与 {a} 的连接断开，会影响谁",
        ]
    elif meta["follow"]:
        prompts = [
            f"{a} 直接服务的对象对判断分层有什么帮助",
            f"{a} 在这段连接中起什么作用",
        ]
    elif meta["tier"] == 2:
        prompts = [
            f"如果 {b} 与 {a} 的连接断开，会影响哪段通信",
            f"假设 {a} 暂停转发，哪段连接会受影响",
            f"若 {b} 到 {a} 的链路恢复，怎样验证通信",
        ]
    elif t.get("aspect") == "双上联":
        c = t["neighbors"][1]
        prompts = [
            f"{a} 同时连接 {b} 和 {c} 有什么好处",
            f"为什么让 {a} 同时上联 {b} 和 {c}",
            f"{a} 接到 {b} 和 {c} 能解决什么问题",
        ]
    elif t.get("aspect") == "出口位置":
        prompts = [
            f"{a} 和 {b} 之间的出口连接有什么用途",
            f"把 {b} 接到 {a} 的出口有什么作用",
        ]
    elif t["target"] == "接入位置":
        prompts = [
            (
                f"{b} 直接接在 {a} 上，可能有什么管理风险"
                if meta["tier"] == 0 and "终端直接" in t["reason"]
                else f"把 {b} 接到 {a} 上需要考虑什么"
            ),
            f"为什么选择把 {b} 接在 {a} 上",
            f"怎样验证 {b} 接到 {a} 后符合需求",
        ]
    elif meta["tier"] == 1:
        prompts = [
            f"根据这些连接，判断 {a} 层级的理由是什么",
            f"判断 {a} 的分层职责时要考虑什么",
            f"怎样验证 {a} 的分层职责",
        ]
    else:
        prompts = [
            f"根据这些连接，{a} 更像哪一层的设备",
            f"从连接对象看，{a} 属于哪一层",
            f"这里的{t['role']}职责可以由哪台设备承担",
        ]
    if not meta["tier"] and not meta["follow"] and not meta.get("support"):
        target = t["target"]
        if target == "接入判断":
            prompts.insert(0, f"{b} 直接接在 {a} 上，{a} 更像哪一层的设备")
        elif target == "汇聚判断":
            prompts.insert(
                0, f"{a} 集中连接 {b} 和 {t['neighbors'][1]}，更像哪一层的设备"
            )
        elif target == "骨干判断":
            if meta.get("engineering"):
                prompts.insert(
                    0, f"{a} 连接 {b} 和 {t['neighbors'][1]} 两个汇聚分支，更像哪一层"
                )
            else:
                prompts.insert(0, "根据这些连接，哪台交换机可能承担核心层的转发")
    hint = "看它直接连的是终端，还是负责转发的其他设备。"
    if meta["tier"] == 2:
        hint = "先沿这一段连线走一遍，再想想有没有别的路。"
    elif t.get("aspect") == "双上联" and not meta["follow"]:
        hint = "想想其中一条上联暂时不能用时，还有什么选择。"
    elif t["target"] == "接入位置":
        hint = "想想谁在使用它，这样接是否方便管理。"
    for stem in prompts:
        stem = re.sub(r"(?<=[\u4e00-\u9fff]) +(?=[\u4e00-\u9fff])", "", stem)
        if stem + "？" not in used and len(stem) < meta["max_chars"]:
            return dict(
                question=stem + "？",
                hint=hint,
                ref=meta["ref"],
                change="",
            )
    return None


def inventory_only(facts):
    return not any(
        f.get("kind") != "未知"
        and any(
            re.search(
                r"相连|上联|下联|连通|连接|直连|接入|连到|接在|互联|汇入|网关|访问|共用|共享|通过|需要|使用|提供|规划|划分|自动|分配|地址池|租约|域名|检索|—|→",
                p,
            )
            and not UNCERTAIN.search(p)
            for p in re.split("[。；，,;\\n]", f["detail"])
        )
        for f in facts
    )
