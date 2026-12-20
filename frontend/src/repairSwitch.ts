import type { Packet, PktCable } from "./packet";
import type { RepairChoice } from "./repairTypes";
import { ranges, type Remedy } from "./riskRemedy";

type Slot = { device: string; port: string };
type Signals = NonNullable<Packet["signals"]>;
const validVlan = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 4094;
const sw = /^SW[1-9]\d{0,2}$/;
const ios = /^(SW|R)[1-9]\d{0,2}$/;
const canonical = (port: string) => {
  const name = typeof port === "string" ? port.toLowerCase() : "";
  return name
    .replace(/^fa(?=\d)/, "fastethernet")
    .replace(/^gi(?=\d)/, "gigabitethernet")
    .replace(/^te(?=\d)/, "tengigabitethernet")
    .replace(/^se(?=\d)/, "serial")
    .replace(/^po(?=\d)/, "port-channel");
};
const physical = (port: string) =>
  /^(?:(?:fast|gigabit|tengigabit)?ethernet|serial)\d{1,3}(?:\/\d{1,3}){1,3}$/.test(
    canonical(port),
  );
const same = (a: Slot, b: Slot) =>
  a.device === b.device && canonical(a.port) === canonical(b.port);
const wireEnds = (w: PktCable) => [
  { device: w.a, port: w.pa, mode: w.ma },
  { device: w.b, port: w.pb, mode: w.mb },
];
const block = (device: string, ...commands: string[]) => ({
  device,
  commands: ["enable", "configure terminal", ...commands, "end"],
});
const verify = (devices: string[], ...commands: string[]) =>
  devices.map((device) => ({ device, commands }));
const setPort = (x: Slot, ...lines: string[]) =>
  block(x.device, "interface " + x.port, ...lines);
const unique = (p: Packet, id: string) => {
  const devices = p.devices.filter((d) => d.id === id);
  if (devices.length !== 1) return false;
  return sw.test(id)
    ? ["交换机", "三层交换机"].includes(devices[0].kind)
    : ios.test(id) && devices[0].kind === "路由器";
};

function record(s: Signals, x: Slot) {
  const info = (s.ports || []).filter((r) => same(r, x));
  const config = (s.switchports || []).filter((r) => same(r, x));
  // Never choose one of two competing interface records.
  if (info.length > 1 || config.length > 1) return;
  const phy = info[0],
    policy = config[0];
  return {
    shutdown: !!(phy?.shutdown || policy?.shutdown),
    routed: !!(
      phy?.address ||
      phy?.net ||
      phy?.isolated ||
      phy?.setting === "三层口"
    ),
    group: phy?.group ?? 0,
    native: policy?.native,
    allowed: policy?.allowed || "",
    trunk: !!policy?.trunk || phy?.setting === "Trunk",
  };
}

// Commands refer only to a real, uniquely connected port. Member ports inherit
// Trunk policy from the logical interface; never edit a single member in isolation.
function endpoint(p: Packet, x: Slot & { mode: string }, peer: string) {
  if (!physical(x.port) || !unique(p, x.device)) return;
  const s = p.signals!;
  const physicalRow = record(s, x);
  if (
    !physicalRow ||
    p.cables.filter((w) => wireEnds(w).some((t) => same(x, t))).length !== 1
  )
    return;
  const { group } = physicalRow;
  if (group !== 0 && !validVlan(group)) return;
  const port = group ? "Port-channel" + group : x.port;
  let logical;
  if (group) {
    const members = (s.ports || []).filter(
      (r) => r.device === x.device && r.group === group,
    );
    if (
      !members.every((m) =>
        p.cables.some((w) =>
          wireEnds(w).some(
            (end, i, ends) => same(end, m) && ends[1 - i].device === peer,
          ),
        ),
      )
    )
      return;
    const po = { device: x.device, port };
    logical = record(s, po);
    if (!logical || logical.group || !(s.ports || []).some((t) => same(t, po)))
      return;
  }
  const disabled = [
    ...(physicalRow.shutdown ? [x.port] : []),
    ...(logical?.shutdown ? [port] : []),
  ];
  return {
    device: x.device,
    mode: x.mode,
    port,
    group,
    disabled,
    trunk: logical?.trunk || physicalRow.trunk || x.mode === "Trunk",
    access: /^(?:Access|VLAN \d{1,4})$/.test(x.mode),
    routed: physicalRow.routed || logical?.routed,
    allowed: logical?.allowed || physicalRow.allowed,
    native: logical?.native || physicalRow.native,
  };
}
type End = NonNullable<ReturnType<typeof endpoint>>;

