/** Report evidence is projected in the browser before comparison.
 * The returned locals and matches are private preview data. Send only claims. */
import { reportPublications, type PromiseOfService } from "./publishing";
type Preview = {
  names: Record<string, string>;
  auditMap?: { ips: Record<string, string>; nets: Record<string, string> };
};
type Kind =
  "subnet" | "host" | "interface" | "route" | "service" | "test" | "structure";
type Claim = {
  publication?: PromiseOfService;
  source: string;
  kind: Kind;
  device?: string;
  record?: string;
  port?: string;
  vlan?: number;
  net?: string;
  address?: string;
  gateway?: string;
  hop?: string;
  count?: number;
  virtual?: boolean;
  token?: string;
  edge?: boolean;
  assertion?: "提及" | "设计" | "声称成功" | "验证计划" | "测试记录";
  issue?:
    "mask" | "address" | "mismatch" | "gateway" | "reserved" | "vlan" | "range";
  overlap?: string;
};
type Match = { name: string; device: string; source: string };
const maskPattern = /^(1+)(0*)$/;
const addrPattern =
  /(?<![\d.])((?:\d{1,3}\.){3}\d{1,3})(?![\d.])(?:\s*\/\s*(\d{1,3})(?!\d|\.\d))?/g;
const ipv4 = (s: string) =>
  s.split(".").reduce((v, n) => v * 256 + Number(n), 0);
const valid = (s: string) =>
  /^(?:\d{1,3}\.){3}\d{1,3}$/.test(s) &&
  s.split(".").every((octet) => Number(octet) < 256);
function prefix(mask: string) {
  const value = mask.replace(/^\//, "");
  if (/^\d{1,2}$/.test(value)) return Number(value);
  if (!valid(value)) return -1;
  const bits = ipv4(value).toString(2).padStart(32, "0");
  if (!bits.includes("1")) return 0;
  return maskPattern.exec(bits)?.[1].length ?? -1;
}
const octets = (v: number) =>
  [24, 16, 8, 0].map((k) => (v >>> k) & 255).join(".");
function ipOf(s: string) {
  return Array.from(s.matchAll(addrPattern))[0];
}
const clean = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/\u00a0/g, " ")
    .trim();
