import type { Packet } from "./packet";
import type { Remedy } from "./riskRemedy";
import type { RepairChoice, RepairScope } from "./repairTypes";
import { excerpt } from "./packetReading";

type Signals = NonNullable<Packet["signals"]>;
type Port = Signals["ports"][number];
type Local = Record<string, string>;
const iface =
  /^(?:(?:Fast|Gigabit|TenGigabit)?Ethernet|Serial|Vlan|Port-channel)\d{1,4}(?:\/\d{1,4}){0,3}(?:\.\d{1,4})?$/;
const single = <T>(rows: T[]) => (rows.length === 1 ? rows[0] : undefined);
const cli = (device: string, ...lines: string[]) => ({
  device,
  commands: ["enable", "configure terminal", ...lines, "end"],
});
const literal = (value: string) =>
  /^(?:(?:0|[1-9]\d{0,2})\.){3}(?:0|[1-9]\d{0,2})$/.test(value) &&
  value.split(".").every((n) => Number(n) < 256) &&
  !/^(?:0|127|169\.254|2(?:2[4-9]|[34]\d|5[0-5]))\./.test(value);
const integer = (value: string) =>
  value.split(".").reduce((n, b) => 256 * n + Number(b), 0);
const dotted = (value: number) =>
  [24, 16, 8, 0].map((i) => (value >>> i) & 255).join(".");
