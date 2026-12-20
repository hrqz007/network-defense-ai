// A local projection of *selected* IOS and Server-PT settings. The server
// receives equality-preserving aliases, not the original addresses or CLI.
import {
  readLessonTags,
  readLessonField,
  serviceCues,
  lessonHints,
  filterHints,
  readFilter,
  projectFilters,
  type LessonHints,
} from "./lessonPacket";
import { type Proof, emptyProof, readProof, projectProof } from "./packetProof";
import { staticRule, type Mapping } from "./publishing";
import {
  emptyEdge,
  readEdge,
  egressEvidence,
  validInterface,
  type EdgeCable,
} from "./egressEvidence";
type Pool = {
  type: "IOS" | "Server";
  enabled: boolean | null;
  network?: string;
  mask?: string;
  gateway?: string;
  dns?: string;
  start?: string;
  end?: string;
  maximum?: number;
};
type Adapter = { ip?: string; mask?: string; gateway?: string; dhcp?: boolean };
type Route = {
  network: string;
  mask: string;
  port: string;
  hop: string;
  distance: number;
};
type Speaker = {
  protocol: "OSPF" | "RIP" | "EIGRP";
  area: number | null;
  port?: string;
  network?: string;
  wildcard?: string;
};
type Iface = {
  virtual: string[];
  native?: number;
  vlan?: number;
  isolated?: boolean;
  allowed?: string;
  unknownAllowed?: boolean;
  name: string;
  ip?: string;
  mask?: string;
  relays: string[];
  shutdown: boolean;
  mode: string;
  group?: number;
  protocol?: string;
};
export type Config = {
  courseRefs?: ReturnType<typeof courseRefs>;
  snooping?: {
    enabled: boolean;
    vlans: Uint8Array;
    trusted: Map<string, string>;
    partial: boolean;
  };
  publications: Mapping[];
  filters: ReturnType<typeof filterHints>;
  edge: ReturnType<typeof emptyEdge>;
  proof: Proof;
  tags: Set<string>;
  hints: LessonHints;
  ips: string[];
  adapter: Adapter;
  adapters: Adapter[];
  gateway?: string;
  routes: Route[];
  speakers: Speaker[];
  protocol?: Speaker["protocol"];
  omitted: number;
  interfaces: Iface[];
  pools: Pool[];
  excluded: [string, string][];
  disabled: boolean;
  iface?: Iface;
  pool?: Pool;
  active: boolean | null;
};
export function emptyConfig(): Config {
  return {
    publications: [],
    filters: filterHints(),
    edge: emptyEdge(),
    proof: emptyProof(),
    tags: new Set(),
    hints: lessonHints(),
    ips: [],
    adapter: {},
    adapters: [],
    routes: [],
    speakers: [],
    omitted: 0,
    interfaces: [],
    pools: [],
    excluded: [],
    disabled: false,
    active: null,
  };
}
function ip(x?: string) {
  return (
    !!x &&
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(x) &&
    x.split(".").every((v) => Number(v) <= 255)
  );
}
const number = (v: string) =>
  v.split(".").reduce((v, o) => v * 256 + Number(o), 0);
