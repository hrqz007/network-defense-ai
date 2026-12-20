import { excerpt } from "./packetReading";
import type { Packet } from "./packet";
import type { FaultStudy } from "./simulation";
import type { PatStudy } from "./patStudy";
import {
  physicalPath,
  topologyEvidence,
  type TopologyFinding,
  type TopologyProject,
} from "./topologyEvidence";

// The model may only see known aliases and structured configuration facts.
// Never pass names, documents, observation text, raw CLI, or free-form findings.
const idPattern = /^(?:SW|R|FW|AP|PC|SRV|DEV|WAN)[1-9]\d{0,2}$/;
const only = (value: unknown, pattern: RegExp) =>
  typeof value === "string" && pattern.test(value) ? value : "";
const num = (n: unknown) =>
  Number.isSafeInteger(n) && Number(n) >= 0 ? String(n) : "";
const port = (v: unknown) =>
  only(
    v,
    /^(?:(?:Fa|Gi|Te|Eth|Se|Po|Vlan|Loopback|FastEthernet|GigabitEthernet|TenGigabitEthernet|Serial|Ethernet|Port-channel|Port|Switch|USB|Coaxial|Modem|Fiber) ?\d{1,4}(?:\/\d{1,4}){0,3}(?:\.\d{1,4})?|Backbone|Internet|Switch|PC|FastEthernet|Ethernet|GigabitEthernet|Serial|Server)$/i,
  );
const mode = (x: unknown) => only(x, /^(Trunk|Access|VLAN \d{1,4}|三层口)$/);
const network = (x: unknown) => only(x, /^(default|N\d{1,5}\/\d{1,2})$/);
const ip = (x: unknown) => only(x, /^IP\d{1,5}$/);
const rows = (...values: unknown[]) => values.filter(Boolean).join(" ");
const topic: Record<string, string> = {
  "GRAPH-cut": "设备中断时部分终端的有线路径可能受影响",
  "GRAPH-placement": "集中分支的设备同时接入终端，核实用途与隔离",
  "GRAPH-parallel": "并行线缆不能证明已形成聚合",
  "GRAPH-partial": "核对各线缆两端的聚合成员和逻辑口",
  "GRAPH-group": "核实聚合成员和断链切换",
  "GRAPH-pool": "核实 DHCP 地址池和客户端租约",
  "GRAPH-helper": "检查 DHCP 中继目标",
  "GRAPH-relay": "检查 DHCP 中继、地址池和回程路由",
  "IP-01": "接口地址与掩码需核对",
  "IP-02": "终端地址与掩码需核对",
  "IP-03": "网关与终端网段不匹配",
  "IP-04": "地址在多处出现，核实是否有意复用",
  "IP-05": "地址范围相交",
  "IP-06": "同一网段对应多个 VLAN",
  "RT-01": "路由目标边界需核对",
  "RT-02": "静态路由下一跳为本机",
  "RT-03": "静态路由涉及关闭接口",
  "RT-04": "下一跳需进一步解析",
  "RT-05": "出口与下一跳网段不同",
  "RT-06": "静态路由只指定以太网出口",
  "RT-07": "两台设备对同一目的路由互指",
  "RT-08": "核对动态路由的参与接口",
  "RT-09": "直连接口网段不同",
  "RT-10": "直连两端 OSPF 区域不同",
  "RUN-ROUTE-CHECK": "核对路由表中实际学到的前缀",
  "RUN-HSRP-CHECK": "核对 HSRP 主备状态",
  "RUN-NAT-CHECK": "核对 NAT 转换命中",
  "SIM-L3": "仿真中设备未通电或三层转发未启用",
  "SIM-OSPF-PEER": "仿真中 OSPF 对端子网不匹配",
  "SIM-DHCP-HSRP": "仿真中 DHCP 终端网关指向真实接口，核实是否应使用虚拟地址",
  "L2-01": "本征 VLAN 不同",
  "L2-02": "交换机端口模式不同",
  "L2-03": "Trunk 放行列表不同",
  "L2-04": "VLAN 候选上联受限",
  "JOINT-DIFF": "报告与工程记录存在差异",
  "PORT-OFF": "有线连接涉及 shutdown 端口",
  "AGG-MODE": "聚合模式无法协商",
  "AGG-ONE": "只识别到一端的聚合配置，需查对端",
  POOL: "DHCP 地址池范围或网关需核对",
};
function block(label: string, lines: string[], limit: number) {
  if (!lines.length) return "";
  let out = label + "\n";
  for (const line of lines) {
    if (line.length + out.length + 1 > limit) return out + "…其余省略\n";
    out += line + "\n";
  }
  return out;
}

