// Presentation only. Neither resolved addresses nor ready-to-paste code go into
// the prompt, history summary, report or storage.
export type GuideBlock = {
  device: string;
  commands: string[];
  note?: string;
  pingTarget?: string;
};
type Addresses = Record<string, string>;
const alias =
  /(?<![a-zA-Z0-9_])(?:IP[1-9]\d{0,4}|N[1-9]\d{0,4}\/\d{1,2})(?![a-zA-Z0-9_/])/g;
const ipv4 = (v: string) =>
  /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(v) &&
  v.split(".").every((octet) => Number(octet) <= 255);

export function mentionedAddresses(context: string) {
  return Array.from(new Set(context.match(alias)));
}
export function guideAddresses(keys: string[], local?: Addresses) {
  const addresses: Addresses = {};
  if (local)
    for (const key of keys) {
      if (!Object.hasOwn(local, key)) continue;
      const value = local[key];
      if (typeof value !== "string") continue;
      if (/^IP[1-9]\d{0,4}$/.test(key) && ipv4(value)) {
        addresses[key] = value;
      } else if (/^N[1-9]\d{0,4}\/(?:[12]?\d|3[0-2])$/.test(key)) {
        const [host, prefix, extra] = value.split("/");
        if (extra === undefined && prefix === key.split("/")[1] && ipv4(host))
          addresses[key] = value;
      }
    }
  return addresses;
}
export function guideText(text: string, local: Addresses) {
  return text.replace(alias, (id) => local[id] || id);
}

