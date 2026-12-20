// Keep the source sentence local. Only bounded, normalized obligations cross the API.
export const scopes = {
  core: "核心设备故障",
  link: "单条链路中断",
  aggregation: "汇聚设备故障",
  access: "接入设备故障",
  service: "业务连续性",
  layering: "网络分层",
};
export type Scope = keyof typeof scopes;
export type Goal = {
  ref: string;
  scope: Scope;
  timing: "ms" | "seconds" | "unspecified";
  limitMs?: number;
  service: "internal" | "external" | "all";
};
export type LocalGoal = Goal & { quote: string; location: string };
export function describeGoal(g: Goal) {
  const t = g.limitMs
    ? g.limitMs >= 1000
      ? g.limitMs / 1000 + " 秒"
      : g.limitMs + " 毫秒"
    : g.timing === "ms"
      ? "毫秒级"
      : g.timing === "seconds"
        ? "秒级"
        : "";
  return (
    (g.service === "internal"
      ? "内网"
      : g.service === "external"
        ? "外网"
        : "") +
    scopes[g.scope] +
    (t ? " · " + t : "")
  );
}
const single =
  /(?:任一|任意一|任意|一台|一条|某台|某条|单个|单台|单条|单根|一根|单|一侧|任一条|其中一)/;
const fault =
  /故障|失效|中断|断开|宕机|断线|损坏|掉线|离线|停机|不可用|断电|下线|瘫痪/;
const continuous =
  /连续|冗余|接管|恢复|切换|容错|转移|不中断|不间断|不影响|仍能|仍可|保持|继续|无感|热备|不中止|不能中断|可用性|正常访问|正常运行|不受影响|不应.*中断|不得中断/;
const negative =
  /(?:无须|无需|不需|不做|不考虑|不要求|不支持|无法|不保证|不保障|不承诺|未承诺|未要求|没有要求|不作要求|未实现|未采用|不涉及|不包含|不设|暂不|不予|不作为|不纳入|不适用|可接受|允许中断|容许中断)|(?:未|不能|无法|没能).{0,6}(?:切换|恢复|冗余|接管)|不在.{0,12}范围/;
const tests =
  /测试中|实验中|实测|排查|结果显示|测试表明|测试结果|最初|发现|手动关闭|无法|检查发现|查明|截图|问题[一二三四五六七八九十\d]|如何|为什么|请问|[？?]/;
