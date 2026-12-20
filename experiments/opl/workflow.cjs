// Copyright (c) 2026 包头师范学院-人工智能科研虚拟教研室、计算机网络课程教学团队
// Parent process keeps the original byte stream local. No model or network is needed.
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  cp = require("node:child_process"),
  crypto = require("node:crypto");
const worker = path.join(__dirname, "worker.cjs");
const digest = (v) => crypto.createHash("sha256").update(v).digest("hex");
const modes = {
  native: "原样导入",
  mapped: "按存档适配",
  hypothesis: "附加假设",
};
function execute(data, profile, seed = 17) {
  const r = cp.spawnSync(
    process.execPath,
    ["--permission", "--max-old-space-size=384", worker, profile, String(seed)],
    {
      input: data,
      timeout: 24000,
      maxBuffer: 6 * 1024 * 1024,
      windowsHide: true,
      shell: false,
      env: { SystemRoot: process.env.SystemRoot || "", LANG: "C.UTF-8" },
    },
  );
  if (r.error || r.status !== 0)
    throw Error(
      r.error?.code === "ETIMEDOUT" ? "worker-time-limit" : "worker-rejected",
    );
  const v = JSON.parse(r.stdout.toString("utf8"));
  if (
    v.sha256 !== digest(data) ||
    v.profile !== profile ||
    v.schema !== "opl-observation/1"
  )
    throw Error("observation-invalid");
  return v;
}
function counts(rows) {
  const x = {};
  for (const r of rows) if (r.code !== "L") x[r.code] = (x[r.code] || 0) + 1;
  return x;
}
// Labels persist across the three fresh networks for one input. No addresses leave this process.
function routeLabels() {
  const prefixes = new Map(),
    hops = new Map();
  const key = (lookup, value, prefix) => {
    if (!lookup.has(value)) lookup.set(value, prefix + (lookup.size + 1));
    return lookup.get(value);
  };
  return (r, device) => ({
    device,
    code: r.code,
    destination:
      r.destination === "0.0.0.0/0"
        ? "默认 /0"
        : key(prefixes, r.destination, "N") + "/" + r.destination.split("/")[1],
    via: r.via ? key(hops, r.via, "H") : null,
    out: /^[a-z][a-z0-9-]*[0-9]+(?:[/.][0-9]+)*$/i.test(r.out) ? r.out : null,
    ad: r.ad,
    metric: r.metric,
  });
}
function interpret(v, label) {
  const status = v.clock.truncated
    ? "提前停止"
    : v.clock.stable
      ? "采样一致"
      : "采样有变化";
  const h = v.mapping || {};
  return {
    profile: v.profile,
    stage: modes[v.profile],
    devices: v.imported.devices,
    links: v.imported.links,
    up: v.imported.activeLinks,
    rejected: v.imported.rejectedReported,
    missing: v.imported.missingIds,
    sampledSeconds: Math.floor(v.clock.times.at(-1).ms / 1000),
    status,
    stable: v.clock.stable,
    mapping: v.mapping,
    extra:
      v.profile === "hypothesis" &&
      !!(h.mdixAssumptions || h.projections?.length || h.inferredDhcp?.length),
    routing: v.routes.map((t) => ({
      device: t.device,
      forwarding: t.forwarding,
      powered: t.powered,
      counts: counts(t.routes),
      defaultRoute: t.routes.some((r) => r.destination === "0.0.0.0/0"),
      destinations: new Set(
        t.routes.filter((r) => r.code !== "L").map((r) => r.destination),
      ).size,
    })),
    paths: v.routes
      .flatMap((t) =>
        t.routes.filter((r) => r.code !== "L").map((r) => label(r, t.device)),
      )
      .slice(0, 2048),
    dhcp: v.services
      ? {
          clients: v.services.dhcp.clients,
          confirmed: v.services.dhcp.verified,
          leases: v.services.dhcp.bound,
          samples: v.services.dhcp.probes.map(
            ({ device, server, status, link, conflict, dora }) => ({
              device,
              server,
              status,
              link,
              conflict,
              dora,
            }),
          ),
          byServer: v.bindings.reduce(
            (a, b) => ((a[b.server] = (a[b.server] || 0) + 1), a),
            {},
          ),
          disconnectedShown: v.services.dhcp.probes
            .filter((p) => !p.link)
            .map((p) => p.device),
        }
      : null,
    nat: v.services
      ? {
          devices: v.services.nat.routers,
          results: v.services.nat.probes.map(
            ({
              source,
              device,
              target,
              protocol,
              traversed,
              translated,
              reply,
              status,
            }) => ({
              source,
              device,
              target,
              protocol,
              traversed,
              translated,
              reply,
              status,
            }),
          ),
          skipped: v.services.nat.skipped,
        }
      : null,
    servicesLimited: v.services?.limited ?? true,
  };
}
function analyze(data, seed = 17) {
  if (!Buffer.isBuffer(data) || !data.length || data.length > 8388608)
    throw Error("input-size");
  const base = execute(data, "native", seed),
    labels = routeLabels(),
    stages = [interpret(base, labels)],
    failures = [];
  const origin = base.evidence.static;
  for (const profile of ["mapped", "hypothesis"]) {
    try {
      const next = interpret(execute(data, profile, seed), labels);
      if (profile !== "hypothesis" || next.extra) stages.push(next);
    } catch {
      failures.push(profile);
    }
  }
  const mapped = stages.find((s) => s.profile === "mapped") || stages[0];
  const questions = [];
  const src = base.source;
  if (mapped.devices < src.devices || mapped.links < src.links)
    questions.push(
      "导入丢失设备或连线，先定位缺项影响的业务，不能直接据此判错。",
    );
  if (!mapped.stable || mapped.servicesLimited)
    questions.push("事件或时间预算不足，需在原模拟器复查收敛及业务。");
  if (mapped.rejected > 0)
    questions.push(
      "部分命令未被仿真引擎接受，先核对两边的配置差别。仿真未生效的命令仍可能在原工程中生效。",
    );
  if (src.rip || src.ospf)
    questions.push(
      "在同一目标网段上核对路由来源、前缀、下一跳和回程，检查等价路径及默认路由类型。",
    );
  if (src.dhcpPools || mapped.dhcp?.clients)
    questions.push(
      "按终端和服务器两端记录核对 DHCP 绑定。无线、静态地址和假设取址须分别处理。",
    );
  if (src.natRules || mapped.nat?.devices)
    questions.push(
      "在相同端点产生新流量，分别检查转换表与返回报文。没有回包时核对网关和回程。",
    );
  if (src.standby)
    questions.push(
      "在 Packet Tracer 上核对 show standby brief 和主备状态，再在副本中观察切换。",
    );
  if (src.members)
    questions.push(
      "在两端核对 show etherchannel summary、逻辑口与成员状态，再验证单成员断开。",
    );
  const groups = (origin.hsrp || []).map((g) => {
    const peers = g.peers.slice().sort((a, b) => b.priority - a.priority);
    const eligible =
      g.issues.length === 0 &&
      peers.length === 2 &&
      peers.every(
        (p) => p.hasAddress && p.hasVirtual && !p.track && !p.shutdown,
      ) &&
      peers[0].priority > peers[1].priority &&
      peers[0].preempt;
    return {
      group: g.group,
      peers,
      issues: g.issues,
      priorityCandidate: eligible ? peers[0].device : null,
    };
  });
  return {
    schema: "nda-opl-review/1",
    source: src,
    sha256: base.sha256,
    engine: base.revision,
    seed,
    aliases: base.aliases,
    provenance: "local-independent-simulation",
    officialRuntime: false,
    gradeAllowed: false,
    note: "这些数据来自独立仿真及存档核对。附加假设只能用于解释差异。不得据此判定学生对错或声称已在 Packet Tracer 实测。",
    stages,
    failures,
    staticChecks: {
      hsrp: { runtime: "unsupported", groups },
      aggregation: {
        runtime: "unsupported",
        links: origin.channels,
        unlinked: origin.unlinked,
        mixedPeers: origin.mixedPeers,
      },
    },
    followUp: questions,
  };
}
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (x) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        x
      ],
  );
