// Original IOS addresses remain in the temporary reader. Both projections
// below use the same report/engineering address ledger before export.
import { validInterface } from "./egressEvidence";

export type Mapping = {
  protocol: "tcp" | "udp" | "ip";
  inside: string;
  outside: string;
  iface: string;
  insidePort: number;
  outsidePort: number;
};

export type PromiseOfService = Omit<Mapping, "protocol" | "iface"> & {
  protocol: "tcp" | "udp";
};

function address(v: string) {
  return (
    /^(?:\d{1,3}\.){3}\d{1,3}$/.test(v) &&
    v !== "0.0.0.0" &&
    v.split(".").every((n) => +n < 256)
  );
}
const port = (v: string) => /^\d{1,5}$/.test(v) && +v > 0 && +v <= 65535;

// Only unambiguous source-static syntax. Other directions, route maps,
// ranges and negotiated mappings cannot prove that a service is published.
export function staticRule(line: string): Mapping | undefined {
  const m = /^ip\s+nat\s+inside\s+source\s+static\s+(.+)$/i.exec(line.trim());
  if (!m) return;
  const fields = m[1]
    .replace(/(?:\s+(?:extendable|no-alias|no-payload))+$/i, "")
    .split(/\s+/);
  if (fields.length === 2 && fields.every(address))
    return {
      protocol: "ip",
      inside: fields[0],
      outside: fields[1],
      iface: "",
      insidePort: 0,
      outsidePort: 0,
    };
  const protocol = fields[0].toLowerCase();
  if (protocol !== "tcp" && protocol !== "udp") return;
  const inside = fields[1],
    a = fields[2],
    b = fields.at(-1)!;
  if (!address(inside) || !port(a) || !port(b)) return;
  const base = { inside, insidePort: +a, outsidePort: +b };
  if (fields.length === 5 && address(fields[3]))
    return { ...base, protocol, outside: fields[3], iface: "" };
  if (
    fields.length === 6 &&
    /^interface$/i.test(fields[3]) &&
    validInterface.test(fields[4])
  )
    return { ...base, protocol, outside: "", iface: fields[4] };
}

const mapping =
  /静态\s*(?:NAT|PAT|地址转换|端口映射|映射|发布)|(?:NAT|PAT)\s*静态|端口(?:映射|转发)|端口.{0,6}映射到|映射到.{0,16}端口|映射.{1,42}对外发布|DNAT/i;
const external =
  /对外|公网|外网|外部用户|互联网用户|发布|入站|外侧|出口路由器|(?:映射|转发)[到至].{0,16}(?:服务器|内网)/i;
const excluded =
  /尚未|未(?:曾|能|有)?(?:完成|实现|做|对外|发布|配置|使用|采用|启用|部署|设置|开启|映射|提供|开放|进行)|没有|暂不|不(?:应|宜|需要|打算|考虑|要求|用|再|做|发布|开放|使用|采用|配置|部署|允许|对外|提供|启用|支持|涉及|进行)|无需|取消|删除|禁止|拒绝|失败|不成功|未成功|仅(?:供|限)?内网|示例|例题|实验要求|课程要求|原理|理论|一般来说|通常|可(?:以)?(?:通过|用|将|把|为|实现|让)|假设|如果|建议|将来|计划|拟[在用将]|尚待|如何|是否|上游|运营商(?:负责|提供)|直接路由|纯路由|直路由/i;
const action =
  /本(?:系统|工程|项目|设计|网络|方案)|我们|已(?:经)?|采用|部署|配置了|设置了|实施了|实现了|使用了|完成了|成功|^配置|^发布|^将|^对外|^在.{1,16}(?:配置|设置)|通过.{0,10}(?:映射|转发)/i;
const service = /\b(?:https?|smtp|web|e-?mail|ftp)\b|网站|邮件|网页|服务器/i;
const ports =
  /(?:\b(tcp|udp)\s*[:\/-]?\s*|端口(?:号)?\s*[:=]?\s*|:)(\d{1,5})(?![\d.])|(?<![\d.])(\d{1,5})\s*(?:号)?端口/gi;