const types: [Scope, RegExp][] = [
  [
    "core",
    /核心(?!业务|应用|系统|服务|数据|机房|网络技术|医疗|功能|技术|用户|指标|需求)(?:层|设备|节点|交换机|路由器|机框|机)?/,
  ],
  ["aggregation", /汇聚(?!链路|带宽|流量)(?:层|设备|节点|交换机)?/],
  ["access", /接入(?:层|交换机|设备|节点)/],
  ["link", /链路|线路|光纤|上联(?:线|口)?|成员口|物理连接/],
];
function deadline(s: string): Pick<Goal, "timing" | "limitMs"> {
  const numeric =
    s.match(
      /(?:不超过|不得超过|至多|最多|小于|低于|上限|控制在|限定在|≤|<|在|耗时|时延|时间|为|限时|RTO)\s*[:：=]?\s*(\d{1,5}(?:\.\d+)?)\s*(毫秒|ms|秒|s\b|分钟|min\b)/i,
    ) ||
    s.match(
      /(?<![\d.])(\d{1,5}(?:\.\d+)?)\s*(毫秒|ms|秒|s\b|分钟|min\b)\s*(?:以?内|完成|之内)/i,
    );
  if (numeric) {
    const unit = numeric[2].toLowerCase(),
      ms =
        +numeric[1] *
        (/^(?:ms|毫秒)$/.test(unit)
          ? 1
          : /^(?:min|分钟)$/.test(unit)
            ? 60000
            : 1000);
    if (ms > 0 && ms <= 86400000)
      return { timing: ms < 1000 ? "ms" : "seconds", limitMs: ms };
  }
  return {
    timing: /毫秒级|毫秒内|ms级/i.test(s)
      ? "ms"
      : /秒级|秒内/.test(s)
        ? "seconds"
        : "unspecified",
  };
}
const inside = /内网|局域网|内部(?:网络|服务)|内(?:、|和|与)?外网/;
const outside = /互联网|因特网|外网|公网|上网|出网/;
const citation =
  /(?:示例|例如|举例|原文|引用|摘自|教材|文献|参考案例|课件|假设|参考资料)|^\s*(?:[“「"]|\[\d+\])/;

// Keep a shared failure condition, but never borrow a neighbouring service's
// recovery time or apply a later exclusion to a different failure.
function clauses(sentence: string) {
  const parts = sentence
    .split(/[，,]|(?=但是|但不|但未|而不|而未)/)
    .filter(Boolean);
  const result: string[] = [];
  let current = "",
    condition = "";
  for (const part of parts) {
    const ownFailure = fault.test(part) && types.some(([, r]) => r.test(part));
    const ownService = inside.test(part) || outside.test(part);
    const separate =
      current &&
      ((ownFailure && (continuous.test(current) || negative.test(current))) ||
        (ownService &&
          (inside.test(current) || outside.test(current)) &&
          (continuous.test(current) || negative.test(current)) &&
          (continuous.test(part) || negative.test(part))) ||
        (negative.test(part) &&
          continuous.test(current) &&
          (ownService || types.some(([, r]) => r.test(part)))) ||
        (negative.test(current) &&
          !negative.test(part) &&
          continuous.test(part) &&
          ownService));
    if (separate) {
      result.push(current);
      current = ownFailure ? "" : condition;
    }
    current += (current ? "，" : "") + part;
    if (ownFailure && !continuous.test(part) && !negative.test(part))
      condition = current;
  }
  if (current) result.push(current);
  return result;
}
export function designGoals(text: string): LocalGoal[] {
  const found = new Map<string, LocalGoal>();
  let section = "",
    at = -100;
  for (const [i, raw] of text.slice(0, 100000).split(/\n/).entries()) {
    const location =
      raw.match(/^\s*【([^】]{1,65})】/)?.[1] || "段落" + (i + 1);
    const line = raw.replace(/^\s*【[^】]+】/, "").trim();
    const heading = line.match(
      /^(?:第\s*)?([1-9]\d{0,2}(?:\.\d{1,3}){1,2})(?![.\d])\s*(?:节|章)?[\s、]*[\u4e00-\u9fa5]/,
    );
    if (heading && line.length < 65) {
      section = heading[1];
      at = i;
    }
    if (
      !line ||
      line.length > 3500 ||
      /密码|学号|成员分工|学生姓名|个人总结|password|secret|学\s*生\s*姓\s*名/i.test(
        line,
      )
    )
      continue;
    const ref =
      section && i - at < 9
        ? section
        : /^第\s*\d{1,6}\s*[段页行]$/.test(location)
          ? location
          : "段落" + (i + 1);
    const portions = line.split(/[。；;！!\n]/).flatMap((quote) =>
      (citation.test(quote) ? [""] : clauses(quote)).map((text) => ({
        quote: quote.trim(),
        text,
      })),
    );
    const parts = portions.map((x) => x.text);
    for (let j = 0; j < parts.length; j++) {
      let s = parts[j].trim();
      let quote = portions[j].quote;
      if (!s || s.length > 480 || tests.test(s) || negative.test(s)) continue;
      const add = (scope: Scope) => {
        const internal = inside.test(s);
        const external = outside.test(s);
        const service =
          internal === external ? "all" : internal ? "internal" : "external";
        const g: LocalGoal = {
          ref,
          location,
          scope,
          service,
          ...deadline(s),
          quote,
        };
        const k = scope + "-" + service;
        const prev = found.get(k);
        if (
          !prev ||
          (prev.timing === "unspecified" && g.timing !== "unspecified") ||
          (!prev.limitMs && g.limitMs)
        )
          found.set(k, g);
      };
      if (
        /三层架构|层次化|分层(?:设计|架构)|核心层.{0,18}汇聚层.{0,18}接入层/.test(
          s,
        ) &&
        !fault.test(s)
      )
        add("layering");
      if (
        !continuous.test(s) &&
        fault.test(s) &&
        parts[j + 1] &&
        /^(此时|系统|网络|业务|应|需|要|须|必须|在|要求|切换)/.test(
          parts[j + 1].trim(),
        ) &&
        continuous.test(parts[j + 1]) &&
        !types.some(
          ([, r]) => r.test(parts[j + 1]) && fault.test(parts[j + 1]),
        ) &&
        !negative.test(parts[j + 1]) &&
        !tests.test(parts[j + 1])
      ) {
        s += "。" + parts[j + 1].trim();
        quote += "。" + portions[j + 1].quote;
      }
      if (!continuous.test(s)) continue;
      // A plan to implement a protocol is not a promise of whole-device failover.
      // A shared outcome can follow two fully spelt failure conditions.
      const conditions = s.replace(
        /(?:故障|失效|中断|断开|宕机)(?:时)?[，、或和及](?=.{1,18}?(?:故障|失效|中断|断开|宕机))/g,
        (part, at) => {
          const next = s.slice(at + part.length).split(fault)[0];
          return !continuous.test(next) && types.some(([, r]) => r.test(next))
            ? "、"
            : part;
        },
      );
      const pos = conditions.search(fault);
      if (
        pos >= 0 &&
        /切换|接管|转移|冗余|恢复|容错|不中断|仍可|保持|继续|不间断|仍能|不影响|不受影响|正常访问|正常运行|无感|不应|不得中断|不能中断/.test(
          s,
        )
      ) {
        const subject =
          conditions
            .slice(Math.max(0, pos - 55), pos)
            .replace(/^.*[，,]/, "") ||
          conditions.slice(Math.max(0, pos - 42), pos);
        const entries = subject.split(/[、和或及]|以及/);
        for (const [scope, match] of types) {
          if (
            entries.some(
              (item) =>
                match.test(item) &&
                (single.test(item) ||
                  /设备|交换机|链路|上联|路由器|节点|整机|故障时/.test(item)),
            )
          )
            add(scope);
        }
      } else if (
        /业务|服务|医疗|访问/.test(s) &&
        /(?:保障|保证|需要|必须|确保|要求|应当).{0,24}(?:不中断|不间断|连续性|全天候|高可用)/.test(
          s,
        )
      )
        add("service");
    }
  }
  return Array.from(found.values())
    .sort(
      (a, b) =>
        Number(a.timing === "unspecified") - Number(b.timing === "unspecified"),
    )
    .slice(0, 16);
}
export function goalFacts(goals: LocalGoal[]): Goal[] {
  return goals.map(({ ref, scope, service, timing, limitMs }) => ({
    ref,
    scope,
    service,
    timing,
    limitMs,
  }));
}
