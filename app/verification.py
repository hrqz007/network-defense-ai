"""Business verification from de-identified saved data and repeatable browser experiments."""

from collections import defaultdict

from . import access_study, learning, simulation

COVERAGE = {
    "none": "未找到能在副本中隔离验证的备用路径。",
    "baseline": "基线未通过，先处理正常状态下的连通性。",
    "limited": "只检查部分候选路径，未测路径请在实验副本核对。",
    "unsupported": "当前模型无法完成故障对照，请在实验副本验证。",
    "sampled": "只对所列链路和测试终端有效。",
}
KINDS = {"uplink": "备用上联", "channel": "聚合成员", "hsrp": "网关切换"}
COMMANDS = {
    "uplink": ["show interfaces trunk", "show vlan brief", "show spanning-tree"],
    "channel": ["show etherchannel summary"],
    "hsrp": ["show standby brief"],
}


def _change(values, total):
    return " → ".join(f"{n}/{total}" for n in values)


def fault_result(t):
    total = 4 * len(t.sources)
    before, during, after = t.replies
    if before != total or after != total:
        return "需重测"
    if during == 0:
        return "中断后恢复"
    if during < total:
        return "故障时丢包"
    if t.kind == "hsrp" and (
        not t.active or not all(t.active) or t.active[0] == t.active[1]
    ):
        return "角色待核对"
    if t.kind == "channel" and (
        not t.joined or not 0 < t.joined[1] < t.joined[0] or t.joined[2] != t.joined[0]
    ):
        return "成员待核对"
    return "样本可达"


def trial(t):
    state = fault_result(t)
    total = 4 * len(t.sources)
    lost = state in {"中断后恢复", "故障时丢包"}
    primary = f"{t.device} {t.port} ↔ {t.peer} {t.remote}"
    alt = (
        f"{t.device} {t.altPort} ↔ {t.alternate} {t.altRemote or ''}".strip()
        if t.alternate
        else ""
    )
    power = t.action == "power"
    action = f"关闭主网关 {t.gateway} 电源" if power else f"断开 {primary}"
    detail = f"独立仿真{action}。{len(t.sources)} 台终端到网关的回复（正常、故障、恢复）为 {_change(t.replies, total)}。"
    if t.control:
        detail += f"终端间对照 {_change(t.control, 4)}。"
    if alt:
        detail += f"另一路 {alt}。"
    if t.joined:
        detail += "入组数 " + " → ".join(map(str, t.joined)) + "。"
    if t.active:
        detail += "主网关 " + " → ".join(d or "未确认" for d in t.active) + "。"
    vlan = f"VLAN {t.vlan}" if t.vlan else "业务 VLAN"
    instruction = {
        "uplink": f"核对{(' ' + alt + ' ') if alt else '备用路径两端'}的端口模式，沿备用路径检查 {vlan} 能否到达网关。不要只改允许列表。",
        "channel": "对照两端参与聚合的端口，检查断线后剩余成员是否仍标 P，通道是否在用。",
        "hsrp": "对照同组主备与终端的虚拟网关，检查故障后谁接管了业务。",
    }[t.kind]
    if state == "需重测":
        instruction = "原始或恢复阶段不稳定，先确认终端到网关正常，再在副本中重测。"
    elif state == "样本可达":
        instruction = (
            "故障期间所测终端仍能到达网关。另测一次跨网段业务，不凭此认定全网冗余有效。"
        )
    ids = [t.device, t.peer, t.alternate, t.gateway, *t.sources, *(t.active or [])]
    cli = COMMANDS[t.kind].copy()
    if t.kind == "uplink" and t.vlan:
        cli[-1] += f" vlan {t.vlan}"
    return {
        "rule": "FAULT-" + t.kind.upper(),
        "area": "冗余验证",
        "origin": "独立仿真",
        "level": "风险" if lost else "待验证",
        "title": f"{t.device} · {KINDS[t.kind]} · {state}",
        "evidence": detail,
        "impact": "同段通信正常也可能无法跨网段。仿真只代表本次抽样，不能单独判定实际故障。",
        "advice": instruction,
        "verify": "在副本中核对 "
        + "、".join(cli)
        + "。对比故障前后同一业务，再恢复原状态。",
        "devices": list(dict.fromkeys(i for i in ids if i))[:10],
        "trial": t.model_dump(exclude_none=True)
        | {
            "status": state,
            "total": total,
            "primary": primary,
            "backup": alt,
            "commands": cli,
        },
    }