function requiredIP(local: Local, id: string) {
  if (!/^IP[1-9]\d{0,4}$/.test(id) || !Object.hasOwn(local, id)) return;
  const ip = local[id];
  return typeof ip === "string" && literal(ip) ? ip : undefined;
}
function subnet(local: Local, id: string) {
  if (
    !/^N[1-9]\d{0,4}\/(?:[1-9]|[12]\d|30)$/.test(id) ||
    !Object.hasOwn(local, id)
  )
    return;
  const raw = local[id];
  if (typeof raw !== "string") return;
  const [base, length, ...more] = raw.split("/");
  if (!literal(base) || more.length || length !== id.split("/")[1]) return;
  const size = 2 ** (32 - Number(length)),
    first = integer(base),
    last = first + size - 1;
  if (first % size) return;
  return {
    base,
    first,
    last,
    mask: dotted(2 ** 32 - size),
    wildcard: dotted(size - 1),
    contains: (ip: string) => integer(ip) > first && integer(ip) < last,
  };
}
function usable(port: Port) {
  return (
    !port.shutdown &&
    !port.isolated &&
    !port.badMask &&
    !port.boundary &&
    iface.test(port.port)
  );
}
function interfaceAt(s: Signals, device: string, name: string) {
  const port = single(
    s.ports.filter((i) => i.device === device && i.port === name),
  );
  return port && usable(port) ? port : undefined;
}
function ios(p: Packet, id: string) {
  const d = single(p.devices.filter((row) => row.id === id));
  return (
    !!d &&
    ((/^R[1-9]\d{0,2}$/.test(id) && d.kind === "路由器") ||
      (/^SW[1-9]\d{0,2}$/.test(id) &&
        d.kind === "三层交换机" &&
        d.features.includes("三层转发"))) &&
    single(p.signals!.checks.filter((c) => c.device === id))?.complete === true
  );
}
function link(p: Packet, local: Local, a: string, b: string) {
  const cable = single(
    p.cables.filter(
      (w) => (w.a === a && w.b === b) || (w.b === a && w.a === b),
    ),
  );
  if (!cable) return;
  const s = p.signals!;
  const from = interfaceAt(s, a, cable.a === a ? cable.pa : cable.pb),
    to = interfaceAt(s, b, cable.a === b ? cable.pa : cable.pb);
  if (!from || !to || from.net !== to.net || from.group || to.group) return;
  const network = subnet(local, from.net),
    src = requiredIP(local, from.address),
    dst = requiredIP(local, to.address);
  if (
    !src ||
    !dst ||
    src === dst ||
    !network?.contains(src) ||
    !network.contains(dst)
  )
    return;
  for (const addr of [from.address, to.address]) {
    if (
      s.ports.filter((n) => n.address === addr).length !== 1 ||
      s.hosts.some((h) => h.address === addr) ||
      s.ports.some((n) => n.virtual?.includes(addr))
    )
      return;
  }
  return { from, to, src, dst, network };
}
function explicitDefault(
  p: Packet,
  id: string,
  next: NonNullable<ReturnType<typeof link>>,
) {
  const r = single(
    p.signals!.routes.filter((r) => r.device === id && r.net === "default"),
  );
  if (
    !r ||
    r.port !== "" ||
    r.distance !== 1 ||
    r.hop !== next.to.address ||
    r.misaligned !== false ||
    single(r.direct || []) !== next.from.port
  )
    return;
  const command = "ip route 0.0.0.0 0.0.0.0 " + next.dst;
  // Disallow tagged/tracked, VRF, floating and interface-qualified routes.
  // Normalized route records alone cannot prove the exact original command.
  return excerpt(p, id).includes(command) ? command : undefined;
}
function mutual(p: Packet, plan: Remedy, local: Local): RepairChoice[] {
  if (plan.context?.net !== "default" || plan.devices.length !== 2) return [];
  const [a, b] = plan.devices;
  if (!ios(p, a) || !ios(p, b) || a === b) return [];
  const s = p.signals!;
  const choices: RepairChoice[] = [];
  for (const [router, branch] of [
    [a, b],
    [b, a],
  ]) {
    const down = link(p, local, router, branch),
      up = link(p, local, branch, router);
    if (!down || !up || !explicitDefault(p, branch, up)) continue;
    const old = explicitDefault(p, router, down);
    if (
      !old ||
      s.speakers.some((x) => x.device === router || x.device === branch) ||
      s.routes.some((r) => r.device === branch && r.net !== "default")
    )
      continue;
    // Replace a catch-all facing a stub with exact routes to *all* its LANs.
    // A second neighbor might point straight back into this router.
    const other = s.ports.filter(
      (i) => i.device === branch && i !== down.to && i.address,
    );
    if (!other.length || other.length > 8) continue;
    const subnets = other.map((i) => {
      const seg = subnet(local, i.net),
        gw = requiredIP(local, i.address);
      if (
        !seg ||
        !gw ||
        !usable(i) ||
        !seg.contains(gw) ||
        i.virtual?.length ||
        !s.hosts.some(
          (h) =>
            h.gateway === i.address && h.net === i.net && h.gatewayOK === true,
        ) ||
        s.ports.some((t) => t !== i && t.net === i.net && t.address) ||
        s.routes.some((r) => r.device === router && r.net === i.net)
      )
        return;
      return seg;
    });
    if (!subnets.every((x) => x !== undefined)) continue;
    const active = s.ports.filter((i) => i.device === router && i.address);
    const conflict = subnets.some((seg, i) =>
      [
        ...subnets.slice(0, i),
        ...active.map((port) => subnet(local, port.net)),
      ].some((n) => !n || (n.first <= seg.last && seg.first <= n.last)),
    );
    if (conflict) continue;
    const routes = subnets.map(
      (n) => "ip route " + n.base + " " + n.mask + " " + down.dst,
    );
    const verify = [router, branch].map((device) => ({
      device,
      commands: ["show ip route"],
    }));
    const base =
      "仅当 " + branch + " 只负责下列 " + subnets.length + " 个直连业务网段";
    const restrict = (label: string, condition: string, replacement?: string) =>
      choices.push({
        probe: { kind: "mutual", router, branch },
        label,
        condition:
          base +
          condition +
          "。先加明细路由，再删原默认路由，保留 " +
          branch +
          " 的回程。请在工程副本中操作。",
        blocks: [
          cli(
            router,
            ...routes,
            ...(replacement ? [replacement] : []),
            "no " + old,
          ),
        ],
        verify,
      });
    restrict(
      router + " 只向 " + branch + " 转发所属网段",
      "，且 " + router + " 不需要通往其他未知网段的默认路由时适用",
    );
    for (const edge of s.egress || []) {
      const peer = edge.peer;
      if (
        edge.device !== router ||
        !peer ||
        peer === branch ||
        !ios(p, peer) ||
        edge.linkIssue
      )
        continue;
      const forward = link(p, local, router, peer);
      if (!forward || forward.from.port !== edge.outside) continue;
      // Require a separately grounded onward hop, not merely an outside label.
      const onward = single(
        s.routes.filter((r) => r.device === peer && r.net === "default"),
      );
      const target =
        onward &&
        single(s.ports.filter((t) => t.address === onward.hop))?.device;
      if (!target || target === router || target === branch || target === peer)
        continue;
      const next = link(p, local, peer, target);
      if (
        !next ||
        !explicitDefault(p, peer, next) ||
        s.routes.some((r) => r.device === target && r.net === "default")
      )
        continue;
      restrict(
        router + " 改经 " + peer + " 出口",
        "，且已核实 " + peer + " 是真正上游并有返回内网的路径时适用",
        "ip route 0.0.0.0 0.0.0.0 " + forward.dst,
      );
    }
  }
  return choices;
}

