import type { RepairScope } from "./repairTypes";
import type { Packet } from "./packet";
import { topologyEvidence } from "./topologyEvidence";

// Pseudonyms are intentionally preserved for the local address/name renderer.
// Commands are read-only. A candidate gateway or path is never pasted as config.
export type Remedy = {
  context?: RepairScope;
  title: string;
  where: string;
  fix: string;
  verify: string;
  devices: string[];
  commands?: string[];
  condition?: string;
};
const topics = {
  snoop: /snoop|dhcp\s*监听|信任端口|非法.*分配/i,
  helper: /graph-helper|中继|helper-address/i,
  hsrp: /hsrp|虚拟网关|虚拟地址|主备|standby/i,
  pool: /graph-relay|地址池|分配范围|网关.*超出|pool|可分配范围/i,
  lease: /dhcp|取址|租约|path-static/i,
  mutual: /rt-07|默认路由互指|路由.*(?:环路|循环)|下一跳互指/i,
  network:
    /rt-09|sim-ospf-peer|(?:直连|互联).*?(?:地址|网段|子网)|网段标识不同/i,
  gateway: /ip-03|path-vlan|网关|接入网段/i,
  channel: /agg-|channel|聚合|lacp|pagp/i,
  ospf: /rt-10|ospf/i,
  trunk: /l2-0[1-4]|trunk|本征|交换机互联端口|放行.*vlan/i,
  nat: /nat|pat-control|egress-|出口转换|地址转换|出网/i,
  ip: /ip-0[124567]|地址冲突|掩码|地址范围相交|地址.*重复/i,
  off: /port-off|rt-03|shutdown|关闭接口|接口.*关闭/i,
  route: /rt-\d+|route|路由|下一跳|rip|eigrp/i,
  acl: /acl|访问控制/i,
  wireless: /wlan|无线接入|无线关联/i,
  backup: /fault-|graph-cut|冗余|备用路径/i,
  dns: /dns|域名解析/i,
} as const;
type Topic = keyof typeof topics;
type Candidate = {
  topic: Topic;
  priority: number;
  plan: Remedy;
  match: string;
};
const identify = (t: string) =>
  (Object.keys(topics) as Topic[]).find((k) => topics[k].test(t));
const isDevice = (s: string) =>
  /^(?:SW|R|AP|PC|FW|SRV|DEV|WAN)[1-9]\d{0,2}$/.test(s);
const ip = (s?: string) => (s && /^IP[1-9]\d{0,5}$/.test(s) ? s : "");
const net = (s?: string) =>
  s && /^N[1-9]\d{0,5}\/(?:[0-9]|[12]\d|3[0-2])$/.test(s) ? s : "";
const port = (s?: string) =>
  s &&
  /^(?:FastEthernet|GigabitEthernet|TenGigabitEthernet|Ethernet|Serial|Vlan|Port-channel|Fa|Gi|Se)\s?\d{1,4}(?:\/\d{1,4}){0,3}(?:\.\d{1,4})?$/i.test(
    s,
  )
    ? s
    : "";
const vlan = (n?: number) =>
  Number.isInteger(n) && Number(n) > 0 && Number(n) < 4095 ? "VLAN " + n : "";
const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
const list = (xs: string[]) => uniq(xs).slice(0, 3).join("、");
const only = (xs: string[]) => (uniq(xs).length === 1 ? uniq(xs)[0] : "");
const detail = (v: unknown) => (typeof v === "string" ? v : "");
const safeNum = (n: unknown) =>
  Number.isSafeInteger(n) && Number(n) > 0 ? String(n) : "";
const found =
  /风险|问题|待验证|故障|未(?:匹配|通过|见|确认|核实|读到|配|观察|验证|建立|放行)|缺少|不符|不同|不一致|不匹配|异常|无效|受限|互指|重叠|超出|可能.*(?:失败|影响|中断)|无法|需(?:要)?(?:核对|更正|验证)|冲突|失效|关闭|不在.*网段|需要进一步|失败|漏放/i;
const passed =
  /已通过|验证通过|^通过|^合理|已解决|无风险|无异常|^正常|符合预期|匹配成功|绑定一致|观察到转换和回复|已匹配|配置正确/;
const routeCmd = ["show ip interface brief", "show ip route"];
const trunkCmd = ["show interfaces trunk", "show vlan brief"];
const natCmd = ["show ip nat statistics", "show ip nat translations"];
const poolVerify =
  "在该网段的一台测试终端打开 Desktop → IP Configuration，重新选 DHCP。确认新地址在池内且唯一，网关正确，并能访问计划中的跨网段服务。";
const gatewayVerify =
  "先核对新地址与网关同网段，再从其他网段访问这台设备的预期服务，确认能收到回复。";
