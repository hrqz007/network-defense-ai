import type { Packet } from "./packet";
import { excerpt } from "./packetReading";
import { physicalPath, topologyEvidence } from "./topologyEvidence";
export { rememberReading } from "./packetReading";

export type Lesson = {
  title: string;
  role: string;
  facts: string[];
  why: string;
  impact: string;
  checks: string[];
  ports: { port: string; peer: string; setting: string }[];
  lines: string[];
};
type Signals = NonNullable<Packet["signals"]>;
// Reopened reviews retain the SVI name even if the derived VLAN field
// was omitted. Keep packet identity for the local-only CLI excerpt cache.
function vlanOf(n: Signals["ports"][number]) {
  if (n.vlan != null) return n.vlan;
  const id = /^Vlan([1-9]\d{0,3})$/i.exec(n.port)?.[1];
  return id && Number(id) <= 4094 ? Number(id) : undefined;
}
const alias = (x: string) =>
  /^(?:SW|R|AP|WAN|SRV|FW|PC|DEV)\d{1,3}$/.test(x) ? x : "";
const segment = (x: string) => (/^N\d{1,5}\/\d{1,2}$/.test(x) ? x : "");
const num = (n: unknown) =>
  Number.isSafeInteger(n) && Number(n) >= 0 ? String(n) : "";
const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
function few(xs: string[], max = 2) {
  const all = uniq(xs);
  return (
    all.slice(0, max).join("、") +
    (all.length > max
      ? " 等 " + all.length + (all.every(alias) ? " 台设备" : " 项")
      : "")
  );
}
const vlans = (xs: number[]) => few(xs.map(num), 6);
const routing = ["OSPF", "RIP", "EIGRP", "BGP"];
const services = [
  "DNS",
  "HTTP",
  "HTTPS",
  "SMTP",
  "POP3",
  "FTP",
  "TFTP",
  "NTP",
  "AAA",
];
const allowed = (s: string) =>
  /^(?:all|none|\d{1,4}(?:-\d{1,4})?(?:,\d{1,4}(?:-\d{1,4})?)*)$/.test(s)
    ? s
    : "";
