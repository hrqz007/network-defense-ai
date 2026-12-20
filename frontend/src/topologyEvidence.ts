import type { Packet } from "./packet";

export type TopologyProject = {
  packet: Packet;
  exitPolicy?: "auto" | "local" | "upstream" | "routed";
  egress?: Array<{
    device: string;
    probes?: Array<{
      source: string;
      target: string;
      protocol: string;
      via: boolean;
      status?: string;
    }>;
  }>;
  names?: Record<string, string>;
  overview?: any;
  findings?: any[];
  lessons?: any[];
};
const priority = { 问题: 4, 风险: 3, 待验证: 2, 通过: 1 };
export type TopologyLevel = keyof typeof priority;
export type TopologyFinding = {
  devices: string[];
  cableIndex?: number;
  title: string;
  evidence: string;
  verify: string;
  source: string;
  level: TopologyLevel;
  ref?: string;
  rule?: string;
};

function neighbors(p: Packet) {
  const adj = new Map(p.devices.map((d) => [d.id, new Set<string>()]));
  for (const { a, b } of p.cables) {
    if (a === b || !adj.has(a) || !adj.has(b)) continue;
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  }
  return adj;
}

// Match the conservative layering criteria in app/topology.py. Count peers,
// not wires. A dual uplink alone is not two independent access branches.
function inferRoles(p: Packet) {
  const adj = neighbors(p);
  const roles: Record<string, string> = {};
  const switches = [...adj.keys()].filter((id) => id.startsWith("SW"));
  const leaves = new Set<string>(),
    distribution = new Set<string>();
  for (const id of switches) {
    const near = [...adj.get(id)!];
    const access = near.some((n) => /^(PC|AP)/.test(n));
    roles[id] = access ? "接入层" : "待核实";
    if (access && near.filter((n) => n.startsWith("SW")).length === 1)
      leaves.add(id);
  }
  for (const id of switches) {
    if ([...adj.get(id)!].filter((n) => leaves.has(n)).length >= 2) {
      distribution.add(id);
      roles[id] = "汇聚层";
    }
  }
  for (const id of switches) {
    if (
      !distribution.has(id) &&
      [...adj.get(id)!].filter((n) => distribution.has(n)).length >= 2
    )
      roles[id] = "核心层";
  }
  return roles;
}

// A shortest *wired candidate*, never a routing decision or proof of delivery.
export function physicalPath(packet: Packet, selected: string[]) {
  const [from, to] = selected;
  if (selected.length !== 2 || from === to) return [];
  const adj = neighbors(packet);
  if (!adj.has(from) || !adj.has(to)) return [];
  const queue = [from],
    parent = new Map([[from, ""]]);
  for (const id of queue) {
    if (id === to) {
      const path: string[] = [];
      for (let v = id; v; v = parent.get(v)!) path.push(v);
      return path.reverse();
    }
    if (id !== from && !/^(SW|R|FW)\d+$/.test(id)) continue;
    for (const n of adj.get(id)!) {
      if (parent.has(n)) continue;
      parent.set(n, id);
      queue.push(n);
    }
  }
  return [];
}

const portKey = (id: string, port: string) =>
  id + "/" + port?.toLowerCase().replaceAll(" ", "");
const bundleVerify =
  "在两端查看 show etherchannel summary，核对协议、成员的 P 标记和逻辑口状态。";
const dhcpVerify =
  "重新取址，对照终端租约与服务器分配记录，再查网关、DNS 和中继。";
const routeVerify =
  "对照 show ip route 中的目标前缀、下一跳和回程路由，再测试跨网段访问。";

// Saved review results can name several devices (including path examples).
// Do not infer a bad cable from co-occurrence or mark every sample as faulty.
function reviewCable(p: Packet, f: TopologyFinding) {
  if (
    f.devices.length !== 2 ||
    !/^(L2-0[123]|RT-09|RT-10|SIM-OSPF-PEER|GRAPH-placement)$/.test(
      f.rule || "",
    )
  )
    return;
  const pairs = p.cables
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => f.devices.includes(c.a) && f.devices.includes(c.b));
  if (pairs.length === 1) return pairs[0].i;
  const words = new Set(
    f.evidence.match(/\b(?:SW|FW|R)\d+ [A-Za-z][A-Za-z0-9/.-]*\b/g),
  );
  const matching = pairs.filter(
    ({ c }) =>
      c.pa &&
      c.pb &&
      words.has(c.a + " " + c.pa) &&
      words.has(c.b + " " + c.pb),
  );
  if (matching.length === 1) return matching[0].i;
}