function portOf(v: string) {
  const m =
    /(TenGigabitEthernet|GigabitEthernet|Gig|Gi|G|FastEthernet|Fa|F|Ethernet|Serial|Se|Port[- ]?channel|Po|Vlan)\s*(\d{1,4}(?:\/\d{1,4}){0,3}(?:\.\d{1,4})?)(?![0-9.\/])/i.exec(
      v,
    );
  if (!m) return "";
  const mapping: Record<string, string> = {
    gig: "GigabitEthernet",
    gi: "GigabitEthernet",
    g: "GigabitEthernet",
    f: "FastEthernet",
    fa: "FastEthernet",
    po: "Port-channel",
    portchannel: "Port-channel",
    se: "Serial",
  };
  return (mapping[m[1].replace(/[ -]/, "").toLowerCase()] || m[1]) + m[2];
}
function sourceOf(loc: string, index: number) {
  // Worksheet titles and arbitrary bracketed locations can contain personal names.
  return /^(?:表\s*\d{1,4}\s*·\s*第\s*\d{1,5}\s*行|第\s*\d{1,5}\s*[段页行]|幻灯片\s*\d{1,4}\s*·\s*对象\s*\d{1,4}(?:\s*·\s*表行\s*\d{1,4})?)$/.test(
    loc,
  )
    ? loc.replace(/\s+/g, " ")
    : "第 " + (index + 1) + " 行";
}
function column(raw: string) {
  const s = raw
    .toUpperCase()
    .replace(/\s/g, "")
    .replace(/\(.*?\)/g, "");
  if (/网关|GATEWAY/.test(s)) return "gateway";
  if (/子网掩码|掩码|MASK|前缀长度/.test(s)) return "mask";
  if (/下一跳/.test(s)) return "hop";
  if (/目的网|目标网|目的地址|目的前缀|目标前缀|目标地址/.test(s))
    return "dest";
  if (
    /^(?:路由来源|路由协议|路由类型|学习方式|协议|来源协议|路由学习方式)$/.test(
      s,
    )
  )
    return "protocol";
  if (/VLAN(?:编号|号|ID|范围)?$|^虚拟局域网/.test(s)) return "vlan";
  if (
    /^(?:服务器|服务器名|服务器名称|终端名|终端名称|主机名|主机名称)$/.test(s)
  )
    return "host";
  if (
    /^(?:本端)?(?:交换机|路由器|设备|设备名|设备名称|交换机名称|路由器名称|设备\/端口|设备\/接口|设备编号)$/.test(
      s,
    )
  )
    return "device";
  if (
    /^(?:本端)?(?:网络设备|设备|连接|接入)?(?:接口|端口)(?:号|名称)?$/.test(s)
  )
    return "port";
  if (/^(?:部门|区域|部门区域|区域名称|部门名称|网段名称|业务区域)$/.test(s))
    return "zone";
  if (
    /^(?:主机|终端|用户|电脑|PC|IP地址|设备)(?:需求)?(?:数|数量|个数|台数)$|^需求数$/.test(
      s,
    )
  )
    return "count";
  if (
    /^(?:静态|主机|设备|业务|分配|接口|服务器|终端)?(?:IP地址|IP|IP地址段|IP地址范围|网段|网段地址|网络号|网络地址|子网|子网地址|网段号|地址段|网段规划|IP网段|IP地址规划|主机地址|IP范围|IP地址分配|地址范围|地址)$/.test(
      s,
    )
  )
    return "addr";
  return "";
}
// Only an explicit source in the same row can bind a protocol to a prefix.
function routeSource(value: string) {
  const name = value.trim().toUpperCase();
  if (/^(?:O(?:\s*(?:IA|N1|N2|E1|E2))?|OSPF(?:V2)?(?:路由|协议)?)$/.test(name))
    return "OSPF";
  if (/^(?:R|RIP(?:V?[12])?(?:路由|协议)?)$/.test(name)) return "RIP";
  if (/^(?:D(?:\s*EX)?|EIGRP(?:路由|协议)?)$/.test(name)) return "EIGRP";
  if (/^(?:B|BGP(?:路由|协议)?)$/.test(name)) return "BGP";
  if (/^动态(?:路由)?$/.test(name)) return "动态路由";
  if (/^(?:S\*?|STATIC|静态(?:路由)?)$/.test(name)) return "静态路由";
}
const topics: [string, RegExp][] = [
  ["HSRP", /\bHSRP\b|热备份路由协议/i],
  ["NAT", /\b(?:NAT|PAT)\b|网络地址转换/i],
  ["动态路由", /动态路由|路由表.{0,8}(?:学习|收敛)/],
  ["OSPF", /OSPF(?:v2)?(?![a-z0-9])/i],
  ["RIP", /\bRIP(?:v?[12])?\b/i],
  ["EIGRP", /\bEIGRP\b/i],
  ["BGP", /\bBGP\b/i],
  ["静态路由", /静态路由|ip\s+route\s+/i],
  ["DHCP", /DHCP|自动(?:分配|获取)(?:IP)?地址/i],
  ["中继", /ip helper-address|DHCP\s*(?:中继|relay)/i],
  ["DNS", /\bDNS\b|域名解析/i],
  ["LACP", /\bLACP\b|channel-group \d+ mode (?:active|passive)/i],
  ["PAgP", /\bPAgP\b|channel-group \d+ mode (?:auto|desirable)/i],
  ["链路聚合", /链路聚合|端口聚合|etherchannel|channel-group \d+ mode on/i],
  ["Trunk", /\btrunk\b/i],
  ["ACL", /\bACL\b|访问控制列表|access-list/i],
  ["冗余", /双(?:核心|上联)|主备链路|HSRP|冗余/],
  [
    "三层架构",
    /三层(?:网络)?架构|接入层.{0,15}汇聚层.{0,15}核心层|核心层.{0,15}汇聚层.{0,15}接入层/,
  ],
  ["两层架构", /两层(?:网络)?架构|核心.{0,3}汇聚合(?:并|设)/],
];
const privateText =
  /姓名|学号|成员名单|分工|指导教师|口令|密码|密钥|password|secret|username|@|(?<![\d.])\d{9,18}(?![\d.])/i;