function report(r) {
  const a = (d) => r.aliases[d] || d || "—",
    s = r.source;
  const table = (keys, rows) =>
    "<div><table><thead><tr>" +
    keys.map((x) => "<th>" + esc(x) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (row) =>
          "<tr>" + row.map((x) => "<td>" + esc(x) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>";
  const fmt = (x) =>
    Object.entries(x)
      .map(([k, v]) => k + " " + v)
      .join(" · ") || "未见条目";
  let page =
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;"><title>网络问辩 · 独立仿真记录</title><style>body{margin:0 auto;padding:28px 5%;max-width:1040px;background:#f5f8fa;color:#15364c;font:16px/1.7 system-ui,"Microsoft YaHei",sans-serif}header{border-top:5px solid #008471}h1,h2{line-height:1.35}h2{margin-top:34px;font-size:21px}b,summary{color:#006f63;font-weight:700}p{margin:12px 0}div{overflow:auto;background:white;border:1px solid #dee7e9;border-radius:8px}table{border-collapse:collapse;width:100%;font-size:14px;text-align:left;white-space:nowrap}th,td{padding:10px 14px;border-bottom:1px solid #e4eced}th{background:#e4f3f0}aside{padding:16px 22px;border-left:4px solid #c7771b;background:#fff4df}small{display:block;overflow-wrap:anywhere;color:#476575}summary{cursor:pointer;margin:14px 0}footer{border-top:1px solid #bdd4d2;margin-top:32px;padding-top:14px;font-size:13px}@media print{body{background:white;padding:0}div{overflow:visible}td,th{white-space:normal;padding:4px}tr{break-inside:avoid}}</style><header><p><b>网络问辩　/　OpenPacketLab　·　实验原型</b></p><h1>独立仿真记录</h1></header>';
  page +=
    "<p>PT " +
    esc(s.version) +
    "　·　" +
    s.devices +
    " 台设备　·　" +
    s.links +
    " 条连接</p><aside>" +
    esc(r.note) +
    "</aside>";
  if (r.failures.length)
    page +=
      "<p>未完成的阶段　" + r.failures.map((x) => modes[x]).join("、") + "</p>";
  page +=
    "<h2>导入与采样</h2>" +
    table(
      [
        "阶段",
        "设备",
        "连线",
        "链路开启",
        "导入器报错数",
        "虚拟时间",
        "路由表",
      ],
      r.stages.map((x) => [
        x.stage,
        x.devices,
        x.links,
        x.up,
        x.rejected,
        x.sampledSeconds + " 秒",
        x.status,
      ]),
    );
  page +=
    "<p>原样导入保留上游行为。虚拟服务器可能带有引擎默认网页，HTTP 响应只能作为仿真现象。按存档适配会读取串口时钟端、已开启的有址接口、VLAN 数据库和交换机 DHCP 池，并过滤重复的 OSPF 通告。导入器报错数可能低估不支持的命令。末三次采样一致不能证明正确收敛。</p>";
  for (const st of r.stages) {
    if (st.extra) {
      const m = st.mapping;
      page +=
        "<aside>独立副本的附加假设　" +
        m.mdixAssumptions +
        " 条交换机连线允许自动交叉，" +
        m.projections.length +
        " 对静态三层聚合使用单条等效链路，" +
        m.inferredDhcp.length +
        " 个有客户端记录但未明确启用 DHCP 的空地址接口尝试取址。原工程未修改。</aside>";
    }
  }
  const devices = r.stages.flatMap((st) => st.routing.map((t) => t.device));
  page +=
    "<h2>路由表</h2>" +
    table(
      ["设备", ...r.stages.map((st) => st.stage)],
      Array.from(new Set(devices)).map((id) => [
        a(id),
        ...r.stages.map((st) => {
          let t = st.routing.find((x) => x.device === id);
          return !t
            ? "未导入"
            : !t.powered
              ? "设备关闭"
              : !t.forwarding
                ? "未启用三层转发"
                : fmt(t.counts);
        }),
      ]),
    );
  page +=
    "<p>C 直连　S 静态　R RIP　O OSPF　D EIGRP。已单独排除本机 L 路由。按条目计数，实际下一跳可能与 Packet Tracer 不同。</p>";
  page +=
    "<h2>DHCP 与地址转换</h2>" +
    table(
      [
        "阶段",
        "取址客户端",
        "租约与服务端相符",
        "NAT 探针",
        "观察到转换",
        "转换且收到回复",
      ],
      r.stages.map((st) => [
        st.stage,
        st.dhcp?.clients,
        st.dhcp?.confirmed,
        st.nat?.results.length,
        st.nat?.results.filter((x) => x.translated).length,
        st.nat?.results.filter((x) => x.translated && x.reply).length,
      ]),
    );
  for (const st of r.stages)
    if (st.servicesLimited)
      page += "<p>" + st.stage + " 未完成全部服务探针。</p>";
  const probes = r.stages.flatMap((st) =>
    (st.nat?.results || []).map((x) => [
      st.stage,
      a(x.device),
      a(x.source) + " → " + a(x.target),
      x.protocol,
      x.translated ? "有" : "未观察到",
      x.reply ? "有" : "未观察到",
    ]),
  );
  if (probes.length)
    page +=
      "<details><summary>逐次查看 NAT 测试</summary>" +
      table(["阶段", "网关", "虚拟端点", "协议", "转换", "回复"], probes) +
      "</details>";
  const leaseRows = r.stages.flatMap((st) =>
    (st.dhcp?.samples || []).map((p) => [
      st.stage,
      a(p.device),
      a(p.server),
      p.link ? "开启" : "未开启",
      {
        verified: "租约与服务端相符",
        bound: "仅客户端有租约",
        incomplete: "条件不足",
        unbound: "未取得租约",
      }[p.status],
      p.dora.join(" → ") || "未采到",
      p.conflict ? "有冲突提示" : "—",
    ]),
  );
  if (leaseRows.length)
    page +=
      "<details><summary>查看 DHCP 客户端记录</summary><p>每阶段最多展示 16 条。只记录重试窗口里看到的报文，已有租约可能没有报文记录。</p>" +
      table(
        ["阶段", "终端", "应答端", "链路", "租约核对", "重试窗口报文", "冲突"],
        leaseRows,
      ) +
      "</details>";
  const paths = r.stages.flatMap((st) =>
    st.paths.map((p) => [
      st.stage,
      a(p.device),
      p.code,
      p.destination,
      p.via || (p.code === "C" ? "直连" : "—"),
      p.out || "—",
      p.ad,
      p.metric,
    ]),
  );
  if (paths.length)
    page +=
      "<details><summary>查看脱敏路由明细</summary><p>同一工程三阶段共用网段代号 N 和下一跳代号 H。尾数为前缀长度。接口采用仿真器名称，名称可能发生变化。每阶段最多展示 2,048 条，OSPF 外部类型未区分。</p>" +
      table(
        [
          "阶段",
          "设备",
          "来源",
          "目标网段",
          "下一跳",
          "出接口",
          "管理距离",
          "度量值",
        ],
        paths,
      ) +
      "</details>";
  const { hsrp, aggregation } = r.staticChecks;
  page +=
    "<h2>网关冗余与链路聚合</h2><aside>当前引擎不支持 HSRP 状态机和真实聚合协商。以下仅供核对配置与连线，无法确认切换、成员入组或冗余容量。</aside>";
  if (hsrp.groups.length)
    page += table(
      ["接口与组", "配置优先级", "按优先级推测的候选", "实际主备"],
      hsrp.groups.map((g) => [
        g.peers[0].port + " · " + g.group,
        g.peers.map((p) => a(p.device) + " " + p.priority).join(" / "),
        a(g.priorityCandidate),
        "待实测",
      ]),
    );
  else page += "<p>未提取到可比较的 HSRP 组。</p>";
  page +=
    "<p>成员命令 " +
    s.members +
    " 条，匹配到 " +
    aggregation.links.length +
    " 根相关线缆，未匹配连线的成员口 " +
    aggregation.unlinked.length +
    " 个。</p>";
  if (aggregation.links.length)
    page += table(
      ["两端设备", "左端接口", "模式", "右端接口", "模式"],
      aggregation.links.map((x) => [
        a(x.a.device) + " ↔ " + a(x.b.device),
        x.a.port,
        x.a.mode || "未知",
        x.b.port,
        x.b.mode || "未知",
      ]),
    );
  page +=
    "<h2>建议在原模拟器复核</h2><ol>" +
    r.followUp.map((x) => "<li>" + esc(x) + "</li>").join("") +
    "</ol>";
  page +=
    "<small>工程 SHA-256　" +
    r.sha256 +
    "</small><small>OpenPacketLab　" +
    r.engine +
    "　·　随机种子 " +
    r.seed +
    "</small><footer>Copyright (c) 2026 包头师范学院-人工智能科研虚拟教研室、计算机网络课程教学团队</footer></html>";
  return page;
}
module.exports = { analyze, report };
if (require.main === module) {
  try {
    if (process.argv[2] === "--stdio") {
      const data = fs.readFileSync(0);
      process.stdout.write(JSON.stringify(analyze(data)) + "\n");
    } else {
      const file = process.argv[2];
      if (
        !file ||
        !file.toLowerCase().endsWith(".pkt") ||
        !fs.statSync(file).isFile() ||
        fs.statSync(file).size > 8388608
      )
        throw Error("input-size");
      const result = analyze(fs.readFileSync(file));
      const dir = path.join(__dirname, "reports");
      fs.mkdirSync(dir, { recursive: true });
      const base = path.join(
        dir,
        result.sha256.slice(0, 12) + "-" + Date.now(),
      );
      fs.writeFileSync(base + ".json", JSON.stringify(result, null, 2), {
        flag: "wx",
      });
      fs.writeFileSync(base + ".html", report(result), { flag: "wx" });
      console.log(base + ".html");
    }
  } catch (e) {
    console.error(
      "无法完成仿真。请核对 .pkt 文件格式、文件大小（限 8 MB）、引擎组件和运行时限。",
    );
    process.exitCode = 2;
  }
}