// Keep rule references separate. A NAT list is not necessarily a traffic
// filter, and a source translation is not a public-facing service.
function serviceContext(
  project: TopologyProject,
  ids: Set<string>,
  focus: Set<string>,
  text: string,
) {
  if (
    !/ACL|访问控制|过滤|入站|发布|映射|端口转发|外网|公网|外部|外侧|院外|NAT|PAT|地址转换/i.test(
      text,
    )
  )
    return "";
  const p = project.packet;
  const lines: string[] = [];
  const relevant = (d: string) => ids.has(d) && (!focus.size || focus.has(d));
  for (const r of p.signals?.checks || []) {
    if (!relevant(r.device)) continue;
    const kinds = (r.nat || []).filter((v) =>
      only(v, /^(pat|dynamic|static)$/),
    );
    if (kinds.length) lines.push(rows(r.device, "NAT", kinds.join(",")));
  }
  const acl = text.match(/ACL\s*(\d{1,4})(?!\d)/i)?.[1];
  const filters = [...(p.signals?.filters || [])].sort(
    (a, b) =>
      Number(b.number === acl) - Number(a.number === acl) ||
      Number(b.nat) - Number(a.nat),
  );
  // Older saved reviews may list the rule used for translation but not
  // its other references. Never interpret that omission as an empty binding list.
  for (const r of p.signals?.egress || project.egress || []) {
    const id = "acl" in r && only(r.acl, /^[1-9]\d{0,3}$/);
    if (
      id &&
      relevant(r.device) &&
      !filters.some((f) => f.device === r.device && f.number === id)
    )
      lines.push(rows(r.device, "ACL", id, "NAT引用 绑定待查 另需核实"));
  }
  for (const r of filters) {
    if (!relevant(r.device)) continue;
    const binding = r.bindings?.find(
      (b) => port(b.port) && only(b.direction, /^(in|out)$/),
    );
    lines.push(
      rows(
        r.device,
        "ACL",
        only(r.number, /^[1-9]\d{0,3}$/) || "命名",
        r.nat === true ? "NAT引用" : "未见NAT引用",
        binding
          ? rows("接口", port(binding.port), binding.direction)
          : r.bindings?.length === 0
            ? "未见接口绑定"
            : "绑定待查",
        r.partial === false && r.defined === true && r.other === false
          ? "未见其他用途"
          : "另需核实",
      ),
    );
  }
  for (const r of p.signals?.publications || []) {
    if (!relevant(r.device)) continue;
    if (r.protocol === "ip") lines.push(rows(r.device, "静态映射 整地址"));
    else if (
      only(r.protocol, /^(tcp|udp)$/) &&
      [r.outsidePort, r.insidePort].every((n) => num(n) && n > 0 && n <= 65535)
    )
      lines.push(
        rows(
          r.device,
          "静态映射",
          r.protocol,
          "外端口",
          r.outsidePort,
          "内端口",
          r.insidePort,
        ),
      );
  }
  return block("服务与过滤配置摘录（不代表业务成功）", lines, 480);
}

const pairId = (a: string, b: string) => [a, b].sort().join("/");
function trialContext(
  project: TopologyProject & { faults?: (FaultStudy & { status?: string })[] },
  ids: Set<string>,
  focus: Set<string>,
  text: string,
  proofPairs: Set<string>,
) {
  if (
    !/断开|断线|断链|冗余|上联|备用|备份|接管|切换|故障|断电|HSRP|聚合/i.test(
      text,
    )
  )
    return "";
  const sim = project.packet.simulation;
  const trials =
    sim?.state === "completed"
      ? sim.stable === false
        ? []
        : sim.faults
      : project.faults?.filter((f) => f.status !== "需重测");
  const triple = (v: number[] | undefined, max: number) =>
    v?.length === 3 && v.every((n) => num(n) && n <= max) ? v.join("/") : "";
  const lines: string[] = [];
  for (const f of trials || []) {
    if (
      (focus.size && !focus.has(f.device) && !focus.has(f.peer)) ||
      ![f.device, f.peer, f.gateway, ...f.sources].every((d) => ids.has(d)) ||
      !f.sources.length ||
      f.sources.length > 5 ||
      !port(f.port) ||
      !port(f.remote)
    )
      continue;
    const count = 4 * f.sources.length;
    const replies = triple(f.replies, count);
    if (!replies) continue;
    if (f.kind === "hsrp" && f.action === "power") {
      if (f.active?.length === 3 && f.active[0] === f.gateway)
        lines.push(
          rows(
            f.device,
            "HSRP 主网关断电仿真",
            f.gateway,
            "组",
            num(f.group),
            "Active",
            f.active.map((d) => (ids.has(d) ? d : "待核")).join("/"),
            "每阶段",
            count,
            "回复",
            replies,
          ),
        );
      continue;
    }
    if (f.kind === "channel" && f.action === "link") {
      const joined = triple(f.joined, 512);
      if (joined)
        lines.push(
          rows(
            f.device,
            "聚合成员断线仿真",
            port(f.port),
            f.peer,
            port(f.remote),
            "入组数",
            joined,
            "每阶段",
            count,
            "回复",
            replies,
          ),
        );
      continue;
    }
    if (f.kind !== "uplink" || f.action !== "link") continue;
    const control = triple(f.control, 4);
    if (
      f.alternate &&
      ids.has(f.alternate) &&
      port(f.altPort) &&
      port(f.altRemote)
    ) {
      proofPairs.add(pairId(f.device, f.peer));
      proofPairs.add(pairId(f.device, f.alternate));
      proofPairs.add(pairId(f.alternate, f.gateway));
    }
    lines.push(
      rows(
        f.device,
        "断线仿真",
        port(f.port),
        f.peer,
        port(f.remote),
        f.alternate &&
          ids.has(f.alternate) &&
          port(f.altPort) &&
          port(f.altRemote) &&
          rows("另一路", port(f.altPort), f.alternate, port(f.altRemote)),
        num(f.vlan) && "VLAN " + num(f.vlan),
        "网关",
        f.gateway,
        "每阶段",
        count,
        "回复",
        replies,
        control && "同段对照 " + control,
      ),
    );
  }
  return block("独立仿真（正常/故障/恢复，非实测）", lines, 500);
}

