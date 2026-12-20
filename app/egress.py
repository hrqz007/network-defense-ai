"""Compare each possible exit with its own clients, policy and sampled traffic.

A cable suggests a boundary. It does not imply a local NAT requirement.
Saved addressing, estimated routing and a simulated transaction are separate facts.
"""

import re
from collections import Counter, defaultdict

from . import simulation

REASONS = {
    "wan": "连接广域网设备",
    "serial": "串口外联候选",
    "public": "内外地址边界候选",
    "nat": "已读取转换配置",
    "default": "默认下一跳候选",
    "edge": "内外网络边界候选",
}
TRAFFIC = {
    "translated_reply": "观察到转换和回复",
    "translated_only": "观察到转换，未见回复",
    "reply_only": "收到回复，未确认转换",
    "unverified": "未确认转换和回复",
    "incomplete": "采样未完成",
}
QUESTIONS = {
    "MISSING": "如何确定出网时在哪台设备做地址转换",
    "DIRECTION": "哪一个接口应作为 NAT 内侧，依据是什么",
    "ACL": "怎样核对 NAT 规则包含这台终端的地址",
    "PATH": "怎样确认终端出网时经过这台设备",
    "RETURN": "怎样核对出口到内网终端的回程",
    "REPLY": "为什么收到回复还要查 NAT 转换表",
    "CHECK": "怎样确认一次外网访问发生了地址转换",
}
VERIFY = "选一台需要出网的终端，确认网关可达。发起一次新的外网访问，对照出口 show ip nat translations 前后的源地址和端口，并检查回程。"


def unsafe(text):
    """Do not let generated prose promote a sample to a project-wide conclusion."""
    return isinstance(text, str) and bool(
        re.search(
            r"(?:全(?:网|部|体)|所有(?:网段|终端|用户|业务|设备)).{0,9}(?:都能|均能|都已|均已|不能上网|正常|配通|没问题|通了|断网|通过)|一定(?:需要|要配|不通)|"
            r"已(?:经)?(?:证明|证实|实测|确认)(?:了)?(?:外网|出网|NAT|地址转换|所有|全部)|"
            r"(?:NAT|地址转换|出网|外网)(?:已经?|完全|肯定|确定|必然)(?:成功|生效|配通|正常|失效|错误|中断|不通)|"
            r"(?:能通|能访问|能上网|ping\s*通).{0,8}(?:说明|证明|代表).{0,12}(?:NAT|转换)|"
            r"(?:外网|上网|出网)(?:必须|都得)(?:做|配|配置|用|使用)?\s*NAT|"
            r"permit\s+(?:ip\s+)?any|放行所有|删除(?:默认|静态|访问|ACL)|(?:no )?ip nat (?:inside|outside)",
            text,
            re.IGNORECASE,
        )
    )


def applies(f):
    return (
        f.get("rule", "").startswith(
            ("EGRESS-", "RUN-NAT", "SIM-NAT", "JOINT-NAT", "LESSON-6-5.")
        )
        or f.get("lesson", "").startswith("6-5.")
        or f.get("area") == "NAT"
    )


def context(view, selected):
    ids = {d for f in selected if applies(f) for d in f.get("devices", [])}
    result = []
    for card in view.get("egress", []):
        if ids and card["device"] not in ids:
            continue
        rows = card["rows"]
        result.append(
            {
                k: card[k]
                for k in (
                    "device",
                    "policy",
                    "inside",
                    "outside",
                    "direction",
                    "acl",
                    "summary",
                    "gaps",
                    "omitted",
                )
            }
            | {
                "networks": len(rows),
                "examples": [
                    {
                        k: row.get(k)
                        for k in (
                            "net",
                            "terminal",
                            "gateway",
                            "path",
                            "coverage",
                            "route",
                            "back",
                            "total",
                            "matched",
                        )
                    }
                    for row in sorted(
                        rows, key=lambda r: r["coverage"] not in ("some", "none")
                    )[:2]
                ],
                "probes": sorted(
                    card["probes"],
                    key=lambda t: t["result"] == TRAFFIC["translated_reply"],
                )[:2],
            }
        )
        if len(result) == 3:
            break
    return result