function localChecks(p: Packet, add: (finding: TopologyFinding) => void) {
  const s = p.signals;
  const ports = new Map(
    (s?.ports || []).map((r) => [portKey(r.device, r.port), r]),
  );
  const settings = new Map(
    (s?.switchports || []).map((r) => [portKey(r.device, r.port), r]),
  );
  const areas = new Map<string, Set<number>>();
  for (const r of s?.speakers || []) {
    if (r.protocol !== "OSPF" || r.area == null) continue;
    for (const iface of r.ports || []) {
      const key = portKey(r.device, iface);
      if (!areas.has(key)) areas.set(key, new Set());
      areas.get(key)!.add(r.area);
    }
  }
  function end(id: string, port: string, mode: string) {
    const key = portKey(id, port),
      phy = ports.get(key),
      policy = settings.get(key);
    const po = phy?.group ? portKey(id, "Port-channel" + phy.group) : "";
    const logical = settings.get(po);
    return {
      phy,
      shutdown:
        phy?.shutdown ||
        policy?.shutdown ||
        logical?.shutdown ||
        ports.get(po)?.shutdown,
      mode: logical?.trunk || policy?.trunk ? "Trunk" : phy?.setting || mode,
      native: logical?.native || policy?.native,
      net: phy?.net,
      areas: areas.get(key),
    };
  }
  p.cables.forEach((c, cableIndex) => {
    const a = end(c.a, c.pa, c.ma),
      b = end(c.b, c.pb, c.mb);
    const pair = `${c.a} ${c.pa || "端口待查"} ↔ ${c.b} ${c.pb || "端口待查"}`;
    function risk(
      rule: string,
      title: string,
      fact: string,
      verify: string,
      level: TopologyLevel = "风险",
    ) {
      add({
        rule,
        level,
        title,
        devices: [c.a, c.b],
        cableIndex,
        evidence: pair + "。" + fact,
        verify,
        source: "工程配置",
      });
    }
    if (a.shutdown || b.shutdown)
      risk(
        "PORT-OFF",
        "连接涉及已关闭接口",
        [a.shutdown && c.a, b.shutdown && c.b].filter(Boolean).join("、") +
          " 物理口或对应聚合口配置了 shutdown。",
        "先确认是否预留，再用 show ip interface brief 核对接口状态。",
      );
    if (!a.shutdown && !b.shutdown && a.net && b.net && a.net !== b.net)
      risk(
        "RT-09",
        "直连接口的地址范围不同",
        `两端分别为 ${a.net} 和 ${b.net}。`,
        "核对接口地址、掩码与直连邻居，再检查路由。",
      );
    if (
      !a.shutdown &&
      !b.shutdown &&
      a.net &&
      a.net === b.net &&
      a.areas &&
      b.areas &&
      [...a.areas].every((area) => !b.areas!.has(area))
    )
      risk(
        "RT-10",
        "直连两端 OSPF 区域不同",
        `两端对应区域分别为 ${[...a.areas]} 和 ${[...b.areas]}。`,
        "若应建立邻接，核对 show ip ospf interface 和 show ip ospf neighbor。",
      );
    if (!c.a.startsWith("SW") || !c.b.startsWith("SW")) return;
    const trunk =
      "在两端执行 show interfaces trunk，核对本征 VLAN 和放行列表。";
    if (
      a.mode === "Trunk" &&
      b.mode === "Trunk" &&
      a.native &&
      b.native &&
      a.native !== b.native
    )
      risk(
        "L2-01",
        "Trunk 本征 VLAN 不同",
        `两端分别为 VLAN ${a.native} 和 VLAN ${b.native}。`,
        trunk,
      );
    if (
      (a.mode === "Trunk" && b.mode === "Access") ||
      (b.mode === "Trunk" && a.mode === "Access")
    )
      risk(
        "L2-02",
        "交换机互联端口模式不同",
        `两端分别为 ${a.mode} 和 ${b.mode}。`,
        trunk,
      );
    // A saved VLAN assignment can coexist with a previously negotiated
    // trunk. It is a reason to check the intended mode, not proof of failure.
    if (
      c.a.startsWith("SW") &&
      c.b.startsWith("SW") &&
      ((a.mode === "Trunk" && /^VLAN \d+$/.test(b.mode)) ||
        (b.mode === "Trunk" && /^VLAN \d+$/.test(a.mode)))
    ) {
      risk(
        "L2-02",
        "交换机互联模式需核对",
        "两端分别记录为 " +
          a.mode +
          " 和 " +
          b.mode +
          "，请先确认设计是否要求双端 Trunk。",
        trunk,
        "待验证",
      );
    }
    const left = a.phy,
      right = b.phy;
    if (!left?.group && !right?.group) return;
    if (!left?.group || !right?.group) {
      risk(
        "AGG-ONE",
        "仅识别到一端的聚合成员",
        "需要核实对端是否也加入了聚合组。",
        bundleVerify,
        "待验证",
      );
      return;
    }
    // Group numbers are local. The modes, not equal group numbers, determine compatibility.
    const x = left.mode,
      y = right.mode;
    const protocol = (mode: string) =>
      ["active", "passive"].includes(mode)
        ? "LACP"
        : ["auto", "desirable"].includes(mode)
          ? "PAgP"
          : mode === "on"
            ? "静态"
            : "";
    if (
      protocol(x) &&
      protocol(y) &&
      (protocol(x) !== protocol(y) ||
        (x === y && ["passive", "auto"].includes(x)))
    )
      risk(
        "AGG-MODE",
        "聚合模式无法协商",
        `组 ${left.group} 为 ${x}，对端组 ${right.group} 为 ${y}。`,
        bundleVerify,
        "问题",
      );
  });
  for (const h of s?.hosts || []) {
    if (
      h.gatewayOK === false &&
      h.dhcp === false &&
      h.address &&
      h.net &&
      h.gateway
    )
      add({
        rule: "IP-03",
        level: "问题",
        title: "静态网关与终端网段不匹配",
        devices: [h.device],
        evidence: `${h.device} 的网关 ${h.gateway} 不在 ${h.net} 的可用范围。`,
        verify: "核对终端地址、掩码和所在 VLAN 的网关。",
        source: "工程配置",
      });
  }
  for (const pool of s?.pools || []) {
    if (
      pool.enabled === false ||
      (pool.type === "Server" && pool.enabled !== true)
    )
      continue;
    const reasons = [
      pool.gatewayOK === false && "网关超出可用范围",
      pool.collision && "分配范围包含网关或本机地址",
      pool.rangeOK === false && "分配范围与子网或容量不符",
    ].filter(Boolean);
    if (reasons.length)
      add({
        rule: "POOL",
        level: "风险",
        title: "DHCP 地址池需要核对",
        devices: [pool.device],
        evidence: `${pool.device} ${pool.net} ${reasons.join("，")}。`,
        verify: dhcpVerify,
        source: "工程配置",
      });
  }
}