export function auditReport(
  text: string,
  preview?: Preview,
  mapping: Record<string, string> = {},
) {
  const names = preview?.names || {},
    ledger = preview?.auditMap;
  const localMap = new Map<string, string>(),
    labels = new Map<string, Match>(),
    recordIds = new Map<string, string>();
  const docIps = new Map<string, string>(),
    docNets = new Map<string, string>();
  const ids = new Map<string, string>();
  const canonical = (name: string) =>
    clean(name).toLowerCase().replace(/\s/g, "");
  for (const [id, name] of Object.entries(names)) {
    const key = canonical(name);
    if (key) ids.set(key, ids.has(key) ? "" : id);
  }
  function attach(c: Claim, name: string) {
    name = clean(name)
      .replace(
        /\s*(?:gig(?:abitethernet)?|gi|g|fa(?:stethernet)?|f|serial|po|port-channel)\s*\d+(?:\/\d+)+.*$/i,
        "",
      )
      .trim();
    if (
      !name ||
      name.length > 52 ||
      privateText.test(name) ||
      ipOf(name) ||
      /[,，、：:;；|]/.test(name) ||
      /^(?:-|无|设备|接口|交换机|路由器|不适用)$/.test(name)
    )
      return;
    const key = canonical(name);
    const refKey =
      /^(?:电脑|主机|终端|笔记本)\s*\d+$/i.test(name) && c.vlan
        ? key + "#" + c.vlan
        : key;
    if (!recordIds.has(refKey))
      recordIds.set(refKey, "D" + (recordIds.size + 1));
    c.record = recordIds.get(refKey);
    if (!preview || refKey !== key) return;
    const id = Object.hasOwn(mapping, name) ? mapping[name] : ids.get(key);
    if (id && Object.hasOwn(names, id)) c.device = id;
    if (!labels.has(name))
      labels.set(name, { name, device: c.device || "", source: c.source });
  }
  function alias(v: string, net = false) {
    if (!v) return "";
    const map = net ? docNets : docIps;
    if (!net && valid(v)) v = octets(ipv4(v));
    const pkt = (net ? ledger?.nets : ledger?.ips)?.[v];
    if (!map.has(v))
      map.set(
        v,
        pkt ||
          (net
            ? "DN" + (map.size + 1) + "/" + v.split("/")[1]
            : "DI" + (map.size + 1)),
      );
    const key = map.get(v)!;
    localMap.set(key, v);
    return key;
  }
  const rank = new Map<string, number>();
  const facts: Claim[] = [],
    publications = new Map<string, Claim>(),
    headings = new Map<string, string[]>(),
    tech = new Map<string, Claim>();
  const nets: { vlan: number; low: number; high: number; net: string }[] = [];
  let truncated = false;
  function append(c: Claim) {
    if (facts.length < 256) facts.push(c);
    else truncated = true;
  }
  function addRow(
    row: Record<string, string>,
    source: string,
    virtual: boolean,
  ) {
    const raw = row.dest || row.addr || "",
      a = ipOf(raw),
      g = ipOf(row.gateway || ""),
      h = ipOf(row.hop || "");
    // A summary can group several VLANs and their gateways on one line.
    // Leave such cells for the detailed rows rather than binding the first pair.
    if (row.vlan && /\d+\s*[-~、,，]\s*(?:VLAN\s*)?\d+/i.test(row.vlan)) return;
    const v = /^(?:vlan\s*)?(\d{1,5})$/i.exec(row.vlan || "");
    const count = /^(\d{1,6})(?:台|人|个)?$/.exec(row.count || "");
    if (!a && !g && !v && !h) return;
    const kind: Kind = row.dest
      ? "route"
      : row.host
        ? "host"
        : row.port && !row.zone && !row.vlan
          ? "interface"
          : "subnet";
    const c: Claim = { kind, source };
    if (kind === "route" && row.protocol && row.protocol !== "-") {
      const token = routeSource(row.protocol);
      // Direct, mixed or unsupported sources cannot be checked as static.
      if (!token) return;
      c.token = token;
    }
    if (v) {
      if (+v[1] > 0 && +v[1] < 4095) c.vlan = +v[1];
      else c.issue = "vlan";
    }
    if (count && +count[1] > 0) c.count = +count[1];
    if (
      kind === "route" ||
      kind === "interface" ||
      kind === "host" ||
      row.device
    )
      attach(c, row.host || row.device || "");
    if (kind === "interface" || kind === "route") {
      const port = portOf(row.port || row.device || "");
      if (port) c.port = port;
    }
    if (g && valid(g[1]) && g[1] !== "0.0.0.0") {
      c.gateway = alias(g[1]);
      if (virtual) c.virtual = true;
    }
    if (h && valid(h[1])) c.hop = alias(h[1]);
    if (a) {
      const ip = a[1];
      const dotted = ipOf(row.mask || "");
      const mask =
        dotted?.[1] ||
        (/^\s*\/?\d{1,3}\s*$/.test(row.mask || "") ? row.mask.trim() : "");
      const bits = prefix(a[2] || mask);
      if (!valid(ip)) c.issue = "address";
      else if (
        (mask || a[2]) &&
        (bits < 0 || bits > 32 || (!bits && kind !== "route"))
      )
        c.issue = "mask";
      else if (a[2] && mask && bits !== prefix(mask)) c.issue = "mismatch";
      else if (kind === "route" && ip === "0.0.0.0" && bits === 0)
        c.net = "default";
      else if (bits >= 1 && bits <= 32) {
        const block = 2 ** (32 - bits),
          low = Math.floor(ipv4(ip) / block) * block,
          high = low + block - 1;
        c.net = alias(octets(low) + "/" + bits, true);
        if (kind === "subnet" && c.vlan) {
          const match = nets.find(
            (n) => n.vlan !== c.vlan && n.low <= high && n.high >= low,
          );
          if (match && !nets.some((n) => n.vlan === c.vlan && n.net === c.net))
            c.overlap = match.net;
          nets.push({ low, high, net: c.net, vlan: c.vlan });
        }
        if (c.gateway && g) {
          const gw = ipv4(g[1]);
          if (gw < low || gw > high) c.issue = "gateway";
          else if (bits < 31 && (gw === low || gw === high))
            c.issue = "reserved";
        }
        const end = Array.from(raw.matchAll(addrPattern))[1]?.[1];
        if (end && valid(end) && (ipv4(end) > high || ipv4(end) < low))
          c.issue = "range";
      }
      if (valid(ip) && (kind === "host" || kind === "interface"))
        c.address = alias(ip);
    }
    if (c.net || c.vlan || c.address || c.gateway || c.issue || c.hop)
      append(c);
  }
  const lines = text.slice(0, 220000).split(/\r?\n/);
  if (text.length > 220000) truncated = true;
  for (const [index, raw] of lines.entries()) {
    const mark = /^【([^】\n]{1,80})】\s*(.*)$/.exec(raw.trim());
    const loc = mark?.[1] || "",
      line = clean(mark?.[2] || raw),
      source = sourceOf(loc, index);
    if (!line || privateText.test(line) || /\.{5,}\s*\d+\s*$/.test(line))
      continue;
    const incoming = reportPublications(line, alias);
    for (const publication of incoming) {
      const key = [
        publication.protocol,
        publication.inside,
        publication.insidePort,
        publication.outside,
        publication.outsidePort,
      ].join(":");
      if (publications.has(key)) continue;
      if (publications.size >= 32) {
        truncated = true;
        break;
      }
      publications.set(key, {
        source,
        kind: "service",
        token: "NAT",
        publication,
        assertion: /已实现|已完成|成功|验证通过/.test(line)
          ? "声称成功"
          : "设计",
      });
    }
    if (line.includes("|")) {
      // TXT positions identify individual lines, not separate tables.
      const plain = !loc || /^第\s*\d+\s*行$/.test(loc);
      const table = plain ? "paste" : loc.split("·")[0].trim();
      const cells = line.split("|").map((s) => s.trim());
      if (cells.length > 66 || cells.some((x) => x.length > 480)) continue;
      if (plain) {
        // Preserve an empty first/last field in an unframed data row.
        const width = headings.get(table)?.length;
        const isHeader =
          cells.filter((s) => column(s)).length >= 2 && !ipOf(line);
        if (isHeader || width !== cells.length) {
          if (cells[0] === "") cells.shift();
          if (cells.at(-1) === "") cells.pop();
        }
      }
      if (cells.length > 64) continue;
      const header = cells.map(column);
      if (
        header.filter(Boolean).length >= 2 &&
        header.some((k) => ["addr", "gateway", "vlan", "dest"].includes(k)) &&
        !ipOf(line)
      ) {
        headings.set(table, cells);
        continue;
      }
      const heads = headings.get(table);
      if (heads && cells.length === heads.length) {
        const row: Record<string, string> = {};
        heads.forEach((s, i) => {
          const k = column(s);
          if (k) row[k] = cells[i];
        });
        if (/^(?:电脑|主机|PC|终端|笔记本)\s*\d+$/i.test(cells[0]) && !row.host)
          row.host = cells[0];
        if (row.device && !row.port && portOf(row.device))
          row.port = row.device;
        if (/部门及所连接口/.test(heads[0]) && row.port && !portOf(row.port))
          row.host = cells[0];
        addRow(
          row,
          source,
          heads.some((s) => /虚拟网关|HSRP|VRRP/i.test(s)),
        );
        continue;
      }
    }
    // Single-subnet sentences only. Never infer a gateway from column order.
    const vlan = Array.from(
      line.matchAll(/\bVLAN\s*(?:ID|号|编号)?\s*[:：=]?\s*(\d{1,4})(?!\d)/gi),
    );
    if (
      vlan.length === 1 &&
      line.length < 300 &&
      !/VLAN\s*\d+\s*[-~、,]\s*\d+/i.test(line)
    ) {
      const net =
        /(?:网络号|IP地址段|网段|子网地址|地址段)\s*(?:为|是)?\s*[:：=]?\s*((?:\d{1,3}\.){3}\d{1,3}(?:\/\d+)?)|((?:\d{1,3}\.){3}\d{1,3}\/\d+)/i.exec(
          line,
        );
      const gw =
        /(?:默认|虚拟)?网关(?:地址)?\s*(?:为|是)?\s*[:：=]?\s*((?:\d{1,3}\.){3}\d{1,3})/.exec(
          line,
        );
      const count =
        /(\d{1,6})\s*台\s*(?:终端|电脑|PC|计算机|主机)|(?:终端|主机|电脑|PC)(?:数|数量)?\s*(?:为|是|需)?\s*[:：=]?\s*(\d{1,6})\s*台/i.exec(
          line,
        );
      const mask =
        /掩码\s*(?:为|是)?\s*[:：=]?\s*((?:\d{1,3}\.){3}\d{1,3})/.exec(line);
      if (net || count || gw)
        addRow(
          {
            vlan: vlan[0][1],
            addr: net?.[1] || net?.[2] || "",
            gateway: gw?.[1] || "",
            count: count?.[1] || count?.[2] || "",
            mask: mask?.[1] || "",
          },
          source,
          /虚拟网关|HSRP|VRRP/i.test(line),
        );
    }
    if (
      /^(?:示例|例题|练习题)|不(?:使用|采用|启用|配置)|未(?:配置|使用|开启)|无需|替代|不涉及|不需|没有配置/.test(
        line,
      )
    )
      continue;
    for (const [token, pat] of topics) {
      if (
        token === "NAT" &&
        incoming.length &&
        !/出网|上网|动态转换|动态\s*NAT|overload|地址复用|端口复用/i.test(line)
      )
        continue;
      if (!pat.test(line)) continue;
      const order = ["提及", "验证计划", "设计", "声称成功"] as const;
      for (const phrase of line.split(/[。；;！!?\n]/)) {
        if (
          !pat.test(phrase) ||
          /未配置|不采用|不支持|不使用|不启用|示例|故障分析|课程要求|实训要求/.test(
            phrase,
          )
        )
          continue;
        const intent =
          /计划|将(?:要|会)|要求|预期|应(?:当|能|该)|建议|可(?:以|保证)|拟|目标|确保|预计|需求|理论|如何|测试方法|用以/.test(
            phrase,
          );
        const evidence =
          /成功|已实现|已生效|已建立|工作正常|正常工作|验证通过|切换正常|已学习|已收敛|测试通过|访问外网正常|通断正常|已完成|实现了|验证了.{0,36}正确/.test(
            phrase,
          ) && !/不成功|未成功|无法|失败|未能|不能|不正常/.test(phrase);
        const declares =
          /采用|使用|部署|开启|配置了|已配置|通过|启用|选用|建立了|运行|实现了|设置了|使用了|选取|选定|构建|搭建|加入|设定|^router\s+|^ip\s+nat\s+/i.test(
            phrase,
          );
        const assertion =
          !intent && evidence
            ? "声称成功"
            : declares && !/应当|课程|指导|要求|需要|计划|需求/.test(phrase)
              ? "设计"
              : intent && /验证|测试|预期/.test(phrase)
                ? "验证计划"
                : "提及";
        const edge =
          ["OSPF", "RIP", "EIGRP", "BGP"].includes(token) &&
          /边界路由器|出口路由器/i.test(phrase) &&
          assertion !== "提及" &&
          assertion !== "验证计划" &&
          ["OSPF", "RIP", "EIGRP", "BGP"].filter((s) =>
            phrase.toUpperCase().includes(s),
          ).length === 1;
        const key = token + (edge ? "-edge" : "");
        const old = tech.get(key);
        const score =
          order.indexOf(assertion) * 10 +
          Number(
            /ip nat |inside|outside|ip route |router ospf|router rip|ip helper-address|standby\s+\d+|channel-group|已配置|协议|配置为/i.test(
              phrase,
            ),
          ) *
            2 +
          Number(token === "NAT" && /ip nat /i.test(phrase)) * 2;
        if (old && (rank.get(key) ?? 0) >= score) continue;
        rank.set(key, score);
        tech.set(key, {
          kind: ["三层架构", "两层架构"].includes(token)
            ? "structure"
            : "service",
          source,
          token,
          assertion,
          ...(edge ? { edge: true } : {}),
        });
      }
    }
    const tested =
      /测试结果|实际结果|实测|丢包率|Reply from|TTL=|成功率|测试(?:通过|成功|失败)|请求超时|ping.{0,32}(?:成功|失败)|成功访问/i.test(
        line,
      ) && !/预期|计划|需要|应当|应能/.test(line);
    if (tested || /验证计划|验收|测试|ping\b/i.test(line)) {
      const key = tested ? "测试记录" : "测试计划";
      if (!tech.has(key))
        tech.set(key, {
          source,
          kind: "test",
          token: key,
          assertion: tested ? "测试记录" : "验证计划",
        });
    }
  }
  const all = [
    ...facts.slice(0, 256 - tech.size - publications.size),
    ...tech.values(),
    ...publications.values(),
  ];
  return {
    claims: all,
    matches: Array.from(labels.values()).slice(0, 256),
    locals: Object.fromEntries(localMap),
    truncated: truncated || facts.length + tech.size + publications.size > 256,
  };
}