// Parse explicit external -> internal endpoints, including translated port
// numbers. Never infer either IP by taking the first two numbers on a line.
function endpoints(
  text: string,
  alias: (v: string) => string,
): PromiseOfService | undefined {
  const sides = text.split(/\s*(?:映射到|转发到|映射至|转发至|->|→)\s*/);
  if (sides.length !== 2) return;
  if (/内网|内部|私网/.test(sides[0]) && /外网|公网|外侧/.test(sides[1]))
    sides.reverse();
  const explicit = sides.map((s) =>
    /((?:\d{1,3}\.){3}\d{1,3})\s*:\s*(\d{1,5})(?!\d)/.exec(s),
  );
  const nums = sides.map((s) => Array.from(s.matchAll(ports)));
  if (nums.some((ns) => ns.length !== 1)) return;
  const [a, b] = nums.map((ns) => ns[0][2] || ns[0][3]);
  if (!port(a) || !port(b)) return;
  if (
    !/\b(?:tcp|udp)(?![a-z])/i.test(text) &&
    !service.test(text) &&
    ![25, 80, 443].includes(+b)
  )
    return;
  return {
    protocol: /\budp(?![a-z])/i.test(text) ? "udp" : "tcp",
    insidePort: +b,
    outsidePort: +a,
    inside: explicit[1] && address(explicit[1][1]) ? alias(explicit[1][1]) : "",
    outside:
      explicit[0] && address(explicit[0][1]) ? alias(explicit[0][1]) : "",
  };
}

export function reportPublications(line: string, alias: (v: string) => string) {
  const found: PromiseOfService[] = [];
  line = line.replace(/\s+/g, " ");
  if (!mapping.test(line) && !/ip\s+nat\s+inside\s+source\s+static/i.test(line))
    return found;
  if (
    /(?:上游|运营商|直接路由|纯路由|直路由).{0,28}(?:发布|转发|映射|负责|提供)/.test(
      line,
    )
  )
    return found;
  const command = staticRule(line.replace(/^(?:[^\s#]{1,48}#\s*)/, ""));
  if (command && command.protocol !== "ip") {
    found.push({
      protocol: command.protocol,
      insidePort: command.insidePort,
      outsidePort: command.outsidePort,
      inside: alias(command.inside),
      outside: command.outside ? alias(command.outside) : "",
    });
    return found;
  }
  // A following example is evidence only when the preceding sentence
  // explicitly describes this project's static publication.
  let antecedent = false;
  for (const raw of line.split(/[。；;!?！?\n]/)) {
    const sentence = raw.trim();
    const prior = antecedent;
    antecedent = false;
    if (!sentence || excluded.test(sentence)) continue;
    if (
      !prior &&
      (/例如|举例/.test(sentence) ||
        !mapping.test(sentence) ||
        !action.test(sentence) ||
        (!external.test(sentence) &&
          !/端口(?:映射|转发)|静态映射/.test(sentence)))
    )
      continue;
    if (
      prior &&
      !mapping.test(sentence) &&
      !/例如|具体|其中|分别|端口/.test(sentence)
    )
      continue;
    antecedent =
      mapping.test(sentence) &&
      action.test(sentence) &&
      external.test(sentence);
    for (const part of sentence.split(/[,，]/)) {
      if (excluded.test(part)) continue;
      const claim = endpoints(part, alias);
      if (claim) {
        found.push(claim);
        continue;
      }
      const normalized = part
        .replace(
          /(?<![\d.])(\d{1,5})\s*(?:和|及|、)\s*(\d{1,5})\s*端口/g,
          "$1端口、$2端口",
        )
        .replace(/(Web|网站|SMTP|邮件|Email)\s*\((\d{1,5})\)/gi, "$1 TCP $2")
        .replace(
          /\b(tcp|udp)\s*[\/:]?\s*(\d{1,5})\s*[\/、]\s*(\d{1,5})(?!\d)/gi,
          "$1 $2、$1 $3",
        );
      const entries = Array.from(normalized.matchAll(ports));
      if (
        /映射到|转发到|映射至|转发至|->|→/.test(part) &&
        entries.length > 1 &&
        !/、/.test(normalized)
      )
        continue;
      if (
        !entries.length &&
        !/\d/.test(sentence) &&
        /对外|发布|映射|转发/.test(part)
      ) {
        const defaults: [RegExp, number][] = [
          [/\bhttp\b/i, 80],
          [/\bhttps\b/i, 443],
          [/\bsmtp\b/i, 25],
        ];
        for (const [pat, n] of defaults)
          if (pat.test(part) && !(n === 80 && /\bhttps\b/i.test(part)))
            found.push({
              protocol: "tcp",
              inside: "",
              outside: "",
              insidePort: n,
              outsidePort: n,
            });
      }
      for (const entry of entries) {
        const n = entry[2] || entry[3];
        if (
          !port(n) ||
          (!entry[1] && ![25, 80, 443].includes(+n) && !service.test(part))
        )
          continue;
        if (
          !entry[1] &&
          !service.test(part) &&
          !/映射|转发|发布|对外|公网|外网|端口/.test(part)
        )
          continue;
        found.push({
          protocol: /udp/i.test(entry[1] || "") ? "udp" : "tcp",
          inside: "",
          outside: "",
          insidePort: +n,
          outsidePort: +n,
        });
      }
    }
  }
  return found;
}