function trunkChoices(p: Packet, plan: Remedy, ends: End[]): RepairChoice[] {
  const { rule, vlan } = plan.context!;
  const [a, b] = ends;
  const checks = verify(
    [a.device, b.device],
    "show interfaces trunk",
    "show vlan brief",
  );
  if (
    ends.some(
      (x) =>
        !sw.test(x.device) ||
        x.disabled.length ||
        x.routed ||
        (x.trunk && x.access),
    )
  )
    return [];
  if (!a.trunk || !b.trunk) {
    if (rule && rule !== "L2-02") return [];
    const dst = ends.find((x) => !x.trunk && x.access),
      src = ends.find((x) => x.trunk);
    // A multilayer switch can require an explicit 802.1Q encapsulation
    // command. The packet inventory cannot distinguish that platform.
    if (
      !dst ||
      !src ||
      dst.group ||
      src.group ||
      (dst.native ?? 1) !== (src.native ?? 1) ||
      !p.devices.some((d) => d.id === dst.device && d.kind === "交换机") ||
      (dst.allowed || "all") !== (src.allowed || "all")
    )
      return [];
    const access = Number(/^VLAN (\d{1,4})$/.exec(dst.mode)?.[1]);
    const permitted = ranges(src.allowed || "all");
    if (!permitted?.size || (access && !permitted.has(access))) return [];
    const service = access ? "VLAN " + access : "业务 VLAN";
    return [
      {
        label: dst.device + " " + dst.port + " 改为 Trunk",
        condition:
          src.device +
          " 已设置 Trunk。若设计要求两端通过 Trunk 传递 " +
          service +
          "，且本征 VLAN 和放行范围符合规划，再粘贴。计划使用 Access 时请保留原设置。",
        blocks: [setPort(dst, "switchport mode trunk")],
        verify: checks,
      },
    ];
  }
  if (
    rule === "L2-01" ||
    (!rule && !vlan && a.native && b.native && a.native !== b.native)
  ) {
    if (!validVlan(a.native) || !validVlan(b.native) || a.native === b.native)
      return [];
    return ends.map((src, i) => {
      const dst = ends[1 - i];
      return {
        label: "两端采用本征 VLAN " + src.native,
        condition:
          "仅在设计指定本征 VLAN " +
          src.native +
          " 时选用，改动 " +
          dst.device +
          " " +
          dst.port +
          "，保留放行列表。",
        blocks: [setPort(dst, "switchport trunk native vlan " + src.native)],
        verify: checks,
      };
    });
  }
  if (rule && !["L2-03", "L2-04"].includes(rule)) return [];
  const l = ranges(a.allowed),
    r = ranges(b.allowed);
  if (!l || !r) return [];
  if (vlan !== undefined && !validVlan(vlan)) return [];
  const known = new Set(
    p.devices
      .filter((d) => ends.some((e) => e.device === d.id))
      .flatMap((d) => d.vlans || []),
  );
  const diff = vlan
    ? [vlan]
    : Array.from(new Set([...l, ...r])).filter((id) => l.has(id) !== r.has(id));
  const targets = diff.length > 8 ? diff.filter((v) => known.has(v)) : diff;
  return targets.slice(0, 8).flatMap((v) => {
    if (l.has(v) === r.has(v) && !(rule === "L2-04" && vlan && !l.has(v)))
      return [];
    const missing = ends.filter((_, i) => !(i ? r : l).has(v));
    return [
      {
        label:
          "补放 VLAN " + v + " · " + missing.map((d) => d.device).join("、"),
        condition:
          "确认这条上联需要承载 VLAN " +
          v +
          "，且两端已创建该 VLAN 后使用。只追加这一项，保留其他 VLAN。",
        blocks: missing.map((dst) =>
          setPort(dst, "switchport trunk allowed vlan add " + v),
        ),
        verify: checks,
      },
    ];
  });
}

