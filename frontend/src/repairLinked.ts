import type { Packet } from "./packet";
import { excerpt } from "./packetReading";
import { ranges, type Remedy } from "./riskRemedy";
import type { RepairChoice, RepairProbe } from "./repairTypes";

// Derive candidates from local project facts only. Applying a candidate in a
// fresh simulator and comparing the results is a separate, mandatory step.
type Local = Record<string, string>;
type Complete = Packet & { signals: NonNullable<Packet["signals"]> };
type Slot = { device: string; port: string };
type Wire = {
  a: string;
  pa: string;
  b: string;
  pb: string;
  ma: string;
  mb: string;
};
const only = <T>(rows: T[]) => (rows.length === 1 ? rows[0] : undefined);
const here = (device: string, port: string) => (r: Slot) =>
  r.device === device && r.port === port;
const physical =
  /^(?:Fast|Gigabit|TenGigabit)?Ethernet\d{1,4}(?:\/\d{1,4}){1,3}$/;
const ends = (p: Packet, id: string): Wire[] =>
  p.cables
    .filter((c) => c.a === id || c.b === id)
    .map((c) =>
      c.a === id
        ? c
        : { a: id, pa: c.pb, b: c.a, pb: c.pa, ma: c.mb, mb: c.ma },
    );
const flip = (w: Wire): Wire => ({
  a: w.b,
  b: w.a,
  pa: w.pb,
  pb: w.pa,
  ma: w.mb,
  mb: w.ma,
});
const block = (device: string, lines: string[]) => ({
  device,
  commands: ["enable", "configure terminal", ...lines, "end"],
});
const verify = (ids: string[], ...commands: string[]) =>
  [...new Set(ids)].map((device) => ({ device, commands }));
const integer = (ip: string) =>
  ip.split(".").reduce((n, b) => 256 * n + Number(b), 0);
const dotted = (n: number) =>
  [24, 16, 8, 0].map((i) => (n >>> i) & 255).join(".");
const literal = (x: string) =>
  typeof x === "string" &&
  /^\d{1,3}(?:\.\d{1,3}){3}$/.test(x) &&
  !/^(?:0|127|169\.254|2(?:2[4-9]|[3-4]\d|5[0-5]))\./.test(x) &&
  dotted(integer(x)) === x;
const addr = (local: Local, id: string) =>
  /^IP[1-9]\d{0,4}$/.test(id) && Object.hasOwn(local, id) && literal(local[id])
    ? local[id]
    : "";
function subnet(local: Local, net: string) {
  const m = /^N[1-9]\d{0,4}\/([1-9]|[12]\d|30)$/.exec(net);
  if (!m || !Object.hasOwn(local, net) || typeof local[net] !== "string")
    return;
  const [base, prefix, ...extra] = local[net].split("/");
  const size = 2 ** (32 - Number(m[1]));
  if (!literal(base) || extra.length || prefix !== m[1] || integer(base) % size)
    return;
  const start = integer(base);
  return {
    mask: dotted(2 ** 32 - size),
    contains: (v: string) =>
      literal(v) && integer(v) > start && integer(v) < start + size - 1,
  };
}

function facts(p: Complete) {
  const devices = new Map<string, string[]>();
  const read = (id: string) => {
    if (!devices.has(id)) {
      const rows = excerpt(p, id);
      const headers = rows
        .filter((s) => s.startsWith("interface "))
        .map((s) => s.toLowerCase());
      // Never treat the first of several declarations as complete.
      devices.set(id, new Set(headers).size === headers.length ? rows : []);
    }
    return devices.get(id)!;
  };
  const switchOf = (id: string) => {
    const d = only(p.devices.filter((d) => d.id === id));
    if (
      !d ||
      !/^SW[1-9]\d{0,2}$/.test(id) ||
      !["三层交换机", "交换机"].includes(d.kind) ||
      !only(p.signals.checks.filter((r) => r.device === id))?.complete ||
      !read(id).length ||
      read(id).length >= 511
    )
      return;
    return d;
  };
  const layer3 = (id: string) =>
    switchOf(id)?.features.includes("三层转发") &&
    read(id).includes("ip routing") &&
    !read(id).includes("no ip routing");
  const unique = (id: string, port: string) =>
    physical.test(port) &&
    ends(p, id).filter((w) => w.pa === port).length === 1;
  const config = (id: string, port: string) => {
    const data = read(id);
    const index = data.indexOf("interface " + port);
    if (index < 0) return [];
    const lines: string[] = [];
    for (const line of data.slice(index + 1)) {
      if (
        /^(interface |router |ip route |network |ip routing|spanning-tree mode )/.test(
          line,
        )
      )
        break;
      lines.push(line);
    }
    return lines;
  };
  const free = (id: string, port: string) =>
    unique(id, port) &&
    !p.signals.ports.some(here(id, port)) &&
    !p.signals.switchports.some(here(id, port)) &&
    !config(id, port).length;
  return { switchOf, layer3, unique, config, free };
}
const unavailable = (p: Complete, net: string) =>
  p.signals.overlaps.some((x) => x.a === net || x.b === net) ||
  p.signals.pools.some((q) => q.enabled !== false && (!q.net || q.net === net));
