// Only saved, positive configuration cues are projected. Never return a captured
// value, service record, hostname, SSID, address, key, account, or raw CLI line.
// The public vocabulary is validated in app.packet.LESSON_TERMS.
const rules: [RegExp, ...string[]][] = [
  [/^bandwidth \d+$/, "带宽"],
  [/^speed (?:10|100|1000|10000)$/, "端口速率"],
  [/^duplex (?:full|half)$/, "双工"],
  [/^switchport port-security(?: |$)/, "端口安全"],
  [/^mac[ -]address-table static \S+ vlan \d+ interface /, "静态MAC"],
  [/^arp [\d.]+ [a-f0-9.:-]+ arpa/, "静态ARP"],
  [/^ip routing$/, "三层转发"],
  [/^no switchport$/, "路由口"],
  [/^vlan [1-9][\d,-]*$/, "VLAN"],
  [/^switchport mode access$/, "Access"],
  [/^switchport access vlan \d+$/, "VLAN", "Access"],
  [/^switchport mode trunk$/, "Trunk"],
  [/^switchport trunk (?:native|allowed) vlan /, "VLAN", "Trunk"],
  [/^switchport trunk encapsulation dot1q$/, "Trunk", "802.1Q"],
  [/^encapsulation dot1q \d+(?: native)?$/, "802.1Q", "VLAN"],
  [
    /^spanning-tree (?:mode |vlan |mst |portfast|bpduguard|guard |link-type |cost |port-priority |extend system-id)/,
    "STP",
  ],
  [/^spanning-tree mode rapid-pvst$/, "RSTP"],
  [/^spanning-tree portfast(?:$| (?:default|trunk|edge)$)/, "PortFast"],
  [/^spanning-tree (?:portfast )?bpduguard (?:enable|default)$/, "BPDU防护"],
  [/^interface port-channel\d+$/, "链路聚合"],
  [
    /^channel-(?:group \d+ mode (?:active|passive)|protocol lacp)\b/,
    "链路聚合",
    "LACP",
  ],
  [
    /^channel-(?:group \d+ mode (?:desirable|auto)|protocol pagp)\b/,
    "链路聚合",
    "PAgP",
  ],
  [/^channel-group \d+ mode on$/, "链路聚合", "静态聚合"],
  [/^standby (?:\d+ )?(?:ip|priority|version|preempt|track)(?: |$)/, "HSRP"],
  [/^ip dhcp pool \S+/, "DHCP", "DHCP地址池"],
  [/^ip address dhcp\b/, "DHCP客户端"],
  [/^ip dns server$/, "DNS"],
  [/^ip http server$/, "HTTP"],
  [/^ip http secure-server$/, "HTTPS"],
  [/^(?:dot11 )?ssid \S+/, "SSID"],
  [/^authentication (?:key-management wpa|shared|network-eap)\b/, "无线认证"],
  [/^router rip$/, "RIP"],
  [/^(?:router ospf \d+|ip ospf \d+ area \S+)\b/, "OSPF"],
  [/^router eigrp \d+\b/, "EIGRP"],
  [/^router bgp \d+\b/, "BGP"],
  [/^redistribute (?:connected|static|rip|eigrp|ospf|bgp)\b/, "路由重分发"],
  [
    /^(?:auto-summary$|(?:summary-address|aggregate-address|area \S+ range|ip summary-address (?:rip|eigrp \d+)) [\d.]+ [\d.]+)/,
    "路由汇总",
  ],
  [/^encapsulation hdlc$/, "HDLC"],
  [/^encapsulation frame-relay(?: |$)/, "帧中继"],
  [/^encapsulation ppp$/, "PPP"],
  [/^pppoe(?: enable| client|-client)\b/, "PPPoE"],
  [/^ip nat (?:inside|outside)(?: source |$)/, "NAT"],
  [
    /^ip nat (?:inside|outside) source list \S+ (?:pool|interface) \S+/,
    "NAT匹配ACL",
  ],
  [
    /^ip nat (?:inside|outside) source (?:list|route-map) \S+ pool \S+/,
    "NAT地址池引用",
  ],
  [/^ip nat (?:inside|outside) source static \S+/, "静态NAT"],
  [
    /^ip nat (?:inside|outside) source (?:list|route-map) \S+ .+ overload(?: |$)/,
    "PAT",
  ],
  [/^ip access-list standard \S+$/, "标准ACL"],
  [/^ip access-list extended \S+$/, "扩展ACL"],
  [/^(?:ip access-group|access-class) \S+ (?:in|out)\b/, "ACL应用"],
  [
    /^ipv6 (?:enable$|address |nd |dhcp |unicast-routing$|route |router |ospf |rip )/,
    "IPv6",
  ],
  [/^ipv6 address [a-f\d:]*:[a-f\d:]+(?:\/\d+| link-local)\b/, "IPv6地址"],
  [/^ipv6 route [a-f\d:]+\/\d+ \S+/, "IPv6静态路由"],
  [/^ipv6 address autoconfig\b/, "SLAAC"],
  [/^ipv6 (?:address dhcp|dhcp (?:server|pool|relay|client))\b/, "DHCPv6"],
  [/^ipv6 (?:unicast-routing$|route \S+ \S+|router |ospf |rip )/, "IPv6路由"],
  [/^ipv6 (?:router )?ospf \d+\b/, "OSPFv3"],
  [/^ipv6 (?:router )?rip \S+/, "RIPng"],
  [/^interface tunnel\d+$/, "隧道"],
  [/^tunnel mode gre(?: |$)/, "隧道", "GRE"],
  [/^aaa (?:new-model$|authentication |authorization |accounting )/, "AAA"],
  [
    /^(?:crypto ipsec |crypto map \S+ \d+ ipsec-isakmp|tunnel protection ipsec )/,
    "IPSec",
  ],
  [/^crypto (?:isakmp|ikev[12]) (?:policy |proposal |profile |enable)/, "IKE"],
];