// Never trim individual lines from a configuration. A missing interface
// qualifier can put all subsequent commands in the wrong configuration mode.
const incomplete =
  /[<>{}\[\]$#?;|&\x60]|[^\x20-\x7e]|\.{2}|(?<![a-z0-9])(?:IP\d+|N\d+|x+|y+|z+|TBD|TODO|A\.B\.C\.D|NEXT_HOP|SERVER_IP|VLAN_ID|IP_ADDR|PORT_ID)(?![a-z0-9])/i;
const readCommand =
  /^(?:(?:show|sh|ping|traceroute|tracert|nslookup) .+|ipconfig(?: \/all)?|arp -a)$/i;
const nextHopPort =
  /^(?:fa(?:stethernet)?|gi(?:gabitethernet)?|te(?:ngigabitethernet)?|se(?:rial)?|eth(?:ernet)?|vlan|null|loopback|port-channel|po)\d+(?:\/\d+){0,3}(?:\.\d+)?$/i;
const host = (value: string) =>
  ipv4(value) && !/^(?:0|127|2(?:2[4-9]|[34]\d|5[0-5]))\./.test(value);
const bits = (value: string) =>
  value.split(".").reduce((v, octet) => (v << 8) | Number(octet), 0);
function addressPair(ip: string, mask: string, route: boolean) {
  if (!ipv4(ip) || !ipv4(mask)) return false;
  const inverse = ~bits(mask);
  if ((inverse & (inverse + 1)) !== 0) return false;
  const suffix = bits(ip) & inverse;
  if (route) return suffix === 0;
  return inverse >>> 0 <= 1 || (suffix !== 0 && suffix !== inverse);
}
const vlanList = (value: string) =>
  value.split(",").every((range) => {
    if (!/^\d{1,4}(?:-\d{1,4})?$/.test(range)) return false;
    const [start, end = start] = range.split("-").map(Number);
    return start >= 1 && end <= 4094 && start <= end;
  });

// Keep the clipboard boundary independent of the model's choice of field.
// Even an older or malformed reply must not label configuration as read-only.
function ready(line: string, readonly: boolean) {
  if (typeof line !== "string" || !line.trim() || incomplete.test(line))
    return false;
  const cmd = line.trim().toLowerCase().replace(/ +/g, " ");
  if (readCommand.test(cmd) !== readonly) return false;
  const values = cmd.match(/(?<![\w.])\d+(?:\.\d+){3,}(?![\w.])/g) || [];
  if (values.some((v) => !ipv4(v))) return false;
  if (readonly) {
    const reach = cmd.match(/^(?:ping|traceroute|tracert) (.+)$/);
    return !reach || host(reach[1]);
  }
  if (
    /^(?:erase|write|reload|shutdown|delete|clear|debug|copy|reset|format|do|wr|enable |no (?!shut(?:down)?$|auto-summary$|switchport$|passive-interface ))\b/.test(
      cmd,
    )
  )
    return false;
  const words = cmd.split(" ");
  if (/^ip (?:helper-address|default-gateway)\b/.test(cmd))
    return words.length === 3 && host(words[2]);
  if (/^ip address\b/.test(cmd))
    return (
      cmd === "ip address dhcp" ||
      (addressPair(words[2], words[3], false) &&
        (words.length === 4 ||
          (words.length === 5 && words[4] === "secondary")))
    );
  if (/^ip route\b/.test(cmd)) {
    if (!addressPair(words[2], words[3], true)) return false;
    let i = 4;
    if (nextHopPort.test(words[i])) {
      i++;
      if (host(words[i])) i++;
    } else if (host(words[i])) i++;
    else return false;
    return (
      i === words.length ||
      (i + 1 === words.length &&
        /^\d+$/.test(words[i]) &&
        Number(words[i]) >= 1 &&
        Number(words[i]) <= 254)
    );
  }
  if (/^switchport (?:access|trunk native) vlan\b/.test(cmd)) {
    const v = cmd.match(/^switchport (?:access|trunk native) vlan (\d{1,4})$/);
    return !!v && vlanList(v[1]);
  }
  if (/^vlan\b/.test(cmd)) return vlanList(words.slice(1).join(""));
  if (/^int(?:erface)?\b/.test(cmd))
    return /\d/.test(cmd) && !/[a-z]x+\//.test(cmd);
  return !/^(?:ping|traceroute|tracert|show|sh|channel-group)$/.test(cmd);
}
export function displayBlocks(
  blocks: GuideBlock[] | undefined,
  local: Addresses,
  readonly: boolean,
) {
  const valid: GuideBlock[] = [];
  let withheld = false;
  if (!Array.isArray(blocks))
    return { blocks: valid, withheld: blocks != null };
  for (const b of blocks) {
    if (
      typeof b?.device !== "string" ||
      !b.device.trim() ||
      !Array.isArray(b?.commands) ||
      !b.commands.length ||
      !b.commands.every((line) => ready(line, readonly)) ||
      (!readonly &&
        (b.commands.length < 4 ||
          !/^(?:en|enable)$/i.test(b.commands[0]) ||
          !/^(?:conf t|configure terminal)$/i.test(b.commands[1]) ||
          !/^end$/i.test(b.commands.at(-1) || "") ||
          b.commands
            .slice(2, -1)
            .some((v) =>
              /^(?:en|enable|end|conf t|configure terminal)$/i.test(v.trim()),
            )))
    ) {
      withheld = true;
      continue;
    }
    const target = b.pingTarget;
    const ip =
      target && /^IP[1-9]\d{0,4}$/.test(target) && Object.hasOwn(local, target)
        ? local[target]
        : undefined;
    const commands = b.commands.slice();
    if (readonly && ip && host(ip) && !commands.includes("ping " + ip)) {
      commands.push("ping " + ip);
    }
    valid.push({ ...b, commands });
  }
  // A rejected peer can make even a syntactically valid local change harmful.
  return { blocks: withheld && !readonly ? [] : valid, withheld };
}

export function mainPoint(s: string) {
  const text = s
    .trim()
    .replace(
      /^(?:先说影响|结论|简要结论|核心结论|建议|下一步|影响)[：:]\s*/,
      "",
    );
  const first = text.match(/^.{1,83}?[。！？\n]/)?.[0];
  if (first) return first.trim();
  if (text.length <= 84 && !text.includes("\n")) return text;
  // Never truncate a condition or a command mid-sentence.
  return "";
}

export function startMode(commands: string[], device = "") {
  const first = commands[0]?.trim() || "";
  if (/^(?:enable|en)$/i.test(first)) return "从 > 提示符开始";
  if (
    /^(?:ipconfig|arp -a|tracert|nslookup)\b/i.test(first) ||
    (/^PC\d+$/i.test(device) && /^ping /i.test(first))
  )
    return "电脑命令提示符";
  if (
    /^(?:show|sh|ping|traceroute|conf(?:igure)? t(?:erminal)?)\b/i.test(first)
  )
    return "在 # 提示符下粘贴";
  return "从全局配置模式开始";
}
