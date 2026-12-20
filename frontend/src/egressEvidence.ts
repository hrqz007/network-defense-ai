// The browser can compare actual addresses and ACL masks. Only bounded,
// anonymized findings leave this module. No CLI, ACL names or addresses.
import type { Config } from "./packetEvidence";

export const validInterface =
  /^(?:Vlan|Loopback|FastEthernet|GigabitEthernet|TenGigabitEthernet|Ethernet|Serial|Port-channel)\d{1,4}(?:\/\d{1,4}){0,3}(?:\.\d{1,4})?$/i;

export type EdgeCable = {
  a: string;
  b: string;
  pa: string;
  pb: string;
  media: string;
};
type Port = Config["interfaces"][number];
type Route = "candidate" | "bypass" | "unknown";
type Source = {
  net: string;
  vlan?: number;
  sample: string;
  gateway: string;
  path?: string[];
  coverage: "all" | "some" | "none" | "unknown";
  total: number;
  matched?: number;
  missed?: string;
  route: Route;
  back: Route;
};
type Exit = {
  device: string;
  reason: "wan" | "public" | "serial" | "nat" | "default" | "edge";
  inside?: string;
  outside?: string;
  translated?: string;
  linkIssue?: "shutdown" | "address";
  peer?: string;
  direction: "match" | "reversed" | "unknown";
  acl?: string;
  wide?: boolean;
  sources: Source[];
  omitted: number;
};

const ip = (s?: string) => {
  if (!s || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(s)) return;
  const octets = s.split(".").map(Number);
  if (octets.every((n) => n <= 255))
    return octets.reduce((x, n) => 256 * x + n, 0);
};
function privateAddress(s?: string) {
  return !!s && /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(s);
}
function publicSide(s?: string) {
  // Includes the documentation prefixes used to stand in for ISP networks.
  return (
    !!s &&
    !privateAddress(s) &&
    !/^(?:0\.|127\.|169\.254\.|100\.(?:6[4-9]|[78]\d|9\d|1[01]\d|12[0-7])\.|198\.1[89]\.)/.test(
      s,
    ) &&
    Number(s.split(".")[0]) < 224
  );
}
type Rule = {
  permit: boolean;
  addr: number;
  mask: number;
  conditional: boolean;
};
type List = {
  extended: boolean;
  rules: Rule[];
  last?: number;
  unknown?: boolean;
};
export function emptyEdge() {
  return {
    acls: new Map<string, List>(),
    current: "",
    refs: new Set<string>(),
    targets: new Set<string>(),
    unsupported: false,
    count: 0,
  };
}
type Local = ReturnType<typeof emptyEdge>;

function readRule(list: List, body: string) {
  // IOS applies the first matching entry, including explicit denials. A
  // destination, protocol or time condition cannot prove generic coverage.
  const t = body.split(" ");
  if (/^\d+$/.test(t[0])) {
    const seq = Number(t.shift());
    if (!Number.isSafeInteger(seq) || seq <= (list.last ?? 0))
      list.unknown = true;
    list.last = seq;
  }
  const action = t.shift()?.toLowerCase();
  if (action === "remark") return;
  if (action !== "permit" && action !== "deny") {
    list.unknown = true;
    return;
  }
  const proto = list.extended ? t.shift()?.toLowerCase() : "ip";
  const source = t.shift()?.toLowerCase();
  const addr =
    source === "any" ? 0 : ip(source === "host" ? t.shift() : source);
  // For extended lists a bare source address must have a wildcard.
  const wildcard =
    source === "any"
      ? 0xffffffff
      : source === "host"
        ? 0
        : ip(t[0]) !== undefined
          ? ip(t.shift())
          : list.extended
            ? undefined
            : 0;
  if (addr === undefined || wildcard === undefined) {
    list.unknown = true;
    return;
  }
  const suffix = t
    .join(" ")
    .toLowerCase()
    .replace(/(?:^| )log(?:-input)?$/, "");
  const conditional =
    proto !== "ip" ||
    (list.extended
      ? suffix !== "any" && suffix !== "0.0.0.0 255.255.255.255"
      : !!suffix);
  list.rules.push({
    permit: action === "permit",
    addr,
    mask: ~wildcard,
    conditional,
  });
}