def loss_observation(t):
    """A failed gateway probe does not identify the cause or the actual path."""
    if t.get("kind") != "uplink" or t.get("status") not in ("中断后恢复", "故障时丢包"):
        return ""
    line = f"仿真断开 {t['device']} 到 {t['peer']} 的上联，到网关的应答为 {_change(t['replies'], t['total'])}。"
    if t.get("control") == [4, 4, 4]:
        line += "同网段始终 4/4，不能据此判断备用上联接管成功。"
    else:
        line += "需要核对备用路径，具体原因待查。"
    return line


def _parallel(net):
    pairs = defaultdict(list)
    for c in net.cables:
        if (
            c.a.startswith(("SW", "R"))
            and c.b.startswith(("SW", "R"))
            and c.pa
            and c.pb
            and c.a != c.b
        ):
            pairs[c.pair].append((c.pa, c.pb) if c.a == c.pair[0] else (c.pb, c.pa))
    return [(a, b, ports) for (a, b), ports in pairs.items() if len(set(ports)) > 1]


def review(x, existing):
    if not x.packet:
        return []
    net = x.packet
    s = net.simulation
    ready = isinstance(s, simulation.Simulation)
    out = []
    if ready:
        out.extend(access_study.findings(s, x.lessonSignals, net, x.snapshots))
        for t in s.faults:
            r = trial(t)
            if not s.stable:
                r.update(
                    level="待验证", advice="路由采样仍有变化，先等网络稳定再验证。"
                )
                r["trial"]["status"] = "需重测"
                r["title"] = r["title"].rsplit(" · ", 1)[0] + " · 需重测"
            out.append(r)
    if ready and s.pat:
        d = s.pat.device
        total = len(s.pat.samples)
        kept = sum(t.reply for t in s.pat.samples)
        out.append(
            {
                "rule": "PAT-CONTROL",
                "area": "NAT",
                "origin": "独立仿真",
                "level": "待验证",
                "devices": [d],
                "title": f"{d} · 出站 PAT 对照",
                "evidence": f"独立仿真中 {d} 原配置下 {total}/{total} 项有转换和回复。仅在副本中停用 PAT 后，同一批探测 {kept}/{total} 项仍有回复。",
                "impact": "这个对照仅适用于被测出站流量，不验证入站服务。",
                "advice": "查仍能通信的来源是否另有回程路由，不能用连通性代替转换记录。"
                if kept
                else "所测业务可能依赖 PAT。请保留原配置，用同一条新连接查看转换记录和回包。",
                "verify": f"在 {d} 执行 show ip nat translations，核对该终端访问前后的转换地址和端口。",
            }
        )
    goals = learning.intentions(x)
    target = next((n for n in ("LACP", "PAgP", "链路聚合") if n in goals), None)
    saved = any(p.group for p in net.signals.ports) or any(
        "链路聚合" in d.features for d in net.devices
    )
    if (
        target
        and not saved
        and not (ready and s.channels)
        and not any(r.channels for r in x.snapshots)
    ):
        pairs = _parallel(net)
        ids = list(dict.fromkeys(d for a, b, _ in pairs for d in (a, b)))[:6]
        location = ""
        if pairs:
            a, b, ports = pairs[0]
            examples = "、".join(f"{aa} ↔ {bb}" for aa, bb in ports[:2])
            location = (
                f"有 {len(pairs)} 对设备存在平行线，例如 {a} 和 {b}（{examples}）。"
            )
        out.append(
            {
                "rule": "LEARN-CHANNEL-GAP",
                "area": "链路聚合",
                "origin": "配置检查",
                "level": "待验证",
                "title": f"{target} · 未定位到聚合成员",
                "devices": ids,
                "evidence": f"{goals[target]}要求核对{target}。"
                + location
                + "已读配置未定位到成员组，不能凭连线确认已聚合。",
                "impact": "并行线可能独立转发或被生成树阻塞。",
                "advice": "先确认交件版本，按实际连线查两端成员。静态 on 不要求 LACP。"
                if target == "链路聚合"
                else f"核对两端 Protocol 是否为 {target}，成员是否入组。",
                "verify": "两端执行 show etherchannel summary。查逻辑口 U 和预期成员 P，再用多条流量核实负载分担。",
            }
        )
    return out