// Keep the selected check and traffic sample together, ahead of the large
// port and routing tables. Only the rule code, never its free text, is sent.
function egressContext(
  project: TopologyProject & { patStudy?: PatStudy },
  findings: TopologyFinding[],
  ids: Set<string>,
  focus: Set<string>,
  requested: Set<number>,
  text: string,
) {
  const { packet: p, exitPolicy: policy } = project;
  const alias = (d?: string) => (d && ids.has(d) ? d : "");
  const selected = findings.find(
    (f) =>
      /^EGRESS-(MISSING|DIRECTION|ACL|PATH|RETURN|REPLY|CHECK)$/.test(
        f.rule || "",
      ) &&
      f.title &&
      text.includes(f.title) &&
      (!focus.size || f.devices.some((id) => focus.has(id))),
  );
  if (
    !selected &&
    !/(?:^|[^a-z])(?:nat|pat|napt)(?![a-z])|出网|上网|外网|公网|地址转换|转换表|访问互联网|入站|发布|端口映射|ACL/i.test(
      text,
    )
  )
    return "";
  const lines: string[] = [];
  if (only(policy, /^(local|upstream|routed)$/))
    lines.push("出网策略 " + policy);
  const edge = alias(selected?.devices[0]);
  const client = alias(selected?.devices.find((id) => /^(PC|SRV)/.test(id)));
  if (selected && edge)
    lines.push(rows(edge, "出网复核", selected.rule, client));
  const sim = p.simulation;
  const trial = sim?.state === "completed" ? sim.pat : project.patStudy;
  if (
    trial &&
    alias(trial.device) &&
    (!edge || edge === trial.device) &&
    (!focus.size || focus.has(trial.device) || edge === trial.device) &&
    !(sim?.state === "completed" && sim.stable === false)
  ) {
    const compared = trial.samples.filter(
      (r) =>
        alias(r.source) &&
        alias(r.target) &&
        r.source !== r.target &&
        (r.protocol === "icmp" || r.protocol === "http") &&
        (!client || r.source === client) &&
        typeof r.reply === "boolean",
    );
    if (
      compared.length &&
      compared.length <= 12 &&
      new Set(compared.map((r) => [r.source, r.target, r.protocol].join("/")))
        .size === compared.length
    )
      lines.push(
        rows(
          trial.device,
          "停用PAT仿真",
          "原有转换及回复",
          compared.length,
          "停用后仍有回复",
          String(compared.filter((r) => r.reply).length),
        ),
      );
  }
  // Saved reviews omit the full simulation. Recover its bounded, alias-only
  // probe records without sending any review title, result prose or report.
  const probes =
    sim?.state === "completed"
      ? sim.nat || []
      : (project.egress || []).flatMap((e) =>
          (e.probes || []).map((r) => ({ ...r, device: e.device })),
        );
  const weight = (d?: string) => (d && (client === d || focus.has(d)) ? 1 : 0);
  const sourceScore = (s: {
    sample?: string;
    missed?: string;
    vlan?: number;
  }) =>
    2 * (weight(s.sample) + weight(s.missed)) +
    Number(!!s.vlan && requested.has(s.vlan));
  const exits = (p.signals?.egress || [])
    .filter((e) => alias(e.device) && (!edge || edge === e.device))
    .map((e) => ({
      ...e,
      sources: [...(e.sources || [])].sort(
        (a, b) => sourceScore(b) - sourceScore(a),
      ),
    }))
    .sort(
      (a, b) =>
        weight(b.device) - weight(a.device) ||
        sourceScore(b.sources[0] || {}) - sourceScore(a.sources[0] || {}),
    );
  for (const e of exits.slice(0, 4)) {
    lines.push(
      rows(
        e.device,
        "出口候选",
        only(e.reason, /^(wan|serial|public|nat|default|edge)$/),
        "内侧",
        port(e.inside) || "待查",
        "外侧",
        port(e.outside) || "待查",
        alias(e.peer),
        "方向",
        only(e.direction, /^(match|reversed|unknown)$/),
        only(e.acl, /^\d{1,5}$/) && "ACL " + e.acl,
        e.wide && "含全源匹配",
        e.omitted && "部分网段省略",
      ),
    );
  }
  for (const r of probes
    .filter(
      (r) =>
        alias(r.device) &&
        alias(r.source) &&
        alias(r.target) &&
        (!edge || edge === r.device) &&
        (!client || client === r.source),
    )
    .sort(
      (a, b) =>
        weight(b.source) - weight(a.source) ||
        weight(b.device) - weight(a.device),
    )
    .slice(0, 3)) {
    lines.push(
      rows(
        r.device,
        "独立仿真",
        r.source,
        "→",
        r.target,
        only(r.protocol, /^(icmp|http)$/i).toLowerCase(),
        r.via ? "经过候选出口" : "未见经过候选出口",
        only(
          r.status,
          /^(translated_reply|translated_only|reply_only|unverified|incomplete)$/,
        ),
      ),
    );
  }
  for (const e of exits.slice(0, 4))
    for (const s of e.sources.slice(0, 4)) {
      lines.push(
        rows(
          e.device,
          "出网样本",
          alias(s.sample),
          network(s.net),
          num(s.vlan) && "VLAN " + num(s.vlan),
          "网关",
          alias(s.gateway) || "待查",
          "去程",
          only(s.route, /^(candidate|bypass)$/) || "待查",
          "回程",
          only(s.back, /^(candidate|bypass)$/) || "待查",
          "源匹配",
          only(s.coverage, /^(all|some|none|unknown)$/),
          s.coverage !== "unknown" &&
            num(s.total) &&
            num(s.matched ?? 0) + "/" + num(s.total),
          alias(s.missed) && "未匹配 " + alias(s.missed),
          s.path?.length &&
            s.path.every(alias) &&
            "候选路径 " + s.path.join("→"),
        ),
      );
    }
  return block("出口核对（仅已读样本，候选路径与仿真均非实测）", lines, 850);
}