const subnetMask = "255.255.255.252";
const complement = (ip: string) => dotted(integer(ip) ^ 3);

function network(p: Complete, plan: Remedy, local: Local): RepairChoice[] {
  const ports = plan.context?.ports;
  if (
    ports?.length !== 2 ||
    !ports.every((t) => plan.devices.includes(t.device))
  )
    return [];
  const [a, b] = ports;
  const bad = only(
    ends(p, a.device).filter(
      (w) => w.pa === a.port && w.b === b.device && w.pb === b.port,
    ),
  );
  if (!bad || bad.a === bad.b || bad.ma || bad.mb) return [];
  const { layer3, unique, config, free } = facts(p);
  const s = p.signals;
  // A /30 leaves one possible peer address. Do not make this inference
  // from a /29, a shared segment, a duplicate address or an incomplete port.
  function endpoint(id: string, port: string) {
    if (!layer3(id) || !unique(id, port) || s.switchports.some(here(id, port)))
      return;
    const t = only(s.ports.filter(here(id, port)));
    if (
      !t ||
      !t.net.endsWith("/30") ||
      t.shutdown ||
      t.isolated ||
      t.badMask ||
      t.boundary ||
      t.group ||
      t.helpers?.length ||
      t.virtual?.length ||
      t.setting !== "三层口" ||
      unavailable(p, t.net)
    )
      return;
    const ip = addr(local, t.address);
    if (
      !subnet(local, t.net)?.contains(ip) ||
      s.hosts.some((h) => h.net === t.net || h.address === t.address) ||
      s.ports.some(
        (x) =>
          x !== t &&
          (x.address === t.address || x.virtual?.includes(t.address)),
      )
    )
      return;
    const saved = config(id, port).filter((x) => x !== "no shutdown");
    if (
      saved.length !== 2 ||
      saved[0] !== "no switchport" ||
      saved[1] !== "ip address " + ip + " " + subnetMask
    )
      return;
    return { ip, net: t.net };
  }
  const solutions: RepairChoice[] = [];
  for (const w of [bad, flip(bad)]) {
    const left = endpoint(w.a, w.pa),
      right = endpoint(w.b, w.pb);
    if (!left || !right || left.net === right.net) continue;
    // Follow the *other* interface at this device. Its far end must
    // require precisely the existing local address from the first wire.
    const other = only(
      ends(p, w.a).filter(
        (t) =>
          t.b !== w.a &&
          t.b !== w.b &&
          t.pa !== w.pa &&
          !t.ma &&
          !t.mb &&
          s.ports.some((r) => here(t.b, t.pb)(r) && r.net === left.net),
      ),
    );
    if (!other) continue;
    const far = endpoint(other.b, other.pb),
      near = endpoint(other.a, other.pa);
    if (
      !far ||
      far.ip !== complement(left.ip) ||
      s.ports.filter((r) => r.net === left.net).length !== 2
    )
      continue;
    const replacement = complement(right.ip);
    if (
      near
        ? near.ip !== replacement || near.net !== right.net
        : !free(other.a, other.pa) || Object.values(local).includes(replacement)
    )
      continue;
    if (s.ports.filter((r) => r.net === right.net).length !== (near ? 2 : 1))
      continue;
    const pairs = [
      { a: w.a, pa: w.pa, b: w.b, pb: w.pb, ipA: replacement, ipB: right.ip },
      {
        a: other.a,
        pa: other.pa,
        b: other.b,
        pb: other.pb,
        ipA: left.ip,
        ipB: far.ip,
      },
    ];
    if (near)
      pairs.sort((x, y) => x.pa.localeCompare(y.pa, "en", { numeric: true }));
    const [first, second] = pairs;
    // Clear only the first of two crossed addresses before reusing it.
    // In the blank-port case, readdress the existing port first.
    const address = (v: string) => "ip address " + v + " " + subnetMask;
    const set = (t: typeof first, ...extra: string[]) => [
      "interface " + t.pa,
      ...extra,
      address(t.ipA),
    ];
    const changes = near
      ? [
          "interface " + first.pa,
          "no ip address",
          "exit",
          ...set(second),
          "exit",
          ...set(first),
        ]
      : [...set(first), "exit", ...set(second, "no switchport"), "no shutdown"];
    solutions.push({
      label: w.a + " · 修正两条三层互联",
      condition:
        "确认接线符合规划后，" +
        (near
          ? "对调 " + w.a + " 的 " + first.pa + " 和 " + second.pa + " 地址"
          : "将 " +
            w.a +
            " 的 " +
            first.pa +
            " 原地址移到 " +
            second.pa +
            "，按对端补齐 " +
            first.pa +
            " 的 /30 地址") +
        "。分别与 " +
        first.b +
        " 和 " +
        second.b +
        " 双向测试直连。",
      blocks: [block(w.a, changes)],
      verify: verify(
        [w.a, first.b, second.b],
        "show ip interface brief",
        "show ip route",
      ),
      probe: { kind: "network", pairs },
    });
  }
  // A topology suggesting two different valid repairs needs a design decision.
  return solutions.length === 1 ? solutions : [];
}

