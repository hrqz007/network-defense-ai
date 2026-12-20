"""Match a reported design obligation to the same kind of failure and service.

An independent simulation can reveal loss, not prove a switchover deadline.
Graph reachability counts attachment points. Probes count a different population.
"""

from __future__ import annotations

import re
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .packet import Id

# No student text, file names or arbitrary diagram labels in model context.
Reference = Annotated[
    str,
    Field(
        max_length=36,
        pattern=(
            r"^(?:[1-9]\d{0,2}(?:\.[0-9]{1,3}){0,2}|(?:段落|第)\s*[0-9]{1,6}\s*[段页行节]?|"
            r"(?:图|表)\s*[0-9]{1,3}(?:\s*[-－.．–—]\s*[0-9]{1,3}){0,2})$"
        ),
    ),
]
Interface = Annotated[
    str,
    Field(
        max_length=42,
        pattern=r"(?i)^(?:(?:Fa(?:stEthernet)?|Gi(?:gabitEthernet)?|Te(?:nGigabitEthernet)?|Eth(?:ernet)?|Se(?:rial)?|Port|Switch|Fiber) ?\d{1,4}(?:/\d{1,4}){0,3})?$",
    ),
]


class Evidence(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Goal(Evidence):
    ref: Reference
    scope: Literal["core", "link", "aggregation", "access", "service", "layering"]
    timing: Literal["ms", "seconds", "unspecified"] = "unspecified"
    service: Literal["all", "external", "internal"] = "all"
    limitMs: float | None = Field(
        default=None, gt=0, le=86_400_000, allow_inf_nan=False
    )


class Figure(Evidence):
    ref: Reference
    kind: Literal["direct", "core", "layout"]
    devices: list[Id] = Field(default_factory=list, max_length=64)
    edges: list[tuple[Id, Id]] = Field(default_factory=list, max_length=128)


class Metric(Evidence):
    kind: Literal["gateway", "internal", "external", "http", "pat"]
    target: Id | Literal[""] | None = None
    total: int = Field(ge=0, le=4096, strict=True)
    down: int = Field(ge=0, le=4096, strict=True)
    restored: int = Field(ge=0, le=4096, strict=True)
    excluded: int = Field(default=0, ge=0, le=4096, strict=True)
    lost: list[Id] = Field(default_factory=list, max_length=50)
    path: list[Id] = Field(default_factory=list, max_length=20)
    extra: list[Id] = Field(default_factory=list, max_length=50)


class Trial(Evidence):
    device: Id
    peer: Id | Literal[""] | None = None
    port: Interface | None = None
    state: Literal["tested", "partial", "unsupported"]
    reason: str = Field(default="", max_length=200)
    removed: int = Field(ge=0, le=512, strict=True)
    wait: float = Field(ge=0, le=86400, allow_inf_nan=False)
    metrics: list[Metric] = Field(default_factory=list, max_length=12)

    @field_validator("reason")
    @classmethod
    def reason_code(cls, value, info):
        # Browser error strings can contain raw file paths or project labels.
        for prefix, summary in (
            ("未观测到基线", "未观察到基线报文使用该路径，无法判定备用路径接管。"),
            ("部分基线业务", "复接后部分业务仍未恢复，需重测。"),
            ("试验超出", "超出试验预算，未取得完整对照。"),
            ("未能唯一", "未能确认断开的具体链路。"),
            ("未取得稳定", "未取得稳定基线。"),
        ):
            if value.startswith(prefix) or value == summary:
                return summary
        return {"tested": "已仿真", "partial": "覆盖有限"}.get(
            info.data.get("state"), "未支持"
        )


class Design(Evidence):
    goals: list[Goal] = Field(default_factory=list, max_length=16)
    figures: list[Figure] = Field(default_factory=list, max_length=12)
    trials: list[Trial] = Field(default_factory=list, max_length=12)


ROLE_SCOPE = {"核心层": "core", "汇聚层": "aggregation", "接入层": "access"}
SCENARIO = {
    "core": "单核心停机",
    "link": "单链路中断",
    "aggregation": "汇聚设备停机",
    "access": "接入设备停机",
    "service": "业务连续性",
    "layering": "网络分层",
}
METRIC = {
    "gateway": "网关",
    "internal": "内网",
    "external": "外网",
    "http": "HTTP",
    "pat": "PAT",
}


def port(name):
    return re.sub(
        r"(?i)^(FastEthernet|GigabitEthernet|TenGigabitEthernet|Ethernet|Serial) ?",
        lambda m: m[1][:2],
        name or "",
    )


def goal_text(goals):
    parts = []
    for g in goals:
        service = {"all": "", "internal": "内网", "external": "外网"}[g.service]
        timing = (
            f"限时 {g.limitMs:g} 毫秒"
            if g.limitMs
            else {"ms": "毫秒级", "seconds": "秒级", "unspecified": ""}[g.timing]
        )
        parts.append(
            service + SCENARIO[g.scope] + ("（" + timing + "）" if timing else "")
        )
    refs = "、".join(dict.fromkeys(g.ref for g in goals))
    return (
        f"报告 {refs} 涉及" + "、".join(dict.fromkeys(parts)) + "。"
        if parts
        else "报告未提取到对应容错要求。"
    )


def _wires(net, device):
    # Always from the named device towards the peer. Keep parallel wires separate.
    for c in net.cables:
        if c.a == device:
            yield c.b, port(c.pa), port(c.pb), c.ma
        elif c.b == device:
            yield c.a, port(c.pb), port(c.pa), c.mb


def _matched(t, wires):
    if t.peer:
        candidates = [
            w for w in wires if w[0] == t.peer and (not t.port or w[1] == port(t.port))
        ]
        return t.removed == 1 and len(candidates) == 1
    return not t.port and t.removed == len(wires) > 0


def _valid_metric(m):
    return (
        m.down <= m.total
        and m.restored <= m.total
        and len(set(m.lost)) == len(m.lost) <= m.total - m.down
        and len(set(m.extra)) == len(m.extra) <= m.total - m.down
        and (len(m.lost) == 50 or not (set(m.extra) - set(m.lost)))
    )


def _validate(design, net):
    ids = {d.id for d in net.devices} if net else set()
    connections = {c.pair for c in net.cables} if net else set()
    for fig in design.figures:
        if not set(fig.devices) <= ids or any(
            a == b
            or {a, b} - set(fig.devices)
            or tuple(sorted((a, b))) not in connections
            for a, b in fig.edges
        ):
            return False
    keys = set()
    for t in design.trials:
        key = t.device, t.peer or "", port(t.port)
        if t.device not in ids or key in keys or (t.peer and t.peer not in ids):
            return False
        keys.add(key)
        if len({m.kind for m in t.metrics}) != len(t.metrics):
            return False
        for m in t.metrics:
            if (
                (m.target and m.target not in ids)
                or {*m.path, *m.lost, *m.extra} - ids
                or not _valid_metric(m)
            ):
                return False
        if t.state != "unsupported" and not _matched(t, list(_wires(net, t.device))):
            return False
    return True


def _evidence(t, m):
    sample = METRIC[m.kind] + (" " + m.target if m.target else "")
    label = (
        f"断开 {t.device} {port(t.port)} 至 {t.peer}"
        if t.peer
        else f"隔离 {t.device} 整机"
    )
    text = f"仿真{label}，{sample} 基线 {m.total}，故障后 {t.wait:g} 秒通过 {m.down}/{m.total}，复接后 {m.restored}/{m.total}。"
    if m.extra:
        text += f"其中{'至少' if len(m.extra) == 50 else ''}{len(m.extra)} 台仍有图上路径却未通过。"
    if m.excluded:
        text += f"另有 {m.excluded} 项未通过基线，未计入。"
    if t.state == "partial":
        text += t.reason if t.reason.endswith("。") else "覆盖有限。"
    return text


def _applies(g, t, m, role):
    # A link to a core may fail even when neither switch is powered off.
    scope = "link" if t.peer else ROLE_SCOPE.get(role)
    if g.scope != scope:
        return False
    # HTTP can mix internal and external servers. PAT is an independent
    # translation observation, not proof that a service was unavailable.
    if m.kind == "pat":
        return False
    return g.service == "all" or g.service == m.kind


def _sample(t, m, goals, role):
    matching = [g for g in goals if _applies(g, t, m, role)]
    repeatable = t.state == "tested" and t.wait > 0 and m.total == m.restored
    failed = m.down < m.total
    overdue = any(
        t.wait * 1000 >= g.limitMs
        if g.limitMs
        else (
            t.wait >= 1
            if g.timing == "ms"
            else t.wait >= 60
            if g.timing == "seconds"
            else True
        )
        for g in matching
    )
    conflict = repeatable and failed and overdue
    good = bool(matching and repeatable and not failed)
    return conflict, good


def _prefix(d, role):
    return d + (" 按接线推测为" + role if role in ROLE_SCOPE else " 的层级待核对")


def _placement(f, design, role, net, findings):
    device = f["devices"][0]
    peers = [
        w
        for w in _wires(net, device)
        if w[0] in f["devices"] and w[0].startswith(("PC", "AP"))
    ]
    if not peers:
        return None

    def figures(host):
        return [
            g.ref
            for g in design.figures
            if g.kind in ("direct", "layout")
            and (
                any({a, b} == {device, host} for a, b in g.edges)
                or (
                    g.kind == "direct"
                    and not g.edges
                    and set(g.devices) == {device, host}
                )
            )
        ]

    host, a, _, vlan = next((w for w in peers if figures(w[0])), peers[0])
    refs = figures(host)
    kind = next(d.kind for d in net.devices if d.id == host)
    goals = [g for g in design.goals if g.scope == "layering"]
    bad = any(
        r["rule"] in ("IP-03", "IP-02") and host in r["devices"] for r in findings
    )
    base = f"{device} {a} 直连{kind} {host}" + ("，接入 " + vlan if vlan else "") + "。"
    if refs:
        base += "、".join(refs) + " 自动识别的接线与工程相符，仍需对照原图。"
    else:
        base += "未匹配到能确认这条接线的图纸。"
    if goals:
        base += goal_text(goals)
    risk = "分层不要求每台终端都另接一台交换机。"
    if bad:
        risk += f"{host} 另有地址或网关异常，跨网段访问可能失败。"
    steps = [
        (
            f"可保留 {device} {a} 的接线，按实际端口核对图表和访问权限。"
            if refs
            else f"先核对 {host} 的用途和 {device} {a} 所属 VLAN，确认是否要求单独接入。"
        ),
        (
            f"按所属 VLAN 同时核对 {host} 的静态地址、掩码和网关，确认地址未占用。"
            if bad
            else "按使用者范围核对接入 VLAN、网关和隔离策略。"
        ),
    ]
    acceptance = f"分别从同 VLAN 和获准跨网段的终端访问 {host}，再验证未授权访问受限。"
    if kind == "打印机":
        acceptance += "最后实际打印一页，网络可达不能替代打印测试。"
    verdict = "设计取舍" if refs else "需要核实"
    f["level"] = "优化" if refs else "待验证"
    return {
        "device": device,
        "role": role,
        "verdict": verdict,
        "basis": base,
        "impact": risk,
        "steps": steps,
        "acceptance": acceptance,
        "goalRefs": [g.ref for g in goals],
        "figureRefs": refs,
        "trialIndexes": [],
        "headline": f"{device} 接入{kind} {host} "
        + ("有图纸线索，可保留接线。" if refs else "需按用途判断，不能仅凭层级判错。"),
        "question": (
            f"想知道 {host} 能不能打印，最直接的办法是什么？"
            if kind == "打印机"
            else f"怎样试一下 {host} 能不能完成它的工作？"
        ),
    }


def _actions(device, role, wires, roles, net, findings, trial, metric):
    selected = next(
        (
            w
            for w in wires
            if trial
            and trial.peer
            and w[0] == trial.peer
            and (not trial.port or w[1] == port(trial.port))
        ),
        None,
    )
    border = next((w for w in wires if w[0].startswith(("R", "FW"))), None)
    switches = [w for w in wires if roles.get(w[0]) == "核心层"]
    steps = []
    if (
        role == "核心层"
        and border
        and (not metric or metric.kind in ("external", "pat") or selected == border)
    ):
        peer, a, b, _ = border
        others = [w[0] for w in switches if w[0] != peer]
        alternative = next(
            (
                d
                for d in dict.fromkeys(others)
                if not any(w[0] == peer for w in _wires(net, d))
            ),
            None,
        )
        candidate = f"另一核心（如 {alternative}）" if alternative else "另一核心"
        steps = [
            f"核对 {device} {a} 至 {peer} {b}，评估由{candidate}绕过 {device} 独立接入 {peer}。",
            "若缺少独立路径，先确认两端空闲接口，再规划第二条内侧链路与双向路由。",
            f"若由 {peer} 做 NAT，核对新内侧接口、转换范围和回程。",
        ]
        accept = f"在副本中先只断 {device}—{peer}，恢复后再单独隔离 {device}。持续访问外网，核对回包、所需转换及最长中断时间。"
        return steps, accept
    # Trace the observed server-side branch before citing any adjacent
    # addressing warning. A core may have many unrelated routed links.
    if (
        role == "核心层"
        and metric
        and metric.kind == "internal"
        and metric.target
        and len(metric.path) >= 3
        and metric.path[-1] == metric.target
        and metric.path[-3] == device
    ):
        branch = metric.path[-2]
        branch_links = list(_wires(net, branch))
        target = next((w for w in branch_links if w[0] == metric.target), None)
        backup = next(
            (w for w in branch_links if w[0] != device and roles.get(w[0]) == "核心层"),
            None,
        )
        if target and backup and any(w[0] == branch for w in wires):
            alt, a, b, _ = backup
            vlan = target[3] if re.fullmatch(r"VLAN \d+", target[3]) else "服务器 VLAN"
            steps = [
                f"先查 {branch} {a} 至 {alt} {b} 能否绕过 {device}，把 {metric.target} 的 {vlan} 接到可用网关。",
                "若这条线拟作备用，核对两端 VLAN 放行、生成树转发、网关接替和双向路由。",
            ]
            source = metric.path[0]
            return (
                steps,
                f"在副本中隔离 {device}，从 {source} 持续访问 {metric.target}，记录最长中断并确认经 {alt} 往返。复接后重测。",
            )
    mismatch = [
        w
        for w in wires
        if (role != "核心层" or w == selected)
        and any(
            f["rule"] == "RT-09" and {device, w[0]} <= set(f["devices"])
            for f in findings
        )
    ]
    if mismatch:
        pairs = "、".join(f"{a} 至 {peer} {b}" for peer, a, b, _ in mismatch[:2])
        steps.append(f"先核对 {device} {pairs} 的接线，确认后分别校正两端直连网段。")
    elif selected:
        peer, a, b, setting = selected
        unseen = not any(
            x.device == device and port(x.port) == a and x.address
            for x in net.signals.ports
        )
        if setting == "Trunk" or setting.startswith("VLAN"):
            steps.append(
                f"先查 {device} {a} 至 {peer} {b} 的备用路径，逐段核对业务 VLAN 到网关的转发。"
            )
        elif unseen:
            steps.append(
                f"{device} {a} 至 {peer} {b} 未见本端三层地址，先确认规划用途，若为路由口再查地址和路由发布。"
            )
        else:
            steps.append(
                f"先查 {device} {a} 至 {peer} {b} 断开后，其余上联的去程和回程。"
            )
    if not steps:
        steps.append(
            f"按业务逐跳核对经 {device} 的网关与回程，区分单线中断和整机停机。"
        )
    if metric and metric.extra and not mismatch:
        other = next((w for w in switches if w != selected), None)
        via = (
            f"能否经 {device} {other[1]} 至 {other[0]} {other[2]} 绕行"
            if other and selected
            else "是否绕行"
        )
        steps.append(f"跟踪 {metric.extra[0]} 的去程和回程，核对{via}。")
    access = next((w[0] for w in wires if roles.get(w[0]) == "接入层"), "关键接入分支")
    if role in ("汇聚层", "接入层"):
        steps.append(
            f"若要求整机容错，给 {access} 规划绕过 {device} 的上联和能接替的网关。"
        )
    else:
        steps.append(
            f"确认故障后还有绕开 {device} 的双向路径，不能只在原设备上加并行线。"
        )
    source = (metric.lost or metric.path or ["同一终端"])[0] if metric else "同一终端"
    target = (metric.target or METRIC[metric.kind]) if metric else "目标服务"
    accept = f"先逐条断开并恢复上联，再单独隔离 {device}。让 {source} 持续访问 {target}，分开记录故障前、故障时、恢复后的结果和最长中断。"
    return steps, accept


def _student_observation(t, m):
    """Explain the observed loss. Never interchange an endpoint and a web path."""
    event = f"{t.device}—{t.peer} 单线断开" if t.peer else f"{t.device} 整台停止转发"
    if t.state == "partial" and t.reason.startswith("未观察到基线"):
        return f"试验前没有看到数据经过这里，暂时看不出{event}会怎样。"
    target = f" {m.target}" if m.target else ""
    effect = {
        "internal": f"收不到内网服务器{target}的回复",
        "external": f"收不到模拟外网服务器{target}的回复",
        "gateway": "收不到网关的回复",
        "http": "网页访问没通过",
        "pat": "没有看到预期的地址转换结果",
    }[m.kind]
    unit = "条" if m.kind == "http" else "台"
    gap = m.total - m.down
    if gap:
        return (
            f"仿真中，{event}后，原先通过的 {m.total} {unit}里有 {gap} {unit}{effect}。"
        )
    return f"仿真中，{event}后，这次测的 {m.total} {unit}仍然通过。"


def _student_prompt(device, line, picked):
    if line:
        return f"如果 {device} 到 {line.peer} 的线断了，多一条备用线有什么好处？"
    if picked and picked[1].target:
        return f"如果 {device} 停机，你会怎样试试还能不能访问 {picked[1].target}？"
    return f"如果 {device} 停机，你觉得哪台电脑会受影响？"


def _cut(f, design, roles, net, findings):
    device = f["devices"][0]
    role = roles.get(device, "待核实")
    wires = list(_wires(net, device))
    rows = [(i, t) for i, t in enumerate(design.trials) if t.device == device]
    # Evaluate one metric at a time. A failed PAT reading is not a failed
    # application. A gateway reply cannot stand in for a named destination.
    samples = []
    for i, t in rows:
        if t.state == "unsupported":
            continue
        for m in t.metrics:
            if not m.total:
                continue
            conflict, good = _sample(t, m, design.goals, role)
            primary = m.kind == (
                "external" if "路由器或防火墙" in f["title"] else "internal"
            )
            importance = (
                conflict,
                m.down < m.total,
                good,
                m.kind in ("internal", "external"),
                primary,
                m.total - m.down,
            )
            samples.append((importance, i, t, m))
    samples.sort(key=lambda row: row[0], reverse=True)
    conflict = bool(samples and samples[0][0][0])
    failed = any(m.down < m.total for _, _, _, m in samples)
    match = any(priority[2] for priority, _, _, _ in samples)
    headline = _prefix(device, role)
    goals = [
        g
        for g in design.goals
        if g.scope in {ROLE_SCOPE.get(role), "core", "link", "service"}
    ]
    refs = [
        g.ref
        for g in design.figures
        if g.kind == "core" and device in g.devices and role == "核心层"
    ]
    detail = goal_text(goals)
    if refs:
        detail += "、".join(refs) + " 自动匹配为核心候选，需对照原图。"
    if role in ("汇聚层", "接入层") and any(g.scope == "core" for g in goals):
        detail += f"{device} 是{role}候选，整机停机不属于单核心故障。"
    if not any(g.scope == ROLE_SCOPE.get(role) for g in goals):
        detail += f"未提取到针对 {device} 整机的明确容错承诺。"
    trial_text = []
    observations = []
    picked = None
    selected_types = set()
    for _, _, t, m in samples:
        if bool(t.peer) in selected_types:
            continue
        selected_types.add(bool(t.peer))
        trial_text.append(_evidence(t, m))
        event = f"{t.device}—{t.peer} 单线断开" if t.peer else "整机隔离"
        if t.state == "partial" and t.reason.startswith("未观察到基线"):
            observations.append(f"{event}未见基线流量，无法判断接管。")
        else:
            target = f" {m.target}" if m.target else ""
            caveat = "（覆盖有限）" if t.state == "partial" else ""
            observations.append(
                f"{event}后 {t.wait:g} 秒，{METRIC[m.kind]}{target} 通过 {m.down}/{m.total}，复接 {m.restored}/{m.total}{caveat}。"
            )
        if not picked:
            picked = (t, m)
    if picked:
        t, m = picked
        label = f"{device}—{t.peer} 单线" if t.peer else f"{device}（{role}候选）整机"
        verdict = (
            "目标冲突"
            if conflict
            else "样本符合"
            if match and not failed
            else "需要核实"
        )
        if conflict:
            headline = _student_observation(t, m) + "这与报告的要求不符。"
        elif (
            failed
            and not t.peer
            and any(group[2] and sample.peer for group, _, sample, _ in samples)
            and not any(
                sample.peer and row.down < row.total for _, _, sample, row in samples
            )
        ):
            headline = (
                f"仿真中，断开一条线还能用。{device} 整台停机后，部分测试没通过。"
            )
        elif failed:
            headline = _student_observation(t, m) + "还要对照报告判断。"
        elif not match:
            headline = f"{label}仿真有回复，缺少可与目标直接对照的样本。"
        else:
            headline = f"{label}仿真样本可达，不能据此认定所有故障都能切换。"
    else:
        verdict = "需要核实"
        headline += "。图上看有些设备都要经过它，停机后能否继续使用还得试。"
    if rows and not trial_text:
        detail += "未获得可比的仿真样本。"
    if any(g.timing != "unspecified" or g.limitMs for g in goals):
        detail += "故障后取样不能测出准确切换时延。"
    if any(
        t.state != "unsupported" and m.total != m.restored
        for _, t in rows
        for m in t.metrics
    ):
        detail += "部分样本复接后未恢复，须重新对照。"
    line = next((t for _, _, t, _ in samples if t.peer), None)
    steps, accept = _actions(
        device, role, wires, roles, net, findings, line, picked[1] if picked else None
    )
    # A physically present alternate with a missing L3 address is not
    # necessarily the line that carried the baseline flow.
    if role == "汇聚层" and not any(
        x["rule"] == "RT-09" and device in x["devices"] for x in findings
    ):
        for peer, a, b, setting in wires:
            if (
                setting
                or roles.get(peer) != "核心层"
                or any(
                    p.address
                    and (
                        (p.device == device and port(p.port) == a)
                        or (p.device == peer and port(p.port) == b)
                    )
                    for p in net.signals.ports
                )
                or not any(
                    x.address
                    and x.device == device
                    and not x.port.lower().startswith("vlan")
                    for x in net.signals.ports
                )
            ):
                continue
            if not (line and peer == line.peer):
                steps.insert(
                    1,
                    f"{device} {a} 至 {peer} {b} 未见两端三层地址。若计划用作路由上联，再核对地址与路由发布。",
                )
            break
    if f["rule"] == "GRAPH-cut":
        detail += "图上计数按终端或 AP，仿真按基线通过的样本，不能直接相减。"
    f["level"] = (
        "风险"
        if failed
        or (
            f["rule"] == "GRAPH-cut"
            and any(g.scope == ROLE_SCOPE.get(role) for g in goals)
        )
        else "待验证"
    )
    return {
        "device": device,
        "role": role,
        "verdict": verdict,
        "basis": detail,
        "impact": "".join(trial_text) or f["impact"],
        "observations": observations,
        **({"chosenTrial": samples[0][1], "chosenMetric": samples[0][3].kind} if samples else {}),
        "steps": steps[:3],
        "acceptance": accept,
        "goalRefs": list(dict.fromkeys(g.ref for g in goals)),
        "figureRefs": refs,
        "trialIndexes": [i for i, _ in rows],
        "headline": headline,
        "question": _student_prompt(device, line, picked),
    }


def bind(design, net, overview, findings):
    """Calibrate before references and severity counts are assigned."""
    if design is None:
        return
    if not _validate(design, net):
        from fastapi import HTTPException

        raise HTTPException(
            422, "设计图或故障样本与当前工程的设备、端口或数量不符，请重新导入核对。"
        )
    if not net or not (design.goals or design.figures or design.trials):
        return
    roles = {n["id"]: g["name"] for g in overview.get("roles", []) for n in g["nodes"]}
    seen = {f["devices"][0] for f in findings if f["rule"] == "GRAPH-cut"}
    # The graph screen displays only the four most consequential cut nodes.
    # A core with alternate wires can still fail at the forwarding layer.
    for t in design.trials:
        if (
            t.device in seen
            or not t.device.startswith("SW")
            or t.state == "unsupported"
            or not any(m.total and m.down < m.total for m in t.metrics)
        ):
            continue
        seen.add(t.device)
        findings.append(
            {
                "rule": "GRAPH-trial",
                "area": "可靠性",
                "level": "风险",
                "title": t.device + " 的故障仿真出现业务损失",
                "devices": [t.device] + ([t.peer] if t.peer else []),
                "origin": "独立仿真",
                "evidence": "故障仿真存在未通过的基线样本。",
                "impact": "业务路径需要复测。",
                "advice": "",
                "verify": "",
            }
        )
    for f in findings:
        if f["rule"] == "GRAPH-placement":
            d = _placement(
                f, design, roles.get(f["devices"][0], "待核实"), net, findings
            )
        elif f["rule"] in ("GRAPH-cut", "GRAPH-trial"):
            d = _cut(f, design, roles, net, findings)
        else:
            continue
        if d:
            fact = f["evidence"] + " " if f["rule"] == "GRAPH-cut" else ""
            f.update(
                design=d,
                evidence=fact + d["basis"],
                impact=d["impact"],
                advice=d["steps"][0],
                verify=d["acceptance"],
            )


def priority(view):
    if view.get("focus"):
        return []
    rows = [
        f for f in view["findings"] if f.get("design", {}).get("verdict") == "目标冲突"
    ]
    rows.sort(key=lambda f: f["design"]["role"] != "核心层")
    return [f["ref"] for f in rows]


RULES = """design 为当前工程的脱敏目标和故障对照。按设计核验给出的角色、适用范围与判定解释。
单线故障、单核心停机、汇聚整机停机分开判断。汇聚设备停机不能用来否定单核心承诺。
引用报告章节或图号，自动匹配只作线索。图上失去候选路径的数量与实际仿真样本分开。
total 为基线通过数，down 是故障时仍通过数，restored 是复接后通过数，excluded 没计入基线。
path 只是故障前代表性去程，extra 是故障时仍有图上路径但未通过的设备。wait 是等待秒数，未测切换时长。
针对目标说一项最重要的问题、一个可操作的修正和验收现象。改进建议尚未实施，不能称已修好或直接给出未验证的配置。"""


def context(view, selected, focus=()):
    """Attach only the relevant chart references and condensed test results."""
    report = view.get("design") or {}
    if (
        not report
        or view.get("focus")
        and selected
        and all(f.get("lesson") for f in selected)
    ):
        return {}
    decisions = {f["ref"]: f["design"] for f in selected if f.get("design")}
    indexes = {i for d in decisions.values() for i in d["trialIndexes"]}
    devices = {id for f in selected for id in f.get("devices", [])} | set(focus)
    trials = []
    for i, t in enumerate(report.get("trials", [])):
        if i not in indexes and t["device"] not in focus:
            continue
        trials.append(
            {
                **t,
                "index": i,
                "metrics": [
                    {
                        **m,
                        "lost": m["lost"][:1],
                        "extra": m["extra"][:1],
                        "extraCount": len(m["extra"]),
                    }
                    for m in t["metrics"]
                    if len(selected) <= 1
                    or m["kind"] in ("internal", "external")
                    or m["down"] < m["total"]
                ],
            }
        )
    figures = [g for g in report.get("figures", []) if set(g["devices"]) & devices]
    if not (decisions or figures or trials or report.get("goals")):
        return {}
    return {
        "goals": report.get("goals", []),
        "figures": figures,
        "trials": trials,
        "decisions": decisions,
    }


def structural(question):
    return re.search(
        r"设计报告|设计文档|图纸|设计目标|符合目标|容错|冗余|停机|断电|整机|中断的影响|单核心|单线|断线试验|断(?:开|掉)?(?:了)?(?:一|这|那)?(?:根|条)线|(?:网线|线路?|线缆)(?:突然)?断(?:开|掉|了|时)|拔(?:掉|了)?(?:一|这|那)?(?:根|条)?(?:网)?线|备用线(?:路)?|备线|单点|故障影响|结构风险|直连终端|直接接|接入位置|分层设计",
        question,
    )


def selected(view, question, focus):
    """A guide is scoped to an owner-checked review, not its prior chat text."""
    if not view or not view.get("design") or not focus:
        return None
    candidates = [f for f in view["findings"] if f.get("design")]
    for f in candidates:
        if f["title"] in question and f["devices"][0] in focus:
            return f
    if not structural(question):
        return None
    named = set(
        re.findall(r"(?<![A-Z0-9])(?:SW|PC|AP|SRV|R|FW)\d+(?!\d)", question.upper())
    )
    anchored = [
        f
        for f in candidates
        if f["devices"][0] == focus[0]
        or f["rule"] == "GRAPH-placement"
        and focus[0] in f["devices"]
    ]
    if named:
        anchored = [f for f in anchored if named.intersection(f["devices"])]
    # A question about a particular link must not inherit a different
    # failure just because the two cables share a switch.
    if len(named) == 2 and re.search(r"断|拔|备用线|备线", question):
        def same_trial(f):
            indexes = f["design"].get("trialIndexes", ())
            trials = view["design"].get("trials", ())
            return any(
                {t["device"], t.get("peer")} == named
                for i, t in enumerate(trials)
                if i in indexes and i == f["design"].get("chosenTrial", i)
            )
        anchored = [f for f in anchored if same_trial(f)]
    if len(anchored) == 1:
        return anchored[0]
    placement = re.search("直连|接入终端|接打印机|直接接|接入位置", question)
    options = [
        f for f in anchored if (f["rule"] == "GRAPH-placement") == bool(placement)
    ]
    return options[0] if len(options) == 1 else None


def summary(d):
    """Compact contrast between a promise and an observation for a first answer."""
    base = d["basis"]
    impact = d["impact"]
    source = base.split("。")[0][:98] + "。"
    if d["figureRefs"] and d["figureRefs"][0] not in source:
        source += "、".join(d["figureRefs"][:2]) + " 为自动匹配线索。"
    if d["role"] in ("汇聚层", "接入层") and "单核心" in base:
        source += f"{d['device']} 属{d['role']}候选，整机停机不能算单核心故障。"
    if d["verdict"] == "设计取舍":
        source += impact
    else:
        observed = d.get("observations", [])
        source += (
            ("仿真中，" + "".join(observed))
            if observed
            else impact.split("。")[0] + "。"
        )
        if "不能测出准确切换时延" in base:
            source += "未测切换时延。"
    return source


def reason(d):
    observed = d.get("observations")
    if not observed:
        return d["headline"] + d["impact"].split("。")[0] + "。"
    if d["headline"].startswith("仿真中，"):
        return d["headline"]
    return d["headline"] + observed[0]


def coaching(d, action):
    """Allow useful verification coaching, not an ungrounded second verdict."""
    if not isinstance(action, str) or not 6 <= len(action) <= 90:
        return ""
    if not re.match(
        r"^(?:建议|请|可|再|先|分别|逐条|持续|从|对照|观察|记录|核对|测试|检查|比较|复测|验证|用|在)",
        action,
    ):
        return ""
    if re.search(
        r"[\r\n\x60<>]|实际已|证明|只要|一定|必然|符合|违背|满足|达标|失败|错误|无风险|核心|汇聚|接入层|已经|已修|已改|修好|成功|正常|无需|不用|不必|断言|[0-9]|(?:show|enable|configure|interface|ip route|shutdown)\b",
        action,
        re.IGNORECASE,
    ):
        return ""
    if not re.search("核对|记录|对照|观察|检查|验证|比较|复测", action):
        return ""
    if re.search(
        "移动|迁移|改成|换线|修改|更换|删除|加一|添加|移到|改为|去掉|关闭|放行|均可|必须|断电",
        action,
    ):
        return ""
    if d["verdict"] == "设计取舍" and not re.search("访问|隔离|权限|网关|打印", action):
        return ""
    return action.strip()


def reply(d):
    return d["headline"] + summary(d) + "".join(d["steps"][:2]) + d["acceptance"]


def followup(d, message):
    """Answer a narrower follow-up without repeating the full comparison."""
    if re.search("看不懂|没听懂|简单一点|说人话|没学过|只说第一步", message):
        return (
            d["headline"]
            + "先做一件事。在图上找到 "
            + d["device"]
            + "，看看它和哪几台设备直接相连。"
        )
    if len(message) <= 52 and not structural(message):
        if re.search(
            "怎么验证|如何验收|怎么验收|如何验证|怎么测试|怎么复测|如何复测", message
        ):
            return d["acceptance"]
        if re.search("怎么改|如何改|改进方案|具体步骤|怎么解决|如何修复|对端", message):
            return "".join(d["steps"]) + d["acceptance"]
        if re.search("哪一章|哪一节|依据|证据|什么影响|损失多少", message):
            return summary(d)
    return reply(d)


def guide_result(f, graph, action=""):
    d = f["design"]
    verification = [d["acceptance"]]
    extra = coaching(d, action)
    if extra:
        verification.append(extra)
    details = summary(d)
    return {
        "brief": d["headline"],
        "answer": details,
        "nextStep": d["steps"][0],
        "design": d,
        "designRef": f["ref"],
        "verify": verification,
        "configs": [],
        "diagnostics": [],
        "cautions": [],
        "notices": [],
        "missing": [],
        "mentorSource": "mixed" if extra else "local",
        "locations": graph.locations(
            [{"devices": [d["device"]], "reason": "本轮设计核对"}], ""
        ),
    }