export function readEdge(e: Local, line: string) {
  const v = line.trim().replace(/\s+/g, " ");
  if (!v || e.unsupported) return;
  if (!e.current && !/^(?:access-list |ip (?:access-list |nat ))/i.test(v))
    return;
  if (++e.count > 2048 || v.length >= 257) {
    e.unsupported = true;
    return;
  }
  const named = /^ip access-list (standard|extended) (\S+)$/i.exec(v);
  const numbered = /^access-list (\d{1,4}) (.+)$/i.exec(v);
  if (named || numbered) {
    const id = named?.[2] ?? numbered![1];
    const n = Number(id);
    const extended = named
      ? named[1].toLowerCase() === "extended"
      : (n >= 100 && n <= 199) || (n >= 2000 && n <= 2699);
    const list: List = e.acls.get(id) ?? { extended, rules: [] };
    if (
      list.extended !== extended ||
      (!named &&
        !extended &&
        !((n >= 1 && n <= 99) || (n >= 1300 && n <= 1999)))
    )
      list.unknown = true;
    if (numbered) readRule(list, numbered[2]);
    e.acls.set(id, list);
    e.current = named ? id : "";
    return;
  }
  if (e.current && /^(?:\d+ )?(?:permit|deny|remark)\b/i.test(v)) {
    readRule(e.acls.get(e.current)!, v);
    return;
  }
  if (e.current && !/^(?:!|exit$|end$|ip |router |interface |line )/i.test(v))
    e.acls.get(e.current)!.unknown = true;
  e.current = "";
  if (!/^ip nat /i.test(v) || /^ip nat (?:inside|outside|pool .+)$/i.test(v))
    return;
  const source =
    /^ip nat inside source list (\S+) (interface|pool) (\S+)(?: overload)?$/i.exec(
      v,
    );
  if (!source) {
    e.unsupported = true;
    return;
  }
  e.refs.add(source[1]);
  if (source[2].toLowerCase() === "pool") e.targets.add("");
  else if (validInterface.test(source[3])) e.targets.add(source[3]);
  else e.unsupported = true;
}

function match(list: List | undefined, addr: number) {
  if (!list?.rules.length || list.unknown) return;
  for (const r of list.rules) {
    if (((addr ^ r.addr) & r.mask) !== 0) continue;
    return r.conditional ? undefined : r.permit;
  }
  return false; // IOS implicit deny
}

type Device = { config: Config; name?: string };
type Link = {
  from: string;
  to: string;
  port: string;
  other: string;
  local?: Port;
  remote?: Port;
  serial: boolean;
  layer3: boolean;
  dynamic: boolean;
};
type Speaker = {
  device: string;
  protocol: string;
  area: number | null;
  ports: string[];
};
type Client = { id: string; ip: number };
type Group = {
  net: string;
  gateway: string;
  iface: Port;
  clients: Client[];
  ambiguous: boolean;
};
const physical = (v: string) => v.toLowerCase().replace(/\.\d+$/, "");
const enabled = (p?: Port) => !!p && !p.shutdown && !p.isolated;

