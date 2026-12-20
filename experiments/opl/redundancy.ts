/**
 * Read the OPL state without ticking or reconfiguring the student's model.
 * Only capabilities() operates a CLI, always on its own disposable networks.
 */
import { Network, type Port } from "./upstream/src/engine/network";
import { Switch } from "./upstream/src/engine/devices/switch";
import { Router } from "./upstream/src/engine/devices/router";
import { CliSession } from "./upstream/src/engine/cli/session";
import { runningConfig } from "./upstream/src/engine/cli/show";
import { child, kids, textAt, type XNode } from "./upstream/src/interop/xml";

const limits = [
  "这里只观察 OpenPacketLab 的物理链路和生成树状态。独立链路转发或阻塞不能证明聚合、邻居协商或成员接管。",
  "HSRP 主备、虚拟地址接管和业务恢复未由本引擎验证。模拟器能力缺口不计为学生配置错误。",
  "原工程按端口与线缆做静态校对。通道号只在本端有效，跨设备比较协商模式，不能仅因编号不同判错。",
];

const modes = ["active", "passive", "desirable", "auto", "on"] as const;
type Mode = (typeof modes)[number];

function portName(value: string): string {
  const m =
    /^(fa(?:stethernet)?|gi(?:gabitethernet)?|te(?:ngigabitethernet)?|(?:two|forty)gigabitethernet|ethernet|serial|se|port-channel|po|vlan|vl)\s*(\d{1,5}(?:\/\d{1,5}){0,3}(?:\.\d{1,4})?)$/i.exec(
      value.trim(),
    );
  if (!m) return "";
  const prefixes: Record<string, string> = {
    fa: "FastEthernet",
    gi: "GigabitEthernet",
    te: "TenGigabitEthernet",
    tw: "TwoGigabitEthernet",
    fo: "FortyGigabitEthernet",
    et: "Ethernet",
    se: "Serial",
    po: "Port-channel",
    vl: "Vlan",
  };
  return prefixes[m[1].slice(0, 2).toLowerCase()] + m[2];
}

function observe(net: Network) {
  const ids = new Map(
    [...net.devices.values()].map((d, i) => [
      d,
      /^pt\d{1,5}$/.test(d.id) ? d.id : "node" + i,
    ]),
  );
  const describe = (p: Port) => {
    const sw = p.device instanceof Switch ? p.device : undefined;
    const cfg = sw?.cfg.ports[p.name];
    return {
      device: ids.get(p.device),
      port: portName(p.name),
      up: p.isUp,
      group: cfg?.channelGroup ?? null,
      stp: sw && !cfg?.routed && sw.cfg.stp.enabled ? p.stpState : null,
    };
  };
  const ports = [...net.devices.values()].flatMap((d) =>
    d.ports
      .filter((p) => d instanceof Switch && d.cfg.ports[p.name]?.channelGroup)
      .map(describe),
  );
  const byPair = new Map<
    string,
    { a: ReturnType<typeof describe>; b: ReturnType<typeof describe> }[]
  >();
  for (const link of net.links.values()) {
    if (link.cable === "console") continue;
    const a = describe(link.a),
      b = describe(link.b);
    const key = [a.device, b.device].sort().join("/");
    const rows = byPair.get(key) || [];
    rows.push({ a, b });
    byPair.set(key, rows);
  }
  return {
    timeMs: net.time,
    ports,
    parallel: [...byPair.values()].filter((links) => links.length > 1),
    hsrpRoles: null,
    negotiatedBundles: null,
  };
}

type Trial = {
  device: string;
  command: string;
  accepted: boolean;
  error: string;
};
function cli(dev: Switch | Router, probes: Trial[]) {
  const session = new CliSession(dev);
  session.attach(() => {});
  session.mode = "priv";
  function issue(command: string, record = true) {
    const start = session.buffer.length;
    session.input(command);
    const error =
      session.buffer
        .slice(start)
        .match(
          /%\s*(?:Invalid|Incomplete|Ambiguous|Unrecognized|Unknown|Error|Command rejected)[^\n]*/i,
        )?.[0] || "";
    const outcome = { device: dev.id, command, accepted: !error, error };
    if (record) probes.push(outcome);
    else if (error)
      throw new Error("合成测试准备失败 " + command + " " + error);
    return outcome;
  }
  return { issue, close: () => session.detach() };
}