// An empty Port-channel is not permission to commandeer an arbitrary cable.
// Offer a named pair only for two unused, like-for-like Trunks to the same switch.
function emptyBundle(p: Packet, slot: Slot): RepairChoice[] {
  const { device } = slot,
    s = p.signals!;
  const n = Number(/^port-channel([1-6])$/.exec(canonical(slot.port))?.[1]);
  if (!n || !sw.test(device) || !unique(p, device)) return [];
  const logical = record(s, slot);
  if (
    !logical ||
    logical.shutdown ||
    logical.group ||
    logical.routed ||
    !logical.trunk
  )
    return [];
  const occupied = (d: string) =>
    (s.ports || []).some((r) => r.device === d && r.group === n);
  if (occupied(device)) return [];
  const pairs = new Map<string, { local: End; remote: End; media: string }[]>();
  for (const cable of p.cables) {
    if (device !== cable.a && device !== cable.b) continue;
    const [a, b] =
      device === cable.a ? wireEnds(cable) : wireEnds(cable).reverse();
    if (a.device === b.device || !sw.test(b.device) || occupied(b.device))
      continue;
    const local = endpoint(p, a, b.device),
      remote = endpoint(p, b, a.device);
    if (
      !local ||
      !remote ||
      [local, remote].some(
        (x) =>
          x.group ||
          x.disabled.length ||
          x.routed ||
          !x.trunk ||
          x.access ||
          (x.native ?? 1) !== (logical.native ?? 1) ||
          x.allowed !== logical.allowed,
      )
    )
      continue;
    const connections = pairs.get(b.device) || [];
    connections.push({ local, remote, media: cable.media });
    pairs.set(b.device, connections);
  }
  const choices: RepairChoice[] = [];
  for (const [peer, links] of pairs) {
    if (links.length !== 2 || links[0].media !== links[1].media) continue;
    const ends = links.flatMap((x) => [x.local, x.remote]);
    const speeds = ends.map((x) => canonical(x.port).replace(/\d.*$/, ""));
    if (new Set(speeds).size !== 1 || !speeds[0].endsWith("ethernet")) continue;
    const other = { device: peer, port: "Port-channel" + n };
    const exists = [...(s.ports || []), ...(s.switchports || [])].some((x) =>
      same(x, other),
    );
    const remote = record(s, other);
    if (
      !remote ||
      remote.shutdown ||
      remote.group ||
      remote.routed ||
      (exists &&
        (!remote.trunk ||
          (remote.native ?? 1) !== (logical.native ?? 1) ||
          remote.allowed !== logical.allowed))
    )
      continue;
    const devices = [device, peer];
    choices.push({
      label: device + " ↔ " + peer + " · 两条 Trunk 组成 LACP",
      condition:
        "只在副本中操作。确认下列两条链路是计划成员，速率、双工及 VLAN 一致，且 " +
        peer +
        " 的组 " +
        n +
        " 可用。按设备依次粘贴，协商期间会短时中断。",
      blocks: devices.map((id) =>
        block(
          id,
          ...ends
            .filter((e) => e.device === id)
            .flatMap((x) => [
              "interface " + x.port,
              "channel-group " + n + " mode active",
              "exit",
            ]),
        ),
      ),
      verify: verify(
        devices,
        "show etherchannel summary",
        "show interfaces trunk",
      ),
    });
  }
  return choices;
}