function graph(
  devices: Device[],
  ids: string[],
  cables: EdgeCable[],
  speakers: Speaker[],
) {
  const links = new Map<string, Link[]>(),
    conf = new Map<string, Config>(),
    names = new Map<string, string>();
  const ports = new Map<string, Port>();
  const protocols = new Map<string, Set<string>>();
  for (const { device, protocol, area, ports } of speakers)
    for (const port of ports) {
      const key = device + ":" + port.toLowerCase();
      if (!protocols.has(key)) protocols.set(key, new Set());
      protocols.get(key)!.add(protocol + ":" + (area ?? ""));
    }
  ids.forEach((id, i) => {
    const c = devices[i].config;
    links.set(id, []);
    conf.set(id, c);
    names.set(id, devices[i].name ?? "");
    for (const p of c.interfaces) ports.set(id + ":" + p.name.toLowerCase(), p);
  });
  function connect(
    from: string,
    to: string,
    port: string,
    other: string,
    serial: boolean,
  ) {
    const a = from + ":" + port.toLowerCase(),
      b = to + ":" + other.toLowerCase();
    const local = ports.get(a),
      remote = ports.get(b);
    const mask = ip(local?.mask);
    const layer3 = !!(
      enabled(local) &&
      enabled(remote) &&
      mask &&
      local?.ip &&
      remote?.ip &&
      local.mask === remote.mask &&
      local.ip !== remote.ip &&
      ((ip(local.ip)! ^ ip(remote.ip)!) & mask) === 0
    );
    const dynamic =
      layer3 &&
      [...(protocols.get(a) ?? [])].some((p) => protocols.get(b)?.has(p));
    links
      .get(from)
      ?.push({ from, to, port, other, local, remote, serial, layer3, dynamic });
  }
  for (const l of cables) {
    connect(l.a, l.b, l.pa, l.pb, l.media === "串口");
    connect(l.b, l.a, l.pb, l.pa, l.media === "串口");
  }
  return { links, conf, names };
}
type Graph = ReturnType<typeof graph>;

function sourceGroups(g: Graph, segment: (a?: string, m?: string) => string) {
  const owners = new Map<string, { gateway: string; iface: Port }[]>();
  for (const [id, c] of g.conf) {
    for (const iface of c.interfaces) {
      if (!enabled(iface) || !privateAddress(iface.ip) || !iface.mask) continue;
      for (const v of [iface.ip!, ...iface.virtual]) {
        if (!owners.has(v)) owners.set(v, []);
        owners.get(v)!.push({ gateway: id, iface });
      }
    }
  }
  const groups = new Map<string, Group>();
  for (const [id, c] of g.conf) {
    if (!/^(PC|SRV)\d+$/.test(id)) continue;
    for (const a of c.adapters) {
      const gateway =
        a.gateway || (c.adapters.length === 1 ? c.gateway : undefined);
      if (!a.ip || !privateAddress(a.ip) || !gateway || a.ip === gateway)
        continue;
      const net = segment(a.ip, a.mask);
      if (!net) continue;
      const candidates = owners.get(gateway) ?? [];
      for (const entry of candidates.slice(0, 4)) {
        if (segment(entry.iface.ip, entry.iface.mask) !== net) continue;
        const key = net + ":" + entry.gateway;
        const group: Group = groups.get(key) ?? {
          net,
          ...entry,
          clients: [],
          ambiguous: false,
        };
        group.ambiguous ||= candidates.length !== 1 || c.adapters.length !== 1;
        group.clients.push({ id, ip: ip(a.ip)! });
        groups.set(key, group);
      }
    }
  }
  return [...groups.values()];
}