export function capabilities() {
  const probes: Trial[] = [];
  const test = new Network();
  const gateway = new Router("router", "ProbeR");
  const svi = new Switch("svi", "ProbeS", true, 2);
  test.add(gateway);
  test.add(svi);
  test.connect(gateway.ports[0], svi.ports[0], "straight");
  const hsrpConfig: Trial[] = [];
  for (const dev of [gateway, svi]) {
    const { issue, close } = cli(dev, probes);
    issue("configure terminal", false);
    issue(
      "interface " + (dev === gateway ? dev.ports[0].name : "Vlan1"),
      false,
    );
    issue(
      "ip address 192.0.2." + (dev === gateway ? "1" : "2") + " 255.255.255.0",
      false,
    );
    issue("no shutdown", false);
    for (const cmd of [
      "standby 1 ip 192.0.2.254",
      "standby 1 priority 110",
      "standby 1 preempt",
      "standby version 2",
    ]) {
      hsrpConfig.push(issue(cmd));
    }
    issue("end", false);
    issue("show standby brief");
    close();
  }
  // Compare accepted input with the engine's retained and serialized state.
  // Distinct group numbers let the test check each independent mode.
  const net = new Network();
  const sw = new Switch("left", "ProbeA", false, 6);
  const peer = new Switch("right", "ProbeB", false, 6);
  net.add(sw);
  net.add(peer);
  const { issue, close } = cli(sw, probes);
  issue("configure terminal", false);
  const roundTrip = modes.map((mode, i) => {
    const p = sw.ports[i];
    issue("interface " + p.name, false);
    const accepted = issue(
      "channel-group " + (i + 1) + " mode " + mode,
    ).accepted;
    const group = sw.cfg.ports[p.name]?.channelGroup ?? null;
    const savedMode =
      runningConfig(sw).match(
        new RegExp("channel-group " + (i + 1) + " mode (\\w+)", "i"),
      )?.[1] || null;
    return { mode, accepted, group, savedMode };
  });
  issue("interface Port-channel1");
  issue("end", false);
  for (const cmd of [
    "show etherchannel summary",
    "show lacp neighbor",
    "show pagp neighbor",
  ])
    issue(cmd);
  close();
  // Independent positive control: two live cables with consistent static
  // members. Observe whether OPL still treats them as separate STP ports.
  const pair = new Network();
  const a = new Switch("a", "SwitchA", false, 2),
    b = new Switch("b", "SwitchB", false, 2);
  for (const d of [a, b]) {
    pair.add(d);
    const terminal = cli(d, probes);
    terminal.issue("configure terminal", false);
    for (const p of d.ports.slice(0, 2)) {
      terminal.issue("interface " + p.name, false);
      terminal.issue("channel-group 1 mode on");
    }
    terminal.issue("end", false);
    terminal.close();
  }
  for (let i = 0; i < 2; i++) pair.connect(a.ports[i], b.ports[i], "crossover");
  pair.advance(75_000);
  const control = observe(pair);
  return {
    hsrp: {
      status: hsrpConfig.every((p) => !p.accepted)
        ? "unsupported"
        : "unverified",
      configAccepted: hsrpConfig.filter((x) => x.accepted).length,
      configTried: hsrpConfig.length,
    },
    etherChannel: {
      status: roundTrip.some((p) => p.accepted && p.mode !== p.savedMode)
        ? "lossy-configuration"
        : "unverified",
      modes: roundTrip,
      control,
    },
    probes,
    limits,
  };
}

type Member = { group: number; mode: Mode; shutdown: boolean };
type Gateway = {
  device: string;
  port: string;
  group: number;
  vip?: string;
  priority: number;
  preempt: boolean;
  track: boolean;
};
type Interface = {
  device: string;
  port: string;
  source: "running" | "startup";
  shutdown: boolean;
  version: number;
  real?: string;
  subnet?: string;
  gateways: Map<number, Gateway>;
  member?: Member;
};
function subnet(ip: string, mask: string) {
  const bytes = ip.split(".").map(Number),
    m = mask.split(".").map(Number);
  return bytes.map((b, i) => b & m[i]).join(".") + "/" + mask;
}