function simulationChecks(
  project: TopologyProject,
  add: (finding: TopologyFinding) => void,
) {
  const p = project.packet,
    sim = p.simulation,
    source = "独立仿真";
  if (sim?.state !== "completed") {
    // An archived review only carries the reduced per-client rows.
    for (const lease of project.overview?.simulation?.leases || []) {
      add({
        source,
        level: lease.verified ? "通过" : "待验证",
        devices: [lease.device],
        title: "DHCP 租约核对",
        evidence: [lease.status, lease.path, lease.detail]
          .filter(Boolean)
          .join(" · "),
        verify: dhcpVerify,
      });
    }
    return;
  }
  const limited = sim.limited || sim.clipped || sim.truncated || !sim.stable;
  for (const t of sim.dhcp?.sample || []) {
    const pass = !t.conflict && t.status === "verified" && !!t.server;
    const status = t.conflict
      ? "疑似地址冲突"
      : pass
        ? `与 ${t.server} 的绑定一致`
        : t.status === "bound"
          ? "仅客户端有租约"
          : t.status === "unbound"
            ? "本轮未取址"
            : "未完成核验";
    add({
      source,
      level: pass ? "通过" : "待验证",
      title: "DHCP 租约核对",
      devices: [t.device],
      evidence: `${t.device} ${status}${t.dora ? "，观察到 DHCP 四步交换" : ""}。`,
      verify: dhcpVerify,
    });
  }
  for (const r of sim.routes || []) {
    const configured = new Set(
      (p.signals?.speakers || [])
        .filter((s) => s.device === r.device)
        .map((s) => s.protocol),
    );
    for (const [name, count] of [
      ["OSPF", r.ospf],
      ["RIP", r.rip],
      ["EIGRP", r.eigrp],
    ] as const) {
      if (!configured.has(name) || count !== 0) continue;
      add({
        source,
        level: "待验证",
        title: `未观察到 ${name} 学习路由`,
        devices: [r.device],
        evidence: `${r.device} 配置含 ${name}，采样未见该协议路由。先确认是否应有远端前缀。`,
        verify: routeVerify,
      });
    }
  }
  for (const c of sim.channels || []) {
    const all =
      c.up &&
      c.joined > 0 &&
      c.joined + (c.reserve || 0) === c.members &&
      !c.issues?.length;
    add({
      source,
      level: all ? "通过" : "待验证",
      title: "聚合成员核对",
      devices: [c.device],
      evidence: `${c.device} 组 ${c.group}，${c.members} 个成员中有 ${c.joined} 个加入，备用 ${c.reserve || 0} 个。`,
      verify: bundleVerify,
    });
  }
  const seen = new Set<string>();
  for (const t of sim.nat || []) {
    const pass = t.status === "translated_reply" && t.via;
    const key = t.device + "/" + pass;
    if (seen.has(key)) continue;
    seen.add(key);
    const result = pass
      ? "观察到转换和回复"
      : t.status === "translated_only"
        ? "只观察到地址转换"
        : t.status === "reply_only"
          ? "只观察到回复"
          : "未核实转换与回复";
    add({
      source,
      level: pass ? "通过" : "待验证",
      title: "NAT 流量样本",
      devices: [t.device],
      evidence: `${t.source} → ${t.target}，${t.device} ${result}。`,
      verify:
        "用指定内网主机访问外网，同时检查 show ip nat translations 和回程路由。",
    });
  }
  for (const r of sim.diagnostics || []) {
    const mismatch = /^(version|vip|group|timer)-mismatch$/.test(r.issue);
    if (
      !mismatch &&
      ![
        "no-live-peer",
        "interface-down",
        "invalid-vip-subnet",
        "vip-equals-local",
      ].includes(r.issue)
    )
      continue;
    add({
      source,
      level: mismatch && !limited ? "风险" : "待验证",
      title: "HSRP 组核对",
      devices: [r.device],
      evidence: `${r.device} ${r.port} 组 ${r.group}，仿真提示 ${r.issue}。`,
      verify:
        "在两端查看 show standby brief，核对组号、虚拟地址、主备状态与终端网关。",
    });
  }
}