// Only add evidence for the selected device. A missing interface in a
// truncated prompt cannot be treated as an unconfigured port.
function relatedEvidence(
  p: Packet,
  ids: Set<string>,
  primary: string[],
  cables: Packet["cables"],
  proofPairs: Set<string>,
) {
  if (!primary.length || !p.signals) return "";
  const related: string[] = [];
  const ports = p.signals.ports || [];
  const addresses = new Map(
    ports
      .filter(
        (r) =>
          ids.has(r.device) &&
          port(r.port) &&
          ip(r.address) &&
          network(r.net) &&
          !r.shutdown &&
          !r.badMask &&
          !r.boundary &&
          !r.isolated &&
          !r.group,
      )
      .map((r) => [r.device + "/" + r.port, r]),
  );
  for (const h of p.signals.hosts || []) {
    if (
      !primary.includes(h.device) ||
      h.dhcp !== false ||
      h.gatewayOK !== false ||
      !network(h.net) ||
      !ip(h.address) ||
      !ip(h.gateway)
    )
      continue;
    const wires = cables.filter((c) => c.a === h.device || c.b === h.device);
    if (wires.length !== 1) continue;
    const wire = wires[0];
    const [sw, remote, access] =
      wire.a === h.device
        ? [wire.b, wire.pb, wire.mb]
        : [wire.a, wire.pa, wire.ma];
    const vid = /^VLAN ([1-9]\d{0,3})$/.exec(access)?.[1];
    if (!vid || Number(vid) > 4094 || !port(remote) || !sw.startsWith("SW"))
      continue;
    const svi = addresses.get(sw + "/Vlan" + vid);
    if (!svi || svi.net === h.net) continue;
    related.push(
      rows(h.device, "接入对照", sw, remote, "VLAN", vid, "接口网段", svi.net),
    );
  }
  // If two /30 networks are crossed, show both peers. If only one side
  // has an address, keep the adjacent cable as a clue, not a diagnosis.
  const ends = p.cables.flatMap((c) => {
    if (!ids.has(c.a) || !ids.has(c.b) || !port(c.pa) || !port(c.pb)) return [];
    const a = addresses.get(c.a + "/" + c.pa),
      b = addresses.get(c.b + "/" + c.pb);
    if (a?.net === b?.net) return [];
    return [
      [c.a, c.pa, a?.net, c.b, c.pb, b?.net],
      [c.b, c.pb, b?.net, c.a, c.pa, a?.net],
    ] as const;
  });
  const seen = new Set<string>();
  for (const [d, a, n1, peer, b, n2] of ends) {
    if (!primary.includes(d) && !primary.includes(peer)) continue;
    if (!n1?.endsWith("/30") || !n2?.endsWith("/30")) continue;
    const partners = ends.filter(
      ([id, other, n3, far, , n4]) =>
        id === d &&
        a !== other &&
        far !== peer &&
        n4 === n1 &&
        (!n3 || n3 === n2),
    );
    if (partners.length !== 1) continue;
    const [, c, n3, far, f] = partners[0];
    const key = [d, ...[a, c].sort()].join(":");
    if (seen.has(key)) continue;
    seen.add(key);
    proofPairs.add(pairId(d, peer));
    proofPairs.add(pairId(d, far));
    related.push(
      rows(
        d,
        "互联对照",
        a,
        n1,
        "连接",
        peer,
        b,
        n2,
        "另口",
        c,
        n3 || "网段待查",
        "连接",
        far,
        f,
        n1,
      ),
    );
  }
  return block("接线与接口网段对照（仅为工程记录）", related, 500);
}