function subnet(addr?: string, mask?: string) {
  if (
    !addr ||
    !mask ||
    !ip(addr) ||
    !ip(mask) ||
    addr === "0.0.0.0" ||
    mask === "0.0.0.0"
  )
    return;
  const m = number(mask),
    bits = m.toString(2).padStart(32, "0");
  if (!/^1+0*$/.test(bits)) return;
  const n = (number(addr) & m) >>> 0;
  return { n, last: n + 0xffffffff - m, bits: bits.replace(/0+$/, "").length };
}
const dotted = (n: number) =>
  [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
function area(v: string) {
  if (ip(v)) return number(v);
  return /^\d{1,10}$/.test(v) && Number(v) <= 4294967295 ? Number(v) : null;
}
function vlanId(v?: string) {
  return v && /^\d{1,4}$/.test(v) && Number(v) > 0 && Number(v) < 4095
    ? Number(v)
    : undefined;
}
// Preserve exact allowed sets, including the effect of add/remove/except.
// Invalid or truncated commands have unknown semantics, never "allow none".
function trunkList(p: Iface, line: string) {
  const m =
    /^switchport trunk allowed vlan (?:(add|remove|except) )?(all|none|[\d,-]+)$/.exec(
      line,
    );
  if (!m || line.length > 256 || p.unknownAllowed) {
    p.unknownAllowed = true;
    return;
  }
  const op = m[1],
    token = m[2];
  if (!op && (token === "none" || token === "all")) {
    p.allowed = token;
    return;
  }
  const list = (value: string, target: Uint8Array, on: number) => {
    if (value === "all" || value === "none") {
      if (value === "all") target.fill(on);
      return true;
    }
    for (const part of value.split(",")) {
      if (!/^\d{1,4}(?:-\d{1,4})?$/.test(part)) return false;
      const [a, b = a] = part.split("-").map(Number);
      if (a < 1 || a > b || b > 4094) return false;
      target.fill(on, a, b + 1);
    }
    return true;
  };
  if (!op) {
    const test = new Uint8Array(4095);
    if (!list(token, test, 1)) p.unknownAllowed = true;
    else p.allowed = token;
    return;
  }
  const values = new Uint8Array(4095);
  if (
    !list(op === "except" ? "all" : (p.allowed ?? "all"), values, 1) ||
    !list(token, values, op === "add" ? 1 : 0)
  ) {
    p.unknownAllowed = true;
    return;
  }
  const parts: string[] = [];
  for (let i = 1; i < values.length; i++)
    if (values[i]) {
      const start = i;
      while (values[i + 1]) i++;
      parts.push(i === start ? String(i) : start + "-" + i);
    }
  p.allowed = parts.join(",") || "none";
  if (p.allowed.length > 512) p.unknownAllowed = true;
}
function readSnooping(c: Config, line: string) {
  const m = /^(no )?ip dhcp snooping(?: (.*))?$/i.exec(
    line.trim().replace(/\s+/g, " "),
  );
  if (!m) return;
  const state = (c.snooping ??= {
    enabled: false,
    vlans: new Uint8Array(4095),
    trusted: new Map<string, string>(),
    partial: false,
  });
  const value = m[2]?.toLowerCase();
  if (!value) state.enabled = !m[1];
  else if (value === "trust") {
    const port = c.proof.iface;
    if (
      !/^(?:(?:Fast|Gigabit|TenGigabit)?Ethernet|Port-channel)\d{1,4}(?:\/\d{1,4}){0,3}$/i.test(
        port,
      )
    )
      state.partial = true;
    else if (m[1]) state.trusted.delete(port.toLowerCase());
    else state.trusted.set(port.toLowerCase(), port);
  } else if (/^vlan(?: |$)/.test(value)) {
    if (value === "vlan" && m[1]) {
      state.vlans.fill(0);
      return;
    }
    for (const range of value.slice(5).split(",")) {
      if (line.length > 256 || !/^\d{1,4}(?:-\d{1,4})?$/.test(range)) {
        state.partial = true;
        return;
      }
      const [first, last = first] = range.split("-").map(Number);
      if (first < 1 || last > 4094 || first > last) {
        state.partial = true;
        return;
      }
      state.vlans.fill(m[1] ? 0 : 1, first, last + 1);
    }
  }
}

// Names are compared only inside one device and never included in signals.
// For credential-bearing directives only count the presence of a declaration.
function courseRefs() {
  const pairs = () => ({ defs: new Set<string>(), refs: new Set<string>() });
  return {
    login: pairs(),
    authorization: pairs(),
    pool: pairs(),
    transform: pairs(),
    dynamic: pairs(),
    acl: pairs(),
    map: pairs(),
    applied: new Set<string>(),
    fallback: new Set<string>(),
    radius: 0,
    local: 0,
    aaa: false,
    context: "",
    partial: false,
  };
}

function readCourseRefs(c: Config, line: string) {
  if (
    !/^\s*(?:aaa|username|radius-server|radius|crypto|pool|ip local pool|access-list|ip access-list|set transform-set|match address|interface|exit|end|no|!)(?:\s|$)/i.test(
      line,
    )
  )
    return;
  const s = (c.courseRefs ??= courseRefs());
  if (/^\s*username\s+/i.test(line)) {
    s.local++;
    return;
  }
  if (/^\s*(?:radius-server\s+host|radius\s+server)\s+/i.test(line)) {
    s.radius++;
    return;
  }
  if (/^\s*crypto\s+isakmp\s+key\b/i.test(line)) return;
  const v = line.trim().replace(/\s+/g, " ");
  if (
    /^no (?:aaa|username|radius-server|radius|crypto|ip local pool|access-list|ip access-list|pool|set transform-set|match address)\b/i.test(
      v,
    )
  )
    s.partial = true;
  if (/^(?:!|exit|end|interface|crypto)\b/i.test(v) || v === "!")
    s.context = "";
  if (/^aaa new-model$/i.test(v)) s.aaa = true;
  let m;
  if ((m = /^aaa authentication login (\S+) (.+)$/i.exec(v))) {
    s.login.defs.add(m[1]);
    if (/^group radius local(?:-case)?$/i.test(m[2])) s.fallback.add(m[1]);
  } else if ((m = /^aaa authorization network (\S+) /i.exec(v)))
    s.authorization.defs.add(m[1]);
  else if ((m = /^ip local pool (\S+) /i.exec(v))) s.pool.defs.add(m[1]);
  else if (/^crypto isakmp client configuration group \S+$/i.test(v))
    s.context = "client";
  else if (s.context === "client" && (m = /^pool (\S+)$/i.exec(v)))
    s.pool.refs.add(m[1]);
  else if ((m = /^crypto ipsec transform-set (\S+) /i.exec(v)))
    s.transform.defs.add(m[1]);
  else if (
    (m =
      /^(?:access-list|ip access-list (?:standard|extended)) (\S+)(?: |$)/i.exec(
        v,
      ))
  )
    s.acl.defs.add(m[1]);
  else if ((m = /^crypto dynamic-map (\S+) \d+$/i.exec(v))) {
    s.dynamic.defs.add(m[1]);
    s.context = "policy";
  } else if (
    (m =
      /^crypto map (\S+) \d+ ipsec-(?:isakmp|manual)(?: dynamic (\S+))?$/i.exec(
        v,
      ))
  ) {
    s.map.defs.add(m[1]);
    if (m[2]) s.dynamic.refs.add(m[2]);
    s.context = "policy";
  } else if (
    (m =
      /^crypto map (\S+) (client authentication|isakmp authorization) list (\S+)$/i.exec(
        v,
      ))
  ) {
    s.map.refs.add(m[1]);
    (/^client/i.test(m[2]) ? s.login : s.authorization).refs.add(m[3]);
  } else if ((m = /^crypto map (\S+)$/i.exec(v))) {
    if (c.proof.iface) s.applied.add(m[1]);
    else s.partial = true;
  } else if (
    s.context === "policy" &&
    (m = /^set transform-set (.+)$/i.exec(v))
  ) {
    for (const name of m[1].split(" ")) s.transform.refs.add(name);
  } else if (s.context === "policy" && (m = /^match address (\S+)$/i.exec(v)))
    s.acl.refs.add(m[1]);
  else if (/^crypto (?:dynamic-map|map \S+ \d+)\b/i.test(v)) s.partial = true;
}

function courseCounts(c: Config, device: string) {
  const s = c.courseRefs;
  if (!s || !c.proof.complete || s.partial || !/^(?:SW|R)\d+$/.test(device))
    return [];
  const missing = (set: Set<string>, defs: Set<string>) =>
    [...set].filter((name) => !defs.has(name)).length;
  const references = [
    s.login,
    s.authorization,
    s.pool,
    s.transform,
    s.dynamic,
    s.acl,
    s.map,
  ];
  const checked =
    references.reduce((n, pair) => n + pair.refs.size, 0) +
    s.applied.size +
    s.map.defs.size;
  const fallback = s.aaa ? s.fallback.size : 0;
  if (!checked && !fallback) return [];
  return [
    {
      device,
      fallback,
      radius: s.radius,
      local: s.local,
      checked,
      lists:
        missing(s.login.refs, s.login.defs) +
        missing(s.authorization.refs, s.authorization.defs),
      pools: missing(s.pool.refs, s.pool.defs),
      transforms: missing(s.transform.refs, s.transform.defs),
      dynamic: missing(s.dynamic.refs, s.dynamic.defs),
      filters: missing(s.acl.refs, s.acl.defs),
      policies: missing(s.map.refs, s.map.defs),
      undefinedMaps: missing(s.applied, s.map.defs),
      unapplied: missing(s.map.defs, s.applied),
    },
  ];
}

function ios(c: Config, v: string) {
  if (/^\s*ip\s+nat\s+(?:inside|outside)\s+source\s+static\b/i.test(v)) {
    const rule = staticRule(v);
    if (rule && c.publications.length < 512) c.publications.push(rule);
    else c.omitted++;
  }
  readEdge(c.edge, v);
  readProof(c.proof, v);
  readSnooping(c, v);
  readCourseRefs(c, v);
  readFilter(c.filters, v, c.proof.iface);
  readLessonTags(c.tags, v);
  if (c.protocol === "RIP" && v === "version 2") c.tags.add("RIPv2");
  const [a, b, d, e, f, g, h] = v.split(/\s+/);
  if (v === "no service dhcp") c.disabled = true;
  if (v === "service dhcp") c.disabled = false;
  if (
    !/^\s/.test(v) &&
    (a === "!" ||
      a === "exit" ||
      a === "router" ||
      a === "interface" ||
      (a === "ip" &&
        ((b === "dhcp" && (d === "pool" || d === "excluded-address")) ||
          b === "route")) ||
      a === "line" ||
      a === "end")
  ) {
    c.iface = undefined;
    c.protocol = undefined;
    c.pool = undefined;
  }
  if (
    a === "router" &&
    ["rip", "ospf", "eigrp"].includes(b) &&
    !v.includes(" vrf ")
  )
    c.protocol = b.toUpperCase() as Speaker["protocol"];
  if (a === "network" && c.protocol && ip(b)) {
    const zone = c.protocol === "OSPF" && e === "area" ? area(f) : null;
    if (c.protocol === "OSPF" && (!ip(d) || zone === null)) c.omitted++;
    else
      c.speakers.push({
        protocol: c.protocol,
        area: zone,
        network: b,
        wildcard: ip(d) ? d : undefined,
      });
  }
  if (a === "ip" && b === "route") {
    const iface = validInterface.test(f) || /^Null0$/i.test(f);
    const next = iface ? g : f;
    const hop = ip(next) ? next : "";
    const metric = iface ? (hop ? h : g) : g;
    if (ip(d) && ip(e) && (hop || iface))
      c.routes.push({
        network: d,
        mask: e,
        port: iface ? f : "",
        hop,
        distance:
          /^\d{1,3}$/.test(metric) && Number(metric) <= 255
            ? Number(metric)
            : 1,
      });
    else c.omitted++;
  }
  if (
    c.routes.length > 1024 ||
    c.speakers.length > 1024 ||
    c.interfaces.length > 2048
  )
    throw Error("单台设备配置记录过多，请按区域拆分。");
  if (a === "interface" && validInterface.test(b)) {
    c.iface = {
      name: b,
      relays: [],
      virtual: [],
      shutdown: false,
      mode: "",
      vlan: vlanId(/^vlan(\d+)$/i.exec(b)?.[1]),
    };
    c.interfaces.push(c.iface);
  }
  if (a === "ip" && b === "dhcp" && d === "pool") {
    c.pool = { type: "IOS", enabled: null };
    c.pools.push(c.pool);
  }
  if (
    a === "ip" &&
    b === "dhcp" &&
    d === "excluded-address" &&
    ip(e) &&
    (!f || ip(f))
  )
    c.excluded.push([e, f || e]);
  if (c.pool) {
    if (a === "network" && ip(b) && ip(d)) {
      c.pool.network = b;
      c.pool.mask = d;
    }
    if (a === "default-router" && ip(b)) c.pool.gateway = b;
    if (a === "dns-server" && ip(b)) c.pool.dns = b;
  }
  const p = c.iface;
  if (!p) return;
  if (a === "ip" && b === "address" && ip(d) && ip(e)) {
    p.ip = d;
    p.mask = e;
  }
  if (a === "ip" && b === "helper-address" && ip(d)) p.relays.push(d);
  if (v === "shutdown") p.shutdown = true;
  if (a === "standby" && p.virtual.length < 16) {
    const addr = b === "ip" ? d : d === "ip" ? e : "";
    if (ip(addr) && addr !== "0.0.0.0") p.virtual.push(addr);
  }
  if (a === "ip" && b === "ospf" && e === "area" && area(f) !== null)
    c.speakers.push({ protocol: "OSPF", area: area(f), port: p.name });
  if (a === "encapsulation" && b?.toLowerCase() === "dot1q") p.vlan = vlanId(d);
  if (/^(ip )?vrf forwarding /.test(v)) p.isolated = true;
  if (v.startsWith("switchport trunk allowed vlan ")) trunkList(p, v);
  if (v.startsWith("switchport trunk native vlan ")) p.native = vlanId(f);
  if (v === "no shutdown") p.shutdown = false;
  if (
    /^channel-group \d{1,4} mode (active|passive|desirable|auto|on)(?: non-silent)?$/i.test(
      v,
    )
  ) {
    p.group = Number(b);
    p.protocol = e.toLowerCase();
  }
  if (v === "switchport mode trunk") p.mode = "Trunk";
  if (v === "switchport mode access" && !p.mode) p.mode = "Access";
  if (v === "no switchport") p.mode = "三层口";
  if (/^switchport access vlan \d{1,4}$/.test(v) && p.mode !== "Trunk")
    p.mode = "VLAN " + e;
}
const server = "DHCP_SERVERS/ASSOCIATED_PORTS/ASSOCIATED_PORT/DHCP_SERVER/";
export function readEvidence(c: Config, path: string, v: string) {
  if (path === "RUNNINGCONFIG/LINE") {
    ios(c, v);
    return;
  }
  readLessonField(c.tags, c.hints, path, v);
  if (path === "GATEWAY" && ip(v)) c.gateway = v;
  else if (/^MODULE\/(?:SLOT\/MODULE\/)*PORT(?:\/[A-Z_]+)?$/.test(path)) {
    const key = path.split("/").at(-1);
    if (key === "IP" && ip(v) && v !== "0.0.0.0") {
      c.ips.push(v);
      c.adapter.ip = v;
    }
    if (key === "SUBNET" && ip(v)) c.adapter.mask = v;
    if (key === "PORT_GATEWAY" && ip(v) && v !== "0.0.0.0")
      c.adapter.gateway = v;
    if (key === "PORT_DHCP_ENABLE" && /^(?:true|false|0|1)$/i.test(v))
      c.adapter.dhcp = /^(?:true|1)$/i.test(v);
    if (/^(?:true|1)$/i.test(v)) {
      if (key === "IPV6_ENABLED") c.tags.add("IPv6");
      if (key === "IPV6_PORT_DHCP_ENABLED") c.tags.add("DHCPv6");
      if (key === "IPV6_ADDRESS_AUTOCONFIG") c.tags.add("SLAAC");
    }
    if (key === "PORT") {
      if (c.adapter.ip || c.adapter.dhcp) c.adapters.push(c.adapter);
      c.adapter = {};
    }
  } else if (path === server + "ENABLED")
    c.active = /^(1|true)$/i.test(v)
      ? true
      : /^(0|false)$/i.test(v)
        ? false
        : null;
  else if (path === server + "POOLS/POOL") c.pool = undefined;
  else if (path.startsWith(server + "POOLS/POOL/")) {
    if (!c.pool || c.pool.type !== "Server") {
      c.pool = { type: "Server", enabled: c.active };
      c.pools.push(c.pool);
    }
    const key = path.slice((server + "POOLS/POOL/").length);
    if (key === "MAX_USERS" && /^\d{1,8}$/.test(v)) c.pool.maximum = Number(v);
    if (ip(v)) {
      if (key === "NETWORK") c.pool.network = v;
      if (key === "MASK") c.pool.mask = v;
      if (key === "DEFAULT_ROUTER") c.pool.gateway = v;
      if (key === "DNS_SERVER") c.pool.dns = v;
      if (key === "START_IP") c.pool.start = v;
      if (key === "END_IP") c.pool.end = v;
    }
  }
}
export function projectEvidence(
  devices: { config: Config; name?: string }[],
  ids: string[],
  cables: EdgeCable[] = [],
) {
  const table = new Map<string, string>(),
    nets = new Map<string, string>(),
    local: string[] = [];
  function address(v?: string) {
    if (!v || !ip(v) || v === "0.0.0.0") return "";
    v = dotted(number(v));
    if (!table.has(v)) table.set(v, "IP" + (table.size + 1));
    return table.get(v)!;
  }
  function segment(a?: string, m?: string) {
    const x = subnet(a, m);
    if (!x) return "";
    const k = dotted(x.n) + "/" + x.bits;
    if (!nets.has(k)) nets.set(k, "N" + (nets.size + 1) + "/" + x.bits);
    return nets.get(k)!;
  }
  const ports: {
    device: string;
    port: string;
    address: string;
    net: string;
    vlan?: number;
    virtual?: string[];
    boundary?: boolean;
    isolated?: boolean;
    badMask?: boolean;
    helpers: string[];
    shutdown: boolean;
    setting: string;
    group: number;
    mode: string;
  }[] = [];
  const pools: {
    device: string;
    type: string;
    enabled: boolean | null;
    net: string;
    gateway: string;
    dns: string;
    excluded: number;
    gatewayExcluded: boolean | null;
    capacity: number | null;
    rangeOK: boolean | null;
    gatewayOK: boolean | null;
    collision: boolean;
    start: string;
    end: string;
  }[] = [];
  devices.forEach(({ config: c }, i) => {
    const id = ids[i];
    c.ips.forEach((v) => {
      if (id.startsWith("SRV"))
        ports.push({
          device: id,
          port: "Server",
          address: address(v),
          net: "",
          helpers: [],
          shutdown: false,
          setting: "",
          group: 0,
          mode: "",
        });
    });
    for (const p of c.interfaces) {
      if (
        !p.group &&
        !p.relays.length &&
        !p.ip &&
        !p.virtual.length &&
        !/^Port-channel/i.test(p.name)
      )
        continue;
      const net = segment(p.ip, p.mask),
        prefix = subnet(p.ip, p.mask);
      ports.push({
        device: id,
        port: p.name,
        vlan: p.vlan,
        virtual: p.virtual.map(address).filter(Boolean),
        isolated: p.isolated,
        badMask: !!p.ip && !!p.mask && !prefix,
        boundary:
          !!p.ip &&
          !!prefix &&
          prefix.bits < 31 &&
          [prefix.n, prefix.last].includes(number(p.ip)),
        address: address(p.ip),
        net,
        helpers: p.relays.map(address).filter(Boolean),
        shutdown: p.shutdown,
        setting: p.mode,
        group: p.group || 0,
        mode: p.protocol || "",
      });
      if (p.ip || p.relays.length)
        local.push(
          [
            id + " · " + p.name,
            net,
            p.ip,
            p.mask,
            ...p.relays.map((x) => "ip helper-address " + x),
          ]
            .filter(Boolean)
            .join("  "),
        );
    }
    if (pools.length + c.pools.length > 256 || c.excluded.length > 4096)
      throw Error("工程配置较大，请分区域导入。");
    for (const [idx, q] of c.pools.entries()) {
      const a = q.network && q.network !== "0.0.0.0" ? q.network : q.start;
      const net = segment(a, q.mask),
        s = subnet(a, q.mask);
      const gateway = address(q.gateway),
        g = q.gateway ? number(q.gateway) : 0;
      const server = q.type === "Server";
      const first = q.start ? number(q.start) : null,
        last = q.end ? number(q.end) : null;
      const exclude =
        server || !s
          ? []
          : c.excluded.filter(
              ([x, y]) => number(x) <= s.last && number(y) >= s.n,
            );
      let rangeOK: boolean | null = null;
      if (server && s && first !== null && last !== null)
        rangeOK =
          first > s.n &&
          last < s.last &&
          first <= last &&
          (q.maximum === undefined || q.maximum === last - first + 1);
      const collision =
        server &&
        first !== null &&
        last !== null &&
        [g, ...c.ips.map(number)].some((z) => z > 0 && first <= z && last >= z);
      pools.push({
        device: id,
        type: q.type,
        enabled: server ? q.enabled : c.disabled ? false : null,
        net,
        gateway,
        dns: address(q.dns),
        start: address(q.start),
        end: address(q.end),
        capacity: q.maximum ?? null,
        rangeOK,
        collision,
        excluded: exclude.length,
        gatewayExcluded:
          !server && g && s
            ? exclude.some(([x, y]) => number(x) <= g && g <= number(y))
            : null,
        gatewayOK: s && g ? g > s.n && g < s.last : null,
      });
      if (!server || q.enabled === true)
        local.push(
          [
            id + " · " + q.type + " 池 " + (idx + 1) + " · " + net,
            server ? "Services → DHCP" : "ip dhcp pool <池 " + (idx + 1) + ">",
            server
              ? "起止 " +
                (q.start || "未列出") +
                " – " +
                (q.end || "未列出") +
                "  掩码 " +
                (q.mask || "未列出")
              : q.network
                ? "network " + q.network + " " + q.mask
                : "",
            q.gateway ? (server ? "网关 " : "default-router ") + q.gateway : "",
            q.dns ? (server ? "DNS " : "dns-server ") + q.dns : "",
            ...exclude
              .slice(0, 15)
              .map(
                ([x, y]) =>
                  "ip dhcp excluded-address " + x + (x === y ? "" : " " + y),
              ),
          ]
            .filter(Boolean)
            .join("\n"),
        );
    }
  });
  if (
    ports.length > 1024 ||
    pools.length > 256 ||
    ports.some((p) => p.helpers.length > 16)
  )
    throw Error("工程配置较大，请分区域导入。");
  const rest = auditSignals(devices, ids, address, segment, local);
  const checks = projectProof(
    devices.map((d) => d.config.proof),
    ids,
    address,
    segment,
  );
  serviceCues(devices);
  const lessons = devices.flatMap(({ config: c }, i) => {
    const tags = c.tags;
    for (const p of c.interfaces) {
      // An unused default Vlan1 or an arbitrary subinterface is not a routed VLAN.
      if (!p.vlan || !p.ip || p.ip === "0.0.0.0" || !subnet(p.ip, p.mask))
        continue;
      if (/^vlan\d+$/i.test(p.name)) tags.add("SVI").add("VLAN");
      if (/ethernet[\d/]+\.\d+$/i.test(p.name)) tags.add("单臂路由");
    }
    for (const host of c.adapters) {
      if (host.dhcp) tags.add("DHCP客户端");
      if (host.ip && /^(PC|SRV)/.test(ids[i])) tags.add("IPv4地址");
      if (host.gateway) tags.add("默认网关");
    }
    if (
      c.pools.some(
        (q) =>
          q.type === "Server" &&
          q.enabled === true &&
          q.start &&
          q.start !== "0.0.0.0",
      )
    )
      tags.add("DHCP地址池");
    return tags.size ? [{ device: ids[i], terms: [...tags].sort() }] : [];
  });
  const egress = egressEvidence(devices, ids, cables, segment, rest.speakers);
  const publications: (Mapping & { device: string })[] = [];
  for (const [i, { config }] of devices.entries()) {
    if (!/^(R|SW)\d+$/.test(ids[i])) continue;
    for (const mapping of config.publications) {
      if (publications.length >= 512) {
        rest.omitted++;
        break;
      }
      publications.push({
        ...mapping,
        device: ids[i],
        inside: address(mapping.inside),
        outside: address(mapping.outside),
      });
    }
  }
  const filters = devices.flatMap(({ config: c }, i) =>
    projectFilters(c.filters, ids[i], c.proof.complete),
  );
  const courseChecks = devices.flatMap(({ config: c }, i) => courseCounts(c, ids[i]));
  const snooping = devices.flatMap(({ config: c }, i) => {
    const s = c.snooping;
    if (!s || !ids[i].startsWith("SW")) return [];
    return [{
      device: ids[i],
      enabled: s.enabled,
      vlanCount: s.vlans.reduce((sum, n) => sum + n, 0),
      trusted: [...s.trusted.values()].slice(0, 64),
      partial: s.partial || s.trusted.size > 64 || !c.proof.complete,
    }];
  });
  if (filters.length > 512)
    for (const row of filters) {
      row.partial = true;
      row.shadow = row.icmpOnly = false;
    }
  return {
    signals: {
      ...(courseChecks.length ? { courseChecks } : {}),
      ...(publications.length ? { publications } : {}),
      ...(filters.length ? { filters: filters.slice(0, 512) } : {}),
      ...(snooping.length ? { snooping } : {}),
      ports,
      pools,
      ...rest,
      checks,
      lessons,
      ...(egress.length ? { egress } : {}),
    },
    local,
    auditMap: {
      ips: Object.fromEntries(table),
      nets: Object.fromEntries(nets),
    },
  };
}

// All arithmetic takes place before pseudonymization. The server gets
// relationships such as "this hop is on-link" and a canonical subnet ID.
function auditSignals(
  devices: { config: Config }[],
  ids: string[],
  address: (x?: string) => string,
  segment: (a?: string, b?: string) => string,
  local: string[],
) {
  const hosts: {
    device: string;
    address: string;
    net: string;
    gateway: string;
    gatewayOK: boolean | null;
    gatewayNet?: string;
    excludedBy?: string[];
    dhcp: boolean | null;
    boundary: boolean;
    badMask: boolean;
  }[] = [];
  const routes: {
    device: string;
    net: string;
    hop: string;
    port: string;
    distance: number;
    direct: string[];
    recursive: string[];
    misaligned: boolean;
  }[] = [];
  const speakers: {
    device: string;
    protocol: string;
    area: number | null;
    nets: string[];
    ports: string[];
  }[] = [];
  const switchports: {
    device: string;
    port: string;
    allowed: string;
    native: number | null;
    shutdown: boolean;
    trunk: boolean;
  }[] = [];
  const pending: {
    host: number;
    gw?: string;
    mask?: string;
    fixed?: number;
  }[] = [];
  const ranges = new Map<string, { n: number; last: number }>();
  let omitted = 0;
  function cap() {
    throw Error("工程配置数量超过分析上限，请按区域拆分。");
  }
  devices.forEach(({ config: c }, i) => {
    const device = ids[i];
    omitted += c.omitted;
    if (/^(PC|SRV)/.test(device)) {
      for (const a of c.adapters) {
        if (hosts.length >= 1024) cap();
        const range = subnet(a.ip, a.mask),
          // The device-wide gateway cannot be assigned to an arbitrary adapter.
          gw = a.gateway || (c.adapters.length === 1 ? c.gateway : undefined);
        const gateway = address(gw);
        const gatewayOK =
          range && gateway && gw && range.bits < 31
            ? number(gw) > range.n && number(gw) < range.last
            : null;
        const net = segment(a.ip, a.mask);
        hosts.push({
          device,
          address: address(a.ip),
          net,
          gateway,
          gatewayOK,
          dhcp: a.dhcp ?? null,
          boundary:
            !!range &&
            !!a.ip &&
            range.bits < 31 &&
            [range.n, range.last].includes(number(a.ip)),
          badMask: !!a.ip && !!a.mask && !range,
        });
        if (net && range)
          pending.push({
            host: hosts.length - 1,
            gw,
            mask: a.mask,
            fixed: a.ip && a.dhcp === false ? number(a.ip) : undefined,
          });
        if (net && range) ranges.set(net, range);
        if (a.ip || (gw && gateway))
          local.push(
            [device + " · 终端", net, a.ip, a.mask, gateway ? "网关 " + gw : ""]
              .filter(Boolean)
              .join("  "),
          );
      }
    }
    const interfaces = [] as {
      port: string;
      net: string;
      ip: number;
      n: number;
      last: number;
    }[];
    for (const p of c.interfaces) {
      const range = subnet(p.ip, p.mask);
      if (range && p.ip && !p.isolated) {
        const net = segment(p.ip, p.mask);
        ranges.set(net, range);
        interfaces.push({
          port: p.name,
          ip: number(p.ip),
          net,
          n: range.n,
          last: range.last,
        });
      }
      if (p.unknownAllowed) omitted++;
      if (
        p.mode === "Trunk" ||
        p.native ||
        p.allowed ||
        p.shutdown ||
        /^Port-channel/i.test(p.name)
      ) {
        if (switchports.length >= 4096) cap();
        switchports.push({
          device,
          port: p.name,
          allowed: p.unknownAllowed ? "" : (p.allowed ?? ""),
          native: p.native || null,
          shutdown: p.shutdown,
          trunk: p.mode === "Trunk",
        });
      }
    }
    if (
      interfaces.length > 1024 ||
      speakers.length + c.speakers.length > 1024 ||
      routes.length + c.routes.length > 1024
    )
      cap();
    for (const r of c.routes) {
      const range = subnet(r.network, r.mask),
        isDefault = r.network === "0.0.0.0" && r.mask === "0.0.0.0";
      if (!range && !isDefault) {
        omitted++;
        continue;
      }
      const net = isDefault ? "default" : segment(r.network, r.mask);
      const direct: string[] = [],
        recursive: string[] = [];
      if (r.hop) {
        const hop = number(r.hop);
        for (const p of interfaces)
          if (hop >= p.n && hop <= p.last) direct.push(p.port);
        if (!direct.length) {
          let best = 0;
          for (const alt of c.routes) {
            if (alt === r) continue;
            const s = subnet(alt.network, alt.mask);
            if (!s || s.bits < best || hop < s.n || hop > s.last) continue;
            if (s.bits > best) recursive.length = 0;
            best = s.bits;
            recursive.push(segment(alt.network, alt.mask));
          }
        }
      }
      routes.push({
        device,
        net,
        hop: address(r.hop),
        port: r.port,
        direct: direct.slice(0, 16),
        recursive: [...new Set(recursive)].slice(0, 8),
        distance: r.distance,
        misaligned: !!range && range.n !== number(r.network),
      });
      local.push(
        [
          device + " · " + (isDefault ? "默认路由" : net),
          "ip route",
          r.network,
          r.mask,
          r.port,
          r.hop,
          r.distance !== 1 ? String(r.distance) : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    }
    for (const s of c.speakers) {
      // A network statement selects participating interfaces. It does not
      // establish a neighbour or guarantee a route is advertised or installed.
      const value = number(s.network || "0.0.0.0"),
        first = value >>> 24;
      const mask = s.wildcard
        ? ~number(s.wildcard)
        : first < 128
          ? 0xff000000
          : first < 192
            ? 0xffff0000
            : 0xffffff00;
      const matched = interfaces.filter((p) =>
        s.port ? p.port === s.port : ((p.ip ^ value) & mask) === 0,
      );
      if (matched.length > 128) {
        omitted++;
        continue;
      }
      speakers.push({
        device,
        protocol: s.protocol,
        area: s.area,
        ports: matched.map((p) => p.port),
        nets: [...new Set(matched.map((p) => p.net))],
      });
    }
  });
  // Compute these relationships locally, after the original aliases have been assigned.
  // A matching exclusion is a saved range, never evidence of a dynamic binding.
  for (const p of pending) {
    const host = hosts[p.host];
    if (host.gateway && host.gatewayOK === false)
      host.gatewayNet = segment(p.gw, p.mask);
  }
  for (const [i, { config }] of devices.entries()) {
    if (config.disabled || !config.excluded.length) continue;
    const nets = new Set(
      config.pools
        .filter((p) => p.type === "IOS")
        .map((p) => segment(p.network, p.mask)),
    );
    const candidates = pending.filter(
      (p) => p.fixed !== undefined && nets.has(hosts[p.host].net),
    );
    if (!candidates.length) continue;
    const excludes = config.excluded
      .map(([l, r]) => [number(l), number(r)])
      .sort((a, b) => a[0] - b[0]);
    let pos = 0,
      high = -1;
    for (const p of candidates.sort((a, b) => a.fixed! - b.fixed!)) {
      const addressValue = p.fixed!;
      while (pos < excludes.length && excludes[pos][0] <= addressValue)
        high = Math.max(high, excludes[pos++][1]);
      if (addressValue <= high) {
        const refs = (hosts[p.host].excludedBy ??= []);
        if (refs.length < 16) refs.push(ids[i]);
      }
    }
  }
  const overlaps: { a: string; b: string }[] = [];
  const sorted = Array.from(ranges.entries()).sort(
    (a, b) => a[1].n - b[1].n || b[1].last - a[1].last,
  );
  outer: for (let i = 0; i < sorted.length; i++) {
    const [a, x] = sorted[i];
    for (let j = i + 1; j < sorted.length && sorted[j][1].n <= x.last; j++) {
      if (overlaps.length >= 1024) {
        omitted++;
        break outer;
      }
      overlaps.push({ a, b: sorted[j][0] });
    }
  }
  return { hosts, routes, speakers, switchports, overlaps, omitted };
}