const cli = " → CLI（特权模式）";
function path(d: string) {
  return d.startsWith("SRV") ? d + " → Services → DHCP" : d + cli;
}
function hostPath(p: Packet, d: string) {
  const kind = p.devices.find((x) => x.id === d)?.kind;
  return (
    d +
    (kind === "打印机"
      ? " → Config → 连接的接口与网关设置"
      : kind === "IP电话"
        ? " → Config → 网络设置"
        : " → Desktop → IP Configuration")
  );
}
export function ranges(value: string): Set<number> | undefined {
  if (!value || value.length > 512 || !/^(all|none|[\d,-]+)$/.test(value))
    return;
  const result = new Set<number>();
  if (value === "none") return result;
  for (const token of (value === "all" ? "1-4094" : value).split(",")) {
    const [l, h = l] = token.split("-").map(Number);
    if (!/^\d{1,4}(?:-\d{1,4})?$/.test(token) || l < 1 || h > 4094 || l > h)
      return;
    for (let i = l; i <= h; i++) result.add(i);
  }
  return result;
}
function cableLabel(a: string, pa: string, b: string, pb: string) {
  return [a, port(pa), "↔", b, port(pb)].filter(Boolean).join(" ");
}
function generic(k: Topic, devices: string[], p: Packet): Remedy {
  const [a] = devices;
  const target = a || "相关设备",
    pair = list(devices) || "涉及的设备";
  const defaults = {
    devices,
    condition: "先另存工程副本，对照设计要求。没有确认偏差前保留原设置。",
  };
  const plan = (
    title: string,
    where: string,
    fix: string,
    verify: string,
    commands?: string[],
  ): Remedy => ({
    ...defaults,
    title,
    where,
    fix,
    verify,
    ...(commands ? { commands } : {}),
  });
  switch (k) {
    case "pool":
      return plan(
        "核对客户端网段的地址池",
        path(target),
        "先选与客户端网段一致的池，核对掩码和默认网关。把起始地址移到连续空闲区，限制分配数量，避开网关、服务器和其他固定地址。",
        poolVerify,
      );
    case "helper":
      return plan(
        "核对中继目标与地址池",
        pair + " 的客户端网关接口与 DHCP 服务器",
        "先核对网关接口的中继目标是否为实际服务器地址，再看服务器是否有客户端网段的池。仅在目标错误时改中继，缺池时补对应网段的池并核对回程路由。",
        poolVerify,
      );
    case "snoop":
      return plan(
        "核对 DHCP 监听范围",
        target + cli,
        "先找合法 DHCP 回复进入的端口。按设计只为目标 VLAN 启用监听，仅信任通往合法服务器的入口，普通终端口保持不信任。",
        "检查目标 VLAN 在监听范围内，测试终端重新取址后出现对应端口的绑定。",
        ["show ip dhcp snooping", "show ip dhcp snooping binding"],
      );
    case "lease":
      return plan(
        "核对新租约",
        /^(PC|SRV)/.test(target) ? hostPath(p, target) : pair + " 的测试终端",
        "先确认该终端计划自动取址。保留原有静态终端，改用同 VLAN 的测试终端请求租约。若没有回复，沿接入口、上联、中继和服务开关依次定位。",
        poolVerify,
      );
    case "gateway":
      return plan(
        "校对终端网关",
        /^(PC|SRV)/.test(target)
          ? hostPath(p, target)
          : pair + " 的网关与终端设置",
        "先确认终端所属 VLAN。按该 VLAN 的地址表核对地址与掩码，网关应指向本段三层接口。采用主备时选虚拟地址，自动取址时调整地址池。",
        gatewayVerify,
      );
    case "ip":
      return plan(
        "检查地址与掩码",
        /^(PC|SRV)/.test(target) ? hostPath(p, target) : pair + cli,
        "先区分路由域并核对地址表。若同一网段确有设备重复占用地址，给其中一台换用未占用的有效地址，统一对应掩码。",
        "重复记录已排除，终端能访问预期网关和远端服务。",
      );
    case "network":
      return plan(
        "对照直连两端地址",
        pair + cli,
        "先沿原线找两端物理口。若设计为三层点对点互联，按同一互联子网分配两个不同的可用地址，掩码一致。先排除接错口，保留其他链路。",
        "两端接口处于 up/up，路由表出现直连前缀，两端互测有回复。",
        routeCmd,
      );
    case "mutual":
      return plan(
        "排除默认路由往返",
        pair + cli,
        "先选一个未覆盖的目标，分别查两端的下一跳。若两端都指回对方，按设计将出口的默认方向指向真正上游，并补全内网回程路由。",
        "同一目标的下一跳不再来回指向对方，业务往返正常，已有直连业务仍可用。",
        routeCmd,
      );
    case "route":
      return plan(
        "检查目标和回程路由",
        pair + cli,
        "先从失败业务中选一个目标网段。若未见应有前缀，核对该网段的路由发布、下一跳与出接口，并从对端检查返回源网段的路由。",
        "路由表出现预期前缀和下一跳，双向业务有回复。若要求动态路由，还要核对协议来源。",
        routeCmd,
      );
    case "ospf":
      return plan(
        "核对 OSPF 邻接",
        pair + cli,
        "先找应建立邻接的接口，核对直连网段、掩码、区域和定时器。仅修正与设计不符的一端，进程号可不同。",
        "预期邻接建立，路由表出现应学习的 OSPF 前缀，双向业务成功。",
        ["show ip ospf neighbor", "show ip route"],
      );
    case "off":
      return plan(
        "确认关闭口是否应投入使用",
        pair + cli,
        "先核对设计中的端口号、线缆和用途。若是预留口，维持关闭。仅在确认是业务口时启用，分别检查两端。",
        "预期工作的接口显示 up/up，沿此链路的测试恢复。",
        ["show ip interface brief"],
      );
    case "channel":
      return plan(
        "检查聚合组两端",
        pair + cli,
        "逐条对照成员物理口，确保两端协议兼容，成员速率、端口模式和 VLAN 设置一致。LACP 至少一端主动，两边组号可以不同。",
        "预期转发的成员显示 P，逻辑口工作。副本中停用一个成员后业务仍能通过其余成员。",
        ["show etherchannel summary"],
      );
    case "trunk":
      return plan(
        "核对交换链路",
        pair + cli,
        "先找业务经过的两端口。若设计为 Trunk，统一两端模式和本征 VLAN，只补放业务所需 VLAN，保留原有列表。",
        "两端的转发列表均包含目标 VLAN，该 VLAN 终端能经此上联访问网关。",
        trunkCmd,
      );
    case "nat":
      return plan(
        "核对出口地址转换",
        target + cli,
        "先确定是否由本机做 NAT。若是，沿终端到外网的路径确认内外接口，核对源网段是否匹配转换规则，并确认去程和回程路由。",
        "用指定内部终端访问外部测试服务，确认本次连接出现对应转换记录，且终端收到回复。",
        natCmd,
      );
    case "hsrp":
      return plan(
        "核对主备网关",
        pair + cli,
        "在同一业务 VLAN 对照两端网关组、版本和虚拟地址。终端或地址池使用正确的虚拟网关，保留两台设备各自的接口地址。",
        "看到一主一备。仅在副本中停用主路径，切换后终端仍通过同一虚拟网关访问业务。",
        ["show standby brief"],
      );
    case "acl":
      return plan(
        "核对访问规则",
        target + cli,
        "先区分地址转换用的匹配表和接口过滤表。按业务源、目的及端口检查首条匹配规则，再对照绑定接口与方向，只修正不符合设计的项。",
        "用应放行和应拒绝的两组业务对照，结果及命中计数与设计一致。",
        ["show access-lists"],
      );
    case "wireless":
      return plan(
        "检查无线接入",
        pair + " 的无线接口与接入点",
        "先核对无线网卡及接入点电源，再核对网络名称和认证模式。关联成功后再查上联 VLAN 与地址分配。",
        "终端关联预期接入点，地址与网关正确，能访问计划内服务。",
      );
    case "backup":
      return plan(
        "验证备用路径",
        pair + " 的主备链路",
        "先记录正常业务结果。仅在副本中停用一条主链路，检查备用路径接管。未接管时沿备用链路依次核对端口、VLAN 和路由。",
        "同一业务在故障前、切换后、恢复后都能收到回复。",
      );
    case "dns":
      return plan(
        "核对域名解析",
        pair + " 的终端 DNS 与服务器 Services → DNS",
        "先用地址访问服务。地址正常但名称失败时，核对终端 DNS 指向、服务开关和名称对应的记录。",
        "按名称解析到预期地址，且使用该名称可以访问目标业务。",
      );
  }
}