export function guideSelection(
  project: TopologyProject | undefined,
  selected: string[],
  text: string,
  cableIndex?: number,
) {
  const p = project?.packet;
  if (!project || !p || !selected.length) return "";
  const ids = new Set(
    p.devices.map((d) => d.id).filter((id) => idPattern.test(id)),
  );
  const all = selected.length === 1 && selected[0] === "*";
  if (!all && selected.some((id) => !ids.has(id))) return "";
  const cable =
    cableIndex != null && Number.isInteger(cableIndex)
      ? p.cables[cableIndex]
      : undefined;
  if (cableIndex != null && (!cable || !ids.has(cable.a) || !ids.has(cable.b)))
    return "";
  if (cable && !all && selected.some((id) => id !== cable.a && id !== cable.b))
    return "";
  const primary = [
    ...new Set(
      cable
        ? [
            ...selected.filter((id) => id === cable.a || id === cable.b),
            cable.a,
            cable.b,
          ]
        : all
          ? []
          : selected,
    ),
  ];
  const mentioned = (
    text.toUpperCase().match(/\b(?:SW|R|FW|AP|SRV|PC|WAN|DEV)\d+\b/g) || []
  ).filter((id) => ids.has(id));
  const path = physicalPath(p, primary);
  const focus = new Set([...primary, ...mentioned, ...path]);
  const rank = (a: string, b: string) =>
    Number(focus.has(a)) + Number(focus.has(b));
  const onPath = new Set(
    path.slice(1).map((id, i) => [id, path[i]].sort().join("/")),
  );
  const score = (c: Packet["cables"][number]) =>
    c === cable
      ? 10
      : onPath.has([c.a, c.b].sort().join("/"))
        ? 5
        : rank(c.a, c.b);
  const cables = p.cables
    .filter(
      (c) => ids.has(c.a) && ids.has(c.b) && (!focus.size || rank(c.a, c.b)),
    )
    .sort((a, b) => score(b) - score(a));
  const adjacent = new Set(cables.flatMap((c) => [c.a, c.b]));
  const weight = (id: string) =>
    primary.includes(id) ? 3 : focus.has(id) ? 2 : adjacent.has(id) ? 1 : 0;
  const relevant = (r: { device: string }) =>
    ids.has(r.device) && (!focus.size || focus.has(r.device));
  const adjacentPorts = new Set(
    cables.flatMap((c) => [c.a + "/" + c.pa, c.b + "/" + c.pb]),
  );
  const connected = (r: { device: string; port: string }) =>
    adjacentPorts.has(r.device + "/" + r.port);
  const important = (r: { device: string; port: string }) =>
    !!cable &&
    ((cable.a === r.device && cable.pa === r.port) ||
      (cable.b === r.device && cable.pb === r.port));
  const { roles, findings } = topologyEvidence(project);
  const devices = p.devices
    .filter((d) => ids.has(d.id) && (!focus.size || weight(d.id)))
    .sort((a, b) => weight(b.id) - weight(a.id));
  const signals = p.signals;
  // The student may ask about one SVI on two fully populated switches.
  // Prioritize both ends before applying the prompt size limits.
  const requested = new Set(
    Array.from(text.matchAll(/vlan\s*(\d{1,4})(?!\d)/gi), (m) => Number(m[1])),
  );
  const wanted = (line: string) => {
    const match = requested.size && /vlan\s*(\d{1,4})(?!\d)/i.exec(line);
    return !!match && requested.has(Number(match[1]));
  };
  const byVlan = (a: string, b: string) =>
    Number(wanted(b)) - Number(wanted(a));
  const selectedSVIs = (signals?.ports || []).filter(
    (r) => relevant(r) && port(r.port) && wanted(r.port),
  );
  const relayNotes = new Set<string>();
  for (const svi of selectedSVIs) {
    for (const helper of svi.helpers || []) {
      if (!ip(helper) || !network(svi.net)) continue;
      const servers = (signals?.ports || []).filter(
        (r) => ids.has(r.device) && ip(r.address) === helper,
      );
      for (const server of servers) {
        const pools = (signals?.pools || []).filter(
          (r) => r.device === server.device,
        );
        const matching = pools.filter(
          (r) => r.net === svi.net && r.enabled !== false,
        );
        const hint = matching.length
          ? "匹配池配置，仍需复核租约"
          : pools.length
            ? "已读池中未匹配此网段的可用池，请在目标上核实"
            : "地址池待核实";
        relayNotes.add(
          rows(
            server.device,
            "中继目标地址匹配",
            helper,
            svi.port,
            svi.net,
            hint,
          ),
        );
      }
    }
  }
  // Keep the local service chain in view, including configurations several
  // switches away. An alias match is a candidate, not proof of an active path.
  const hosts = (signals?.hosts || [])
    .filter((h) => relevant(h) || adjacent.has(h.device))
    .sort((a, b) => weight(b.device) - weight(a.device));
  const gateways = new Set(hosts.map((h) => ip(h.gateway)).filter(Boolean));
  const gatewayPorts = (signals?.ports || []).filter(
    (r) =>
      ids.has(r.device) &&
      (gateways.has(ip(r.address)) ||
        r.virtual?.some((v) => gateways.has(ip(v)))),
  );
  const relays = new Set(
    gatewayPorts.flatMap((r) => (r.helpers || []).map(ip).filter(Boolean)),
  );
  const relayTargets = (signals?.ports || []).filter(
    (r) => ids.has(r.device) && relays.has(ip(r.address)),
  );
  // Include the actual intermediate switches for short local gateway paths.
  // Extra lines are not counted as directly adjacent to the selected device.
  const candidates =
    primary.length === 1
      ? [...new Set(gatewayPorts.map((r) => r.device))]
          .filter((id) => id !== primary[0])
          .slice(0, 2)
          .map((id) => physicalPath(p, [primary[0], id]))
          .filter((path) => path.length > 2 && path.length <= 8)
      : [];
  for (const path of candidates) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      for (const wire of p.cables) {
        if (
          ((wire.a === a && wire.b === b) || (wire.b === a && wire.a === b)) &&
          !cables.includes(wire)
        )
          cables.push(wire);
      }
    }
  }
  const chain = [
    ...gatewayPorts
      .filter((r) => !relevant(r))
      .map((r) => {
        const options = [ip(r.address), ...(r.virtual || []).map(ip)].filter(
          (v) => gateways.has(v),
        );
        const others = (r.virtual || [])
          .map(ip)
          .filter((v) => v && !gateways.has(v));
        return rows(
          r.device,
          port(r.port),
          network(r.net),
          ip(r.address),
          "终端网关候选",
          options.join(","),
          others.length && "另有虚拟网关 " + others.join(","),
          r.helpers?.length &&
            "DHCP 中继 " + r.helpers.map(ip).filter(Boolean).join(","),
        );
      }),
    ...relayTargets.map((r) =>
      rows(r.device, "中继目标地址匹配", ip(r.address)),
    ),
  ];
  const addressQuestion = /网关|地址|\bip(?:v4)?\b|网段|掩码/i.test(text);
  const addressRank = (r: {
    device: string;
    address?: string;
    virtual?: string[];
  }) =>
    addressQuestion &&
    primary.includes(r.device) &&
    (ip(r.address) || r.virtual?.length)
      ? 1
      : 0;
  const ports = (signals?.ports || [])
    .filter((r) => (relevant(r) || connected(r)) && port(r.port))
    .sort(
      (a, b) =>
        Number(important(b)) - Number(important(a)) ||
        byVlan(a.port, b.port) ||
        addressRank(b) - addressRank(a) ||
        Number(!!b.group) - Number(!!a.group) ||
        weight(b.device) - weight(a.device),
    );
  const policy = (signals?.switchports || [])
    .filter(
      (r) =>
        (relevant(r) || connected(r)) &&
        port(r.port) &&
        ((r.shutdown && (r.port !== "Vlan1" || /vlan\s*1\b/i.test(text))) ||
          r.native ||
          r.allowed),
    )
    .sort((a, b) => Number(important(b)) - Number(important(a)));
  const interfaceLines = ports.map((r) =>
    rows(
      r.device,
      port(r.port),
      mode(r.setting),
      num(r.group) &&
        r.group &&
        only(r.mode, /^(active|passive|on|auto|desirable)$/)
        ? "channel-group " + r.group + " mode " + r.mode
        : "",
      ip(r.address),
      network(r.net),
      r.virtual?.length &&
        "虚拟网关 " + r.virtual.map(ip).filter(Boolean).join(","),
      r.shutdown && "shutdown",
      r.helpers?.length &&
        "DHCP 中继 " + r.helpers.map(ip).filter(Boolean).join(","),
    ),
  );
  const policyLines = policy.map((r) =>
    rows(
      r.device,
      port(r.port),
      r.trunk && "Trunk",
      r.native && num(r.native) && "Native VLAN " + r.native,
      r.allowed && "放行 " + only(r.allowed, /^(?:none|all|[0-9,-]{1,120})$/),
      r.shutdown && "shutdown",
    ),
  );
  const routing = [
    ...(signals?.speakers || [])
      .filter(relevant)
      .map((r) =>
        rows(
          r.device,
          only(r.protocol, /^(RIP|OSPF|EIGRP|BGP)$/),
          num(r.area) && "area " + r.area,
          r.ports?.slice(0, 8).map(port).filter(Boolean).join(","),
        ),
      ),
    ...(signals?.routes || [])
      .filter(
        (r) => relevant(r) || (r.net === "default" && adjacent.has(r.device)),
      )
      .sort(
        (a, b) =>
          Number(b.net === "default") - Number(a.net === "default") ||
          weight(b.device) - weight(a.device),
      )
      .map((r) =>
        rows(r.device, "静态路由", network(r.net), ip(r.hop), port(r.port)),
      ),
  ];
  const services = [
    ...hosts.map((h) =>
      rows(
        h.device,
        h.dhcp === true
          ? "DHCP 客户端"
          : h.dhcp === false
            ? "静态地址"
            : "地址方式待查",
        ip(h.address),
        network(h.net),
        ip(h.gateway) && "网关 " + h.gateway,
        h.gatewayOK === false && "网关与网段不符",
      ),
    ),
    ...(signals?.pools || [])
      .filter(
        (r) =>
          relevant(r) ||
          (ids.has(r.device) &&
            gateways.has(ip(r.gateway)) &&
            r.enabled !== false),
      )
      .map((r) =>
        rows(
          r.device,
          "DHCP 池",
          r.enabled === false
            ? "关闭"
            : r.enabled === true
              ? "开启"
              : "已见配置",
          network(r.net),
          ip(r.gateway) && "网关 " + r.gateway,
          ip(r.dns) && "DNS " + r.dns,
          r.rangeOK === false && "范围需核对",
        ),
      ),
    ...(signals?.checks || [])
      .filter((r) => ids.has(r.device))
      .flatMap((r) => [
        ...(relevant(r) &&
        (r.nat?.length || r.inside?.length || r.outside?.length)
          ? [
              rows(
                r.device,
                "NAT",
                r.nat?.map((v) => only(v, /^(static|dynamic|pat)$/)).join(","),
                "内侧",
                r.inside?.map(port).join(","),
                "外侧",
                r.outside?.map(port).join(","),
              ),
            ]
          : []),
        ...(r.standby || [])
          .filter((g) => relevant(r) || gateways.has(ip(g.vip)))
          .map((g) =>
            rows(
              r.device,
              "HSRP",
              port(g.port),
              "组",
              num(g.group),
              ip(g.vip),
              "优先级",
              num(g.priority),
              g.preempt && "抢占",
            ),
          ),
      ]),
  ];
  const review = findings
    .filter(
      (f) =>
        f.rule &&
        Object.hasOwn(topic, f.rule) &&
        f.devices.some((id) => ids.has(id) && (!focus.size || focus.has(id))),
    )
    .sort((a, b) =>
      cable
        ? Number(b.cableIndex === cableIndex) -
          Number(a.cableIndex === cableIndex)
        : 0,
    )
    .map((f) =>
      rows(
        f.devices
          .filter((id) => ids.has(id))
          .slice(0, 6)
          .join(" "),
        f.level,
        topic[f.rule!],
        only(f.ref, /^E\d+$/),
      ),
    );
  const sim = p.simulation;
  const model =
    sim?.state === "completed"
      ? [
          ...(sim.channels || [])
            .filter(relevant)
            .map((c) =>
              rows(
                c.device,
                "聚合组",
                num(c.group),
                "加入",
                num(c.joined) + "/" + num(c.members),
                "备用",
                num(c.reserve),
              ),
            ),
          ...(sim.routes || [])
            .filter(
              (r) =>
                relevant(r) &&
                (r.forwarding ||
                  signals?.speakers?.some((s) => s.device === r.device)),
            )
            .map((r) =>
              rows(
                r.device,
                "仿真路由条数 直连",
                num(r.connected),
                "静态",
                num(r.staticCount),
                "RIP",
                num(r.rip),
                "OSPF",
                num(r.ospf),
                "EIGRP",
                num(r.eigrp),
              ),
            ),
          ...(sim.standby || [])
            .filter(
              (r) =>
                relevant(r) || (ids.has(r.device) && gateways.has(ip(r.vip))),
            )
            .map((r) =>
              rows(
                r.device,
                "HSRP",
                port(r.port),
                "组",
                num(r.group),
                only(r.role, /^(Active|Standby|Init|Listen)$/),
                ip(r.vip),
              ),
            ),
          ...(sim.nat || [])
            .filter(relevant)
            .map((r) =>
              rows(
                r.device,
                "NAT",
                ids.has(r.source) && r.source,
                "→",
                ids.has(r.target) && r.target,
                only(
                  r.status,
                  /^(translated_reply|translated_only|reply_only|unverified|incomplete)$/,
                ),
              ),
            ),
          ...(sim.dhcp?.sample || [])
            .filter(
              (r) =>
                relevant(r) ||
                adjacent.has(r.device) ||
                (r.server && focus.has(r.server) && ids.has(r.device)),
            )
            .map((r) =>
              rows(
                r.device,
                "DHCP",
                r.conflict
                  ? "疑似地址冲突"
                  : r.status === "verified" && ids.has(r.server)
                    ? "绑定一致 " + r.server
                    : r.status === "bound"
                      ? "仅客户端有租约"
                      : "未核实",
                r.dora && "完成四步交换",
              ),
            ),
        ]
      : [];
  // Promote the selected device's address records before the evidence cap.
  // A local default-gateway line may contribute a known alias only.
  const attached = project as TopologyProject & {
    localAddresses?: Record<string, string>;
  };
  const ownAddressRows =
    addressQuestion && primary.length
      ? [
          ...primary.slice(0, 4).flatMap((id) =>
            excerpt(p, id).flatMap((line) => {
              const match =
                /^ip default-gateway ((?:\d{1,3}\.){3}\d{1,3})$/i.exec(line);
              if (!match) return [];
              const key = Object.entries(attached.localAddresses || {}).find(
                ([alias, literal]) => ip(alias) && literal === match[1],
              )?.[0];
              return key ? [rows(id, "默认网关", key)] : [];
            }),
          ),
          ...interfaceLines.filter((_, i) => addressRank(ports[i])),
          ...services
            .slice(0, hosts.length)
            .filter((_, i) => primary.includes(hosts[i].device)),
        ]
      : [];
  const head = [
    "Packet Tracer " +
      only(p.version, /^\d+(?:\.\d+){0,4}$/) +
      "，全网 " +
      p.devices.length +
      " 台设备，" +
      p.cables.length +
      " 条有线连接。未列出的状态未知。IP、网段为代号，不能用于命令。",
    primary.length
      ? "本轮主要设备 " +
        primary.slice(0, 48).join(" ") +
        (primary.length > 48 ? " …其余省略" : "")
      : "",
    cable
      ? "首条直连端口为本轮选中的线缆。"
      : primary.length === 2
        ? path.length
          ? "有线候选路径 " +
            path.slice(0, 36).join(" → ") +
            (path.length > 36 ? " …其余省略" : "") +
            "。不能据此判断实际转发。"
          : "已读有线连接中未找到两者的候选路径。无线关联与实际连通性待查。"
        : "",
    ...candidates.map(
      (path) => "到网关的有线候选路径 " + path.join(" → ") + "，尚未验证转发。",
    ),
  ];
  // Keep the evidence's two wires in view even if the student names only
  // the first switch. Never promote a peer to the conversation's focus.
  const proofPairs = new Set<string>();
  const relationships = relatedEvidence(p, ids, primary, cables, proofPairs);
  const trials = trialContext(project, ids, focus, text, proofPairs);
  const proofCables = proofPairs.size
    ? p.cables.filter(
        (c) => ids.has(c.a) && ids.has(c.b) && proofPairs.has(pairId(c.a, c.b)),
      )
    : [];
  const evidenceCables = proofCables.length
    ? [...new Set([...(cable ? [cable] : []), ...proofCables, ...cables])]
    : cables;
  return [
    ...head,
    block("本机地址记录", ownAddressRows, 1050),
    relationships,
    serviceContext(project, ids, focus, text),
    trials,
    egressContext(project, findings, ids, focus, requested, text),
    block(
      "设备与配置线索（分层为连接关系推测）",
      devices.map((d) =>
        rows(
          d.id,
          only(
            d.kind,
            /^(交换机|三层交换机|路由器|无线路由器|防火墙|无线AP|终端|笔记本|打印机|IP电话|服务器|广域网云|其他)$/,
          ),
          roles[d.id],
          ...(d.features || []).map((v) =>
            only(
              v,
              /^(三层转发|静态路由|DHCP地址池|RIP|OSPF|EIGRP|BGP|ACL|链路聚合|Trunk)$/,
            ),
          ),
          d.vlans?.length &&
            "VLAN " +
              d.vlans.slice(0, 18).map(num).filter(Boolean).join(",") +
              (d.vlans.length > 18 ? "…" : ""),
        ),
      ),
      980,
    ),
    block(
      "直连端口（物理连接不证明链路已工作）",
      evidenceCables.map((c) =>
        rows(
          c.a,
          port(c.pa) || "端口待查",
          mode(c.ma),
          "—",
          c.b,
          port(c.pb) || "端口待查",
          mode(c.mb),
          only(c.media, /^(铜缆|光纤|串口)$/),
        ),
      ),
      1400,
    ) || "直连端口未提取到",
    block("工程核对线索", review, 460),
    block(
      "接口摘录",
      [
        ...interfaceLines.filter((line) => !ownAddressRows.includes(line)),
        ...policyLines,
        ...chain,
      ],
      1040,
    ),
    block("路由配置摘录（未验证路由表）", routing.sort(byVlan), 430),
    block(
      "地址和服务配置",
      [
        ...relayNotes,
        ...services
          .filter((line) => !ownAddressRows.includes(line))
          .sort(byVlan),
      ],
      480,
    ),
    block(
      "独立仿真样本（非 Packet Tracer 实测，未核实不等于故障）",
      [...new Set<string>(model)].sort(byVlan),
      500,
    ),
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 6000);
}