function defaults(c: Config) {
  const entries = c.routes.filter(
    (r) => r.network === "0.0.0.0" && r.mask === "0.0.0.0" && r.distance < 255,
  );
  const metric = Math.min(...entries.map((r) => r.distance));
  return entries.filter((r) => r.distance === metric);
}
function via(link: Link, r: Config["routes"][number]) {
  return (
    (!r.port || physical(r.port) === link.port.toLowerCase()) &&
    (!r.hop || r.hop === link.remote?.ip)
  );
}
function candidates(g: Graph, groups: Group[]) {
  const result: { link: Link; reason: Exit["reason"] }[] = [];
  const business = new Set(groups.map((t) => t.gateway));
  for (const [id, c] of g.conf) {
    if (!/^(?:SW|R|FW)\d+$/.test(id)) continue;
    const dflt = defaults(c);
    const hasNat = !!(
      c.proof.inside.size ||
      c.proof.outside.size ||
      c.proof.nat.size
    );
    const adj = g.links.get(id)!;
    // Find a private-to-external transition independently of NAT marks. A
    // serial link on its own may simply connect two internal campuses.
    for (const link of adj) {
      const { local, remote, to, serial, port } = link;
      const wan =
        to.startsWith("WAN") ||
        /^(?:isp|internet|运营商|公网|外网|互联网|因特网)(?:$|[\s_\d-])/i.test(
          g.names.get(to) ?? "",
        );
      const inner = c.interfaces.some(
        (p) =>
          enabled(p) &&
          privateAddress(p.ip) &&
          physical(p.name) !== port.toLowerCase(),
      );
      const out = c.proof.outside.has(local?.name || port);
      if (!inner && !hasNat && !wan) continue;
      const main = dflt.some((r) => via(link, r));
      const pub = publicSide(local?.ip) || publicSide(remote?.ip);
      const upstream = g.conf.get(to);
      const terminal = /^(PC|SRV|AP)\d+$/.test(to);
      if (terminal && !out) continue;
      // Two campuses may use a public /30 (including documentation ranges)
      // for an internal serial exercise. Do not infer Internet access from it.
      if (!wan && !out && !hasNat && business.has(to)) continue;
      if (
        !wan &&
        !pub &&
        !hasNat &&
        (!main || business.has(to) || link.dynamic || upstream?.proof.nat.size)
      )
        continue;
      let reason: Exit["reason"] | undefined;
      if (wan) reason = "wan";
      else if (inner && pub && (serial || main || out))
        reason = serial ? "serial" : "public";
      else if (inner && pub && /^(R|FW)/.test(id) && !link.dynamic)
        reason = "edge";
      else if (out) reason = "nat";
      else if (
        main &&
        inner &&
        /^(R|FW)/.test(id) &&
        !link.dynamic &&
        !business.has(to) &&
        !upstream?.proof.nat.size
      )
        reason = serial ? "serial" : "default";
      if (!reason) continue;
      result.push({ link, reason });
    }
  }
  // A reversed inside/outside pair must not invent a second exit back into
  // the LAN. Prefer the independent WAN evidence for that specific mistake.
  const reversed = new Set(
    result
      .filter(
        ({ link, reason }) =>
          reason !== "nat" &&
          g.conf
            .get(link.from)!
            .proof.inside.has(link.local?.name || link.port),
      )
      .map(({ link }) => link.from),
  );
  const boundary = new Set(
    result
      .filter(
        ({ link, reason }) =>
          reason === "wan" ||
          reason === "nat" ||
          publicSide(link.local?.ip) ||
          publicSide(link.remote?.ip),
      )
      .map(({ link }) => link.from),
  );
  return result.filter(({ link, reason }) => {
    if (reason === "nat") return !reversed.has(link.from);
    // A private next hop immediately before an identified border router is
    // an intermediate hop, even if the border router has no NAT configured.
    return (
      reason === "wan" ||
      !boundary.has(link.to) ||
      publicSide(link.local?.ip) ||
      publicSide(link.remote?.ip)
    );
  });
}

