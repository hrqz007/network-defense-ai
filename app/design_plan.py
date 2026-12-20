"""Choose bounded, project-specific faults. No raw reports or live devices."""

from collections import Counter, defaultdict

from pydantic import BaseModel, ConfigDict, Field

from . import network_review, packet, topology


class PlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    packet: packet.Network
    core: bool = False
    aggregation: bool = False
    access: bool = False
    service: bool = False
    link: bool = False
    focus: list[packet.Id] = Field(default_factory=list, max_length=40)


def plan(x: PlanRequest):
    net = x.packet
    project = packet.project(net, "")
    state = {
        "project": project,
        "network": topology.build([r for r in project["facts"] if r.get("links")]),
    }
    network_review.install(state, net)
    overview = state["overview"]
    role = {n["id"]: g["name"] for g in overview["roles"] for n in g["nodes"]}
    devices = {d.id: d.kind for d in net.devices}
    ports = {(p.device, p.port): p for p in net.signals.ports}
    servers = {
        p.net for p in net.signals.hosts if devices.get(p.device) == "服务器" and p.net
    }
    targets = defaultdict(list)
    routes = (
        {r.device: r.sample for r in net.simulation.routes} if net.simulation else {}
    )
    count = Counter(c.pair for c in net.cables)
    for c in net.cables:
        for d, p, b, q in [(c.a, c.pa, c.b, c.pb), (c.b, c.pb, c.a, c.pa)]:
            edge = devices[b] in ("路由器", "防火墙", "无线路由器")
            if not (edge or devices[b] in ("三层交换机", "交换机")):
                continue
            a1, a2 = ports.get((d, p)), ports.get((b, q))
            if any(i and i.shutdown for i in (a1, a2)):
                continue
            matched = bool(a1 and a2 and a1.net and a1.net == a2.net)
            if a1 and a2 and a1.net and a2.net and not matched:
                # Address mismatches get a separate finding. Prefer working paths.
                continue
            seen = [
                r.net
                for r in routes.get(d, [])
                if a2 and a2.address and r.hop == a2.address
            ]
            # Prefer boundary links, then links carrying actual server routes.
            priority = (
                edge,
                role.get(b) == "核心层",
                role.get(b) == "汇聚层",
                any(n in servers for n in seen),
                matched,
                len(seen),
                "default" in seen,
                count[c.pair] > 1,
            )
            targets[d].append((priority, b, p))
    cuts = list(
        dict.fromkeys(
            c["devices"][0]
            for c in overview["cards"]
            if c["topic"] == "cut" and c["risk"] and c["devices"]
        )
    )
    core = [
        d
        for d in devices
        if role.get(d) == "核心层"
        or (d in x.focus and devices[d] in ("三层交换机", "交换机"))
    ]
    requested = set()
    if x.aggregation:
        requested.add("汇聚层")
    if x.access:
        requested.add("接入层")
    explicit = [d for d in devices if role.get(d) in requested]
    # Reserve room for core and report-specific devices even in a large project.
    priority_core = core if x.core or x.service else []
    priority = list(dict.fromkeys(priority_core[:3] + explicit[:2]))
    order = list(
        dict.fromkeys(
            sorted(cuts, key=lambda d: d not in core) + priority_core + explicit
        )
    )
    if len(order) > 6:
        order = list(dict.fromkeys(priority + order))
    if x.service and not order:
        order = [
            d
            for d in devices
            if d in targets and devices[d] in ("交换机", "三层交换机")
        ]
    if not order and x.link:
        order = core or [
            d
            for d in devices
            if d in targets and devices[d] in ("交换机", "三层交换机")
        ]
    jobs = []
    used = set()

    def add_line(device):
        for _, peer, port in sorted(targets[device], key=lambda t: t[0], reverse=True):
            pair = tuple(sorted((device, peer)))
            if pair not in used:
                jobs.append({"device": device, "peer": peer, "port": port})
                used.add(pair)
                return

    for device in order:
        if device in cuts or device in priority_core or device in explicit or x.service:
            jobs.append({"device": device})
        if x.link or x.service:
            add_line(device)
    return {"jobs": jobs[:12], "skipped": max(0, len(jobs) - 12)}