export function topologyEvidence(project: TopologyProject) {
  const p = project.packet,
    roles = inferRoles(p);
  const ids = new Set(p.devices.map((d) => d.id));
  const issues: Record<string, TopologyLevel> = {};
  const cableIssues: Record<number, TopologyLevel> = {};
  const findings: TopologyFinding[] = [];
  for (const row of project.overview?.roles || []) {
    if (!["核心层", "汇聚层", "接入层", "待核实"].includes(row.name)) continue;
    for (const n of row.nodes || []) if (ids.has(n.id)) roles[n.id] = row.name;
  }
  function add(f: TopologyFinding) {
    f.devices = [...new Set(f.devices.filter((id) => ids.has(id)))];
    if (!f.devices.length || !Object.hasOwn(priority, f.level)) return;
    findings.push(f);
  }
  const checks = project.findings?.length
    ? project.findings
    : (project.overview?.cards || []).map((card) => ({
        ...card,
        origin: "整网分析",
        rule: "GRAPH-" + card.topic,
        level: card.risk
          ? "风险"
          : ["pool", "group", "relay"].includes(card.topic)
            ? "通过"
            : "待验证",
        verify: card.check,
      }));
  for (const row of checks) {
    if (!Array.isArray(row.devices)) continue;
    const primary = /^(GRAPH-cut|GRAPH-pool|IP-03|SIM-NAT|SIM-DHCP)$/.test(
      row.rule,
    );
    const finding: TopologyFinding = {
      devices: primary ? row.devices.slice(0, 1) : row.devices,
      level: row.level === "合理" ? "通过" : row.level,
      title: row.title,
      evidence: row.evidence || "",
      verify: row.verify || row.advice || "",
      ref: row.ref,
      source: row.origin || "工程点评",
      rule: row.rule,
    };
    finding.cableIndex = reviewCable(p, finding);
    add(finding);
  }
  const reviewed = new Set(
    findings.map((f) => [f.rule, f.devices[0], f.cableIndex].join("/")),
  );
  localChecks(p, (f) => {
    if (!reviewed.has([f.rule, f.devices[0], f.cableIndex].join("/"))) add(f);
  });
  simulationChecks(project, add);
  findings.sort((a, b) => priority[b.level] - priority[a.level]);
  for (const f of findings) {
    for (const id of f.devices) issues[id] ??= f.level;
    if (f.cableIndex != null) cableIssues[f.cableIndex] ??= f.level;
  }
  return { issues, cableIssues, roles, findings };
}