function compatibility(a: Mode, b: Mode) {
  if (a === "on" || b === "on") return a === b ? "static" : "mode-mismatch";
  const lacp = (m: Mode) => m === "active" || m === "passive";
  if (lacp(a) !== lacp(b)) return "mode-mismatch";
  if (lacp(a))
    return a === "active" || b === "active" ? "lacp-candidate" : "both-passive";
  return a === "desirable" || b === "desirable"
    ? "pagp-candidate"
    : "both-auto";
}

function original(root: XNode) {
  const pt = child(root, "PACKETTRACER5") ?? root.children[0];
  const xml = child(pt, "NETWORK");
  const records = new Map<string, Interface>();
  const ids = new Map<string, string>();
  let unmatchedLines = 0,
    standbyLines = 0,
    memberLines = 0;
  // Match the importer’s ptN identifiers, but keep the original interface
  // selectors: OPL may rename FastEthernet to GigabitEthernet in its model.
  kids(child(xml, "DEVICES"), "DEVICE").forEach((dev, index) => {
    const engine = child(dev, "ENGINE"),
      device = "pt" + index;
    for (const value of [String(index), textAt(engine, "SAVE_REF_ID")]) {
      if (value)
        ids.set(
          value,
          ids.has(value) && ids.get(value) !== device ? "" : device,
        );
    }
    const current = kids(child(engine, "RUNNINGCONFIG"), "LINE");
    const source = current.length ? "running" : "startup";
    let p: Interface | undefined;
    for (const line of current.length
      ? current
      : kids(child(engine, "STARTUPCONFIG"), "LINE")) {
      const s = line.text.trim().replace(/\s+/g, " ").toLowerCase();
      if (s.startsWith("interface ")) {
        const port = portName(s.slice(10));
        if (!port) {
          p = undefined;
          continue;
        }
        const key = device + ":" + port;
        p = records.get(key) ?? {
          device,
          port,
          source,
          shutdown: false,
          version: 1,
          gateways: new Map(),
        };
        records.set(key, p);
        continue;
      }
      if (/^(?:!|end|exit|router |line )/.test(s)) {
        p = undefined;
        continue;
      }
      if (s.startsWith("standby ")) standbyLines++;
      if (s.startsWith("channel-group ")) memberLines++;
      if (!p) {
        if (/^(?:standby |channel-group )/.test(s)) unmatchedLines++;
        continue;
      }
      if (s === "shutdown" || s === "no shutdown") {
        p.shutdown = s === "shutdown";
        continue;
      }
      const address =
        /^ip address ((?:\d{1,3}\.){3}\d{1,3}) ((?:\d{1,3}\.){3}\d{1,3})$/.exec(
          s,
        );
      if (address) {
        p.real = address[1];
        p.subnet = subnet(address[1], address[2]);
        continue;
      }
      if (s === "no ip address") {
        p.real = p.subnet = undefined;
        continue;
      }
      if (s.startsWith("channel-group ")) {
        const m =
          /^channel-group (\d{1,5}) mode (active|passive|auto|desirable|on)(?: non-silent)?$/.exec(
            s,
          );
        if (m)
          p.member = {
            group: Number(m[1]),
            mode: m[2] as Mode,
            shutdown: p.shutdown,
          };
        else unmatchedLines++;
        continue;
      }
      if (/^standby version [12]$/.test(s)) {
        p.version = Number(s.at(-1));
        continue;
      }
      if (!s.startsWith("standby ")) continue;
      const m =
        /^standby (?:(\d{1,4}) )?(ip|priority|preempt|track)(?: (.*))?$/.exec(
          s,
        );
      if (!m) {
        unmatchedLines++;
        continue;
      }
      const group = Number(m[1] || 0);
      const g: Gateway = p.gateways.get(group) ?? {
        device,
        port: p.port,
        group,
        priority: 100,
        preempt: false,
        track: false,
      };
      if (m[2] === "ip" && /^(?:\d{1,3}\.){3}\d{1,3}$/.test(m[3])) g.vip = m[3];
      if (m[2] === "priority" && /^\d{1,3}$/.test(m[3]))
        g.priority = Number(m[3]);
      if (m[2] === "preempt") g.preempt = true;
      if (m[2] === "track") g.track = true;
      p.gateways.set(group, g);
    }
  });
  const groups = new Map<string, { p: Interface; g: Gateway }[]>();
  const members = new Map<string, Interface>();
  for (const [key, p] of records) {
    if (p.member) members.set(key, p);
    for (const g of p.gateways.values()) {
      // Candidate only: the same VLAN and group can be reused in different sites.
      const segment = p.port.startsWith("Vlan") ? p.port : p.subnet || key;
      const id = segment + "#" + g.group;
      const nodes = groups.get(id) || [];
      nodes.push({ p, g });
      groups.set(id, nodes);
    }
  }
  const hsrp = Array.from(groups.values(), (nodes) => {
    const issues: string[] = [];
    const vips = new Set(nodes.map(({ g }) => g.vip).filter(Boolean));
    if (new Set(nodes.map(({ p }) => p.device)).size < 2)
      issues.push("peer-not-found");
    if (vips.size > 1) issues.push("vip-mismatch");
    if (nodes.some(({ g }) => !g.vip)) issues.push("vip-not-explicit");
    if (nodes.some(({ p }) => p.real && vips.has(p.real)))
      issues.push("vip-equals-interface");
    if (new Set(nodes.map(({ p }) => p.version)).size > 1)
      issues.push("version-mismatch");
    if (new Set(nodes.map(({ p }) => p.subnet).filter(Boolean)).size > 1)
      issues.push("subnet-mismatch");
    if (nodes.some(({ p }) => !p.real)) issues.push("missing-address");
    if (nodes.some(({ p }) => p.shutdown)) issues.push("shutdown");
    return {
      group: nodes[0].g.group,
      issues,
      peers: nodes.map(({ p, g }) => ({
        device: g.device,
        port: g.port,
        source: p.source,
        version: p.version,
        priority: g.priority,
        preempt: g.preempt,
        track: g.track,
        hasAddress: !!p.real,
        hasVirtual: !!g.vip,
        shutdown: p.shutdown,
      })),
    };
  });

  const endpoint = (device: string, port: string) => {
    const key = device + ":" + port;
    const p = records.get(key);
    return {
      device,
      port,
      source: p?.source ?? null,
      group: p?.member?.group ?? null,
      mode: p?.member?.mode ?? null,
      shutdown: p?.shutdown ?? null,
    };
  };
  const connected = new Set<string>();
  const channels = [];
  for (const link of kids(child(xml, "LINKS"), "LINK")) {
    const cable = child(link, "CABLE"),
      ports = kids(cable, "PORT");
    const left = ids.get(textAt(cable, "FROM")),
      right = ids.get(textAt(cable, "TO"));
    const lp = portName(ports[0]?.text || ""),
      rp = portName(ports[1]?.text || "");
    if (!left || !right || !lp || !rp) continue;
    const a = endpoint(left, lp),
      b = endpoint(right, rp);
    if (!a.mode && !b.mode) continue;
    connected.add(left + ":" + lp);
    connected.add(right + ":" + rp);
    const pairing =
      a.mode && b.mode
        ? compatibility(a.mode, b.mode)
        : "peer-command-not-found";
    channels.push({ a, b, pairing });
  }
  const unlinked = [...members]
    .filter(([key]) => !connected.has(key))
    .map(([, p]) => endpoint(p.device, p.port));
  const peers = new Map<string, Set<string>>();
  for (const { a, b } of channels) {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      if (!x.group) continue;
      const key = x.device + ":" + x.group;
      if (!peers.has(key)) peers.set(key, new Set());
      peers.get(key)!.add(y.device + ":" + (y.group ?? "?"));
    }
  }
  const mixedPeers = [...peers]
    .filter(([, targets]) => targets.size > 1)
    .map(([local, targets]) => ({ local, targets: [...targets] }));
  return {
    standbyLines,
    memberLines,
    unmatchedLines,
    hsrp,
    channels,
    unlinked,
    mixedPeers,
    note: "只按原工程保存的接口、组号和线缆配对。HSRP 需另核二层域，聚合需另核成员状态和两端参数。未匹配或存在多个候选时先复核原工程。",
  };
}

export function redundancy(net: Network, root?: XNode) {
  return { engine: observe(net), static: root ? original(root) : null, limits };
}