function topicOf(rule: string, title: string) {
  if (/^GRAPH-结构核对/i.test(rule)) return "backup";
  if (/^GRAPH-relay$/i.test(rule)) return "pool";
  if (/^PATH-STATIC/i.test(rule)) return "lease";
  return identify(rule) || identify(title);
}
function options(t: string, parts: string[]) {
  const normalize = (s: string) => s.toUpperCase().replace(/\s+/g, "");
  const tokens = specificity(t).map(normalize);
  return parts.every((x) => tokens.includes(normalize(x)));
}
function specificity(t: string) {
  return uniq(
    t.match(
      /\bN\d{1,5}\/\d{1,2}\b|\bVlan\s*\d{1,4}\b|(?:FastEthernet|GigabitEthernet|Serial|Port-channel)\d+(?:\/\d+){0,3}/gi,
    ) || [],
  );
}
function mask(segment: string) {
  const bits = Number(net(segment).split("/")[1]);
  if (!Number.isInteger(bits)) return "";
  return [0, 8, 16, 24]
    .map((shift) => 256 - 2 ** (8 - Math.max(0, Math.min(8, bits - shift))))
    .join(".");
}
export function riskRemedy(
  project: any,
  ids: string[],
  hint = "",
): Remedy | undefined {
  const p: Packet = project?.packet || project;
  if (!Array.isArray(p?.devices) || !Array.isArray(p?.cables)) return;
  const known = new Set(p.devices.map((d) => d.id).filter(isDevice));
  const valid = (d: string) => known.has(d);
  const selected = uniq(ids.filter(valid));
  if (!selected.length && ids.some((d) => d && d !== "*")) return;
  const text = hint.trim().slice(0, 2400);
  const hard = /^(?:已通过|通过|合理|已解决|无风险|无异常)(?:$|[，、：·\s])/;
  if (
    text &&
    (hard.test(text) ||
      /\|\s*(?:通过|合理)\s*(?:\||$)/.test(text) ||
      /(?:无|没有|未见|不存在)(?:明显)?问题(?:[。！!？?]|$)/.test(text) ||
      (passed.test(text) && !found.test(text)))
  )
    return;
  const findings = topologyEvidence({
    packet: p,
    findings: project.findings,
    overview: project.overview,
  }).findings;
  const key =
    text.match(
      /\b(?:IP-\d\d|RT-\d\d|L2-\d\d|PORT-OFF|(?:EGRESS|GRAPH|SIM|RUN|LEARN|JOINT|PATH|AGG|FAULT|DHCP)-[A-Za-z0-9\u4e00-\u9fff-]+|POOL)(?=$|[\s|·,，。])/i,
    )?.[0] || "";
  const primary = text.split(/[|·\n]/)[0];
  const relevant = (ds: string[]) =>
    !selected.length || selected.some((d) => ds.includes(d));
  const explicit = findings.filter(
    (f) =>
      relevant(f.devices) &&
      text &&
      ((f.title && text.includes(f.title)) ||
        (key && key.toLowerCase() === f.rule?.toLowerCase())),
  );
  const titles = explicit.filter(
    (f) =>
      f.title &&
      text.includes(f.title) &&
      (!key || f.rule?.toLowerCase() === key.toLowerCase()),
  );
  const exact =
    titles.find((f) => f.evidence && text.includes(f.evidence)) || titles[0];
  if (
    exact?.level === "通过" ||
    (explicit.length && explicit.every((x) => x.level === "通过"))
  )
    return;
  if (
    exact?.level === "待验证" &&
    exact?.rule?.startsWith("FAULT-") &&
    exact.title.includes("样本可达")
  )
    return;
  const focus =
    topicOf(key || exact?.rule || "", exact?.title || primary) ||
    identify(text);
  if (text && !focus) return;
  const important = specificity(exact?.title || text);
  if (
    exact?.level === "待验证" &&
    !found.test(exact.title + " " + exact.evidence) &&
    /样本可达|逻辑口已启用|入表 [1-9]|观察到 [1-9] 个对端|绑定一致|转换和回复/.test(
      exact.title + " " + exact.evidence,
    )
  )
    return;
  const active = exact?.devices?.filter(valid) || [];
  const chosen = selected.length ? selected : active;
  const candidates: Candidate[] = [];
  const s = p.signals,
    // Public history keeps the interface selector, but may omit the VLAN field.
    ports = (s?.ports || []).map((n) =>
      n.vlan === undefined && /^Vlan\d{1,4}$/i.test(n.port)
        ? { ...n, vlan: Number(n.port.slice(4)) }
        : n,
    ),
    hosts = s?.hosts || [],
    policies = s?.switchports || [],
    pools = s?.pools || [];
  function add(
    topic: Topic,
    priority: number,
    devices: string[],
    partial: Partial<Remedy>,
    match = "",
  ) {
    if (focus && topic !== focus) return;
    devices = uniq(devices.filter(valid));
    if (
      !devices.length ||
      !relevant(devices) ||
      (active.length && !active.some((x) => devices.includes(x)))
    )
      return;
    const base = generic(topic, devices, p);
    const plan: Remedy = {
      ...base,
      ...partial,
      devices,
      context: {
        topic,
        rule: exact?.rule,
        exitPolicy: project.exitPolicy,
        ...partial.context,
      },
    };
    const check = [
      plan.title,
      plan.where,
      plan.fix,
      plan.condition,
      match,
    ].join(" ");
    if (important.length && !options(check, important)) return;
    if (chosen.length)
      priority +=
        chosen.filter((id) => devices.includes(id)).length * 5 +
        (chosen[0] === devices[0] ? 2 : 0);
    if (
      !text &&
      topic === "gateway" &&
      selected.length &&
      !selected.includes(devices[0])
    )
      priority -= 30;
    candidates.push({ topic, priority, plan, match });
  }
  const live = (q: NonNullable<typeof pools>[number]) =>
    q.enabled !== false && (q.type !== "Server" || q.enabled === true);
  const safe = (q: (typeof pools)[number]) =>
    live(q) && !q.collision && q.gatewayOK !== false && q.rangeOK !== false;
  const physical = (name: string) =>
    ports.filter(
      (n) =>
        n.address === name && !n.isolated && !n.shutdown && valid(n.device),
    );
  const addressOwners = (name: string) =>
    uniq(
      [
        ...physical(name),
        ...hosts.filter((h) => h.address === name && h.dhcp === false),
      ]
        .map((row) => row.device)
        .filter(valid),
    );
  function gateway(group: typeof ports) {
    const active = group.filter(
      (x) =>
        !x.shutdown &&
        !x.isolated &&
        !x.boundary &&
        !x.badMask &&
        ip(x.address),
    );
    const vip = uniq(active.flatMap((g) => g.virtual?.map(ip) || []));
    const shared = only(vip);
    if (vip.length)
      return shared && !active.some((x) => x.address === shared) ? shared : "";
    return only(active.map((g) => ip(g.address)));
  }
  function avoid(segment: string) {
    return uniq([
      ...ports
        .filter((n) => n.net === segment)
        .flatMap((n) => [ip(n.address), ...(n.virtual || []).map(ip)]),
      ...hosts
        .filter((h) => h.net === segment && h.dhcp === false)
        .map((h) => ip(h.address)),
    ]);
  }
  // public(view) omits the pool's address interval and maximum count. Restore
  // just the typed tokens emitted by network_review for an unambiguous pool.
  // Never display any original evidence fragments or infer a range from IP IDs.
  function savedPool(q: (typeof pools)[number]): {
    start?: string;
    end?: string;
    capacity?: number;
  } {
    if (
      q.type !== "Server" ||
      !net(q.net) ||
      (q.start && q.end && q.capacity != null)
    )
      return {};
    if (
      pools.filter((row) => row.device === q.device && row.net === q.net)
        .length !== 1
    )
      return {};
    const rows = findings.filter(
      (f) =>
        f.rule === "GRAPH-pool" &&
        f.devices[0] === q.device &&
        only(detail(f.title).match(/\bN\d+\/\d+\b/g) || []) === q.net,
    );
    if (rows.length !== 1) return {};
    const evidence = detail(rows[0].evidence);
    const header =
      /^(SRV[1-9]\d{0,2})\s*·\s*Server-PT[^。]*?·\s*(N\d+\/\d+)(?:。|$)/i.exec(
        evidence,
      );
    if (header && (header[1] !== q.device || header[2] !== q.net)) return {};
    const ranges = [
      ...evidence.matchAll(
        /(?:^|。)\s*起始\s+(IP[1-9]\d{0,5})，结束\s+(IP[1-9]\d{0,5}|未列出)(?=。|$)/g,
      ),
    ];
    const counts = [
      ...evidence.matchAll(
        /(?:^|。)\s*最多\s+([1-9]\d{0,9})\s+个地址(?=。|$)/g,
      ),
    ];
    if (ranges.length > 1 || counts.length > 1) return {};
    const start = ip(ranges[0]?.[1]),
      end = ip(ranges[0]?.[2]);
    if (
      (q.start && start && q.start !== start) ||
      (q.end && end && q.end !== end)
    )
      return {};
    return {
      start,
      end,
      capacity: counts.length ? Number(counts[0][1]) : undefined,
    };
  }
  for (const q of pools) {
    if (!live(q) || !valid(q.device)) continue;
    const history = savedPool(q);
    const seg = net(q.net),
      size = safeNum(q.capacity ?? history.capacity),
      start = ip(q.start || history.start),
      end = ip(q.end || history.end),
      svc = q.type === "Server";
    const same = seg ? ports.filter((n) => n.net === seg && n.vlan) : [];
    const gw = gateway(same),
      svr = seg
        ? only(
            hosts
              .filter(
                (h) =>
                  h.device === q.device && h.net === seg && h.dhcp === false,
              )
              .map((h) => ip(h.address)),
          )
        : "";
    const reserved = seg ? uniq([gw, svr, ...avoid(seg)]) : [];
    const span =
      start && end
        ? start + " 至 " + end
        : start
          ? "从 " + start + " 开始"
          : "";
    const prefix = seg ? Number(seg.split("/")[1]) : 32;
    const usable = prefix < 31 ? 2 ** (32 - prefix) - 2 : 0;
    const over = !!size && usable > 0 && Number(size) > usable;
    const wrongVirtual =
      !!gw &&
      !!ip(q.gateway) &&
      q.gateway !== gw &&
      same.some((n) => n.virtual?.includes(gw)) &&
      same.some((n) => n.address === q.gateway);
    if (safe(q) && !over && !wrongVirtual) continue;
    const reasons = [
      over
        ? "当前数量 " +
          size +
          " 超过 /" +
          prefix +
          " 最多 " +
          usable +
          " 个可用主机地址"
        : q.rangeOK === false
          ? "起止地址、掩码或数量不一致"
          : "",
      q.collision ? "范围包含网关或服务器地址" : "",
      q.gatewayOK === false
        ? "网关不在有效范围"
        : wrongVirtual
          ? "池内网关指向主备设备的真实接口"
          : "",
    ].filter(Boolean);
    const gatewayAction =
      gw && (!q.gateway || wrongVirtual || q.gatewayOK === false)
        ? "若按该网段现有" +
          (same.some((n) => n.virtual?.includes(gw)) ? "虚拟" : "") +
          "网关设计，Default Gateway 填 " +
          gw +
          "。"
        : q.gatewayOK === false
          ? "按客户端所在网段的真实网关核对 Default Gateway。"
          : "";
    const rangeAction = q.collision || over || q.rangeOK === false;
    const exclude = reserved.length
      ? "避开 " + list(reserved) + " 等已用地址。"
      : "避开网关、固定地址及网络和广播地址。";
    const fix = svc
      ? (rangeAction
          ? "Start IP Address 填连续空闲段的首地址，Maximum Number of Users 填这段内要分配的数量，" +
            exclude
          : "") +
        gatewayAction +
        "核对掩码" +
        (mask(seg) ? " " + mask(seg) : "") +
        " 后点 Save。"
      : "先核对该池 network 和 default-router，按规划修正并排除网关与固定地址。" +
        (gw ? "网关候选为 " + gw + "。" : "");
    add(
      "pool",
      99,
      [q.device],
      {
        context: { topic: "pool", net: seg, target: gw },
        title:
          (seg ? seg + " " : "") +
          (rangeAction ? "调整 DHCP 分配范围" : "修正地址池网关"),
        where:
          path(q.device) +
          (seg ? " → " + seg + " 的池" : "") +
          (span ? "（" + span + "）" : ""),
        condition:
          reasons.join("，") +
          "。" +
          (svc && pools.filter((z) => z.device === q.device).length > 1
            ? "先确认本段需要自动取址。只调整此池，保留其他池和 DHCP 服务。"
            : "先核对该池对应的业务网段。"),
        fix,
        verify: poolVerify,
        ...(!svc
          ? { commands: ["show ip dhcp pool", "show ip dhcp binding"] }
          : {}),
      },
      seg,
    );
    if (wrongVirtual)
      add("hsrp", 96, [q.device, ...same.map((n) => n.device)], {
        title: "DHCP 网关与主备设计不符",
        where: path(q.device) + " → " + seg,
        fix:
          "先核对主备组虚拟地址。确认客户端应使用主备后，将池中网关从 " +
          ip(q.gateway) +
          " 改为 " +
          gw +
          "，保留接口各自的地址。",
        verify: poolVerify,
        commands: undefined,
      });
  }
  for (const iface of ports) {
    if (
      !valid(iface.device) ||
      iface.shutdown ||
      iface.isolated ||
      !net(iface.net)
    )
      continue;
    for (const target of iface.helpers || []) {
      if (!ip(target)) continue;
      const owners = addressOwners(target),
        peer = only(owners),
        seg = net(iface.net),
        label = vlan(iface.vlan) || port(iface.port);
      const server =
        peer &&
        (peer.startsWith("SRV") || pools.some((q) => q.device === peer));
      const matching = pools.filter((q) => q.device === peer && q.net === seg);
      if (matching.some(safe)) continue;
      const twins = ports.filter(
        (t) =>
          t.net === seg &&
          t.vlan === iface.vlan &&
          t.helpers?.includes(target) &&
          valid(t.device) &&
          !t.shutdown &&
          !t.isolated,
      );
      const pair = uniq([iface.device, ...twins.map((t) => t.device)]),
        gw = gateway(twins);
      const role = twins.some((t) => t.virtual?.includes(gw))
        ? "虚拟网关"
        : "网关";
      const sameTarget = "保留指向 " + target + " 的中继";
      const title = label + " 的 DHCP 中继与地址池";
      const context: RepairScope = {
        topic: "helper",
        net: seg,
        target,
        vlan: iface.vlan,
        gateway: gw,
        ports: twins.map((t) => ({ device: t.device, port: t.port })),
      };
      if (server) {
        const where =
          path(peer) +
          (matching.length
            ? " → 核对 " + seg + " 的池"
            : " → 查看 " + seg + " 是否有池");
        const disabled =
          matching.length && matching.every((q) => q.enabled === false);
        const wrong = matching.some((q) => live(q) && !safe(q));
        const poolAction = matching.length
          ? "先检查已有池" + (disabled ? "及服务开关" : "") + "，不要重复建池。"
          : "确认缺池后，为 " + seg + " 新增一池。";
        const fix =
          poolAction +
          (peer.startsWith("SRV")
            ? "Subnet Mask 填 " +
              mask(seg) +
              "。" +
              (gw
                ? "核对" + role + " " + gw + " 后填入 Default Gateway。"
                : "核对该 VLAN 网关后填 Default Gateway。") +
              "起始地址和数量只选连续空闲范围，点 " +
              (matching.length ? "Save" : "Add") +
              "。"
            : "按客户端网段设置网络、掩码和网关，排除固定地址。");
        add(
          "helper",
          wrong ? 86 : 94,
          [...pair, peer],
          {
            context,
            title,
            where,
            condition:
              list(pair) +
              " 的中继目标 " +
              target +
              " 匹配 " +
              peer +
              "。" +
              (wrong
                ? "已有池的参数需复核。"
                : disabled
                  ? "对应池的服务关闭。"
                  : "未匹配到 " + seg + " 的可用池。") +
              sameTarget +
              "，仅在此网段需要自动取址时改池。",
            fix,
            verify:
              "在 " +
              label +
              " 下用测试终端重新请求 DHCP，核对新租约来自 " +
              peer +
              "、属于 " +
              seg +
              (gw ? "，网关为 " + gw : "") +
              "，能访问预期服务。",
          },
          label + " " + seg,
        );
      } else if (!owners.length || owners.length > 1 || focus === "helper") {
        add("helper", 61, pair, {
          context,
          title,
          where: list(pair) + " → " + label + " 接口与 DHCP 服务器",
          condition:
            "仅确定中继目标为 " +
            target +
            "，尚不能唯一确认目标服务器及可用池。",
          fix:
            "先在预期服务器的 IP 设置中核对地址。只有目标确实错误才改中继地址，否则保留它，检查 " +
            seg +
            " 的地址池、服务开关和回程路由。",
        });
      }
    }
  }

  const neighbors = (id: string) =>
    p.cables
      .filter((c) => c.a === id || c.b === id)
      .map((c) =>
        c.a === id
          ? { peer: c.b, local: c.pa, remote: c.pb, other: c.mb, mode: c.ma }
          : { peer: c.a, local: c.pb, remote: c.pa, other: c.ma, mode: c.mb },
      );
  const connected = (peer: string, iface: string) =>
    ports.find(
      (n) =>
        n.device === peer && n.port === iface && !n.isolated && !n.shutdown,
    );
  for (const h of hosts) {
    if (!valid(h.device) || !ip(h.address) || h.dhcp !== false) continue;
    if (h.badMask || h.boundary) {
      add("ip", 106, [h.device], {
        title: "核对终端地址和掩码",
        where: hostPath(p, h.device),
        condition: h.badMask
          ? "掩码记录无法确认有效。"
          : "保存的地址位于子网边界。",
        fix: "先查该终端的地址表，修正掩码。若地址仍为网络或广播地址，选一个未占用且不在动态分配范围内的有效主机地址。",
        verify: gatewayVerify,
      });
      continue;
    }
    const links = neighbors(h.device);
    if (
      links.length > 1 ||
      hosts.filter((x) => x.device === h.device).length !== 1
    )
      continue;
    const wire = links[0];
    const access = Number(/^VLAN (\d{1,4})$/.exec(wire?.other || "")?.[1]);
    const self = h.address === h.gateway;
    if (!ip(h.gateway) || (!self && h.gatewayOK !== false)) continue;
    const onVlan = vlan(access)
      ? ports.filter(
          (t) => t.vlan === access && net(t.net) && !t.shutdown && !t.isolated,
        )
      : [];
    const local = onVlan.filter((t) => t.device === wire?.peer);
    const group = local.length ? local : onVlan;
    const candidate = only(group.map((x) => net(x.net)));
    const gw = candidate ? gateway(group) : "";
    const actions = candidate
      ? "若规划确认使用 " +
        vlan(access) +
        " 的 " +
        candidate +
        "，从地址表选该段未占用地址，掩码填 " +
        mask(candidate) +
        (gw ? "，网关候选为 " + gw : "，用本段网关") +
        "。"
      : "按规划核对地址和掩码，将网关设为本网段的有效三层接口或虚拟地址。";
    add("gateway", 104, [h.device, ...(wire ? [wire.peer] : [])], {
      context: { topic: "gateway", net: candidate, target: gw, vlan: access },
      title: "终端默认网关需更正",
      where:
        hostPath(p, h.device) +
        (vlan(access) && wire && valid(wire.peer)
          ? " · 对照 " +
            wire.peer +
            " " +
            port(wire.remote) +
            " 的 " +
            vlan(access)
          : ""),
      condition:
        "当前地址 " +
        ip(h.address) +
        (net(h.net) ? "（" + net(h.net) + "）" : "") +
        "，网关 " +
        ip(h.gateway) +
        (self ? " 与本机地址相同。" : " 不在本机网段可用范围。"),
      fix:
        "先核对接入口所属业务，不要只改网关。" +
        actions +
        "若终端原网段才符合规划，核对接入口，保留其他终端设置。",
      verify: gatewayVerify,
    });
  }
  const mapHop = (r: NonNullable<typeof s>["routes"][number]) => {
    if (!ip(r.hop) || r.misaligned || r.distance >= 255 || !valid(r.device))
      return;
    const owners = physical(r.hop);
    if (owners.length !== 1) return;
    const other = owners[0];
    return neighbors(r.device).some(
      (n) =>
        n.peer === other.device &&
        n.remote === other.port &&
        (!r.port || r.port === n.local) &&
        net(other.net) &&
        connected(r.device, n.local)?.net === other.net,
    )
      ? other.device
      : undefined;
  };
  const routes = (s?.routes || []).map((r) => ({ ...r, peer: mapHop(r) }));
  for (const r of routes) {
    if (!r.peer || r.peer === r.device) continue;
    const back = routes.find(
      (x) => x.net === r.net && x.device === r.peer && x.peer === r.device,
    );
    if (!back) continue;
    const type =
      r.net === "default" ? "默认路由" : "到 " + net(r.net) + " 的静态路由";
    add("mutual", 101, [r.device, r.peer], {
      context: { topic: "mutual", net: r.net },
      title: type + "互指",
      where: r.device + " 与 " + r.peer + cli,
      condition:
        r.device +
        " 指向 " +
        ip(r.hop) +
        "，" +
        r.peer +
        " 指回 " +
        ip(back.hop) +
        "。只有同一目标在两端都命中这两条路由，才可能循环。",
      fix: "选一个受影响目标，在两端对照最长匹配。若确实互指，按设计找真正上游，纠正指错方向的下一跳，保留到内部网段的回程路由。不要同时删除两条路由。",
      verify:
        "逐跳观察同一目标不再往返于这两台设备，双向业务恢复，原有其他网段仍可访问。",
    });
  }
  for (const wire of p.cables) {
    if (exact?.cableIndex != null && wire !== p.cables[exact.cableIndex])
      continue;
    const { a, b, pa, pb } = wire;
    if (!valid(a) || !valid(b) || !pa || !pb) continue;
    const label = cableLabel(a, pa, b, pb);
    const endpoints = [
      { device: a, port: pa },
      { device: b, port: pb },
    ];
    const left = connected(a, pa),
      right = connected(b, pb);
    if (
      left &&
      right &&
      net(left.net) &&
      net(right.net) &&
      left.net !== right.net
    ) {
      const one = [left, right].find((x) =>
        ports.some(
          (n) =>
            n.device === x.device &&
            n.port !== x.port &&
            n.net === (x === left ? right : left).net &&
            !n.shutdown &&
            !n.isolated,
        ),
      );
      const similar =
        one &&
        ports.find(
          (n) =>
            n.device === one.device &&
            n.port !== one.port &&
            n.net === (one === left ? right : left).net &&
            !n.shutdown &&
            !n.isolated,
        );
      add("network", 98, [a, b], {
        context: { topic: "network", ports: endpoints },
        title: "直连接口网段不同",
        where: label + " · 两端 CLI",
        condition:
          "两端分别是 " +
          net(left.net) +
          " 与 " +
          net(right.net) +
          "。" +
          (similar && port(similar.port)
            ? "另见 " +
              similar.device +
              " " +
              port(similar.port) +
              " 与对侧网段相符，先排除接错口。"
            : "另一路能通也不能证明这条链路正常。"),
        fix: "先沿线核对接口号与设计表。若设计为三层直连，接错口时恢复规划接线。接线无误再把错误端改为同一互联子网的另一个可用地址，使用一致掩码。",
      });
    }
    if (![a, b].every((x) => x.startsWith("SW"))) continue;
    const edge = (device: string, name: string) => {
      const g = connected(device, name)?.group;
      return (
        (g &&
          policies.find(
            (x) =>
              x.device === device &&
              x.port.toLowerCase() === "port-channel" + g,
          )) ||
        policies.find((x) => x.device === device && x.port === name)
      );
    };
    const l = edge(a, pa),
      r = edge(b, pb);
    const lt = wire.ma === "Trunk" || l?.trunk,
      rt = wire.mb === "Trunk" || r?.trunk;
    const conflict =
      (lt && !rt && /^(?:Access|VLAN \d+)$/.test(wire.mb)) ||
      (rt && !lt && /^(?:Access|VLAN \d+)$/.test(wire.ma));
    if (conflict)
      add("trunk", 89, [a, b], {
        context: { topic: "trunk", ports: endpoints },
        title: "确认交换机两端的模式",
        where: label + " · 两端 CLI",
        condition:
          "一端为 Trunk，另一端有接入模式线索。先确认是否为有意的单 VLAN 互联。",
      });
    if (
      !lt ||
      !rt ||
      l?.shutdown ||
      r?.shutdown ||
      exact?.rule === "L2-01" ||
      exact?.rule === "L2-04"
    )
      continue;
    const x = ranges(l?.allowed || ""),
      y = ranges(r?.allowed || "");
    if (x && y) {
      const diff = uniq(
        [...x]
          .filter((v) => !y.has(v))
          .concat([...y].filter((v) => !x.has(v)))
          .map(String),
      );
      const sample = important.find((t) => /^vlan/i.test(t))?.match(/\d+/)?.[0];
      if (diff.length && (!sample || diff.includes(sample))) {
        const target = Number(sample || diff[0]),
          end = x.has(target) ? b : a;
        add("trunk", 75, [a, b], {
          context: { topic: "trunk", ports: endpoints, vlan: target },
          title: "Trunk 放行范围不同",
          where: label + " · 两端 CLI",
          condition:
            "两端显式列表不同，例如 " +
            vlan(target) +
            " 在 " +
            end +
            " 一侧未放行。差异不一定影响业务。",
          fix:
            "先确认 " +
            vlan(target) +
            " 是否应经过此链路。若需要，只在缺少的一端补放该 VLAN，保留原列表。聚合链路先核对逻辑口。",
        });
      }
    }
  }
  for (const row of s?.snooping || []) {
    if (!row.enabled || row.vlanCount || row.partial || !valid(row.device))
      continue;
    const access = uniq(
      neighbors(row.device).map((n) =>
        /^VLAN \d+$/.test(n.mode) ? n.mode : "",
      ),
    );
    const trust = list((row.trusted || []).map(port));
    add("snoop", 88, [row.device], {
      title: "DHCP 监听范围未确认",
      where:
        row.device + cli + (access.length ? " · 接入 " + list(access) : ""),
      condition:
        "已见全局 DHCP Snooping，但未读到作用 VLAN。" +
        (trust ? "现有信任口 " + trust + "。" : ""),
      fix:
        "先沿合法服务器的回复路径确认入口。" +
        (access.length === 1
          ? "若要保护 " + access[0] + "，把它加入监听范围。"
          : "按设计把受保护的业务 VLAN 加入监听范围。") +
        "仅信任合法回复进入的端口，普通接入口保持不信任。",
      verify:
        "核对目标 VLAN 已启用监听。用测试终端重新请求租约并查看端口绑定，静态地址能通不算验证。",
    });
  }
  for (const edge of s?.egress || []) {
    const a = edge.device;
    if (
      !valid(a) ||
      project.exitPolicy === "routed" ||
      project.exitPolicy === "upstream"
    )
      continue;
    const chk = s?.checks?.find((x) => x.device === a);
    const current =
      p.simulation?.state === "completed"
        ? p.simulation.nat?.filter((x) => x.device === a && x.via) || []
        : [];
    const gap = edge.sources?.find(
      (x) =>
        x.route !== "bypass" &&
        ["none", "some"].includes(x.coverage) &&
        net(x.net),
    );
    const needs =
      !!chk?.complete &&
      !chk.nat?.length &&
      project.exitPolicy === "local" &&
      !current.some((x) => x.status === "translated_reply");
    const reversed = edge.direction === "reversed",
      missing = !!chk?.missingACL;
    if (!gap && !needs && !reversed && !missing) continue;
    add("nat", 83, [a, edge.peer || ""], {
      context: {
        topic: "nat",
        net: gap?.net,
        ports: edge.outside ? [{ device: a, port: edge.outside }] : [],
      },
      title: "核对实际出口的 NAT",
      where:
        a +
        cli +
        (port(edge.outside) ? " · 候选外联口 " + port(edge.outside) : ""),
      condition:
        "先确认流量确实经过此出口且由本机转换。若设计为上游转换或仅路由，不要在本机重复配置。",
      fix: reversed
        ? "对照实际路径，核对连接内网一侧为 inside，外联一侧为 outside。确认标记相反再纠正，保留其他出口。"
        : gap || missing
          ? "核对转换规则所引用的 ACL。" +
            (gap
              ? "对照源网段 " + net(gap.net) + " 的覆盖范围。"
              : "目前未见所引用的 ACL 定义。") +
            "只补应出网的源范围，保留原有访问限制。"
          : "核对内外接口方向、源网段和出口地址。若本机负责转换且确实缺规则，按设计补齐 NAT，复查内外网回程路由。",
    });
  }

  // A saved finding is a pointer, never command text or a source of addresses.
  for (const f of findings) {
    if (f.level === "通过" || !relevant(f.devices)) continue;
    if (exact && f !== exact) continue;
    const explicitMatch =
      !!text &&
      (exact === f || (key && f.rule?.toLowerCase() === key.toLowerCase()));
    if (
      !explicitMatch &&
      f.level === "待验证" &&
      f.rule !== "AGG-ONE" &&
      !(
        f.source === "独立仿真" &&
        !f.rule &&
        found.test(f.title + " " + f.evidence) &&
        !passed.test(f.evidence)
      )
    )
      continue;
    if (text && key && f.rule && key.toLowerCase() !== f.rule.toLowerCase())
      continue;
    if (
      !text &&
      /^GRAPH-(?:cut|placement|pool|helper)/i.test(f.rule || "") &&
      selected.length &&
      !selected.includes(f.devices[0])
    )
      continue;
    const topic = topicOf(f.rule || "", f.title);
    if (!topic) continue;
    const w = f.cableIndex == null ? undefined : p.cables[f.cableIndex];
    const t =
      w && valid(w.a) && valid(w.b) ? cableLabel(w.a, w.pa, w.b, w.pb) : "";
    const d = f.devices.filter(valid);
    if (!d.length) continue;
    const head = d[0];
    const scope = specificity(f.title)
      .filter((u) => port(u.replace(/\s+/g, "")) || net(u))
      .slice(0, 2);
    const where = t ? t + " · 两端 CLI" : generic(topic, d, p).where;
    const extra: Partial<Remedy> = {
      context: {
        topic,
        rule: f.rule,
        ports: w
          ? [
              { device: w.a, port: w.pa },
              { device: w.b, port: w.pb },
            ]
          : scope
              .filter((k) => port(k))
              .map((k) => ({ device: head, port: k })),
        net: scope.find((k) => net(k)),
      },
      where: where + (scope.length ? " · " + scope.join("、") : ""),
    };
    if (f.rule === "L2-04") {
      const match = /^VLAN (\d{1,4}) 的候选上联受限$/.exec(f.title);
      const pairs = new Set(
        f.evidence.match(
          /\bSW\d+ [A-Za-z-]+\d[\d/.]* ↔ SW\d+ [A-Za-z-]+\d[\d/.]*/g,
        ) || [],
      );
      const blocked = p.cables.filter(
        (c) =>
          pairs.has(cableLabel(c.a, c.pa, c.b, c.pb)) ||
          pairs.has(cableLabel(c.b, c.pb, c.a, c.pa)),
      );
      if (match && blocked.length === 1) {
        const c = blocked[0];
        extra.context = {
          topic,
          rule: f.rule,
          vlan: Number(match[1]),
          ports: [
            { device: c.a, port: c.pa },
            { device: c.b, port: c.pb },
          ],
        };
        extra.where = cableLabel(c.a, c.pa, c.b, c.pb);
      }
    }
    if (f.rule === "GRAPH-cut") {
      // Removing a device is not equivalent to losing one of its cables.
      const path = (f.evidence.split("例：")[1] || "")
        .split("。")[0]
        .split(" → ");
      const at = path.indexOf(head);
      const segment =
        at > 0 && at < path.length - 1 && path.every(valid)
          ? path.slice(at - 1, at + 2).join(" → ")
          : "";
      extra.title = "让备用路径绕开 " + head;
      extra.where = segment || head + " 两侧的上联和下联设备";
      extra.condition =
        "移除整台 " +
        head +
        " 后，已读拓扑中部分设备没有替代路径。若设计允许单点中断，可写明影响范围。";
      extra.fix =
        "若要求业务不中断，在副本里增加一条绕开 " +
        head +
        " 的备用路径。二层链路要放行对应 VLAN 并启用防环，三层路径要有往返路由。两根线接回同一设备仍怕它停机。";
      extra.verify =
        "先从受影响的终端访问目标服务，再在副本里关闭整台 " +
        head +
        "。等网络切换后和恢复设备后各测一次，服务都应可用。";
    }
    if (f.rule === "GRAPH-结构核对") {
      extra.title = "核对设备是否应接线";
      extra.where = list(d) + " · Logical 工作区";
      extra.fix =
        "先分清无线接入和有线接入。只为设计要求接线的设备核对网口与线缆，保留无线或预留设备的原接入方式。";
      extra.verify = "需要接线的终端连接到设计中的端口，并能访问指定服务。";
    }
    if (
      topic === "channel" &&
      /未找到对应成员|未识别成员口|入组 0\/0/.test(f.evidence)
    ) {
      const group = /(?:Port-channel|Po)(\d{1,4})/i.exec(f.title)?.[1];
      if (group)
        extra.context = {
          topic,
          rule: f.rule,
          ports: [{ device: head, port: "Port-channel" + group }],
        };
      extra.title = "聚合口未见成员";
      extra.where = head + cli + (group ? " · Port-channel" + group : "");
      extra.condition =
        "先确认这是计划投入使用的聚合口还是旧配置，预留口无需硬加成员。";
      extra.fix =
        "按接线表找出通向同一台对端的预定物理口。确认设计后，把这些端口加入本机对应组，并核对两端聚合模式与 VLAN 配置。";
      extra.verify = "聚合口工作，预期转发的成员都显示 P，测试业务可达。";
    }
    if (topic === "nat" && head.startsWith("FW")) extra.commands = undefined;
    if (
      topic === "nat" &&
      ["upstream", "routed"].includes(project.exitPolicy)
    ) {
      extra.condition = "本工程选择上游转换或仅路由，不要求在本机增加 NAT。";
      extra.fix =
        "先确认出口下一跳和回程路径。若由上游负责转换，到实际转换设备核对映射。仅路由时核对外侧到内网源网段的返回路由。";
      extra.verify =
        "业务双向可达。若上游执行 NAT，确认本次连接命中上游的转换记录。";
      extra.commands = ["show ip route"];
    }
    if (
      f.rule === "EGRESS-MISSING" &&
      !["upstream", "routed"].includes(project.exitPolicy)
    ) {
      extra.title = "明确由哪台设备做地址转换";
      extra.condition =
        "外联线缆只能说明接了外网。先确认是否需要访问外部服务，以及是否由上游做转换。";
      extra.where = head + " 的实际出口和内网侧接口";
      extra.fix =
        "仅当 " +
        head +
        " 负责转换时，把通向终端的一侧设为内侧、通向上游的一侧设为外侧，按需上网的源子网建立转换规则。若共用一个出口地址，用端口复用（PAT）。不要在每一跳都配 NAT。";
      extra.verify =
        "用一台需要上网的终端访问外部测试服务。请求有回复，并在负责转换的设备上看到该终端这次连接的地址映射。";
    }
    if (head.startsWith("FW")) extra.commands = undefined;
    if (f.rule === "L2-01")
      extra.fix =
        "先在两端核对本征 VLAN。若设计要求相同，在工程副本中统一到规划的本征 VLAN，保留原有业务 VLAN 列表。";
    if (f.rule === "IP-05") {
      extra.title = "先排除掩码填错";
      extra.where =
        list(d) +
        " 的地址与掩码" +
        (scope.length ? " · " + scope.join("、") : "");
      extra.fix =
        "先对照地址表，检查前缀较短的那一侧是否把范围写大了。若只是掩码填错，仅修正该掩码。若是两个需要路由互通的网段，重新分配互不重叠的范围，同步更新网关和地址池。";
      extra.verify = "两段范围不再重叠，终端可访问本段网关和预期的远端服务。";
    }
    if (f.rule === "IP-06") {
      extra.title = "确认两个 VLAN 是否需要隔离";
      extra.where =
        list(d) +
        " 的 VLAN 接口和相连端口" +
        (scope.length ? " · " + scope.join("、") : "");
      extra.condition =
        "若是同一个二层网络在接线两端使用不同的本地编号，先确认实际广播域。仅凭编号差异不能判错。";
      extra.fix =
        "若两个 VLAN 需要独立路由，为它们分别规划不重叠的子网，各配本段网关，同步调整终端或地址池。若只是接入口分错组，把该接口调回原计划的 VLAN。";
      extra.verify =
        "各组测试终端都属于计划网段，能到达自己的网关，跨组访问符合设计要求。";
    }
    if (f.rule === "PATH-STATIC")
      extra.condition =
        "这台终端使用静态地址，保留原设置，不用它的连通结果判断 DHCP。";
    if (f.rule === "PATH-MULTI") {
      extra.where = head + " → Config → 实际使用的网卡";
      extra.fix =
        "先根据接线或无线关联确定本次业务走哪张网卡。只核对这张网卡的地址、掩码和默认网关，不把另一张网卡的记录当成当前租约。";
      extra.verify = "目标网卡的地址与接入网段匹配，目标业务往返成功。";
    }
    if (f.rule === "GRAPH-DHCP") {
      extra.where = "计划负责分配地址的服务器 → Services → DHCP";
      extra.fix =
        "先看设计表指定哪台设备负责分配地址。只有该服务器应提供 DHCP 且服务关闭时，才核对地址池并开启服务。其他服务器保持原状态。";
    }
    if (f.rule === "SIM-NAT" && head) extra.where = head + cli;
    add(
      topic,
      f.level === "问题" ? 69 : f.level === "风险" ? 51 : 33,
      d,
      extra,
      detail(f.title) + " " + detail(f.evidence),
    );
  }
  candidates.sort((a, b) => b.priority - a.priority);
  if (candidates.length) return candidates[0].plan;
  if (focus && text && (found.test(text) || key || exact) && chosen.length) {
    if (
      focus === "helper" &&
      important.some((t) => /^vlan/i.test(t)) &&
      ports.some(
        (x) =>
          chosen.includes(x.device) &&
          options(vlan(x.vlan), important) &&
          x.helpers?.length &&
          x.helpers.every(
            (h) =>
              ip(h) &&
              pools.some(
                (q) =>
                  q.device === only(addressOwners(h)) &&
                  safe(q) &&
                  net(q.net) &&
                  q.net === x.net,
              ),
          ),
      )
    )
      return;
    if (
      focus === "pool" &&
      important.some((t) => net(t)) &&
      pools.some(
        (q) =>
          chosen.includes(q.device) && important.includes(q.net) && safe(q),
      )
    )
      return;
    const plan = generic(focus, chosen, p);
    plan.context = {
      topic: focus,
      rule: exact?.rule,
      exitPolicy: project.exitPolicy,
    };
    plan.condition =
      "现有证据未定位到具体错误。仅在对照设计确认不一致后修改副本。";
    return plan;
  }
}