// Never infer a free host address by scanning from .1. A static address
// already in the subnet or one explicit IP in the local label is required.
function host(
  p: Complete,
  plan: Remedy,
  local: Local,
  names: Local,
): RepairChoice[] {
  const device = plan.devices[0];
  const { vlan, net, target } = plan.context!;
  if (
    !/^PC[1-9]\d{0,2}$/.test(device) ||
    !net ||
    !target ||
    !vlan ||
    !["打印机", "终端", "笔记本"].includes(
      only(p.devices.filter((d) => d.id === device))?.kind || "",
    ) ||
    unavailable(p, net)
  )
    return [];
  const s = p.signals;
  const saved = only(s.hosts.filter((h) => h.device === device));
  const wire = only(ends(p, device));
  if (
    !wire ||
    wire.mb !== "VLAN " + vlan ||
    !saved ||
    saved.dhcp !== false ||
    saved.badMask ||
    saved.boundary ||
    (saved.gatewayOK !== false && saved.address !== saved.gateway)
  )
    return [];
  const { layer3, unique, config } = facts(p);
  if (
    !layer3(wire.b) ||
    !unique(wire.b, wire.pb) ||
    s.switchports.some(here(wire.b, wire.pb)) ||
    !config(wire.b, wire.pb).includes("switchport access vlan " + vlan)
  )
    return [];
  const svi = only(
    s.ports.filter((x) => x.device === wire.b && x.port === "Vlan" + vlan),
  );
  const gateway = addr(local, target),
    range = subnet(local, net);
  if (
    !range?.contains(gateway) ||
    !svi ||
    svi.address !== target ||
    svi.net !== net ||
    svi.shutdown ||
    svi.badMask ||
    svi.isolated ||
    svi.boundary ||
    svi.virtual?.length ||
    !config(wire.b, svi.port).includes(
      "ip address " + gateway + " " + range.mask,
    ) ||
    s.ports.some(
      (x) =>
        x !== svi &&
        (x.net === net || x.address === target || x.virtual?.includes(target)),
    )
  )
    return [];
  const current = addr(local, saved.address);
  if (!current) return [];
  const tagged = (value?: string): string[] =>
    value?.match(/(?<![.\d])(?:\d{1,3}\.){3}\d{1,3}(?![.\d])/g) || [];
  const keep = range.contains(current);
  const ip = keep ? current : only(tagged(names[device]));
  if (
    !ip ||
    !range.contains(ip) ||
    ip === gateway ||
    (!keep && Object.values(local).includes(ip)) ||
    Object.entries(names).some(
      ([k, v]) => k !== device && tagged(v).includes(ip),
    ) ||
    s.hosts.some(
      (h) =>
        h !== saved &&
        (addr(local, h.address) === ip || addr(local, h.address) === gateway),
    ) ||
    s.ports.some(
      (t) =>
        addr(local, t.address) === ip ||
        t.virtual?.some((v) => addr(local, v) === ip),
    )
  )
    return [];
  return [
    {
      label: "按接入 VLAN 核对静态地址",
      condition: keep
        ? "地址属于 VLAN " + vlan + "，保留地址并按网关接口设置掩码和网关。"
        : "设备标签中的地址与 VLAN " +
          vlan +
          " 相符。请先核对组内地址表，确认未占用后一起修改地址、掩码和网关。",
      blocks: [],
      probe: { kind: "host", device, ip, mask: range.mask, gateway },
      verify: verify([wire.b], "show ip interface brief"),
    },
  ];
}