// Candidate physical walks only. The gateway may be a VLAN interface.
// Do not treat switch-only shortcuts as links between routed interfaces.
function walk(
  g: Graph,
  start: string,
  end: string,
  allow: (edge: Link) => boolean,
) {
  const seen = new Set([start]);
  const q = [{ id: start, edges: [] as Link[] }];
  for (let i = 0; i < q.length; i++) {
    const x = q[i];
    if (x.id === end) return x.edges;
    if (x.edges.length >= 15) continue;
    for (const link of g.links.get(x.id) ?? []) {
      if (seen.has(link.to) || !allow(link)) continue;
      seen.add(link.to);
      q.push({ id: link.to, edges: [...x.edges, link] });
    }
  }
}
function carries(p: Port | undefined, vlan?: number) {
  if (!p) return true;
  if (p.shutdown || p.isolated || p.unknownAllowed) return false;
  if (!vlan) return true;
  if (p.mode?.startsWith("VLAN ")) return p.mode === "VLAN " + vlan;
  if (!p.allowed || p.allowed === "all") return true;
  return p.allowed.split(",").some((r) => {
    const [lo, hi = lo] = r.split("-").map(Number);
    return vlan >= lo && vlan <= hi;
  });
}
function access(g: Graph, client: Client, src: Group) {
  const p = src.iface;
  return walk(g, client.id, src.gateway, (l) => {
    if (!carries(l.local, p.vlan) || !carries(l.remote, p.vlan) || l.local?.ip)
      return false;
    if (l.to === src.gateway) {
      return /^vlan/i.test(p.name)
        ? !l.remote?.ip
        : physical(p.name) === l.other.toLowerCase();
    }
    return l.to.startsWith("SW") && !l.remote?.ip;
  });
}

// Compare the best *saved* routes to physical neighbours. Never conclude
// that RIP/OSPF has converged from a pair of network statements.
function toward(g: Graph, src: Group, edge: Link, backTo?: number) {
  const back = backTo !== undefined;
  const start = back ? edge.from : src.gateway,
    end = back ? src.gateway : edge.from;
  const usable = (l: Link) =>
    l.layer3 && l.to !== edge.to && l.from !== edge.to;
  const path = walk(g, start, end, usable);
  if (!path) return;
  const choices = new Map<string, { links: Link[]; certain: boolean }>();
  function lookup(id: string) {
    let pick = choices.get(id);
    if (pick) return pick;
    const c = g.conf.get(id)!,
      adj = g.links.get(id)!;
    let routes = defaults(c);
    if (back) {
      const match = c.routes
        .filter(
          (r) =>
            r.distance < 255 &&
            r.mask !== "0.0.0.0" &&
            ((ip(r.network)! ^ backTo) & ip(r.mask)!) === 0,
        )
        .sort((a, b) => ip(b.mask)! - ip(a.mask)! || a.distance - b.distance);
      if (match.length)
        routes = match.filter(
          (r) => r.mask === match[0].mask && r.distance === match[0].distance,
        );
      else if (adj.some((l) => l.dynamic)) routes = [];
    }
    const links = routes.length
      ? adj.filter((l) => routes.some((r) => via(l, r)))
      : adj.filter((l) => l.dynamic);
    pick = { links, certain: routes.length === 1 && links.length === 1 };
    choices.set(id, pick);
    return pick;
  }
  const selected = walk(
    g,
    start,
    end,
    (l) => usable(l) && lookup(l.from).links.includes(l),
  );
  if (selected) return { path: selected, state: "candidate" as const };
  // A default pointing at another confirmed egress is a bypass candidate,
  // not proof of failure: a more specific route could still win.
  const pick = lookup(start);
  return {
    path,
    state:
      pick.certain && !path.includes(pick.links[0])
        ? ("bypass" as const)
        : ("unknown" as const),
  };
}