function shortPort(port: string) {
  if (
    !/^(?:FastEthernet|GigabitEthernet|Serial|Fa|Gi|Se)\d{1,4}(?:\/\d{1,4}){0,3}$/i.test(
      port,
    )
  )
    return "";
  return port
    .replace(/^FastEthernet/i, "Fa")
    .replace(/^GigabitEthernet/i, "Gi")
    .replace(/^Serial/i, "Se");
}
function owner(s: Signals, ip: string) {
  if (!ip) return [];
  return uniq(
    (s.ports || [])
      .filter((p) => p.address === ip || p.virtual?.includes(ip))
      .map((p) => alias(p.device)),
  );
}
function defaultHops(s: Signals, id: string) {
  return uniq(
    (s.routes || [])
      .filter((r) => r.device === id && r.net === "default")
      .flatMap((r) => owner(s, r.hop)),
  );
}
function links(p: Packet, id: string) {
  return p.cables
    .filter((c) => c.a === id || c.b === id)
    .map((c) =>
      c.a === id
        ? {
            port: c.pa,
            peer: alias(c.b),
            remote: c.pb,
            mode: c.ma,
            other: c.mb,
          }
        : {
            port: c.pb,
            peer: alias(c.a),
            remote: c.pa,
            mode: c.mb,
            other: c.ma,
          },
    );
}
function localPorts(p: Packet, id: string, lines: string[]) {
  const near = links(p, id);
  const names = new Map<string, string>();
  const key = (x: string) => (x || "").toLowerCase().replaceAll(" ", "");
  const configs = new Map<string, string[]>();
  let port = "";
  // Only material settings produce rows. Skip the dozens of empty IOS defaults.
  for (const line of lines) {
    if (/^interface /i.test(line)) {
      port = line.slice(10);
      continue;
    }
    if (
      !port ||
      !/^(?:switchport |no switchport|ip (?:address|helper-address|access-group|nat (?:inside|outside)$|dhcp snooping trust)|channel-group|standby |encapsulation |spanning-tree portfast)/i.test(
        line,
      )
    )
      continue;
    if (/^ip nat inside source/i.test(line)) continue;
    names.set(key(port), port);
    configs.set(key(port), [...(configs.get(key(port)) || []), line]);
  }
  const phy = (p.signals?.ports || []).filter(
    (x) => x.device === id && x.port !== "Server",
  );
  const policy = (p.signals?.switchports || []).filter((x) => x.device === id);
  for (const x of [
    ...phy,
    ...policy.filter((r) => r.trunk || r.native || r.allowed),
  ])
    names.set(key(x.port), x.port);
  function row(name: string, peer: string, mode: string) {
    const k = key(name);
    const port = phy.find((x) => key(x.port) === k),
      setting = policy.find((x) => key(x.port) === k);
    const conf = configs.get(k) || [];
    const vlan = conf
      .map((v) => /^switchport access vlan (\d+)$/i.exec(v)?.[1])
      .find(Boolean);
    const trunk =
      setting?.trunk ||
      mode === "Trunk" ||
      conf.includes("switchport mode trunk");
    const attrs = [
      trunk
        ? "Trunk"
        : vlan
          ? "VLAN " + vlan
          : mode ||
            port?.setting ||
            (conf.includes("switchport mode access") ? "Access" : ""),
      setting?.allowed && "放行 " + setting.allowed,
      setting?.native && "本征 VLAN " + setting.native,
      port?.group && "聚合组 " + port.group + " " + port.mode,
      port?.address && "已设地址 " + segment(port.net),
      port?.helpers?.length && "DHCP 中继",
      port?.virtual?.length && "虚拟网关",
      (port?.shutdown || setting?.shutdown) && "已关闭",
      ...conf.filter((c) =>
        /^(?:ip (?:access-group|nat|dhcp snooping)|spanning-tree|encapsulation)/i.test(
          c,
        ),
      ),
    ];
    return {
      port: name || "端口待查",
      peer,
      setting: attrs.filter(Boolean).join(" · ") || "未读到明确设置",
    };
  }
  return [
    ...near.map((l) =>
      row(l.port, [l.peer, l.remote].filter(Boolean).join(" "), l.mode),
    ),
    ...[...names]
      .filter(([k]) => !near.some((l) => key(l.port) === k))
      .map(([, n]) =>
        row(
          n,
          /^(?:Vlan|Port-channel|Loopback|Tunnel)|\./i.test(n)
            ? "逻辑接口"
            : "未见接线",
          "",
        ),
      ),
  ];
}
function overview(p: Packet, roles: Record<string, string>, lesson: Lesson) {
  const s = p.signals;
  const { facts, checks } = lesson;
  const by = (prefix: string) =>
    p.devices.map((d) => alias(d.id)).filter((x) => x.startsWith(prefix));
  const sw = by("SW"),
    host = by("PC"),
    destinations = by("SRV");
  const core = sw.filter((id) => roles[id] === "核心层"),
    dist = sw.filter((id) => roles[id] === "汇聚层"),
    access = sw.filter((id) => roles[id] === "接入层");
  const gateway = uniq(
    (s?.ports || [])
      .filter((x) => vlanOf(x) && x.address && alias(x.device))
      .map((x) => x.device),
  );
  const nat = (s?.checks || [])
    .filter((x) => x.nat?.length > 0)
    .map((x) => alias(x.device))
    .filter(Boolean);
  const routingNames = routing.filter((n) =>
    p.devices.some((d) => d.features?.includes(n)),
  );
  lesson.role =
    "共 " +
    p.devices.length +
    " 台设备、" +
    p.cables.length +
    " 条已识别连线。" +
    (sw.length
      ? "先看终端接到哪台交换机，再沿线找网关和服务。"
      : "先看连接对象，再确认它们如何通信。");
  if (access.length || dist.length || core.length)
    facts.push(
      "按接线推测，" +
        [
          access.length && "接入层 " + access.length + " 台",
          dist.length && "汇聚层 " + dist.length + " 台",
          core.length && "核心层 " + core.length + " 台",
        ]
          .filter(Boolean)
          .join("，") +
        "。",
    );
  if (gateway.length)
    facts.push(few(gateway, 1) + " 的 VLAN 接口设有地址，可作为网关候选。");
  if (routingNames.length || nat.length)
    facts.push(
      [
        routingNames.length && "动态路由配置涉及 " + routingNames.join("、"),
        nat.length && few(nat) + " 配有 NAT 地址转换规则",
      ]
        .filter(Boolean)
        .join("，") + "。",
    );
  const providers = (s?.lessons || [])
    .filter((x) => alias(x.device).startsWith("SRV"))
    .flatMap((x) => {
      const names = ["DNS", "HTTP", "SMTP"].filter((service) =>
        x.terms.includes(service),
      );
      if (s?.pools?.some((q) => q.device === x.device && q.enabled === true))
        names.push("DHCP");
      return names.length ? [x.device + "（" + names.join("、") + "）"] : [];
    });
  if (providers.length) facts.push("服务配置见 " + few(providers) + "。");
  // Start at a real client and its configured gateway if possible.
  const client = (s?.hosts || []).find(
    (h) =>
      alias(h.device).startsWith("PC") &&
      links(p, h.device).length &&
      h.gatewayOK &&
      owner(s!, h.gateway).length,
  );
  const from =
    client?.device || host.find((id) => links(p, id).length) || destinations[0];
  const to = [
    ...(client ? owner(s!, client.gateway) : []),
    ...destinations,
    ...nat,
    ...by("R"),
    ...gateway,
    ...host,
    ...sw,
  ].filter((id) => id !== from);
  let path: string[] = [];
  if (from)
    for (const end of to) {
      path = physicalPath(p, [from, end]);
      if (path.length > 2) break;
    }
  if (path.length && path.every(alias))
    facts.push(
      "接线示例 " +
        (path.length > 4
          ? [...path.slice(0, 2), "…", path.at(-1)!]
          : path
        ).join(" → ") +
        "。实际转发还取决于配置。",
    );
  if (!facts.length)
    facts.push(
      "已识别 " +
        sw.length +
        " 台交换机、" +
        by("R").length +
        " 台路由器和 " +
        destinations.length +
        " 台服务器。",
    );
  lesson.why = gateway.length
    ? "把业务分到不同 VLAN，可缩小广播范围。跨网段访问需要经过三层网关。"
    : "沿着一条业务路径看，才能区分设备接入、数据转发和应用服务各自的作用。";
  lesson.impact = nat.length
    ? "内部访问正常时，外部访问仍可能受出口路由、地址转换或回程路径影响。"
    : "同网段互通不能证明跨网段也通，访问服务还需要目标端能返回数据。";
  const mutual = (s?.routes || []).find(
    (r) =>
      r.net === "default" &&
      alias(r.device) &&
      defaultHops(s!, r.device).some(
        (x) => x !== r.device && defaultHops(s!, x).includes(r.device),
      ),
  );
  if (mutual)
    checks.push(
      mutual.device +
        " 与 " +
        defaultHops(s!, mutual.device).find(
          (x) =>
            x !== mutual.device && defaultHops(s!, x).includes(mutual.device),
        ) +
        " 的默认路由互指。两端都按这两条路由转发时可能出现环路。",
    );
}