def inspect(x, paths):
    net = x.packet
    if not net or not net.signals.egress:
        return [], []
    sig = net.signals
    proof = {p.device: p for p in sig.checks}
    observed = (
        net.simulation if isinstance(net.simulation, simulation.Simulation) else None
    )
    declared = any(
        c.kind == "service"
        and c.token == "NAT"
        and not getattr(c, "publication", None)
        and c.assertion not in ("提及", "验证计划")
        for c in x.claims
    )
    required = (
        x.exitPolicy == "local" or "NAT" in x.goals or "NAT" in x.targets or declared
    )
    exempt = x.exitPolicy in ("upstream", "routed")
    hosts = defaultdict(set)
    for h in sig.hosts:
        if h.net and not h.badMask:
            hosts[h.device].add(h.net)
    access = {p["device"]: p for p in paths}
    leases = (
        {p.device: p for p in observed.dhcp.sample}
        if observed and observed.dhcp
        else {}
    )
    virtual = {g.vip for p in sig.checks for g in p.standby if g.vip}
    enabled = [c.device for c in sig.checks if c.nat]
    uplinks = Counter(v.device for v in sig.egress)
    findings = []
    cards = []

    def review_exit(edge):
        d = edge.device
        chk = proof.get(d)
        has_rule = bool(chk and chk.nat)
        likely = edge.reason in ("wan", "serial", "public") and any(
            s.route == "candidate" for s in edge.sources
        )
        complete = bool(chk and chk.complete and not chk.other and not sig.omitted)
        # A positive sample belongs to a particular device pair. Never join
        # a probe to multiple possible source networks or a different exit.
        device_probes = [t for t in observed.nat if t.device == d] if observed else []
        # OPL records a transit device, not the selected physical interface.
        # For a multi-uplink border keep probes on the device-level report.
        probes = device_probes if uplinks[d] == 1 else []
        reports = [t for t in x.snapshots if t.device == d and t.kind == "nat"]
        before = next((t for t in reports if t.phase == "before"), None)
        after = next((t for t in reports if t.phase == "after"), None)

        def trial(t):
            return {
                "source": t.source,
                "status": t.status,
                "target": t.target,
                "protocol": t.protocol.upper(),
                "result": TRAFFIC[t.status] if t.via else "未确认经过该出口",
                "via": t.via,
            }

        rows = []
        for s in edge.sources:
            source = s.missed or s.sample
            local = access.get(source, {})
            notes = []
            if local.get("switch"):
                notes.append(
                    "接入 "
                    + local["switch"]
                    + " "
                    + local["port"]
                    + " · "
                    + local["status"]
                )
            if local.get("gateway") in virtual:
                notes.append("网关地址与 HSRP 虚拟地址相同，需复核主备状态")
            if source in leases:
                lease = leases[source]
                notes.append(
                    "DHCP 仿真已核对租约"
                    if lease.status == "verified" and not lease.conflict
                    else "DHCP 仿真未充分核实租约"
                )
            elif local.get("dhcp"):
                notes.append("动态取址，先核对本次租约")
            if observed:
                pairs = {frozenset(pair) for pair in zip(s.path, s.path[1:])}
                channel = next(
                    (
                        c
                        for c in observed.channels
                        if c.peer
                        and frozenset([c.device, c.peer]) in pairs
                        and (not c.up or c.issues)
                    ),
                    None,
                )
                if channel:
                    notes.append(
                        f"沿线 {channel.device} 与 {channel.peer} 的聚合仿真有待核对项，请确认流量走哪条链路"
                    )
            related = [
                trial(t)
                for t in probes
                if (hosts[t.source] == {s.net} and s.net)
                or (not hosts[t.source] and t.source in (s.sample, s.missed))
            ]
            rows.append(
                {
                    **s.model_dump(exclude_defaults=True),
                    "terminal": source,
                    "notes": notes,
                    "samples": related,
                }
            )
        gaps = [
            s
            for s in edge.sources
            if s.route != "bypass" and s.coverage in ("some", "none")
        ]
        gaps.sort(key=lambda s: s.route != "candidate")
        bypass = [s for s in edge.sources if s.route == "bypass"]
        back = [
            s for s in edge.sources if s.route == "candidate" and s.back == "bypass"
        ]
        no_return = next(
            (t for t in probes if t.via and t.status == "translated_only"), None
        )
        plain = next((t for t in probes if t.via and t.status == "reply_only"), None)
        seen = sum(t.via and t.status == "translated_reply" for t in probes)
        via = sum(t.via for t in probes)
        base = REASONS[edge.reason] + "。"
        if edge.peer:
            base += f"{d} {edge.outside} 连接 {edge.peer}。"
        if declared:
            base += "报告涉及 NAT 设计。"
        if x.exitPolicy == "local":
            base += "本次要求本地出口转换。"
        if exempt:
            base += "本次选择" + (
                "上游转换。" if x.exitPolicy == "upstream" else "仅路由。"
            )
        if not complete:
            base += "受支持的配置可能不完整。"
        detail = (
            "该设备有多个候选出口，仿真未区分出接口，请在独立仿真中复核设备样本。"
            if device_probes and not probes
            else ""
        )
        if probes:
            detail = f"独立仿真 {len(probes)} 次探测，{via} 次经过该设备，{seen} 次观察到转换和回复。"
        if before or after:
            detail += (
                "转换表会话数，访问前"
                + (str(before.translations) if before else "未知")
                + "，访问后"
                + (str(after.translations) if after else "未知")
                + "。数量不能确认具体业务。"
            )
        reasons = []

        def add(code, title, evidence, advice, risk=False, source=None, probe=None):
            devices = [d]
            path = ""
            if source:
                devices.extend(
                    [source.missed or source.sample, source.gateway, *source.path]
                )
                if source.path:
                    path = "候选路径 " + " → ".join(source.path[:9]) + "。"
            if probe:
                devices.extend([probe.source, probe.target])
            if edge.peer:
                devices.append(edge.peer)
            verify = VERIFY
            impact = (
                "应分别核对出网路径、转换命中和回程。一个样本不能代表其他业务网段。"
            )
            if exempt:
                verify = "从终端发起新访问，逐跳核对去程和返回源网段的路由。"
                if x.exitPolicy == "upstream":
                    verify += "请在上游设备核对同次转换。"
                impact = "先确认哪台设备负责出网，再核对往返路径。"
            elif d.startswith("FW"):
                verify = "在防火墙上查看这次访问的会话和地址转换记录，核对返回路径。"
            item = {
                "rule": "EGRESS-" + code,
                "area": "NAT",
                "level": "风险" if risk else "待验证",
                "title": d + " · " + title,
                "devices": list(dict.fromkeys(filter(None, devices)))[:12],
                "evidence": evidence + path + base + detail,
                "impact": impact,
                "advice": advice,
                "verify": verify,
            }
            findings.append(item)
            reasons.append(item)

        active = any(t.translations or t.staticCount for t in reports) or any(
            t.via and t.status.startswith("translated") for t in device_probes
        )
        if edge.linkIssue:
            down = edge.linkIssue == "shutdown"
            add(
                "PATH",
                "先核对外联接口状态" if down else "先核对外联两端的地址",
                "读取到外联一端配置了 shutdown。"
                if down
                else "未能确认外联两端地址可直接互通。",
                "先查看两端接口状态，核对这条上联是否应启用。"
                if down
                else "先核对直连两端的 IP、掩码和实际下一跳。",
                down and complete and not exempt,
            )
        if not has_rule:
            other = next((v for v in enabled if v != d), "")
            explain = (
                f"另有 {other} 存在转换规则，不能代替本路径的核验。" if other else ""
            )
            if exempt:
                add(
                    "CHECK",
                    "出网方式需与回程核对",
                    explain,
                    "确认上游的转换记录和返回路径。"
                    if x.exitPolicy == "upstream"
                    else "从外侧核对到内网源网段的返回路由。",
                )
            else:
                add(
                    "MISSING",
                    "发现外联线索，未见本机 NAT 规则",
                    explain + "连接外侧不等于已完成地址转换。",
                    "先确认出网业务是否需要本机 NAT，再核对上游分工和内外接口。",
                    (required or (likely and not other))
                    and complete
                    and not active
                    and not other
                    and not (
                        edge.sources and all(s.route == "bypass" for s in edge.sources)
                    ),
                    next((s for s in edge.sources if s.route == "candidate"), None),
                )
        elif edge.direction == "reversed":
            add(
                "DIRECTION",
                "NAT 方向与候选路径相反",
                f"推断内侧 {edge.inside}，外侧 {edge.outside}。",
                "用内网终端的真实去程核实入口和出口，再检查 inside 与 outside。",
                complete and not exempt,
            )
        if (
            has_rule
            and edge.translated
            and edge.outside
            and edge.translated != edge.outside
        ):
            add(
                "PATH",
                "转换规则引用了另一接口",
                f"转换使用 {edge.translated} 的地址，候选出口是 {edge.outside}。",
                "核对目标实际走的上联，再确认转换后的地址是否能从外侧返回。",
            )
        if has_rule and chk.missingACL:
            add(
                "ACL",
                "转换规则引用的 ACL 待核对",
                "已读规则引用了访问列表，未找到对应定义。",
                "先在出口查看 ACL 定义，核对编号或名称，再查需要出网的源地址。",
                complete and not exempt,
            )
        if has_rule and (not chk.inside or not chk.outside):
            add(
                "DIRECTION",
                "NAT 接口标记待核对",
                "未同时读到内外侧接口标记。",
                "先沿本次访问找出入口和出口，再检查 inside 与 outside。",
                complete and not exempt,
            )
        if has_rule and gaps:
            first = gaps[0]
            who = first.missed or first.sample
            acl = ("ACL " + edge.acl) if edge.acl else "NAT 源匹配规则"
            label = ("VLAN " + str(first.vlan)) if first.vlan else first.net
            add(
                "ACL",
                f"NAT 源匹配有缺口 · {len(gaps)} 个网段",
                f"{acl} 对 {label} 已读终端匹配 {first.matched}/{first.total}。"
                + (f"例如 {who} 未匹配。" if first.missed else ""),
                "先确认"
                + (who or "该网段")
                + " 是否应出网，再核对源范围和 ACL 顺序。保留应隔离的区域。",
                complete and first.route == "candidate" and not exempt,
                first,
            )
        if edge.wide and has_rule and not gaps:
            add(
                "ACL",
                "NAT 匹配范围较宽",
                "读取到允许任意源的匹配条件。",
                "对照应出网的业务网段，核对规则顺序和例外。",
            )
        if bypass and not any(v["rule"] == "EGRESS-PATH" for v in reasons):
            add(
                "PATH",
                "部分来源可能走其他出口",
                f"{len(bypass)} 个网段的路由线索未指向本出口。",
                "先对同一外部目标逐跳查下一跳，再查实际出口的 NAT。",
                source=bypass[0],
            )
        if back or no_return:
            add(
                "RETURN",
                "出网回程需核对",
                (
                    f"仿真中 {no_return.source} 到 {no_return.target} 观察到转换，未见回复。"
                    if no_return
                    else "返回网关的候选下一跳与内侧路径不同。"
                ),
                "先查外侧服务有无响应，再核对返回地址及出口到内网源的路由。",
                source=None if no_return else back[0],
                probe=no_return,
            )
        if plain and not exempt:
            add(
                "REPLY",
                "外侧有回复，未确认 NAT 命中",
                f"仿真中 {plain.source} 到 {plain.target} 有回复，未观察到同次转换。",
                "查看实际出口转换表，排除模拟外网直接路由回内网的情况。",
                probe=plain,
            )
        failed = next((p for p in probes if p.via and p.status == "unverified"), None)
        if not reasons and failed and not exempt:
            add(
                "CHECK",
                f"{failed.source} 的外访仿真未确认转换和回复",
                f"{failed.source} 到 {failed.target} 的 {failed.protocol.upper()} 仿真未确认转换和回复。",
                "先核对该终端的网关和去程，再对照实际出口转换表。仿真未命中不能判定断网。",
                probe=failed,
            )
        if not reasons and exempt:
            add(
                "CHECK",
                "核对出网分工",
                "本机有转换规则，请确认是否适用于这次访问。",
                "按设计核对上游分工和回程，避免误改不相关的转换规则。",
            )
        if not reasons:
            add(
                "CHECK",
                "出网转换需按业务核验",
                "已读到本机转换配置。"
                + (
                    f"可对照 {len(edge.sources)} 个来源网段。"
                    if edge.sources
                    else "尚未对应到内网终端。"
                ),
                "先在出口查看转换表。让一台内网电脑访问外部服务，再查一次，找这台电脑的新记录。",
                source=next(iter(edge.sources), None),
            )
        reasons.sort(key=lambda item: item["level"] != "风险")
        cards.append(
            {
                "device": d,
                "peer": edge.peer,
                "inside": edge.inside,
                "outside": edge.outside,
                "translated": edge.translated,
                "linkIssue": edge.linkIssue,
                "policy": base,
                "acl": edge.acl,
                "rules": (list(chk.nat) if chk else []),
                "direction": edge.direction,
                "rows": rows,
                "omitted": edge.omitted,
                "probes": [trial(t) for t in probes],
                "summary": detail,
                "gaps": len(gaps),
                "headline": reasons[0]["title"],
                "rule": reasons[0]["rule"],
                "next": reasons[0]["advice"],
            }
        )

    for edge in sig.egress:
        review_exit(edge)
    cards.sort(
        key=lambda card: (
            not any(
                v["title"] == card["headline"] and v["level"] == "风险"
                for v in findings
            )
        )
    )
    return findings, cards