type Backup = Extract<RepairProbe, { kind: "backup" }>;
function backup(p: Complete, plan: Remedy): RepairChoice[] {
  const c = plan.context!;
  if (c.rule && c.rule !== "FAULT-UPLINK") return [];
  const faults =
    p.simulation && "faults" in p.simulation ? p.simulation.faults : [];
  const match = only(
    faults.filter(
      (t) =>
        t.kind === "uplink" &&
        plan.devices.includes(t.device) &&
        (!c.trial || (t.device === c.trial.device && t.port === c.trial.port)),
    ),
  );
  if (faults.length && !match) return [];
  if (
    match &&
    (match.replies[0] !== match.sources.length * 4 ||
      match.replies[1] >= match.replies[0] ||
      match.replies[2] !== match.replies[0])
  )
    return [];
  const probe: Backup | undefined =
    c.trial ||
    (match?.vlan
      ? {
          kind: "backup",
          device: match.device,
          port: match.port,
          peer: match.peer,
          remote: match.remote,
          gateway: match.gateway,
          vlan: match.vlan,
          sources: match.sources,
        }
      : undefined);
  if (!probe) return [];
  const { vlan, device, port, peer, remote, gateway, sources } = probe;
  if (
    match &&
    (peer !== match.peer ||
      remote !== match.remote ||
      gateway !== match.gateway ||
      vlan !== match.vlan ||
      sources?.length !== match.sources.length ||
      !sources.every((id) => match.sources.includes(id)))
  )
    return [];
  if (
    !Number.isInteger(vlan) ||
    vlan < 2 ||
    vlan > 4094 ||
    !plan.devices.includes(device) ||
    !sources?.length ||
    sources.length > 5 ||
    new Set(sources).size !== sources.length ||
    device === gateway ||
    !sources.every(
      (id) =>
        /^(?:PC|SRV)\d+$/.test(id) &&
        ends(p, id).some((c) => c.b === device && c.mb === "VLAN " + vlan),
    )
  )
    return [];
  const s = p.signals;
  const { unique, switchOf, config, free } = facts(p);
  const primary = only(
    ends(p, device).filter(
      (x) => x.pa === port && x.b === peer && x.pb === remote,
    ),
  );
  if (
    !primary ||
    !unique(device, port) ||
    !unique(peer, remote) ||
    !switchOf(device)?.vlans.includes(vlan) ||
    !switchOf(gateway)?.vlans.includes(vlan) ||
    !only(
      s.ports.filter(
        (t) =>
          t.device === gateway &&
          t.port === "Vlan" + vlan &&
          t.address &&
          !t.isolated &&
          !t.shutdown &&
          !t.badMask &&
          !t.boundary,
      ),
    )
  )
    return [];

  // A blank switch-to-switch port currently carries the default VLAN only.
  // Preserve it explicitly. A trunk can only gain the single required VLAN.
  function linesFor(id: string, name: string, mode: string) {
    const d = switchOf(id);
    if (!d || !unique(id, name) || s.ports.some(here(id, name))) return;
    if (mode === "Trunk") {
      const entry = only(s.switchports.filter(here(id, name)));
      if (!entry?.trunk || entry.shutdown || (entry.native ?? 1) !== 1) return;
      if (!entry.allowed) return [];
      const allowed = ranges(entry.allowed);
      if (!allowed || !allowed.has(1)) return;
      return allowed.has(vlan)
        ? []
        : [
            "interface " + name,
            "switchport trunk allowed vlan add " + vlan,
            "exit",
          ];
    }
    if (mode !== "" || !free(id, name)) return;
    return [
      "interface " + name,
      ...(d.kind === "三层交换机"
        ? ["switchport trunk encapsulation dot1q"]
        : []),
      "switchport mode trunk",
      "switchport trunk allowed vlan 1," + vlan,
      "exit",
    ];
  }
  function actions(path: Wire[]): RepairChoice | undefined {
    const lines = new Map<string, string[]>();
    for (const w of path) {
      for (const side of [w, flip(w)]) {
        const { a, pa, ma } = side;
        const updates = linesFor(a, pa, ma);
        if (!updates) return;
        if (!lines.has(a)) {
          const record = switchOf(a)!;
          if (!record.vlans.includes(vlan) && config(a, "Vlan" + vlan).length)
            return;
          lines.set(
            a,
            record.vlans.includes(vlan) ? [] : ["vlan " + vlan, "exit"],
          );
        }
        lines.get(a)!.push(...updates);
      }
    }
    const ids = [...lines.keys()];
    const blocks = [...lines]
      .filter(([, l]) => l.length)
      .map(([d, l]) => block(d, l));
    if (!blocks.length) return;
    return {
      label:
        "备用路径 · " +
        path
          .map((w) => w.a + " " + w.pa)
          .concat(gateway)
          .join(" → "),
      condition:
        "若主上联断开后仍需访问网关，请沿 " +
        ids.join(" → ") +
        " 逐段接通 VLAN " +
        vlan +
        "。保留原主线，在副本中断线复测。",
      blocks,
      verify: verify(
        ids,
        "show interfaces trunk",
        "show vlan brief",
        "show spanning-tree",
      ),
      probe,
    };
  }

  // Enumerate short, simple alternatives in deterministic order. Do not
  // bridge other routed segments or offer a rewrite of the primary link.
  const choices: RepairChoice[] = [];
  const queue: { id: string; path: Wire[] }[] = [{ id: device, path: [] }];
  let best = 4;
  for (let i = 0; i < queue.length && i < 64 && choices.length < 3; i++) {
    const { id, path } = queue[i];
    if (path.length >= best) continue;
    for (const w of ends(p, id).sort((a, b) =>
      a.pa.localeCompare(b.pa, "en", { numeric: true }),
    )) {
      if (
        w.a === w.b ||
        path.some((t) => t.a === w.b) ||
        !/^SW\d+$/.test(w.b) ||
        (!path.length &&
          (w.pa === port ||
            (match &&
              (w.b !== match.alternate ||
                w.pa !== match.altPort ||
                w.pb !== match.altRemote))))
      )
        continue;
      const next = [...path, w];
      if (w.b === gateway) {
        const choice = actions(next);
        if (choice) {
          choices.push(choice);
          best = next.length;
          if (choices.length === 3) break;
        }
      } else if (
        next.length < best &&
        queue.length < 64 &&
        linesFor(w.a, w.pa, w.ma) &&
        linesFor(w.b, w.pb, w.mb)
      ) {
        queue.push({ id: w.b, path: next });
      }
    }
  }
  return choices;
}

export function linkedChoices(
  p: Packet,
  plan: Remedy,
  local: Local,
  names: Local = {},
): RepairChoice[] {
  const s = p.signals;
  if (
    !s ||
    !plan.context ||
    p.skipped ||
    p.other ||
    s.omitted !== 0 ||
    !s.overlaps ||
    !s.checks ||
    !s.ports ||
    !s.hosts ||
    !s.pools ||
    !s.switchports
  )
    return [];
  const project = p as Complete;
  switch (plan.context.topic) {
    case "network":
      return network(project, plan, local);
    case "gateway":
      return host(project, plan, local, names);
    case "backup":
      return backup(project, plan);
    default:
      return [];
  }
}