function helper(
  p: Packet,
  plan: Remedy,
  scope: RepairScope,
  local: Local,
): RepairChoice[] {
  const s = p.signals!,
    ports = scope.ports || [],
    target = scope.target || "";
  const old = requiredIP(local, target),
    clients = subnet(local, scope.net || "");
  if (
    !clients ||
    !old ||
    !ports.length ||
    ports.length > 2 ||
    new Set(ports.map((n) => n.device)).size !== ports.length
  )
    return [];
  // An existing DHCP owner may merely lack this pool. Do not redirect it.
  if (
    s.ports.some(
      (t) =>
        t.address === target &&
        (t.device.startsWith("SRV") ||
          s.pools.some((x) => x.device === t.device)),
    ) ||
    s.hosts.some((h) => h.address === target && h.device.startsWith("SRV"))
  )
    return [];
  const pool = single(
    s.pools.filter((q) => q.net === scope.net && q.enabled !== false),
  );
  if (
    !pool ||
    pool.type !== "Server" ||
    !pool.enabled ||
    pool.collision ||
    !pool.rangeOK ||
    !pool.gatewayOK ||
    !/^SRV[1-9]\d{0,2}$/.test(pool.device) ||
    !p.devices.some((d) => d.id === pool.device && d.kind === "服务器")
  )
    return [];
  const host = single(
    s.hosts.filter((h) => h.device === pool.device && h.address),
  );
  if (
    !host ||
    host.dhcp !== false ||
    !host.gatewayOK ||
    host.badMask ||
    host.boundary ||
    host.net === scope.net
  )
    return [];
  const next = requiredIP(local, host.address);
  if (
    !next ||
    next === old ||
    !subnet(local, host.net)?.contains(next) ||
    s.hosts.some((h) => h !== host && h.address === host.address) ||
    s.ports.some((t) => t.device !== pool.device && t.address === host.address)
  )
    return [];
  const blocks: RepairChoice["blocks"] = [],
    verify: RepairChoice["blocks"] = [];
  for (const { device, port } of ports) {
    const n = interfaceAt(s, device, port);
    if (
      !n ||
      !plan.devices.includes(device) ||
      !ios(p, device) ||
      n.net !== scope.net ||
      n.vlan !== scope.vlan ||
      single(n.helpers) !== target ||
      !clients.contains(requiredIP(local, n.address) || "") ||
      (pool.gateway !== n.address && !n.virtual?.includes(pool.gateway))
    )
      return [];
    const lines = excerpt(p, device);
    const first = lines.indexOf("interface " + port);
    const end = lines.findIndex(
      (line, i) => i > first && line.startsWith("interface "),
    );
    const helpers = lines
      .slice(first + 1, end < 0 ? undefined : end)
      .filter((line) => line.startsWith("ip helper-address "));
    if (first < 0 || single(helpers) !== "ip helper-address " + old) return [];
    blocks.push(
      cli(
        device,
        "interface " + port,
        "ip helper-address " + next,
        "no ip helper-address " + old,
      ),
    );
    verify.push({ device, commands: ["show ip interface " + port] });
  }
  return [
    {
      label: "中继改到 " + pool.device,
      condition:
        "仅当 " +
        old +
        " 确实填错、" +
        pool.device +
        " 是这个网段唯一指定的 DHCP 服务器且双向可达时使用。若原目标承担其他转发任务，请保留。",
      blocks,
      verify,
    },
  ];
}