def classify_filters(net):
    """Only classify as NAT-only if no other applicable list was found."""
    if not net:
        return []
    applicable = [
        f for f in net.signals.filters if f.bindings or f.defined and not f.other
    ]
    if not applicable or any(f.bindings or not f.nat for f in applicable):
        return []
    return applicable


def purpose(net):
    facts = classify_filters(net)
    if not facts:
        return ""
    row = next((r for r in facts if r.number), facts[0])
    label = {"extended": "扩展", "standard": "标准"}.get(row.kind, "") + " ACL"
    return f"{row.device} 的{label} {row.number or '（命名）'} 用于 NAT 选流。已读配置未见该表绑定到接口做过滤。"


def enrich(check, x, refs, roles, types):
    key = check["key"]
    o = check["outcome"]
    top = refs[0] if refs else None
    rule = top["rule"] if top else ""
    if top and top.get("study"):
        study = top["study"]
        o.update(
            state={"有仿真样本": "有仿真样本", "双向计数增长": "有运行记录"}.get(
                study["status"], "待核对"
            ),
            config=top["title"],
            reason=top["evidence"],
            observed=top["impact"],
            where=top["devices"][0],
            command=study["commands"][0] if study["commands"] else "",
            next=top["advice"],
        )
        check.update(
            study=study,
            question=top["question"],
            advice=top["advice"],
            verify=top["verify"],
        )
        check["rank"] += 14
    if rule in ("RUN-HSRP-MISSING", "LEARN-CHANNEL-GAP"):
        o["state"] = "需补配置依据"
        o["next"] = (
            "在同一业务 VLAN 的两台网关查同组虚拟地址和主备角色，再核对终端实际网关。"
            if rule == "RUN-HSRP-MISSING"
            else top["advice"]
        )
        if top["devices"]:
            o["where"] = "、".join(top["devices"][:2]) + " 两端"
        check["rank"] += 16
    if rule.startswith("PUBLISH-"):
        o.update(
            target="入站服务发布",
            goal="外网能否访问指定的院内服务？"
            if x.scene == "医院"
            else "外部用户能访问计划发布的服务吗？",
            objective="报告要求 · 入站服务发布",
            reason=top["evidence"][:260],
            state="有疑点" if top["level"] in ("问题", "风险") else "待核对",
            config=top["title"],
            observed="出站成功不能证明外部能主动连接。请从外侧测试同一服务。",
            next=top["advice"],
            where="、".join(top["devices"][:2]) or "负责映射的出口",
            command="show ip nat translations"
            if top["devices"]
            and top["devices"][0].startswith(("R", "SW"))
            and x.exitPolicy not in ("upstream", "routed")
            else "",
        )
        check["rank"] += 24
    if rule.startswith("FAULT-"):
        o.update(
            reason=top["evidence"],
            observed="仅限独立仿真中的故障与恢复样本。",
            next=top["advice"],
            where=top["trial"]["gateway"]
            if top["trial"]["action"] == "power"
            else top["devices"][0],
            command=top["trial"]["commands"][0],
        )
        if top["level"] == "风险":
            check["rank"] += 10
    if roles and key in ("6-5.4", "X2.1", "X2.2", "X3.1", "X3.2"):
        text = purpose(x.packet)
        ids = list(dict.fromkeys(r.device for r in roles))
        check.update(
            devices=ids[:6], deviceKinds={k: types[k] for k in ids[:6] if k in types}
        )
        check["evidence"] = text + " " + check["evidence"][:125]
        check["question"] = "这张 ACL 的引用位置说明它在做什么？"
        o.update(
            config=text,
            reason=text,
            where=ids[0],
            command="show access-lists",
            observed="匹配转换流量不能证明过滤生效。",
            next="先对照 NAT 规则引用的列表及源范围。若另有过滤要求，再用 show ip interface 查接口方向，分别测试放行与拒绝。",
        )
        if key == "6-5.4":
            o.update(
                goal="出口依据哪张 ACL 选择转换流量？",
                target="NAT 选流",
                objective="按作品匹配 · ACL 用途",
                state="待核对",
            )
            check["rank"] += 8
        else:
            o.update(
                state="需补配置依据",
                goal="有独立的接口过滤要求吗？",
                mistake="把 NAT 选流当作接口访问控制",
            )
    if key == "2-4.1" and rule == "IP-03":
        o["next"] = (
            "核对接入口的 VLAN。按地址表同时检查终端地址、掩码和网关，再从另一网段访问。"
        )
    if key == "6-4.2" and rule == "RT-09":
        o.update(
            command="show ip route",
            where="、".join(top["devices"][:2]),
            next="核实接线和两端掩码。常规互联两端应在同一子网，再查双方直连路由和对端可达性。",
        )
    if any(t in x.targets for t in o["target"].split("、")) or (
        "NAT" in x.targets and rule.startswith("PUBLISH-")
    ):
        check["rank"] += 40
    if o["next"] and (rule or roles and key == "6-5.4"):
        check["advice"] = o["next"]
    if o["command"] and (
        rule.startswith(("PUBLISH-", "FAULT-")) or key == "6-5.4" and roles
    ):
        check["verify"] = o["where"] + " 执行 " + o["command"] + "。" + o["next"]