export function egressEvidence(
  devices: Device[],
  ids: string[],
  cables: EdgeCable[],
  segment: (a?: string, m?: string) => string,
  speakers: Speaker[],
): Exit[] {
  if (!cables.length) return [];
  const g = graph(devices, ids, cables, speakers);
  const groups = sourceGroups(g, segment);
  const exits = candidates(g, groups);
  const rows: Exit[] = [];
  const accessPaths = new Map<string, Link[] | undefined>();
  for (const { link, reason } of exits) {
    if (rows.length >= 24) break;
    const c = g.conf.get(link.from)!;
    const edge = c.edge;
    const ref = edge.refs.size === 1 ? [...edge.refs][0] : undefined;
    const outside =
      link.local?.name || (validInterface.test(link.port) ? link.port : "");
    const supported =
      !edge.unsupported &&
      c.proof.complete &&
      !c.proof.other &&
      edge.targets.size === 1;
    const translated = supported
      ? [...edge.targets][0] || undefined
      : undefined;
    // A rule using another interface's address cannot prove coverage on
    // this uplink. Keep its name for review, never auto-fix intentional PAT.
    const list =
      ref &&
      supported &&
      (!translated || translated.toLowerCase() === outside.toLowerCase())
        ? edge.acls.get(ref)
        : undefined;
    const firstRule = !list?.unknown && list?.rules[0];
    const row: Exit = {
      device: link.from,
      reason,
      peer: link.to,
      outside: outside || undefined,
      translated,
      linkIssue:
        link.local?.shutdown || link.remote?.shutdown
          ? "shutdown"
          : link.local?.ip && link.remote?.ip && !link.layer3
            ? "address"
            : undefined,
      acl: ref && /^\d{1,4}$/.test(ref) ? ref : undefined,
      wide:
        (firstRule &&
          firstRule.permit &&
          !firstRule.conditional &&
          !firstRule.mask) ||
        undefined,
      direction: "unknown",
      sources: [],
      omitted: 0,
    };
    const incoming = new Set<string>();
    const preferred = defaults(c);
    const alternate =
      preferred.length > 0 &&
      preferred.every(
        (r) =>
          !via(link, r) &&
          g.links.get(link.from)!.some((l) => l.layer3 && via(l, r)),
      );
    for (const src of groups) {
      if (row.sources.length >= 64) {
        row.omitted++;
        continue;
      }
      if (src.gateway === link.to) continue;
      const forward = toward(g, src, link);
      if (!forward) continue;
      const input = forward.path.at(-1)?.remote?.name ?? src.iface.name;
      if (input === outside) continue;
      const linked = src.clients.map((client) => {
        const key = [client.id, src.net, src.gateway].join(":");
        if (!accessPaths.has(key)) accessPaths.set(key, access(g, client, src));
        return { client, access: accessPaths.get(key) };
      });
      const reliable =
        !src.ambiguous &&
        linked.every((x) => x.access) &&
        !link.local?.shutdown &&
        !link.remote?.shutdown &&
        !(link.local?.ip && link.remote?.ip && !link.layer3);
      const route = reliable
        ? alternate
          ? "bypass"
          : forward.state
        : "unknown";
      const verdict =
        list && route === "candidate"
          ? linked.map((x) => match(list, x.client.ip))
          : [];
      const known = verdict.length && !verdict.includes(undefined);
      const missed = known && linked[verdict.indexOf(false)];
      const first = missed || linked.find((x) => x.access);
      if (!first) continue;
      const walk = [
        first.client.id,
        ...first.access!.map((l) => l.to),
        ...forward.path.map((l) => l.to),
      ];
      if (route === "candidate") incoming.add(input);
      const source: Source = {
        net: src.net,
        vlan: src.iface.vlan,
        gateway: src.gateway,
        sample: first.client.id,
        path:
          route !== "bypass" &&
          walk.length <= 16 &&
          new Set(walk).size === walk.length
            ? walk
            : undefined,
        coverage: "unknown",
        total: linked.length,
        route,
        back:
          reliable && route !== "bypass"
            ? (toward(g, src, link, first.client.ip)?.state ?? "unknown")
            : "unknown",
      };
      if (known) {
        const count = verdict.filter(Boolean).length;
        source.coverage = !count
          ? "none"
          : count === linked.length
            ? "all"
            : "some";
        source.matched = count;
        source.missed = missed ? missed.client.id : undefined;
      }
      row.sources.push(source);
    }
    if (incoming.size === 1) row.inside = [...incoming][0];
    if (
      c.proof.inside.has(outside) &&
      [...incoming].some((i) => c.proof.outside.has(i))
    )
      row.direction = "reversed";
    else if (
      c.proof.outside.has(outside) &&
      incoming.size &&
      [...incoming].every((i) => c.proof.inside.has(i))
    )
      row.direction = "match";
    rows.push(row);
  }
  return rows;
}