function nat(
  p: Packet,
  plan: Remedy,
  scope: RepairScope,
  local: Local,
): RepairChoice[] {
  const s = p.signals!,
    device = plan.devices[0];
  if (
    scope.exitPolicy !== "local" ||
    !/^R[1-9]\d{0,2}$/.test(device) ||
    !ios(p, device)
  )
    return [];
  const check = single(s.checks.filter((c) => c.device === device));
  if (
    !check ||
    check.other ||
    check.nat.length ||
    check.missingACL ||
    s.publications?.some((m) => m.device === device)
  )
    return [];
  const edge = single((s.egress || []).filter((e) => e.device === device));
  if (
    !edge ||
    edge.linkIssue ||
    edge.omitted ||
    edge.direction === "reversed" ||
    edge.acl ||
    edge.translated ||
    !edge.inside ||
    !edge.outside ||
    edge.inside === edge.outside ||
    !edge.peer ||
    (scope.ports?.length &&
      !scope.ports.some((n) => n.device === device && n.port === edge.outside))
  )
    return [];
  if (
    check.inside.some((n) => n !== edge.inside) ||
    check.outside.some((n) => n !== edge.outside)
  )
    return [];
  const inside = interfaceAt(s, device, edge.inside),
    outside = interfaceAt(s, device, edge.outside);
  if (
    !inside ||
    !outside ||
    inside.net === outside.net ||
    !subnet(local, inside.net)?.contains(
      requiredIP(local, inside.address) || "",
    ) ||
    !subnet(local, outside.net)?.contains(
      requiredIP(local, outside.address) || "",
    )
  )
    return [];
  if (
    !p.cables.some(
      (c) =>
        (c.a === device && c.b === edge.peer && c.pa === edge.outside) ||
        (c.b === device && c.a === edge.peer && c.pb === edge.outside),
    )
  )
    return [];
  const networks = new Map<string, string>();
  for (const src of edge.sources) {
    if (src.route === "bypass") continue;
    if (
      src.route !== "candidate" ||
      src.back !== "candidate" ||
      src.coverage !== "unknown" ||
      !src.path?.includes(device) ||
      src.path.at(-1) !== device
    )
      return [];
    const seg = subnet(local, src.net);
    if (
      !seg ||
      !(
        (seg.first >= 0x0a000000 && seg.last <= 0x0affffff) ||
        (seg.first >= 0xac100000 && seg.last <= 0xac1fffff) ||
        (seg.first >= 0xc0a80000 && seg.last <= 0xc0a8ffff)
      )
    )
      return [];
    if (
      !s.hosts.some(
        (h) =>
          h.device === src.sample &&
          h.net === src.net &&
          h.gatewayOK === true &&
          seg.contains(requiredIP(local, h.address) || ""),
      )
    )
      return [];
    networks.set(src.net, seg.base + " " + seg.wildcard);
  }
  if (
    !networks.size ||
    networks.size > 8 ||
    (scope.net && !networks.has(scope.net))
  )
    return [];
  const filters = (s.filters || []).filter((f) => f.device === device);
  if (filters.some((f) => f.partial || f.other || f.nat)) return [];
  let acl = 99;
  while (acl > 0 && filters.some((f) => Number(f.number) === acl)) acl--;
  if (!acl) return [];
  const lines = [...networks.values()].map(
    (net) => "access-list " + acl + " permit " + net,
  );
  if (!check.inside.length)
    lines.push("interface " + edge.inside, "ip nat inside", "exit");
  if (!check.outside.length)
    lines.push("interface " + edge.outside, "ip nat outside", "exit");
  lines.push(
    "ip nat inside source list " +
      acl +
      " interface " +
      edge.outside +
      " overload",
  );
  return [
    {
      label: device + " 开启出口地址复用",
      condition:
        "仅当 " +
        edge.inside +
        " 通内网、" +
        edge.outside +
        " 接上游，且下列源网段需要共用出口地址时适用。确保 ACL " +
        acl +
        " 未被占用，若有 VPN 免转换需求，勿使用此组。",
      blocks: [cli(device, ...lines)],
      verify: [
        {
          device,
          commands: ["show ip nat statistics", "show ip nat translations"],
        },
      ],
    },
  ];
}

// Only local, checked numeric addresses and validated interface selectors may
// enter executable text. Never parse model prose, names or report text as CLI.
export function routingChoices(
  p: Packet,
  plan: Remedy,
  addresses: Local,
): RepairChoice[] {
  const scope = plan.context;
  if (
    !scope ||
    !p?.signals ||
    p.signals.omitted !== 0 ||
    !addresses ||
    ![
      p.signals.ports,
      p.signals.hosts,
      p.signals.routes,
      p.signals.speakers,
      p.signals.pools,
      p.signals.checks,
      p.cables,
      p.devices,
    ].every(Array.isArray)
  )
    return [];
  switch (scope.topic) {
    case "mutual":
      return mutual(p, plan, addresses);
    case "helper":
      return helper(p, plan, scope, addresses);
    case "nat":
      return nat(p, plan, scope, addresses);
    default:
      return [];
  }
}
