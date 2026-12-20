// Keep running-config names and show output in this tab. Only normalized facts cross the boundary.
type Standby = {
  port: string;
  group: number;
  version: number;
  ip?: string;
  priority: number;
  preempt: boolean;
  track: boolean;
};
export type Proof = {
  iface: string;
  version: number;
  inside: Set<string>;
  outside: Set<string>;
  nat: Set<string>;
  acls: Set<string>;
  applied: Set<string>;
  standby: Map<string, Standby>;
  complete: boolean;
  other: boolean;
};
export function emptyProof(): Proof {
  return {
    iface: "",
    version: 1,
    inside: new Set(),
    outside: new Set(),
    nat: new Set(),
    acls: new Set(),
    applied: new Set(),
    standby: new Map(),
    complete: false,
    other: false,
  };
}
const iface =
  /^(?:Vlan|Loopback|FastEthernet|GigabitEthernet|TenGigabitEthernet|Ethernet|Serial|Port-channel)\d{1,4}(?:\/\d{1,4}){0,3}(?:\.\d{1,4})?$/i;
export function readProof(p: Proof, line: string) {
  const v = line.trim();
  const parts = v.split(/\s+/);
  if (parts[0] === "interface") {
    p.iface = iface.test(parts[1]) ? parts[1] : "";
    p.version = 1;
    return;
  }
  if (["!", "exit", "end", "router", "line"].includes(parts[0])) p.iface = "";
  if (v === "end") p.complete = true;
  const acl = v.match(
    /^(?:access-list |ip access-list (?:standard|extended) )(\S+)/i,
  );
  if (acl) p.acls.add(acl[1]);
  if (/^ip nat (?:inside|outside) source /i.test(v)) {
    const a = v.match(/\blist (\S+)/);
    if (a) p.applied.add(a[1]);
    p.nat.add(
      /\bstatic\b/i.test(v)
        ? "static"
        : /\boverload\b/i.test(v)
          ? "pat"
          : "dynamic",
    );
  } else if (
    /^(?:nat\s*\(|ip nat enable|ip nat outside (?!source)|ip nat.*destination |nat \S+ |global\s*\()/i.test(
      v,
    )
  )
    p.other = true;
  if (!p.iface) return;
  if (v === "ip nat inside") p.inside.add(p.iface);
  if (v === "ip nat outside") p.outside.add(p.iface);
  if (/^standby version [12]$/.test(v)) {
    p.version = Number(parts[2]);
    for (const r of p.standby.values())
      if (r.port === p.iface) r.version = p.version;
  }
  const m = v.match(
    /^standby (?:([0-9]{1,4}) )?(ip|priority|preempt|track)(?: (.*))?$/i,
  );
  if (!m) return;
  const group = Number(m[1] || 0),
    key = p.iface + "-" + group;
  const r: Standby = p.standby.get(key) || {
    port: p.iface,
    group,
    version: p.version,
    priority: 100,
    preempt: false,
    track: false,
  };
  if (m[2] === "ip" && m[3] && !m[3].includes("secondary"))
    r.ip = m[3].split(" ")[0];
  if (m[2] === "priority" && /^\d{1,3}$/.test(m[3])) r.priority = Number(m[3]);
  if (m[2] === "preempt") r.preempt = true;
  if (m[2] === "track") r.track = true;
  p.standby.set(key, r);
}
export function projectProof(
  items: Proof[],
  ids: string[],
  address: (x?: string) => string,
  _segment: (a?: string, m?: string) => string,
) {
  return items.flatMap((p, i) => {
    if (
      !p.inside.size &&
      !p.outside.size &&
      !p.nat.size &&
      !p.standby.size &&
      !p.other &&
      !p.complete
    )
      return [];
    return [
      {
        device: ids[i],
        inside: [...p.inside],
        outside: [...p.outside],
        nat: [...p.nat],
        missingACL: [...p.applied].some((v) => !p.acls.has(v)),
        complete: p.complete,
        other: p.other,
        standby: [...p.standby.values()].map(({ ip, ...v }) => ({
          ...v,
          vip: address(ip),
        })),
      },
    ];
  });
}
type MapData = { ips: Record<string, string>; nets: Record<string, string> };
export type Snapshot = {
  device: string;
  kind: "route" | "nat" | "hsrp" | "channel" | "vpn";
  tunnel?: {
    port: string;
    local: string;
    remote: string;
    session: string;
    esp: string;
    integrity: string;
    encaps: number;
    encrypt: number;
    decaps: number;
    decrypt: number;
  };
  channels?: {
    group: number;
    protocol: "LACP" | "PAgP" | "-";
    up: boolean;
    joined: number;
    members: number;
    suspended: number;
  }[];
  phase: "before" | "after";
  routes: { code: string; net: string }[];
  translations: number;
  staticCount: number;
  groups: { group: number; state: string; vip: string }[];
  partial: boolean;
};
const isIp = (s: string) =>
  /^\d{1,3}(?:\.\d{1,3}){3}$/.test(s) &&
  s.split(".").every((v) => Number(v) <= 255);

// An opaque tag links observations in this preview. No hostnames, addresses,
// SPI values, connection IDs, ACL selectors or map names leave the browser.
const sessions = new WeakMap<MapData, Map<string, string>>();
function sessionLabel(map: MapData, fields: unknown[]) {
  const key = JSON.stringify(fields);
  const labels = sessions.get(map) ?? new Map<string, string>();
  const known = labels.get(key);
  if (known) return known;
  if (labels.size >= 128) labels.delete(labels.keys().next().value!);
  const tag = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
  labels.set(key, tag);
  sessions.set(map, labels);
  return tag;
}

function selector(value: string) {
  const [ip, mask, protocol, port] = value.split("/");
  if (
    !isIp(ip) ||
    !isIp(mask) ||
    +protocol > 255 ||
    +port > 65535 ||
    !/^1*0*$/.test(
      mask
        .split(".")
        .map((v) => (+v).toString(2).padStart(8, "0"))
        .join(""),
    ) ||
    ip.split(".").some((v, i) => (+v & +mask.split(".")[i]) !== +v)
  )
    throw Error("VPN 选流网段不完整，请重新复制。");
  return value;
}

function spi(value: string) {
  const m = value.match(/^(?:0x)?([a-f\d]{1,8})(?:\s*\((\d{1,10})\))?$/i);
  if (!m || parseInt(m[1], 16) < 256 || (m[2] && +m[2] !== parseInt(m[1], 16)))
    throw Error("ESP 会话编号无效，请先建立隧道再采集。");
  return parseInt(m[1], 16);
}

// A deliberately narrow IOS IPv4 / IKEv1 single-SA reader. Reject duplicates,
// rekey overlap and unsupported output rather than summing unrelated traffic.
function vpnReading(
  text: string,
  device: string,
  map: MapData,
): NonNullable<Snapshot["tunnel"]> {
  const invalid =
    "请保留同一台设备的提示符和结尾 #，依次粘贴完整的 show crypto isakmp sa 和 show crypto ipsec sa。";
  if (
    text.length > 32768 ||
    /--More--|--更多--|\.\.\.|…|%|(?:password|secret|pre-shared)/i.test(text)
  )
    throw Error(invalid);
  const lines = text
    .trim()
    .split(/[\r\n]+/)
    .map((v) => v.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  const head = lines[0]?.match(
    /^([a-z\d._-]{1,64})#\s*sh(?:ow)? crypto isakmp sa$/i,
  );
  if (!head || lines.some((v) => v.length > 512)) throw Error(invalid);
  const prompt = head[1] + "#";
  if (lines.pop() !== prompt) throw Error(invalid);
  const second = lines.findIndex(
    (v) =>
      v.startsWith(prompt) &&
      /^sh(?:ow)? crypto ipsec sa$/i.test(v.slice(prompt.length).trim()),
  );
  if (second < 3) throw Error(invalid);
  const ike = lines.slice(1, second);
  if (ike.at(-1) === prompt) ike.pop();
  if (/^IPv4 Crypto ISAKMP SA$/i.test(ike[0])) ike.shift();
  if (/^IPv6 Crypto ISAKMP SA$/i.test(ike.at(-1) || "")) ike.pop();
  const header = ike[0]?.match(
    /^dst src state conn-id (status|slot(?: status)?)$/i,
  );
  const row = ike[1]?.match(
    /^([\d.]+) ([\d.]+) QM_IDLE ([1-9]\d{0,9})( \d{1,3})?( ACTIVE)?$/i,
  );
  if (
    !header ||
    ike.length !== 2 ||
    !row ||
    /slot/i.test(header[0]) !== !!row[4] ||
    /status/i.test(header[0]) !== !!row[5]
  )
    throw Error(
      "需一条已就绪的 IKEv1 会话（QM_IDLE）。请核对协商状态和记录是否完整。",
    );
  const ipsec = lines.slice(second + 1);
  const missing =
    "需要同一隧道的一组双向 ESP 记录，请核对两端、选流网段、SPI 和计数。";
  const single = (pattern: RegExp, selected = ipsec) => {
    const hits = selected.map((v) => v.match(pattern)).filter(Boolean);
    if (hits.length !== 1) throw Error(missing);
    return hits[0]!;
  };
  // Do not silently ignore a truncated second entry alongside a valid one.
  const unique = [
    /^interface:/i,
    /^crypto map tag:/i,
    /^local ident/i,
    /^remote ident/i,
    /^current_peer/i,
    /^local crypto endpt/i,
    /^current outbound spi/i,
    /^#pkts encaps:/i,
    /^#pkts decaps:/i,
  ];
  if (
    unique.some((pattern) => ipsec.filter((v) => pattern.test(v)).length !== 1)
  )
    throw Error(missing);
  if (
    ipsec.some(
      (v) =>
        /^[^# ]+[#>]/.test(v) ||
        /^sh(?:ow)? |^deny\b|^protected vrf: (?!\(none\)$)|\b(?:inactive|deleted|expired|esp-null)\b/i.test(
          v,
        ),
    )
  )
    throw Error(invalid);
  const port = single(/^interface: (\S+)$/i)[1];
  const tag = single(/^Crypto map tag: ([^ ,]+), local addr[.:]? ([\d.]+)$/i);
  const peer = single(/^current_peer:? ([\d.]+)(?: port (?:500|4500))?$/i);
  const local = tag[2],
    remote = peer[1];
  const ends = single(
    /^local crypto endpt\.: ([\d.]+), remote crypto endpt\.: ([\d.]+)$/i,
  );
  if (
    !iface.test(port) ||
    !isIp(local) ||
    !isIp(remote) ||
    local === remote ||
    local === "0.0.0.0" ||
    remote === "0.0.0.0" ||
    ends[1] !== local ||
    ends[2] !== remote ||
    !(
      (row[1] === local && row[2] === remote) ||
      (row[2] === local && row[1] === remote)
    )
  )
    throw Error(missing);
  if (!map.ips[local])
    throw Error(
      "本端地址未能对应到当前工程。请在本机粘贴与工程一致的接口记录。",
    );
  const src = selector(
    single(
      /^local ident \(addr\/mask\/prot\/port\): \(([\d.]+\/[\d.]+\/\d{1,3}\/\d{1,5})\)$/i,
    )[1],
  );
  const dst = selector(
    single(
      /^remote ident \(addr\/mask\/prot\/port\): \(([\d.]+\/[\d.]+\/\d{1,3}\/\d{1,5})\)$/i,
    )[1],
  );
  const tx = single(
    /^#pkts encaps: (\d{1,15}), #pkts encrypt: (\d{1,15})(?:, #pkts digest:? \d{1,15})?$/i,
  );
  const rx = single(
    /^#pkts decaps: (\d{1,15}), #pkts decrypt: (\d{1,15})(?:, #pkts verify:? \d{1,15})?$/i,
  );
  const position = (pattern: RegExp) => ipsec.indexOf(single(pattern)[0]);
  const start = position(/^inbound esp sas:$/i),
    middle = position(/^outbound esp sas:$/i);
  if (
    start >= middle ||
    ipsec.filter((v) => /^spi:/i.test(v)).length !== 2 ||
    ipsec.filter((v) => /^transform:/i.test(v)).length !== 2 ||
    ipsec.some(
      (v) =>
        /^(?:status|sa state):/i.test(v) &&
        !/^(?:status|sa state): active(?:\(active\))?$/i.test(v),
    )
  )
    throw Error(missing);
  const esp = (part: string[]) => {
    const end = part.findIndex((v) => /^(?:in|out)bound \S+ sas:$/i.test(v));
    const body = end < 0 ? part : part.slice(0, end);
    const id = spi(single(/^spi: (.+)$/i, body)[1]);
    const transform = single(
      /^transform: (esp-(?:aes(?:[ -](?:128|192|256))?|3des|des) esp-(?:sha(?:1|256|384|512)?|md5)-hmac)(?: ?,| no compression)?$/i,
      body,
    )[1].toLowerCase();
    return [id, transform] as const;
  };
  const inbound = esp(ipsec.slice(start + 1, middle)),
    outbound = esp(ipsec.slice(middle + 1));
  if (
    outbound[0] !== spi(single(/^current outbound spi: (.+)$/i)[1]) ||
    (ipsec.some((v) => /^current inbound spi/i.test(v)) &&
      inbound[0] !== spi(single(/^current inbound spi ?: (.+)$/i)[1])) ||
    inbound[1] !== outbound[1]
  )
    throw Error(missing);
  const [cipher, digest] = inbound[1].slice(4).split(" esp-");
  const algorithm = cipher.replace(/[ -]/g, "");
  const mac = digest.replace("-hmac", "");
  return {
    port,
    esp: algorithm === "aes" ? "aes128" : algorithm,
    integrity: mac === "sha" ? "sha1" : mac,
    local: map.ips[local],
    remote: map.ips[remote] || "",
    session: sessionLabel(map, [
      device,
      prompt,
      port,
      tag[1],
      row[0],
      peer[0],
      src,
      dst,
      inbound,
      outbound,
    ]),
    encaps: +tx[1],
    encrypt: +tx[2],
    decaps: +rx[1],
    decrypt: +rx[2],
  };
}
function endpoint(s: string, ports: boolean) {
  const [host, port, ...extra] = s.split(":");
  return (
    !extra.length &&
    isIp(host) &&
    (ports
      ? /^\d{1,5}$/.test(port) && Number(port) <= 65535
      : port === undefined)
  );
}
// Require both outside endpoints. A permanent port forward also starts with tcp or udp.
// A base entry without a protocol can be a pool allocation or a static mapping.
function natRow(line: string, r: Snapshot) {
  const fields = line.split(/\s+/);
  if (fields.length !== 5) return false;
  const [proto, global, local, peerLocal, peerGlobal] = fields,
    ports = /^(tcp|udp|icmp)$/i.test(proto);
  if (
    (!ports && proto !== "---") ||
    !endpoint(global, ports) ||
    !endpoint(local, ports)
  )
    return false;
  if (peerLocal === "---" && peerGlobal === "---") r.staticCount++;
  else if (ports && endpoint(peerLocal, true) && endpoint(peerGlobal, true))
    r.translations++;
  else return false;
  return true;
}

function routeRow(line: string, r: Snapshot, map: MapData) {
  const m = line.match(
    /^([CLRSODBi])\*?(?:\s*(?:IA|N1|N2|E1|E2|EX|L1|L2))?\s+([0-9.]+)(?:\/(\d{1,2}))?\s+(.+)$/i,
  );
  if (!m || !isIp(m[2]) || Number(m[3]) > 32) return false;
  const direct = /^is directly connected,\s*\S+/i.test(m[4]);
  const via = m[4].match(/^(?:\[\d+\/\d+\]\s+)?via\s+([0-9.]+)(?:\s|,|$)/i);
  if (!direct && !(via && isIp(via[1]))) return false;
  const code = m[1].toUpperCase();
  if ((code === "C" || code === "L") && !direct) return false;
  if (direct && !["C", "L", "S"].includes(code)) return false;
  if (m[3]) {
    const value = m[2]
      .split(".")
      .reduce((n, octet) => 256 * n + Number(octet), 0);
    if (value % 2 ** (32 - Number(m[3]))) return false;
  }
  // A classful display can omit the mask. Never assume /24 or match by address alone.
  const key = m[2] + "/" + m[3];
  r.routes.push({
    code,
    net: key === "0.0.0.0/0" ? "default" : map.nets[key] || "",
  });
  return true;
}

function hsrpRow(line: string, r: Snapshot, map: MapData) {
  const m = line.match(
    /^\S+\s+(\d{1,4})\s+(\d{1,3})\s*P?\s+(Active|Standby|Init|Learn|Listen|Speak)\s+(\S+)\s+(\S+)\s+(\S+)$/i,
  );
  if (!m || Number(m[1]) > 4095 || Number(m[2]) > 255) return false;
  const group = Number(m[1]),
    state = m[3].toLowerCase(),
    active = m[4].toLowerCase(),
    standby = m[5].toLowerCase();
  if (
    ![active, standby].every((x) => isIp(x) || x === "local" || x === "unknown")
  )
    return false;
  if (
    (state === "active") !== (active === "local") ||
    (state === "standby") !== (standby === "local")
  )
    return false;
  if (!isIp(m[6]) && !/^unknown$/i.test(m[6])) return false;
  const vip = map.ips[m[6]] || "";
  if (!vip || r.groups.some((g) => g.group === group && g.vip === vip))
    r.partial = true;
  r.groups.push({ group, state, vip });
  return true;
}

function channelRow(line: string, r: Snapshot) {
  const m = line.match(
    /^(\d{1,5})\s+Po(\d{1,5})\(([A-Za-z]+)\)\s+(LACP|PAgP|-)(?:\s+(.*))?$/i,
  );
  if (m && (+m[1] !== +m[2] || +m[1] < 1 || +m[1] > 65535)) return false;
  const channels = (r.channels ??= []);
  if (m) {
    if (channels.length >= 128 || channels.some((c) => c.group === +m[1]))
      throw Error("聚合表重复或过大，请按设备粘贴。");
    channels.push({
      group: +m[1],
      protocol: /^lacp$/i.test(m[4]) ? "LACP" : m[4] === "-" ? "-" : "PAgP",
      up: m[3].includes("U") && !m[3].includes("D"),
      members: 0,
      joined: 0,
      suspended: 0,
    });
  }
  const group = channels.at(-1);
  if (!group) return false;
  const cols = (m ? m[5] || "" : line).trim().split(/\s+/).filter(Boolean);
  const flags = cols.map(
    (t) =>
      t.match(
        /^(?:Fa|Gi|Te|Eth|Twe|Hu|Fo|FastEthernet|GigabitEthernet|TenGigabitEthernet)\d+(?:\/\d+){0,3}\(([A-Za-z])\)$/i,
      )?.[1],
  );
  if (!flags.length || flags.some((f) => !f)) return false;
  group.members += flags.length;
  group.joined += flags.filter((f) => f === "P").length;
  group.suspended += flags.filter(
    (f) => f === "s" || f === "I" || f === "D",
  ).length;
  if (group.members > 256) throw Error("聚合成员记录过多，请核对表格。");
  return true;
}

const commands = {
  channel: /^etherchannel\s+summary\b/i,
  route: /^ip\s+route\b/i,
  nat: /^ip\s+nat\s+translations\b/i,
  hsrp: /^standby\s+brief\b/i,
};
const headings = {
  channel: /^Group\s+Port-channel\s+Protocol\s+Ports$/i,
  route: /^(?:Codes:\s*|Gateway of last resort\b|路由表)/i,
  nat: /^(?:Pro(?:to)?\s+)?Inside global\s+Inside local\s+Outside local\s+Outside global$/i,
  hsrp: /^Interface\s+Grp\s+Pri\s+P?\s*State\s+Active\s+Standby\s+Virtual IP$/i,
};
function isLegend(line: string, kind: Snapshot["kind"]) {
  if (kind === "channel")
    return /^(?:Flags:|[a-z]\s*-\s+|Number of (?:channel-groups|aggregators)|[-+ ]+$)/i.test(
      line,
    );
  if (kind === "hsrp")
    return /^(?:\||P\s+indicates\s+(?:configured\s+to\s+)?preempt)/i.test(line);
  if (kind !== "route") return false;
  return /^(?:[A-Za-z*+%]\w?(?:\s+\w+)?\s+-\s+|[\d.]+\/\d+\s+is\s+(?:variably\s+)?subnetted|\[\d+\/\d+\]\s+via\b)/i.test(
    line,
  );
}

export function snapshot(
  text: string,
  device: string,
  kind: Snapshot["kind"],
  phase: Snapshot["phase"],
  map: MapData,
): Snapshot {
  if (!device || !text.trim()) throw Error("请选择设备并粘贴对应的命令输出。");
  if (text.length > 100000) throw Error("请按设备与命令分别粘贴输出。");
  const r: Snapshot = {
    device,
    kind,
    phase,
    routes: [],
    translations: 0,
    staticCount: 0,
    groups: [],
    partial: /--More--|--更多--|\.\.\.|…/i.test(text),
  };
  if (kind === "vpn") return { ...r, tunnel: vpnReading(text, device, map) };
  if (
    /invalid input|incomplete command|ambiguous command|unknown command/i.test(
      text,
    )
  )
    throw Error("命令执行未成功，请确认命令后重新复制。");
  let header = false,
    cmd = false,
    closed = false,
    count = 0;
  const mixed = "请一次只粘贴一台设备的一条命令输出。";
  for (const raw of text.split(/[\r\n]+/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\S*[#>]$/.test(line)) {
      if (cmd || count || header) closed = true;
      continue;
    }
    if (closed) throw Error(mixed);
    const prompt = line.match(/^(?:\S*[#>]\s*)?sh(?:ow)?\s+(.+)$/i);
    if (prompt) {
      if (cmd || count || header) throw Error(mixed);
      if (!commands[kind].test(prompt[1]))
        throw Error("命令与所选表格类型不符。");
      if (prompt[1].replace(commands[kind], "").trim()) r.partial = true;
      cmd = true;
      continue;
    }
    if (headings[kind].test(line)) {
      if (count || (header && kind !== "route")) throw Error(mixed);
      header = true;
      continue;
    }
    if (isLegend(line, kind)) continue;
    const parsed =
      kind === "channel"
        ? channelRow(line, r)
        : kind === "nat"
          ? natRow(line, r)
          : kind === "hsrp"
            ? hsrpRow(line, r, map)
            : routeRow(line, r, map);
    if (parsed) count++;
    else r.partial = true;
    if (r.routes.length > 512 || r.groups.length > 128)
      throw Error("表格过大，请按设备核对。");
  }
  // Some PT versions print only the next prompt for an empty table.
  if (!count && !header && !(cmd && closed))
    throw Error("未识别到对应表格，请复制完整命令输出并检查类型。");
  if (count ? !header : !closed) r.partial = true;
  return r;
}
