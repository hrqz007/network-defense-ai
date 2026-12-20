// Local-only excerpts. No names, credentials, user content or arbitrary CLI.
export type Reading = Record<string, string[]>;
const cache = new WeakMap<object, Reading>();
export function rememberReading(preview?: {
  packet: object;
  reading?: Reading;
}) {
  if (preview?.packet && preview.reading)
    cache.set(preview.packet, preview.reading);
}
export function excerpt(packet: object, id: string) {
  return (cache.get(packet)?.[id] ?? []).filter(acceptedLine);
}
const selector =
  /^(?:FastEthernet|GigabitEthernet|TenGigabitEthernet|Serial|Ethernet|Loopback|Vlan|Port-channel|Tunnel|Fa|Gi|Se) ?\d{1,4}(?:\/\d{1,4}){0,3}(?:\.\d{1,4})?$/i;
const literal = [
  /^(?:ip routing|no ip routing|ip dhcp snooping(?: trust| vlan [\d,-]+)?|router (?:rip|(?:ospf|eigrp|bgp) \d+)|version [12]|no auto-summary|default-information originate(?: always)?|vlan [\d,-]+)$/i,
  /^(?:spanning-tree mode (?:pvst|rapid-pvst|mst)|spanning-tree vlan [\d,-]+ priority \d+|spanning-tree portfast|switchport (?:mode (?:access|trunk)|trunk encapsulation dot1q|(?:access|voice|trunk native) vlan \d+|trunk allowed vlan (?:(?:add|remove|except) )?(?:all|none|[\d,-]+)))$/i,
  /^(?:no switchport|(?:no )?shutdown|ip address dhcp|ip nat (?:inside|outside)|ip access-group \d+ (?:in|out)|standby (?:version 2|(?:\d+ )?(?:priority \d+|preempt))|channel-group \d+ mode (?:on|passive|active|desirable|auto)|encapsulation dot1q \d+(?: native)?)$/i,
];
const ipv4 = "(?:\\d{1,3}\\.){3}\\d{1,3}";
const numeric = [
  "ip address " + ipv4 + " " + ipv4 + "(?: secondary)?",
  "(?:ip helper-address|ip default-gateway|standby (?:\\d+ )?ip|default-router|dns-server) " +
    ipv4,
  "ip route " + ipv4 + " " + ipv4 + " " + ipv4 + "(?: \\d+)?",
  "network " + ipv4 + "(?: " + ipv4 + "(?: area \\d+)?)?",
].map((pattern) => new RegExp("^" + pattern + "$", "i"));
function acceptedLine(line: string) {
  return (
    line.length <= 192 &&
    !/[\r\n]/.test(line) &&
    (literal.some((r) => r.test(line)) ||
      numeric.some((r) => r.test(line)) ||
      (/^interface /i.test(line) && selector.test(line.slice(10))) ||
      (/^ip nat inside source list \d+ interface \S+ overload$/i.test(line) &&
        selector.test(line.split(" ")[6])))
  );
}
export type LineCollector = {
  lines: string[];
  header?: string;
  emitted?: boolean;
};
export function collectLine(out: LineCollector, line: string) {
  if (out.lines.length >= 512) return;
  if (/^interface\b/i.test(line)) {
    out.header = acceptedLine(line) ? line : undefined;
    out.emitted = false;
    return;
  }
  if (/^(?:!|exit|end|router |ip dhcp pool |line )/i.test(line))
    out.header = undefined;
  if (!acceptedLine(line)) return;
  // Reserve the heading until a material setting appears. Unsupported
  // interface selectors must not inherit the previous port's identity.
  if (
    /^(?:switchport |no switchport|ip (?:address|helper-address|access-group|nat (?:inside|outside)$|dhcp snooping trust)|channel-group|standby |encapsulation |spanning-tree portfast|(?:no )?shutdown)/i.test(
      line,
    )
  ) {
    if (!out.header) return;
    if (!out.emitted) {
      if (out.lines.length >= 511) return;
      out.lines.push(out.header);
      out.emitted = true;
    }
  }
  out.lines.push(line);
}