const ip = (v: string) =>
  /^(?:\d{1,3}\.){3}\d{1,3}$/.test(v) &&
  v.split(".").every((n) => Number(n) <= 255);
export function readLessonTags(tags: Set<string>, line: string): void {
  if (!line || line.length > 256 || /[\r\n]/.test(line)) return;
  const s = line.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s || s.startsWith("!") || (s.startsWith("no ") && s !== "no switchport"))
    return;
  for (const rule of rules)
    if (rule[0].test(s))
      for (const term of rule.slice(1)) tags.add(term as string);

  const [, b, c, d, e] = s.split(" ");
  if (s.startsWith("ip address ") && ip(c) && ip(d) && c !== "0.0.0.0")
    tags.add("IPv4地址");
  if (s.startsWith("ip default-gateway ") && ip(c)) tags.add("默认网关");
  if (s.startsWith("ip name-server ") && ip(c)) tags.add("DNS客户端");
  if (s.startsWith("ip helper-address ") && ip(c)) tags.add("DHCP中继");
  if (
    s.startsWith("ip route ") &&
    ip(c) &&
    ip(d) &&
    e &&
    (ip(e) ||
      /^(?:null0|(?:serial|tunnel|(?:fast|(?:ten)?gigabit)?ethernet|port-channel|vlan|loopback)[\d./]+)$/.test(
        e,
      ))
  ) {
    tags.add("静态路由");
    if (c === "0.0.0.0" && d === "0.0.0.0") tags.add("默认路由");
  }
  if (/^ppp authentication (?:pap|chap)\b/.test(s)) {
    tags.add("PPP");
    if (/\bpap\b/.test(s)) tags.add("PAP");
    if (/\bchap\b/.test(s)) tags.add("CHAP");
  }
  if (/^access-list \d{1,4} (?:permit|deny) /.test(s)) {
    const n = Number(b);
    if ((n >= 1 && n <= 99) || (n >= 1300 && n <= 1999)) tags.add("标准ACL");
    if ((n >= 100 && n <= 199) || (n >= 2000 && n <= 2699)) tags.add("扩展ACL");
  }
  const protocol = s.match(
    /^(?:access-list \d+ |(?:\d+ )?)(?:permit|deny) (tcp|udp|icmp) /,
  )?.[1];
  if (protocol) tags.add(protocol.toUpperCase());
}