export function guideContext(
  p: Packet | undefined,
  target: string,
  text: string,
) {
  return guideSelection(
    p ? { packet: p } : undefined,
    target ? [target] : [],
    text,
  );
}

// Substitute once. Do not cascade if a display name is also another ID.
export function guideQuestion(
  text: string,
  names: Record<string, string> | undefined,
  selected: string,
) {
  if (!names) return text;
  const byName = new Map<string, string[]>();
  for (const [id, name] of Object.entries(names)) {
    if (!name?.trim()) continue;
    const normalized = name.toUpperCase();
    const list = byName.get(normalized) || [];
    list.push(id);
    byName.set(normalized, list);
  }
  if (!byName.size) return text;
  const pattern = [...byName.keys()]
    .sort((a, b) => b.length - a.length)
    .map(
      (n) =>
        (/^[a-z0-9_]/i.test(n) ? "(?<![a-zA-Z0-9_])" : "") +
        n.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&") +
        (/[a-z0-9_]$/i.test(n) ? "(?![a-zA-Z0-9_])" : ""),
    )
    .join("|");
  return text.replace(new RegExp(pattern, "gi"), (name) => {
    const key = name.toUpperCase();
    const matches = byName.get(key)!;
    // A service word the student typed may also name a server. Keep the
    // question's meaning while replacing the display name with its alias.
    const tag = /^(?:WEB|HTTP|网站|网页)$/.test(key)
      ? "（网站）"
      : /^(?:SMTP|EMAIL|邮件)$/.test(key)
        ? "（邮件）"
        : "";
    if (matches.includes(selected)) return selected + tag;
    if (key === selected) return selected;
    if (
      matches.length !== 1 ||
      (Object.hasOwn(names, key) && matches[0] !== key)
    )
      throw Error(
        "设备名「" +
          name +
          "」有多个对应项，请在上方选定设备，并用“这台设备”提问。",
      );
    return matches[0] + tag;
  });
}