function describe(
  p: Packet,
  id: string,
  roles: Record<string, string>,
  lesson: Lesson,
) {
  const d = p.devices.find((x) => x.id === id)!;
  const s = p.signals,
    near = links(p, id),
    peers = uniq(near.map((x) => x.peer));
  const { facts, checks } = lesson;
  const rows = <T extends { device: string }>(xs?: T[]) =>
    xs?.filter((x) => x.device === id) || [];
  const own = rows(s?.ports),
    policies = rows(s?.switchports),
    hosts = rows(s?.hosts);
  const terms = rows(s?.lessons)[0]?.terms || [],
    feat = d.features || [];
  const kind = [
    "交换机",
    "三层交换机",
    "路由器",
    "无线路由器",
    "无线AP",
    "服务器",
    "防火墙",
    "笔记本",
    "终端",
    "打印机",
    "IP电话",
    "广域网云",
  ].includes(d.kind)
    ? d.kind
    : "设备";
  lesson.title = id + " · " + kind;
  lesson.lines = excerpt(p, id);
  lesson.ports = localPorts(p, id, lesson.lines);
  const gateway = own.filter((x) => vlanOf(x) && x.address);
  const relays = own.filter((x) => x.helpers?.length);
  const proof = rows(s?.checks)[0],
    pools = rows(s?.pools).filter(
      (x) => x.enabled !== false && (x.type !== "Server" || x.enabled === true),
    );
  const trunks = policies.filter((x) => x.trunk);
  const peerTrunks = near.filter(
    (x) => x.mode === "Trunk" || trunks.some((t) => t.port === x.port),
  );
  const conn = peers.length
    ? "直连 " + few(peers) + "。"
    : "未找到有线连接记录。";
  const virtual = proof?.standby || [],
    nat = proof?.nat?.length,
    isSw = id.startsWith("SW"),
    isRouter = id.startsWith("R");
  const clients = peers.filter((x) => /^(PC|SRV|AP)/.test(x));
  const serving = services.filter(
    (t) => terms.includes(t) && id.startsWith("SRV"),
  );
  const usingDhcp = hosts.some((x) => x.dhcp);
  const saved = hosts.filter((x) => x.dhcp && x.address);
  const offline = uniq(
    policies.filter((x) => x.shutdown && shortPort(x.port)).map((x) => x.port),
  );
  const deviceRole =
    roles[id] && roles[id] !== "待核实"
      ? "按接线推测属于" + roles[id]
      : clients.length
        ? "连接了终端或服务设备"
        : peers.filter((x) => x.startsWith("SW")).length > 1
          ? "连接多台交换机"
          : "分层依据有限";
  if (
    (isRouter || isSw) &&
    !near.length &&
    offline.length &&
    !nat &&
    !pools.length &&
    !gateway.length
  ) {
    lesson.role = id + " 是" + kind + "，未见有线接入。";
    facts.push("摘录中有 " + offline.length + " 个物理接口被配置为关闭。");
    lesson.why =
      "关闭接口会阻止它收发数据，单凭工程不能判断是有意预留还是尚未完成。";
    lesson.impact =
      "未见数据经过这台设备的有线路径，不能认定它承担了转发任务。";
    checks.push("先确认设计中这台设备是否需要接入，再核对预期参与转发的接口。");
  } else if (nat) {
    lesson.role = id + " 配有地址转换规则，可能承担网络出口。";
    facts.push(
      "NAT " +
        (proof!.nat.includes("pat") ? "使用 PAT 端口复用，" : "配置中，") +
        "标记了 " +
        proof!.inside.length +
        " 个内侧接口和 " +
        proof!.outside.length +
        " 个外侧接口。",
    );
    lesson.why = proof!.nat.includes("pat")
      ? "多台内部主机可共用出口地址，靠端口或标识符区分返回流量。"
      : "转换地址，使匹配规则的流量可使用另一侧识别的地址。";
    lesson.impact =
      "内网正常时，若转换规则未覆盖某个源网段，那个网段仍可能无法访问外部服务。";
    if (proof!.missingACL)
      checks.push("NAT 引用的访问控制列表未匹配到定义，需核对转换范围。");
  } else if (pools.length && !id.startsWith("FW")) {
    lesson.role = id + " 设有 DHCP 地址池，用来给客户端分配网络参数。";
    lesson.why = "终端可集中领取地址，减少逐台手动配置。";
    lesson.impact =
      "地址池给错网关时，终端可能能访问同网段设备，却访问不了其他网段。";
  } else if (
    gateway.length &&
    (feat.includes("三层转发") || isRouter || virtual.length)
  ) {
    lesson.role =
      id +
      (isSw && roles[id] && roles[id] !== "待核实"
        ? " 按接线推测属于" + roles[id] + "，"
        : " ") +
      "可作为 VLAN 网关。";
    lesson.why = virtual.length
      ? "两台设备可共用一个虚拟网关，切换时终端无需改网关地址。"
      : "把不同 VLAN 的通信交给三层设备，便于分隔广播并控制跨网段访问。";
    const users = uniq(
      (s?.hosts || [])
        .filter((h) => owner(s!, h.gateway).includes(id))
        .map((h) => alias(h.device)),
    );
    lesson.impact =
      (users.length ? few(users) + " 的网关地址与这里匹配。" : "") +
      "若网关不可用，同一 VLAN 内可能仍通，跨网段访问却会失败。";
  } else if (isSw) {
    lesson.role =
      id +
      " " +
      (feat.includes("三层转发") ? "启用了三层转发，" : "") +
      deviceRole +
      "。";
    lesson.why =
      peerTrunks.length || trunks.length
        ? "Trunk 让交换机间的链路承载指定 VLAN 的流量，保留不同业务的隔离。"
        : feat.includes("三层转发")
          ? "三层转发让交换机能依据路由表把数据送往不同网段。"
          : "交换机把同一局域网内的设备接在一起，按目标 MAC 地址转发数据。";
    lesson.impact = peerTrunks.length
      ? "到 " +
        few(peerTrunks.map((t) => t.peer)) +
        " 的链路若漏放某个 VLAN，该业务可能中断，其他 VLAN 却仍能通。"
      : clients.length
        ? few(clients) +
          " 依赖这里的接入。端口所属 VLAN 会影响它们能直接访问谁。"
        : "相邻设备即使能通信，也还要看远端业务经过哪些链路。";
  } else if (isRouter || id.startsWith("FW")) {
    lesson.role = id + " 是" + kind + "，" + conn;
    lesson.why = isRouter
      ? "把去不同网段的数据交给对应的下一跳。"
      : "在网络区域之间设置访问边界，按策略决定哪些连接可以通过。";
    lesson.impact = isRouter
      ? "去程有路由时，目标也需要有返回路径，才能完成双向通信。"
      : "能收到探测回复，不代表应用端口也被允许。";
  } else if (/^(?:SRV|PC)/.test(id)) {
    lesson.role = id + " 是" + kind + "，" + conn;
    lesson.why = serving.includes("DNS")
      ? "DNS 负责把域名解析成地址，让客户端能按名称访问服务。"
      : serving.includes("HTTP")
        ? "Web 服务为客户端提供网页入口。"
        : serving.includes("SMTP")
          ? "SMTP 用于发送邮件，收信还需要独立的接收服务。"
          : usingDhcp
            ? "通过 DHCP 自动取得地址等参数，避免逐台填写。"
            : "同网段直接发送，访问其他网段时通常先交给本地网关。";
    lesson.impact = serving.includes("DNS")
      ? "解析失败时，访问地址可能正常，按域名访问却失败。"
      : id.startsWith("SRV")
        ? "服务器网关失配时，同网段客户端可能正常，远端客户端却收不到回复。"
        : "如果接入 VLAN 或网关有误，这台设备可能只能访问本地的部分资源。";
  } else {
    const ap = id.startsWith("AP"),
      wan = id.startsWith("WAN");
    lesson.role = id + " 是" + kind + "，" + conn;
    lesson.why = ap
      ? "无线接入点把无线终端接入有线网络。"
      : wan
        ? "广域网云用于表示不同网络之间的传输连接。"
        : "先依据连接对象判断用途，本工程未提供足够的设备类型信息。";
    lesson.impact = ap
      ? "无线终端即使连上接入点，若上联 VLAN 不匹配也可能取不到地址。"
      : wan
        ? "画出外部链路仍需核对出口路由和回程路径。"
        : "需结合相邻设备的端口配置判断它服务于哪个业务。";
  }
  if (pools.length)
    facts.push(
      "配置了 " +
        pools.length +
        " 个 DHCP 地址池" +
        (pools.some((x) => x.gateway) ? "，包含网关选项" : "") +
        "。",
    );
  if (serving.length) facts.push("服务设置涉及 " + serving.join("、") + "。");
  const routed = own.filter(
    (x) => x.address && x.port !== "Server" && !vlanOf(x),
  );
  if (routed.length) {
    const connected = near.filter((t) => routed.some((x) => x.port === t.port));
    const routers = connected.filter((t) => /^R\d+$/.test(t.peer));
    const switches = connected.filter((t) => /^SW\d+$/.test(t.peer));
    const mixed =
      routers.length &&
      switches.length &&
      routers.length + switches.length === connected.length;
    facts.push(
      routed.length +
        " 个" +
        (gateway.length ? "其他" : "") +
        "接口设有地址" +
        (mixed
          ? "，其中 " +
            switches.length +
            " 个接交换机，" +
            routers.length +
            " 个接路由器 " +
            few(routers.map((t) => t.peer))
          : connected.length
            ? "，连接 " + few(connected.map((t) => t.peer))
            : "") +
        "。",
    );
  }
  if (gateway.length)
    facts.push(
      "VLAN " +
        vlans(gateway.map((x) => vlanOf(x)!)) +
        " 的三层接口设有地址" +
        (feat.includes("三层转发") ? "，已配置三层转发" : "") +
        "。",
    );
  if (virtual.length)
    facts.push(
      "配置 " +
        virtual.length +
        " 条 HSRP 网关记录" +
        (virtual.some((v) => v.preempt) ? "，含抢占设置" : "") +
        "。",
    );
  if (relays.length) {
    const via = uniq(
      relays.flatMap((x) => x.helpers.flatMap((h) => owner(s!, h))),
    );
    facts.push(
      relays.length +
        " 个接口设置 DHCP 中继" +
        (via.length ? "，目标地址匹配 " + few(via) : "") +
        "。",
    );
  }
  const grouped = own.filter((x) => x.group);
  if (grouped.length)
    facts.push(
      grouped.length +
        " 个端口加入链路聚合配置" +
        (grouped.every((x) => x.mode === "on") ? "，使用静态模式" : "") +
        "。",
    );
  const routes = rows(s?.routes),
    next = s ? defaultHops(s, id) : [];
  if (routes.length) {
    facts.push(
      "配置 " +
        routes.length +
        " 条静态路由" +
        (routes.some((r) => r.net === "default")
          ? "，含默认路由" +
            (next.length ? "，下一跳地址对应 " + few(next) : "")
          : "") +
        "。",
    );
    const back = next.find((x) => x !== id && defaultHops(s!, x).includes(id));
    if (back) {
      checks.push(
        id +
          " 与 " +
          back +
          " 的默认路由互指。两端都命中这两条路由时可能循环转发，已有更具体路由的业务仍可能正常。",
      );
      lesson.impact =
        "未知目的地可能在这里和 " +
        back +
        " 之间往返，而直连网段仍能正常通信。";
      lesson.why =
        "默认路由用来处理没有更具体路由的目的地址。这里把这类流量交给 " +
        back +
        "。";
    }
  }
  const protocols = routing.filter(
    (t) => feat.includes(t) || rows(s?.speakers).some((x) => x.protocol === t),
  );
  if (protocols.length)
    facts.push(
      "配置了 " + protocols.join("、") + " 动态路由，用来交换网段信息。",
    );
  if (
    isSw &&
    near.length &&
    protocols.includes("RIP") &&
    feat.includes("三层转发") &&
    !nat &&
    !virtual.length
  ) {
    const direct = gateway.length > 1 ? "本机各 VLAN 的直连网段" : "直连网段";
    const contrast =
      direct + "靠本机三层转发互通，RIP 用来交换远端网段的路由。";
    lesson.why = (pools.length ? "DHCP 给终端分配地址。" : "") + contrast;
    lesson.impact =
      "RIP 未学到路由时，依赖这些路由的远端访问可能失败，直连网段之间仍可能正常。";
  }
  if (trunks.length || peerTrunks.length) {
    // Only a policy on the connected port describes the cable in the graph.
    const unused = trunks.filter(
      (t) => !peerTrunks.some((n) => t.port === n.port),
    );
    const policiesInView = peerTrunks.length
      ? trunks.filter((t) => peerTrunks.some((n) => t.port === n.port))
      : trunks;
    const sets = uniq(policiesInView.map((x) => allowed(x.allowed)));
    const scope =
      sets.length === 1 &&
      (!peerTrunks.length || policiesInView.length === peerTrunks.length) &&
      policiesInView.every((x) => allowed(x.allowed))
        ? sets[0] === "all"
          ? "，设为全部放行"
          : sets[0] === "none"
            ? "，设为全部不放行"
            : "，放行 VLAN " +
              sets[0].slice(0, 44) +
              (sets[0].length > 44 ? "…" : "")
        : "";
    facts.push(
      (peerTrunks.length || trunks.length) +
        " 个接口设为 Trunk" +
        scope +
        (peerTrunks.length
          ? "，接到 " + few(peerTrunks.map((t) => t.peer))
          : "") +
        "。" +
        (unused.length && peerTrunks.length
          ? "另有 " + unused.length + " 个 Trunk 口未见接线。"
          : ""),
    );
  }
  const access = near.filter((t) => /^VLAN \d{1,4}$/.test(t.mode));
  const sameVlan =
    access.length > 1 && access.every((t) => t.mode === access[0].mode);
  if (isSw && sameVlan && peerTrunks.length && !feat.includes("三层转发")) {
    const vlan = access[0].mode;
    lesson.why =
      "同一 " +
      vlan +
      " 内的同网段终端可在本机直接交换数据，访问其他网段才需要网关。";
    lesson.impact =
      "如果上联 Trunk 未放行 " +
      vlan +
      "，本机内仍可能互通，经上联访问网关却会受阻。";
    if (peerTrunks.length === 1 && peerTrunks[0].peer && !peerTrunks[0].other)
      checks.push(
        "仅确认本端设为 Trunk，未读到 " +
          peerTrunks[0].peer +
          " 对应接口的明确模式。",
      );
  }
  if (access.length)
    facts.push(
      access.length +
        " 个已接线端口设置接入 VLAN " +
        few(
          access.map((t) => t.mode.slice(5)),
          6,
        ) +
        (access.every((t) => t.mode === access[0].mode) && access.length <= 3
          ? "，连接 " +
            few(
              access.map((t) => t.peer),
              3,
            )
          : "") +
        "。",
    );
  else if (isSw && !gateway.length && d.vlans?.length && vlans(d.vlans))
    facts.push("本机 VLAN 记录涉及 " + vlans(d.vlans) + "。");
  const filters = rows(s?.filters).filter((x) => x.defined);
  if (filters.length)
    facts.push(
      "定义 " +
        filters.length +
        " 份 ACL" +
        (filters.some((x) => x.nat) ? "，其中有规则用于匹配 NAT 流量" : "") +
        "。",
    );
  const sec = ["AAA", "IKE", "IPSec", "IPv6路由"].filter(
    (x) => terms.includes(x) && !serving.includes(x),
  );
  if (sec.length) facts.push("另有 " + sec.join("、") + " 配置线索。");
  const snoop = rows(s?.snooping)[0];
  if (snoop?.enabled) {
    const trusted = near.filter(
      (t) => snoop.trusted.includes(t.port) && t.peer,
    );
    facts.push(
      "全局启用 DHCP Snooping，" +
        (trusted.length === 1 && snoop.trusted.length === 1
          ? "通向 " +
            trusted[0].peer +
            " 的 " +
            shortPort(trusted[0].port) +
            " 设为信任端口"
          : "读到 " + snoop.trusted.length + " 个信任端口") +
        "。",
    );
    lesson.why =
      "信任端口用来接收合法的 DHCP 回复，防止有人在普通接入口冒充服务器分配地址。";
    if (!snoop.vlanCount)
      checks.push(
        "未读到 DHCP Snooping 作用的 VLAN，不能确认" +
          (access.length && access.every((t) => t.mode === access[0].mode)
            ? " " + access[0].mode + " 的"
            : "") +
          "接入保护已生效。",
      );
    if (!snoop.vlanCount) {
      const fixed = clients.filter((n) =>
        s?.hosts?.some((h) => h.device === n && h.dhcp === false && h.address),
      );
      lesson.impact =
        (fixed.length
          ? few(fixed) + " 使用静态地址。即使通信正常，"
          : "即使终端能正常取址，") +
        "也不能证明交换机会拦截冒充服务器的回复。";
    }
  }
  if (usingDhcp) {
    const dhcp = hosts.filter((h) => h.dhcp);
    const prior = uniq(
      saved.map((h) =>
        [/^IP\d{1,5}$/.test(h.address) ? h.address : "", segment(h.net)]
          .filter(Boolean)
          .join(" "),
      ),
    );
    const routers = uniq(dhcp.flatMap((h) => owner(s!, h.gateway)));
    facts.push(
      "已设为 DHCP 自动取址" +
        (routers.length ? "，保存的网关地址匹配 " + few(routers) : "") +
        "。",
    );
    if (prior.length)
      facts.push("工程中另有地址记录 " + few(prior) + "，不能当作本轮租约。");
  }
  const fixedHosts = hosts.filter((h) => !h.dhcp);
  if (fixedHosts.length) {
    const host = fixedHosts.find((x) => x.address) || fixedHosts[0];
    const gws = owner(s!, host.gateway);
    const how =
      host.dhcp === false && host.address
        ? "配置了静态地址"
        : host.address
          ? "保存了 IP 地址"
          : "没有读到明确的地址设置";
    facts.push(
      how +
        (segment(host.net) ? "，所在网段 " + segment(host.net) : "") +
        (gws.length
          ? "，网关地址匹配 " + few(gws)
          : host.gateway
            ? "，设有网关"
            : "") +
        "。",
    );
  }
  const assigned = near.find((n) => /^VLAN \d{1,4}$/.test(n.other) && n.peer);
  if (assigned && !isSw) {
    facts.push(
      "对端 " + assigned.peer + " 的接入口属于 " + assigned.other + "。",
    );
    const associated =
      own.length === 0 &&
      hosts.length === 1 &&
      hosts[0].dhcp === false &&
      s?.ports?.find(
        (x) =>
          x.device === assigned.peer &&
          vlanOf(x) === Number(assigned.other.slice(5)) &&
          !x.badMask &&
          !x.shutdown &&
          !x.boundary &&
          !x.isolated &&
          segment(x.net),
      );
    if (
      associated &&
      segment(hosts[0].net) &&
      associated.net !== hosts[0].net
    ) {
      checks.push(
        assigned.peer +
          " 的 " +
          assigned.other +
          " 接口属于 " +
          associated.net +
          "，与本机网段不同。请核对设计要求。",
      );
      if (
        hosts[0].gatewayOK === false &&
        associated.net.split("/")[1] === hosts[0].net.split("/")[1]
      ) {
        lesson.impact =
          "本机地址与接入口对应的网段不一致，网关也不在本机网段。若接线正确，需同时核对地址、掩码和网关。";
      }
    }
  }
  if (p.simulation?.state === "completed") {
    const leases =
      p.simulation.dhcp?.sample?.filter(
        (x) =>
          x.status === "verified" && !x.conflict && x.server && alias(x.server),
      ) || [];
    const lease = leases.find((x) => x.device === id);
    const devices = uniq(
      leases.filter((x) => x.server === id).map((x) => alias(x.device)),
    );
    const ap = p.simulation.dhcp?.wireless?.find(
      (x) => x.device === id && x.state === "bridged" && x.ap && alias(x.ap),
    )?.ap;
    if (lease && usingDhcp) {
      const match = uniq(
        (s?.pools || [])
          .filter(
            (x) =>
              x.device === lease.server &&
              x.enabled !== false &&
              lease.gateway &&
              x.gateway === lease.gateway,
          )
          .map((x) => segment(x.net)),
      );
      const different =
        match.length === 1 &&
        saved.some((h) => segment(h.net) && h.net !== match[0]);
      checks.push(
        "仿真中" +
          (ap ? "经 " + ap + " 接入，" : "") +
          "租约与 " +
          lease.server +
          " 的绑定一致。" +
          (different
            ? "匹配网关的地址池为 " + match[0] + "，与保存的网段记录不同。"
            : saved.length
              ? "样本未提供本次分配的具体地址。"
              : "实际工程仍需验证。"),
      );
      if (different)
        lesson.impact =
          "若用保存的旧地址判断当前网段，可能选错网关。应以本轮租约为准。";
    }
    if (pools.length && devices.length)
      checks.push(
        "仿真中 " +
          few(devices) +
          " 的租约与本机分配记录匹配。其他终端需分别验证。",
      );
    const sample = p.simulation.nat?.find(
      (x) =>
        x.device === id &&
        x.via &&
        x.status === "translated_reply" &&
        alias(x.source) &&
        alias(x.target),
    );
    if (sample && nat)
      checks.push(
        "仿真中 " +
          sample.source +
          " 到 " +
          sample.target +
          " 的样本出现地址转换和回复，其他网段需分别核对。",
      );
  }
  if (!facts.length)
    facts.push(
      (peers.length ? "已识别 " + near.length + " 条接线。" : "") +
        "未读到更具体的配置，不能从名称推断服务已开启。",
    );
  if (!lesson.role.includes(conn) && peers.length && facts.length < 3)
    facts.push(conn);
}