// Keep names and matches local. An IOS IPv4 access list used for address
// translation, a VTY or a VPN has a different job from an interface filter.
type FilterKind = "standard" | "extended" | "unknown";
type Binding = { port: string; direction: "in" | "out" };
type Filter = {
  kind: FilterKind;
  defined: boolean;
  bindings: Binding[];
  permit: number;
  deny: number;
  nat: boolean;
  other: boolean;
  shadow: boolean;
  partial: boolean;
  sequence?: number;
  broad?: "permit" | "deny";
  icmp: number;
};
export function filterHints() {
  return {
    lists: new Map<string, Filter>(),
    named: "",
    partial: false,
  };
}
type FilterHints = ReturnType<typeof filterHints>;
function kindOf(id: string): FilterKind {
  if (!/^[1-9]\d{0,3}$/.test(id)) return "unknown";
  const n = Number(id);
  if (n <= 99 || (n >= 1300 && n <= 1999)) return "standard";
  if (n <= 199 || (n >= 2000 && n <= 2699)) return "extended";
  return "unknown";
}
function table(h: FilterHints, id: string) {
  const known = h.lists.get(id);
  if (known) return known;
  if (id.length > 128 || h.lists.size >= 64) {
    h.partial = true;
    return;
  }
  const row: Filter = {
    kind: kindOf(id),
    defined: false,
    bindings: [],
    permit: 0,
    deny: 0,
    nat: false,
    other: false,
    shadow: false,
    partial: false,
    icmp: 0,
  };
  h.lists.set(id, row);
  return row;
}
function entry(row: Filter, text: string) {
  const m = /^(?:(\d+) )?(permit|deny|remark) (.+)$/i.exec(text);
  if (!m) {
    row.partial = true;
    return;
  }
  const action = m[2].toLowerCase();
  if (action === "remark") return;
  if (row.permit + row.deny >= 4096) {
    row.partial = true;
    return;
  }
  // Do not infer first-match behavior from ambiguous or out-of-order rows.
  if (m[1]) {
    if (
      row.permit + row.deny &&
      (!row.sequence || Number(m[1]) <= row.sequence)
    )
      row.partial = true;
    row.sequence = Number(m[1]);
  } else if (row.sequence) row.partial = true;
  if (action !== "permit" && action !== "deny") return;
  row[action]++;
  if (action === "deny" && /^icmp /i.test(m[3])) row.icmp++;
  if (row.broad && row.broad !== action) row.shadow = true;
  const body = m[3].toLowerCase().replace(/ log(?:-input)?$/, "");
  if (
    (row.kind === "standard" && body === "any") ||
    (row.kind === "extended" && body === "ip any any")
  )
    row.broad ??= action;
}
export function readFilter(h: FilterHints, line: string, port: string) {
  if (!line) return;
  if (line.length > 256 || /[\r\n]/.test(line)) {
    h.partial = true;
    h.named = "";
    return;
  }
  const v = line.trim().replace(/\s+/g, " ");
  if (h.named && /^(?:\d+ )?(?:permit|deny|remark)\b/i.test(v)) {
    entry(h.lists.get(h.named)!, v);
    return;
  }
  if (
    h.named &&
    !/^(?:!|end$|exit$|router |interface |ip |access-list |line )/i.test(v)
  )
    h.lists.get(h.named)!.partial = true;
  h.named = "";
  const named = /^ip access-list (standard|extended) (\S+)$/i.exec(v);
  const numbered = /^access-list (\d{1,4}) (.+)$/i.exec(v);
  if (named || numbered) {
    const id = named?.[2] ?? numbered![1];
    if (numbered && kindOf(id) === "unknown") return;
    const row = table(h, id);
    if (!row) return;
    row.defined = true;
    if (named) {
      const kind =
        named[1].toLowerCase() === "standard" ? "standard" : "extended";
      if (row.kind !== "unknown" && row.kind !== kind) row.partial = true;
      row.kind = kind;
      h.named = id;
    } else entry(row, numbered![2]);
    return;
  }
  const apply = /^ip access-group (\S+) (in|out)$/i.exec(v);
  if (apply) {
    const row = table(h, apply[1]);
    if (!row) return;
    if (!port || row.bindings.length >= 32) row.partial = true;
    else
      row.bindings.push({
        port,
        direction: apply[2].toLowerCase() === "in" ? "in" : "out",
      });
    return;
  }
  const nat =
    /^ip nat (?:inside|outside) (?:source|destination) list (\S+)/i.exec(v);
  if (nat) {
    const row = table(h, nat[1]);
    if (row) row.nat = true;
    return;
  }
  const other =
    /^(?:(?:ip )?access-class|distribute-list|match (?:ip )?address|match access-group(?: name)?|ip pim rp-address \S+|snmp-server community \S+ (?:ro|rw)) (.+)$/i.exec(
      v,
    );
  if (other) {
    for (const id of other[1].split(" ")) {
      const row = table(h, id);
      if (row) row.other = true;
      if (!/^match (?:ip )?address /i.test(v)) break;
    }
  }
  if (/^no (?:ip access-|access-list )|^ip access-group /i.test(v))
    h.partial = true;
}
export function projectFilters(
  h: FilterHints,
  device: string,
  complete: boolean,
) {
  if (!/^(?:R|SW)\d+$/.test(device)) return [];
  return [...h.lists].flatMap(([id, row]) => {
    if (!row.defined && !row.bindings.length) return [];
    const { kind, defined, bindings, permit, deny, nat, other } = row;
    const partial = !complete || h.partial || row.partial;
    return [
      {
        device,
        kind,
        defined,
        bindings,
        permit,
        deny,
        nat,
        other,
        partial,
        number: kindOf(id) === "unknown" ? "" : id,
        shadow: !partial && row.shadow,
        icmpOnly:
          !partial &&
          kind === "extended" &&
          deny > 0 &&
          deny === row.icmp &&
          row.broad === "permit",
      },
    ];
  });
}