// Packet Tracer import IDs, IP aliases, and subnet aliases are assigned afresh
// each time. Never equate them across files. Match a unique original name and
// type only when an independently named neighbor and port also agree.
function identities(project: TopologyProject) {
  const byKey = new Map<string, string[]>(),
    keys = new Map<string, string>();
  for (const d of project.packet.devices) {
    const name = project.names?.[d.id]?.trim().toUpperCase();
    if (!name) continue;
    const key = JSON.stringify([d.kind, name]);
    keys.set(d.id, key);
    byKey.set(key, [...(byKey.get(key) || []), d.id]);
  }
  const unique = new Map<string, string>();
  for (const [key, ids] of byKey) if (ids.length === 1) unique.set(key, ids[0]);
  const links = new Map<
    string,
    { peer: string; port: string; remote: string; mode: string }[]
  >();
  for (const d of project.packet.devices) links.set(d.id, []);
  for (const c of project.packet.cables) {
    links.get(c.a)?.push({ peer: c.b, port: c.pa, remote: c.pb, mode: c.ma });
    links.get(c.b)?.push({ peer: c.a, port: c.pb, remote: c.pa, mode: c.mb });
  }
  return { keys, unique, links };
}

export function compareTopology(
  before: TopologyProject,
  after: TopologyProject,
) {
  const old = identities(before),
    current = identities(after);
  const matched = new Map<string, string>();
  const changes: { device: string; before: string; detail: string }[] = [];
  for (const [key, id] of current.unique) {
    const prior = old.unique.get(key);
    if (!prior) continue;
    const anchor = current.links.get(id)!.some((link) => {
      const peerKey = current.keys.get(link.peer);
      if (!peerKey || !current.unique.has(peerKey)) return false;
      return old.links
        .get(prior)!
        .some(
          (other) =>
            other.peer === old.unique.get(peerKey) &&
            ((other.port && other.port === link.port) ||
              (other.remote && other.remote === link.remote)),
        );
    });
    if (anchor) matched.set(id, prior);
  }
  const previous = new Map(before.packet.devices.map((d) => [d.id, d]));
  const reverse = new Map([...matched].map(([id, prev]) => [prev, id]));
  const same = new Map([...matched.keys()].map((id) => [id, id]));
  const switchports =
    before.packet.signals?.switchports && after.packet.signals?.switchports;
  const compact = (items: (string | number)[]) =>
    [...new Set(items)].sort().join("、");
  for (const d of after.packet.devices) {
    const prior = matched.get(d.id);
    if (!prior) continue;
    const a = previous.get(prior)!,
      details: string[] = [];
    function diff(label: string, from: string, to: string) {
      if (from !== to)
        details.push(`${label} ${from || "未见"} → ${to || "未见"}`);
    }
    diff("VLAN", compact(a.vlans || []), compact(d.vlans || []));
    diff("配置特征", compact(a.features || []), compact(d.features || []));
    const ends = (list: ReturnType<typeof identities>["links"], id: string) =>
      compact(
        list.get(id)!.map((l) => [l.port, l.mode].filter(Boolean).join(" ")),
      );
    diff("本端接线", ends(old.links, prior), ends(current.links, d.id));
    const signal = (p: Packet, id: string) =>
      compact([
        ...(p.signals?.ports || [])
          .filter((r) => r.device === id && r.group)
          .map((r) => `${r.port} 组 ${r.group} ${r.mode}`),
        ...(switchports ? p.signals!.switchports : [])
          .filter(
            (r) => r.device === id && (r.native || r.allowed || r.shutdown),
          )
          .map((r) =>
            [
              r.port,
              r.native && "本征 " + r.native,
              r.allowed && "放行 " + r.allowed,
              r.shutdown && "关闭",
            ]
              .filter(Boolean)
              .join(" "),
          ),
      ]);
    if (before.packet.signals?.ports && after.packet.signals?.ports)
      diff(
        "接口配置",
        signal(before.packet, prior),
        signal(after.packet, d.id),
      );
    const links = (
      project: ReturnType<typeof identities>,
      id: string,
      map: Map<string, string>,
    ) =>
      compact(
        project.links
          .get(id)!
          .filter((l) => map.has(l.peer))
          .map((l) => `${l.port}—${map.get(l.peer)} ${l.remote}`),
      );
    diff("已匹配对端", links(old, prior, reverse), links(current, d.id, same));
    if (details.length)
      changes.push({ device: d.id, before: prior, detail: details.join("。") });
  }
  return {
    matched: matched.size,
    ambiguous: after.packet.devices.length - matched.size,
    changes,
  };
}