export function networkLesson(project: any, id?: string): Lesson {
  const p: Packet = project.packet || project;
  const lesson: Lesson = {
    title: "整网导览",
    role: "",
    facts: [],
    why: "",
    impact: "",
    checks: [],
    ports: [],
    lines: [],
  };
  const { roles, findings } = topologyEvidence({ packet: p });
  if (id && alias(id) && p.devices.some((d) => d.id === id))
    describe(p, id, roles, lesson);
  else overview(p, roles, lesson);
  // Never relay model-generated review text or untrusted source excerpts.
  for (const f of findings) {
    if (f.level === "通过" || (id && !f.devices.includes(id))) continue;
    const targets = f.devices.filter(alias);
    if (!targets.length) continue;
    if (f.rule === "RT-09" && f.cableIndex != null) {
      const cable = p.cables[f.cableIndex];
      const net = (n: string, port: string) =>
        segment(
          p.signals?.ports?.find((x) => x.device === n && x.port === port)
            ?.net || "",
        );
      const a = net(cable.a, cable.pa),
        b = net(cable.b, cable.pb);
      if (a && b && alias(cable.a) && alias(cable.b)) {
        lesson.checks.push(
          cable.a +
            " " +
            shortPort(cable.pa) +
            "（" +
            a +
            "）与 " +
            cable.b +
            " " +
            shortPort(cable.pb) +
            "（" +
            b +
            "）直连但网段标识不同，请核对地址和掩码。",
        );
        if (id)
          lesson.impact =
            "与 " +
            (cable.a === id ? cable.b : cable.a) +
            " 的直连转发可能受阻。流量即使能绕行，也不能证明这两个接口配置正确。";
        continue;
      }
    }
    if (f.rule === "IP-03" && id) {
      const h = p.signals?.hosts?.find(
        (x) => x.device === id && x.gatewayOK === false && x.dhcp === false,
      );
      if (h && segment(h.net) && segment(h.gatewayNet || "")) {
        lesson.checks.push(
          "静态网关按本机掩码落在 " +
            h.gatewayNet +
            "，与终端网段 " +
            h.net +
            " 不匹配。",
        );
        lesson.impact =
          "即使接入端口所属 VLAN 正确，网关不在本机网段仍可能影响跨网段访问。";
        continue;
      }
    }
    const label = /^(?:工程配置|独立仿真)$/.test(f.source) ? f.title : "";
    if (!label || !/^[\u4e00-\u9fff A-Za-z0-9]+$/.test(label)) continue;
    lesson.checks.push(
      few(targets) +
        " " +
        (f.source === "独立仿真" ? "仿真提示" : "") +
        label +
        "。",
    );
  }
  lesson.checks = uniq(lesson.checks).slice(0, 3);
  return lesson;
}