def plan(view):
    """Schedule one check per goal before generic advice. Keep elective scope strict."""
    byref = {f["ref"]: f for f in view["findings"]}
    lessons = view.get("lessons", [])

    def linked(c):
        return [byref[r] for r in c.get("outcome", {}).get("refs", []) if r in byref]

    def issue(card):
        return next(
            (
                f
                for f in linked(card)
                if f["rule"].startswith(
                    (
                        "PUBLISH-",
                        "LEARN-CHANNEL-GAP",
                        "RUN-HSRP-MISSING",
                        "LEARN-ROUTE-TARGET",
                        "FAULT-",
                        "ACCESS-",
                    )
                )
            ),
            None,
        )

    def pick(token):
        rows = [
            c
            for c in lessons
            if token in c.get("outcome", {}).get("target", "").split("、")
            or token == "NAT"
            and c.get("key") == "6-5.2"
            and issue(c)
        ]
        return next((c for c in rows if issue(c)), rows[0] if rows else None)

    direct = list(dict.fromkeys([*view.get("targets", []), *view.get("goals", [])]))
    chosen = [c for t in direct if (c := pick(t))]
    if view.get("routeGoal"):
        chosen.sort(key=lambda c: "本次目标是让" not in c["evidence"])
    urgent = [f for f in byref.values() if f.get("trial") and f["level"] == "风险"]
    gaps = [
        f
        for f in lessons
        if issue(f)
        and issue(f)["rule"].startswith(
            (
                "PUBLISH-MISSING",
                "PUBLISH-TARGET",
                "RUN-HSRP-MISSING",
                "LEARN-CHANNEL-GAP",
            )
        )
    ]
    if view.get("focus"):
        rows = [*chosen, *gaps, *lessons]
    else:
        # Surface experiments even if students did not ask. Attached policies
        # and their authentication path take priority over unused drafts.
        studies = [f for f in byref.values() if f.get("study")]
        rows = [
            *chosen,
            *urgent,
            *(f for f in studies if f["rule"] != "ACCESS-DRAFT"),
            *gaps,
            *studies,
        ]
    seen = set()
    selected = []
    for f in rows:
        match = issue(f)
        key = match["ref"] if match else f["ref"]
        if key in seen:
            continue
        seen.add(key)
        selected.append(f["ref"])
    return selected[:12]


def pin(view, ordinary):
    byref = {x["ref"]: x for x in [*view["findings"], *view.get("lessons", [])]}
    pinned = view.get("reviewPlan", [])
    chosen = {}
    observed = set()
    for row in [*(byref[r] for r in pinned if r in byref), *ordinary]:
        if row.get("study"):
            # One packet observation may also appear on multiple course cards.
            link = next(iter(row.get("outcome", {}).get("refs", [])), row["ref"])
            if link in observed:
                continue
            observed.add(link)
        chosen[row["ref"]] = row
    return list(chosen.values())[: max(12, min(20, len(pinned)))]


def local_explanation(f):
    """Use one validated lesson, with attribution, if a lesson reply fails validation."""
    item = f.get("outcome") or {}
    advice = item.get("next") or f["advice"]
    command = item.get("command", "")
    where = item.get("where", "")
    extra = (
        (" 在" + where + "执行 " + command + "。")
        if command and command not in advice
        else ""
    )
    return (
        (item.get("reason") or item.get("config") or "")[:135] + " " + advice + extra
    ).strip()