// Packet Tracer enables Web, FTP and mail on new servers by default. Keep
// those switches local; promote a cue only if there is additional evidence.
// Read DNS service categories only. Never copy a domain, account name or file.
const enabledServices = new Map([
  ["DNS_SERVER/ENABLED", "DNS"],
  ["EMAIL_CLIENT/ENABLED", "邮件客户端"],
  ["DHCP_SERVER/ENABLED", "DHCP"],
  ["DHCP_SERVERS/ASSOCIATED_PORTS/ASSOCIATED_PORT/DHCP_SERVER/ENABLED", "DHCP"],
]);
const optionalServices = new Map([
  ["HTTP_SERVER/ENABLED", "HTTP"],
  ["HTTPS_SERVER/HTTPSENABLED", "HTTPS"],
  ["FTP_SERVER/ENABLED", "FTP"],
  ["EMAIL_SERVER/SMTP_ENABLED", "SMTP"],
  ["EMAIL_SERVER/POP3_ENABLED", "POP3"],
]);
const record = "DNS_SERVER/NAMESERVER-DATABASE/RESOURCE-RECORD";
export type LessonHints = {
  enabled: Set<string>;
  accounts: number;
  kind?: "web" | "ftp";
  target?: string;
  web: Set<string>;
  ftp: Set<string>;
};
export function lessonHints(): LessonHints {
  return { enabled: new Set(), accounts: 0, web: new Set(), ftp: new Set() };
}
type CueDevice = {
  config: { tags: Set<string>; hints: LessonHints; ips: string[] };
};
export function serviceCues(devices: CueDevice[]) {
  const web = new Set<string>(),
    ftp = new Set<string>();
  for (const {
    config: { tags, hints },
  } of devices) {
    if (!tags.has("DNS")) continue;
    for (const ip of hints.web) web.add(ip);
    for (const ip of hints.ftp) ftp.add(ip);
  }
  for (const {
    config: { tags, hints, ips },
  } of devices) {
    if (ips.some((ip) => web.has(ip))) {
      if (hints.enabled.has("HTTP")) tags.add("HTTP");
      if (hints.enabled.has("HTTPS")) tags.add("HTTPS");
    }
    if (
      hints.enabled.has("FTP") &&
      (hints.accounts > 1 || ips.some((ip) => ftp.has(ip)))
    )
      tags.add("FTP");
    if (tags.has("邮件域")) {
      if (hints.enabled.has("SMTP")) tags.add("SMTP");
      if (hints.enabled.has("POP3")) tags.add("POP3");
    }
  }
}
export function readLessonField(
  tags: Set<string>,
  hints: LessonHints,
  path: string,
  v: string,
): void {
  if (path === record) {
    if (hints.kind && hints.target && hints[hints.kind].size < 1024)
      hints[hints.kind].add(hints.target);
    hints.kind = undefined;
    hints.target = undefined;
    return;
  }
  if (path === "FTP_SERVER/USER_ACCOUNT_MNGR/ACCOUNT") hints.accounts++;
  if (!v) return;
  if (path === record + "/NAME") {
    if (/^(?:www|web)\./i.test(v)) hints.kind = "web";
    if (/^ftp\./i.test(v)) hints.kind = "ftp";
  }
  if (path === record + "/IPADDRESS" && ip(v) && v !== "0.0.0.0")
    hints.target = v;
  if (/^(?:1|true)$/i.test(v)) {
    const service = enabledServices.get(path),
      optional = optionalServices.get(path);
    if (service) tags.add(service);
    if (optional) hints.enabled.add(optional);
  }
  if (path === "TYPE" && v.toLowerCase() === "wirelessrouter")
    tags.add("无线路由器");
  if (path === "EMAIL_SERVER/SMTP_DOMAIN") tags.add("邮件域");
  if (path === "DNS_SERVER/NAMESERVER-DATABASE/RESOURCE-RECORD/TYPE")
    tags.add("DNS记录");
  if (path === "DNS_CLIENT/SERVER_IP" && ip(v) && v !== "0.0.0.0")
    tags.add("DNS客户端");
  if (path === "GATEWAY" && ip(v) && v !== "0.0.0.0") tags.add("默认网关");
  // A wired Server-PT or PC can also save a dummy wireless client named Default.
  if (
    path === "WIRELESS_SERVER/WIRELESS_COMMON/SSID" ||
    (path === "WIRELESS_CLIENT/WIRELESS_COMMON/SSID" &&
      !/^(default|none)$/i.test(v))
  )
    tags.add("SSID");
  if (
    /^WIRELESS_(?:SERVER|CLIENT)\/WIRELESS_COMMON\/AUTHEN_TYPE$/.test(path) &&
    /^[1-9]\d?$/.test(v)
  )
    tags.add("无线认证");
}