function snooping(p: Packet, device: string): RepairChoice[] {
  if (!sw.test(device) || !unique(p, device)) return [];
  const rows = p.signals!.snooping?.filter((r) => r.device === device);
  if (rows?.length !== 1) return [];
  const [row] = rows;
  if (
    !row.enabled ||
    row.vlanCount !== 0 ||
    row.partial ||
    !row.trusted?.length
  )
    return [];
  const clients = new Set<number>();
  const trusted: End[] = [];
  for (const cable of p.cables) {
    if (cable.a !== device && cable.b !== device) continue;
    const [a, b] =
      cable.a === device ? wireEnds(cable) : wireEnds(cable).reverse();
    const end = endpoint(p, a, b.device);
    if (!end || end.disabled.length || end.routed) continue;
    const trustedHere = row.trusted.some(
      (name) =>
        same({ device, port: name }, a) || same({ device, port: name }, end),
    );
    if (trustedHere) {
      if (!/^(?:R|SW|SRV)[1-9]\d{0,2}$/.test(b.device)) return [];
      trusted.push(end);
    } else if (/^PC\d+$/.test(b.device)) {
      const n = Number(/^VLAN (\d{1,4})$/.exec(a.mode)?.[1]);
      if (validVlan(n)) clients.add(n);
    }
  }
  if (clients.size !== 1) return [];
  const [n] = clients;
  if (
    !trusted.some((end) =>
      end.trunk
        ? !end.allowed || ranges(end.allowed)?.has(n)
        : end.mode === "VLAN " + n,
    )
  )
    return [];
  return [
    {
      label: "在 VLAN " + n + " 启用 DHCP 监听",
      condition:
        "仅在已确认合法 DHCP 回复从现有信任口进入 VLAN " +
        n +
        " 后使用。保留其他端口的信任设置。",
      blocks: [block(device, "ip dhcp snooping vlan " + n)],
      verify: verify(
        [device],
        "show ip dhcp snooping",
        "show ip dhcp snooping binding",
      ),
    },
  ];
}

export function switchChoices(p: Packet, plan: Remedy): RepairChoice[] {
  const ctx = plan.context;
  if (
    !ctx ||
    !p?.signals ||
    !Array.isArray(p.cables) ||
    !Array.isArray(p.devices)
  )
    return [];
  const slots = ctx.ports || [];
  if (ctx.topic === "snoop") return snooping(p, plan.devices[0]);
  // An L2-04 cut can be an intermediate hop rather than a client or gateway.
  if (
    !slots.length ||
    (ctx.rule !== "L2-04" &&
      slots.some((t) => !plan.devices.includes(t.device)))
  )
    return [];
  if (ctx.rule === "L2-04" && !validVlan(ctx.vlan)) return [];
  if (ctx.topic === "channel" && slots.length === 1)
    return emptyBundle(p, slots[0]);
  if (
    !["off", "trunk"].includes(ctx.topic) ||
    slots.length !== 2 ||
    slots[0].device === slots[1].device
  )
    return [];
  const cables = p.cables.filter((w) =>
    slots.every((x) => wireEnds(w).some((y) => same(x, y))),
  );
  if (cables.length !== 1) return [];
  const [a, b] = wireEnds(cables[0]);
  const ends = [endpoint(p, a, b.device), endpoint(p, b, a.device)].filter(
    (e): e is End => !!e,
  );
  if (ctx.topic === "trunk")
    return ends.length === 2 ? trunkChoices(p, plan, ends) : [];
  if (ctx.rule && ctx.rule !== "PORT-OFF") return [];
  const closed = ends.filter((x) => x.disabled.length);
  if (!closed.length) return [];
  return [
    {
      label:
        "启用 " +
        closed
          .flatMap((x) => x.disabled.map((port) => x.device + " " + port))
          .join("、"),
      condition:
        "仅当这些已接线接口按设计应投入使用时执行。若是预留口或为防环而停用，请保留原状。",
      blocks: closed.map((x) =>
        block(
          x.device,
          ...x.disabled.flatMap((port, i) => [
            ...(i ? ["exit"] : []),
            "interface " + port,
            "no shutdown",
          ]),
        ),
      ),
      verify: verify(
        closed.map((x) => x.device),
        "show ip interface brief",
      ),
    },
  ];
}
