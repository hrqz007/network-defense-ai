import { CheckCoach } from "./CheckCoach";
import { DesignAnswer } from "./DesignAnswer";
import { describeGoal } from "./designGoals";
import { GoalPreview, DesignAdvice, DesignBoard } from "./DesignBoard";
import {
  type DesignFigure,
  type AlignedFigure,
  alignFigures,
  figureFacts,
} from "./designFigures";
import { type LocalGoal, designGoals, goalFacts } from "./designGoals";
import { testDesign, type Progress } from "./designTrials";
import { RepairBoard } from "./RepairBoard";
import {
  RemedyPanel,
  reviewQuestion,
  FindingSolution,
  findingRemedy,
} from "./RemedyPanel";
import React, { useState, useEffect, useMemo } from "react";
import { rememberReading } from "./networkLesson";
import { TopologyWorkspace } from "./TopologyWorkspace";
import { useMapJump, useGuideQuestion } from "./ProjectGuide";
import { currentProjectId, recordAudit } from "./projectMemory";
import { useGuideProject } from "./deviceNames";
import { guideText, mainPoint } from "./guideDisplay";
import {
  BookOpen,
  Network,
  FileText,
  ClipboardCheck,
  History,
  ChevronRight,
  Download,
  RotateCcw,
  Trash2,
  ArrowRight,
  SlidersHorizontal,
  CheckCircle2,
  ChevronDown,
  Sparkles,
  ShieldCheck,
  Terminal,
  MapPin,
  Bot,
  X,
} from "lucide-react";
import { api, Btn, Modal, scrollPageTop } from "./core";
import type { Preview } from "./packet";
import {
  DeviceRetention,
  forgetNames,
  labelDevices,
  openPacket,
  rememberNames,
  useLocalNames,
} from "./packetView";
import { SimulationStatus, SimulationPanel } from "./SimulationPanel";
import { ObjectivePicker, OutcomePanel, type RouteGoal } from "./CourseOutcome";
import { EgressPanel, exportEgress } from "./EgressPanel";
import { NetworkReview } from "./networkReview";
import { snapshot, type Snapshot } from "./packetProof";
import { auditReport } from "./auditReport";
import "./engineeringReview.css";
import { VerificationPanel } from "./VerificationPanel";
import { lessonSignals } from "./lessonSignals";
import { LecturePicker, CommandCard, CommandIndex } from "./LecturePicker";

const commands = {
  route: "show ip route",
  nat: "show ip nat translations",
  hsrp: "show standby brief",
  channel: "show etherchannel summary",
  vpn: "show crypto isakmp sa + show crypto ipsec sa",
};
const docTypes = ".docx,.pdf,.xlsx,.pptx,.txt,.md";
const when = (s: number) =>
  new Date(s * 1000).toLocaleString("zh-CN", { hour12: false });
function download(data: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function exportReview(v) {
  const lines = [
    "# " + v.title,
    v.mode + " · " + when(v.created),
    "静态证据与学生提供的运行记录仅供复查。AI 建议需实测确认。",
  ];
  if (v.egress?.length) lines.push(...exportEgress(v.egress));
  if (v.overview?.simulation) {
    const s = v.overview.simulation;
    lines.push(
      "## OpenPacketLab 独立仿真",
      s.summary,
      "仅为教学模型的样本，不代替 Packet Tracer 实测。",
      ...s.lines,
    );
  }
  if (v.relations?.length) {
    lines.push("## 整网关联");
    for (const r of v.relations)
      lines.push(
        "### " + r.title,
        "相关设备　" + r.devices.join("、"),
        "依据　" + r.evidence,
        "验证　" + r.verify,
        "关联项　" + r.refs.join("、"),
      );
  }
  if (v.design) {
    lines.push(
      "## 设计目标与业务验证",
      ...v.design.goals.map((g) => g.ref + "　" + describeGoal(g)),
      ...v.design.figures.map(
        (g) => g.ref + "　自动匹配候选　" + g.devices.join("、"),
      ),
    );
    if (v.design.trials.length)
      lines.push(
        "各项依次为基线、故障期间、复接后的通过数，仅含基线通过样本。未测切换时延。",
      );
    for (const t of v.design.trials)
      lines.push(
        "### " +
          t.device +
          (t.peer ? " " + t.port + " — " + t.peer : " 整机隔离") +
          " · " +
          t.reason,
        ...t.metrics.map(
          (m) =>
            ({
              internal: "内网",
              external: "外网",
              gateway: "网关",
              pat: "地址转换",
              http: "网页",
            })[m.kind] +
            " " +
            (m.target || "") +
            "　" +
            [m.total, m.down, m.restored].join(" → "),
        ),
      );
  }
  if (v.faultNote) lines.push("## 故障与恢复对照", v.faultNote);
  for (const t of v.faults || [])
    lines.push(
      t.primary + " · " + t.status,
      "到网关的应答（正常、断线、恢复）　" +
        t.replies.map((n) => n + "/" + t.total).join(" → "),
      ...t.commands,
    );
  for (const f of [...v.findings, ...(v.lessons || [])]) {
    const ai = v.ai?.items.find((x) => x.ref === f.ref);
    lines.push(
      "## " + f.ref + "　" + f.level + " · " + f.area + " · " + f.title,
      "依据　" + f.evidence,
      (f.lesson ? "课件常见误区　" : "影响　") + f.impact,
      "建议　" + f.advice,
      "验证　" + f.verify,
      "答辩　" + (ai?.question || f.question),
    );
    if (f.design)
      lines.push(
        "设计核验　" + f.design.headline,
        f.design.basis,
        f.design.impact,
        ...f.design.steps,
        "验收　" + f.design.acceptance,
      );
    const plan = findingRemedy(v, f);
    if (plan)
      lines.push(
        "解决方案　" + plan.title,
        ...(plan.condition ? [plan.condition] : []),
        "在哪里改　" + plan.where,
        "怎么改　" + plan.fix,
        "怎样算改好　" + plan.verify,
        ...(plan.commands || []),
      );
    if (f.outcome) {
      const o = f.outcome;
      lines.push(
        "核验目标　" + o.goal + " · " + o.state,
        "本次依据　" + o.objective,
        "配置线索　" + o.config,
        "运行证据　" + o.observed,
        "常见误判　" + o.mistake,
        "生效判据　" + o.acceptance,
      );
    }
    if (f.lesson)
      lines.push(
        "课件　" + f.area + " · " + f.section,
        "参考思路　" + f.answer,
      );
    for (const id of f.commands || []) {
      const c = v.commands[id];
      lines.push(
        "课件命令示意 · " + c.mode,
        "~~~text\n" + c.syntax.join("\n") + "\n~~~",
        c.why,
        c.verify,
        c.source,
      );
    }
    if (ai) lines.push("AI 建议　" + ai.reason + " " + ai.next);
    for (const k of f.reading) {
      const c = v.library[k];
      lines.push(c.title + " · " + c.material + " " + c.url);
    }
  }
  if (v.rows.length)
    lines.push(
      "## 报告与工程",
      ...v.rows.map((x) =>
        [x.source, x.status, x.document, x.project].join("　"),
      ),
    );
  download(
    new Blob(
      [
        lines
          .map((s) => (s.startsWith("~~~text") ? s : s.replaceAll("<", "&lt;")))
          .join("\n\n"),
      ],
      {
        type: "text/markdown;charset=utf-8",
      },
    ),
    "网络工程点评.md",
  );
}
function UploadBox({ packet = false, label, load, clear, busy, summary }: any) {
  const Icon = packet ? Network : FileText;
  return (
    <div className={"engUpload" + (label ? " filled" : "")}>
      <div className="line">
        <Icon />
        <strong>{packet ? "Packet Tracer 工程" : "网络设计报告"}</strong>
      </div>
      <p>
        {summary ||
          (packet
            ? "选择 .pkt 文件，分析设备、链路与配置。"
            : "选择 Word、PDF、Excel、PPT 或文本。")}
      </p>
      <div className="line">
        <label className="btn">
          {label ? "更换文件" : packet ? "选择工程" : "选择报告"}
          <input
            aria-label={packet ? "选择工程" : "选择报告"}
            type="file"
            disabled={!!busy}
            accept={packet ? ".pkt" : docTypes}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) load(f);
            }}
          />
        </label>
        {label && (
          <>
            <span>{label}</span>
            <Btn
              kind="icon"
              aria-label={packet ? "移除工程" : "移除报告"}
              onClick={clear}
            >
              <X />
            </Btn>
          </>
        )}
      </div>
    </div>
  );
}
function Runtime({ preview, file, online, records, setRecords, run }: any) {
  const [device, pick] = useState(preview.packet.devices[0]?.id || ""),
    [phase, at] = useState<Snapshot["phase"]>("after"),
    [kind, select] = useState<Snapshot["kind"]>("route"),
    [raw, type] = useState(""),
    [message, say] = useState(""),
    [sim, status] = useState<any>();
  useEffect(() => {
    if (!online)
      api("simulator")
        .then(status)
        .catch(() => status({ installed: false }));
  }, [online]);
  const choose = (d) => {
    pick(d);
    type("");
  };
  const suggested = useMemo(() => {
    const jobs: any[] = [];
    const add = (id, kind) => {
      const device = preview.names[id];
      if (
        device &&
        !jobs.some((j) => j.id === id && j.kind === kind) &&
        Object.values(preview.names).filter((n) => n === device).length === 1
      )
        jobs.push({ device, id, kind });
    };
    const s = preview.packet.signals;
    for (const c of s?.checks || []) {
      if (c.standby.length) add(c.device, "hsrp");
      if (c.nat.length || c.inside.length || c.outside.length)
        add(c.device, "nat");
    }
    for (const c of s?.speakers || []) add(c.device, "route");
    for (const c of s?.routes || []) add(c.device, "route");
    return jobs;
  }, [preview]);
  const [jobs, plan] = useState(() => suggested.slice(0, 36));
  function include() {
    if (kind === "vpn") return say("VPN 请在下方分两次粘贴测试前后记录。");
    if (kind === "channel") return say("聚合表请用下方输入框逐台粘贴。");
    const label = preview.names[device];
    if (
      !label ||
      Object.values(preview.names).filter((v) => v === label).length !== 1
    )
      return say("设备名缺失或存在重名，请使用单条采集。");
    if (jobs.length >= 36) return say("单批最多 36 项，可先移除不需要的命令。");
    if (!jobs.some((j) => j.id === device && j.kind === kind))
      plan([...jobs, { device: label, id: device, kind }]);
  }
  const command =
    "ndaBatch(" +
    JSON.stringify(jobs).replace(
      /[^\x20-\x7e]/g,
      (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
    ) +
    ")";
  function add() {
    try {
      const map = preview.auditMap || { ips: {}, nets: {} };
      let values: Snapshot[];
      if (raw.trim().startsWith("{")) {
        let packet;
        try {
          packet = JSON.parse(raw);
        } catch {
          throw Error("批量结果不是完整的 JSON，请只复制输出中的一整条结果。");
        }
        if (
          !jobs.length ||
          packet?.format !== "nda-pt-1" ||
          !Array.isArray(packet.items) ||
          packet.items.length !== jobs.length
        )
          throw Error("批量结果与本工程采集清单不匹配，请核对命令数量。");
        const seen = new Set<string>();
        values = packet.items.map((item) => {
          const j = jobs.find(
            (v) => item?.device === v.id && item?.kind === v.kind,
          );
          if (
            !j ||
            typeof item.text !== "string" ||
            seen.has(item.device + "-" + item.kind) ||
            !item.text.startsWith(j.id + "#" + commands[j.kind] + "\n") ||
            !item.text.trimEnd().endsWith("\n" + j.id + "#")
          )
            throw Error(
              "采集设备、命令或返回提示符与清单不符，未添加本批记录。",
            );
          seen.add(item.device + "-" + item.kind);
          return snapshot(item.text, j.id, j.kind, phase, map);
        });
      } else {
        values = [snapshot(raw, device, kind, phase, map)];
      }
      const rest = records.filter(
        (x) =>
          !values.some(
            (v) =>
              x.device === v.device && x.kind === v.kind && x.phase === v.phase,
          ),
      );
      if (rest.length + values.length > 36) throw Error("最多保存 36 组输出。");
      setRecords([...rest, ...values]);
      type("");
      say("记录已加入，生成点评后查看核验结果。");
    } catch (e: any) {
      say(e.message);
    }
  }
  async function launch() {
    say("请在本机弹出的文件选择框中确认同一份工程。");
    const hash = await crypto.subtle.digest(
      "SHA-256",
      await file.arrayBuffer(),
    );
    const sha256 = Array.from(new Uint8Array(hash), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
    const result = await api("simulator", {
      sha256,
      version: preview.packet.version,
    });
    say(result.message);
  }
  return (
    <details className="engFold">
      <summary>
        可选 · 在 Packet Tracer 中验证 · 已添加 {records.length} 组运行记录
      </summary>
      <div className="engHint">
        <div className="line">
          <Terminal />
          <strong>请在工程副本中测试</strong>
          {sim?.installed && (
            <Btn onClick={() => run("等待本机确认", launch)}>打开工程副本</Btn>
          )}
          <Btn onClick={() => download(file, "工程测试副本.pkt")}>下载副本</Btn>
        </div>
        <p>
          {online
            ? "请用自己电脑上的 Packet Tracer 打开下载的副本。"
            : sim?.installed
              ? "检测到本机 Packet Tracer " +
                sim.version +
                "。打开时须再次选择同一文件，临时副本会保留在本机，请另存修改。"
              : "请用本机已安装的兼容版本打开副本。"}{" "}
          打开后等待网络收敛，再到相应设备的 CLI
          复制完整表格。系统不会自动操作模拟器。
        </p>
      </div>
      <div className="line">
        <select
          aria-label="采集设备"
          value={device}
          onChange={(e) => choose(e.target.value)}
        >
          {preview.packet.devices.map((d) => (
            <option key={d.id} value={d.id}>
              {labelDevices(d.id, preview.names)}
            </option>
          ))}
        </select>
        <select
          aria-label="核验命令"
          value={kind}
          onChange={(e) => {
            select(e.target.value as Snapshot["kind"]);
            type("");
          }}
        >
          {Object.entries(commands).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          aria-label="测试时点"
          value={phase}
          onChange={(e) => at(e.target.value as Snapshot["phase"])}
        >
          <option value="before">测试前</option>
          <option value="after">测试后</option>
        </select>
      </div>
      <p>
        {kind === "route"
          ? "先选预期学到的远端网段，检查来源代码和下一跳。"
          : kind === "vpn"
            ? "VPN 自动核验无需此步骤。如要补充单条 IKEv1 的运行记录，选网关，依次执行两条命令，保留命令行和末尾 #，粘贴为测试前记录。访问受保护主机，再采一组作为测试后记录。不要粘贴配置或密码。"
            : kind === "channel"
              ? "在聚合两端分别粘贴完整表格，核对协商协议、逻辑口 U 和成员 P 标记。"
              : kind === "nat"
                ? "从指定内网主机发起外网访问，立即比较转换前后的记录。"
                : "对两台网关分别采集主备状态，在副本中模拟切换后再采一组。"}
      </p>
      {kind !== "vpn" && (
        <details className="engSource">
          <summary>用模拟器扩展批量采集 · 预览版</summary>
          <p>
            先在工程副本中启用随包的
            collect.js，确认设备名称和命令，并让所选终端停在空闲的特权提示符。将下方调用复制到模块的
            Debug，完成后把整行 JSON
            粘到运行记录。当前所选时点适用于整批。不同工程请勿混用结果。
          </p>
          <div className="line">
            <Btn onClick={include}>加入当前命令</Btn>
            <Btn onClick={() => plan([])}>清空清单</Btn>
            <Btn onClick={() => plan(suggested.slice(0, 36))}>按配置推荐</Btn>
            <small>
              已选 {jobs.length} / 36 项，建议分批采集，留出测试前后对照的空间。
            </small>
          </div>
          <div className="line engJobs">
            {jobs.map((j) => (
              <button
                type="button"
                key={j.id + j.kind}
                onClick={() => plan(jobs.filter((v) => v !== j))}
                title="点击移除"
              >
                {labelDevices(j.id, preview.names)} · {commands[j.kind]} ×
              </button>
            ))}
          </div>
          {!!jobs.length && (
            <textarea
              readOnly
              rows={3}
              aria-label="模拟器批量采集命令"
              value={command}
              onFocus={(e) => e.target.select()}
            />
          )}
          <small>
            尚未在真实 9.0
            模拟器验证。扩展不可用、输出分页或提示登录时，请手工复制单条命令的输出。
          </small>
        </details>
      )}
      <textarea
        aria-label="运行记录"
        placeholder={
          "粘贴 " + commands[kind] + " 输出，保留表头。原文仅在本页解析。"
        }
        value={raw}
        rows={4}
        maxLength={2500000}
        onChange={(e) => type(e.target.value)}
      />
      <div className="line">
        <Btn disabled={!raw.trim()} onClick={add}>
          添加运行记录
        </Btn>
        <small>同一设备、命令和时点会覆盖旧记录</small>
      </div>
      {message && <p role="status">{message}</p>}
      {records.map((x, i) => (
        <div key={i} className="line">
          {labelDevices(x.device, preview.names)} · {commands[x.kind]} ·{" "}
          {x.phase === "before" ? "前" : "后"}{" "}
          {x.partial ? " · 可能不完整" : ""}
          <Btn
            kind="text"
            onClick={() => setRecords(records.filter((y) => y !== x))}
          >
            移除
          </Btn>
        </div>
      ))}
    </details>
  );
}
function ReportCheck({ v, label }) {
  const [filter, select] = useState("");
  const rows = v.rows.filter((x) => !filter || x.status === filter);
  return (
    <>
      <div className="line">
        <strong>
          报告记录 {rows.length} / {v.rows.length} 条
        </strong>
        <select
          aria-label="核对状态"
          value={filter}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">全部状态</option>
          {Array.from(new Set<string>(v.rows.map((r) => r.status))).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <p>一致仅表示报告与工程记录相符，业务效果还需实测。</p>
      {rows.map((r, i) => (
        <div key={i} className="engPair">
          <div>
            <Tag value={r.status} /> <b>{r.topic}</b>
            <p>{r.source}</p>
          </div>
          <div>
            <small>报告</small>
            {label(r.document)}
          </div>
          <div>
            <small>工程</small>
            {label(r.project || "缺少对应工程证据")}
          </div>
        </div>
      ))}
    </>
  );
}
function Inventory({ v, label }) {
  return (
    <>
      <h3>接口与子网 · {v.segments.length}</h3>
      <p>容量按子网计算，已见仅统计提取到的地址。代号只在本次点评有效。</p>
      {v.segments.map((s, i) => (
        <div className="engPair" key={i}>
          <b>
            {label(s.device)} {s.port}
          </b>
          <span>
            {label(s.net || "网段待核对")}　{label(s.address)}{" "}
            {s.shutdown && <Tag value="关闭" />}
          </span>
          <span>
            容量 {s.capacity ?? "未知"} · 已见 {s.observed ?? "未知"}{" "}
            {s.virtual?.length ? " · 虚拟 " + label(s.virtual.join("、")) : ""}
          </span>
        </div>
      ))}
      <h3>静态路由 · {v.routes.length}</h3>
      {v.routes.map((r, i) => (
        <div className="engPair" key={i}>
          <b>
            {label(r.device)}　{r.net === "default" ? "默认路由" : label(r.net)}
          </b>
          <span>
            {label(
              [r.hop, r.port].filter(Boolean).join(" · ") || "下一跳待核对",
            )}
          </span>
          <span>{r.status}</span>
        </div>
      ))}
      {!v.routes.length && (
        <p>未提取到静态路由。请在设备上核对实际转发表与动态学习结果。</p>
      )}
    </>
  );
}
function Tag({ value }) {
  return (
    <span className="engTag" data-value={value}>
      {value}
    </span>
  );
}
function practiceLabel(mode: string) {
  return mode?.includes("联合")
    ? "带入工程和报告开始答辩"
    : mode?.includes("报告")
      ? "带入报告开始答辩"
      : "带入工程开始答辩";
}

function EvidenceRefs({ v, refs, label, title = "相关依据", select }: any) {
  const ids = new Set(refs || []);
  const matches = [...v.findings, ...(v.lessons || [])].filter((f) =>
    ids.has(f.ref),
  );
  if (!matches.length) return null;
  return (
    <div className="engRefGroup">
      <small>{title}</small>
      {matches.map((f) => (
        <details key={f.ref} className="engSource">
          <summary>
            {f.ref} · {f.area} · {label(f.title)}
          </summary>
          <p>{label(f.evidence)}</p>
          {select && (
            <Btn kind="text" onClick={() => select(f)}>
              围绕 {f.ref} 追问 <ArrowRight />
            </Btn>
          )}
        </details>
      ))}
    </div>
  );
}

function Relations({ v, items, label, ...dialog }: any) {
  const [selected, pick] = useState<any>();
  return (
    <>
      <p>同一项中的设备可能并不直连。可在上方查询设备，按两端端口核对接线。</p>
      {v.relations.map((r, i) => (
        <section key={i} className="engRelation">
          <h3>{label(r.title)}</h3>
          {r.devices?.length > 0 && (
            <div className="line engDevices">
              <small>相关设备</small>
              {r.devices.map((id) => (
                <span key={id}>{label(id)}</span>
              ))}
            </div>
          )}
          <p>{label(r.evidence)}</p>
          <div className="engNext">
            <b>如何复测</b>　{label(r.verify)}
          </div>
          <EvidenceRefs
            v={v}
            refs={r.refs}
            label={label}
            title="展开对应的点评项，可继续向 AI 追问"
            select={(f) => pick({ i, ref: f.ref })}
          />
          {selected?.i === i && (
            <Finding
              key={selected.ref}
              {...dialog}
              label={label}
              v={v}
              f={[...v.findings, ...(v.lessons || [])].find(
                (f) => f.ref === selected.ref,
              )}
              ai={items.get(selected.ref)}
              asking
            />
          )}
        </section>
      ))}
    </>
  );
}

function Finding({
  f,
  v,
  ai,
  configured,
  settings,
  send,
  busy,
  expanded,
  asking,
  label,
}: any) {
  const [raw, type] = useState(""),
    [mode, choose] = useState(asking ? "ask" : "answer");
  const input = React.useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (asking) input.current?.focus();
  }, [asking]);
  const plan = useMemo(() => findingRemedy(v, f), [v, f]);
  const d = v.dialogs?.[f.ref];
  async function post() {
    if (!raw.trim() || busy) return;
    if (await send({ mode, message: raw, ref: f.ref, count: d?.count || 0 }))
      type("");
  }
  return (
    <article className="engFinding" data-ref={f.ref} tabIndex={-1}>
      {!f.outcome && (
        <>
          <div className="line">
            <Tag value={f.level} />
            <small>
              {f.ref}　{f.origin} · {f.area}
            </small>
          </div>
          <h3>{label(f.title)}</h3>
          <p>{label(f.evidence)}</p>
        </>
      )}
      {ai && (
        <p>
          <b>
            {ai.source === "设计核验"
              ? "设计核验 · 已按工程证据校准"
              : "AI 点评"}
          </b>
          　{label(ai.reason)}
        </p>
      )}
      <RemedyPanel
        project={v}
        plan={plan}
        label={label}
        expanded={!!(expanded || ai)}
      />
      {f.design && (expanded || ai) && (
        <DesignAdvice data={f.design} label={label} />
      )}
      {!plan && !f.design && (expanded || ai) && !f.outcome && (
        <div className="engNext">
          <b>先做这一步</b>　{label(ai?.next || f.advice)}
        </div>
      )}
      <details className="engMore" open={asking ? true : undefined}>
        <summary>查看验证方法、课程依据与答辩练习</summary>
        <dl>
          {[
            [f.lesson ? "误区" : "影响", f.impact],
            ...((ai ? ai.next !== f.advice : !expanded && !f.lesson)
              ? [["建议", f.advice]]
              : []),
            ["验证", f.verify],
          ].map(([k, t]) => (
            <React.Fragment key={k}>
              <dt>{k}</dt>
              <dd>{label(t)}</dd>
            </React.Fragment>
          ))}
        </dl>
        {f.lesson && (
          <details className="engSource">
            <summary>课件参考 · {f.section}</summary>
            <p>{label(f.answer)}</p>
            <small>
              {f.area} · {f.section}　请按本项目复测
            </small>
          </details>
        )}
        {f.commands?.length > 0 && (
          <div>
            <b>相关课件命令</b>
            <small>　用于对照，不能证明已经配置</small>
            {f.commands.map((id) => (
              <CommandCard key={id} row={v.commands[id]} />
            ))}
          </div>
        )}
        {f.reading.map((id) => {
          const c = v.library[id];
          return (
            <details className="engSource" key={id}>
              <summary>{c.title}</summary>
              <p>{c.principle}</p>
              <p>适用条件　{c.applies}</p>
              <p>例外　{c.exception}</p>
              <p>常见误区　{c.mistake}</p>
              <small>
                {c.material}　
                <a href={c.url} target="_blank" rel="noreferrer">
                  {c.source}
                </a>
              </small>
            </details>
          );
        })}
        <div className="engHint">
          <strong>围绕本项练习</strong>
          {d?.memory && <p>讨论摘要　{label(d.memory)}</p>}
          {d?.recent.map((a, i) => (
            <div key={i}>
              <p>我　{a.message}</p>
              {a.source === "设计核验" &&
              f.design &&
              a.reply.startsWith(f.design.headline) ? (
                <>
                  <strong>{label(f.design.headline)}</strong>
                  <DesignAnswer data={f.design} />
                  <p>
                    <b>建议</b>　{label(f.design.steps[0])}
                  </p>
                  <details>
                    <summary>查看依据、改进与验收方法</summary>
                    <p>{label(a.reply)}</p>
                  </details>
                </>
              ) : (
                <p>
                  {a.source === "课件核验"
                    ? "AI 回复未通过校验，已按课件给出核验方法　"
                    : a.source === "设计核验"
                      ? "设计核验 · 已按工程证据校准　"
                      : "AI　"}
                  {label(a.reply)}
                </p>
              )}
              {a.refs?.length > 0 && (
                <EvidenceRefs
                  v={v}
                  refs={a.refs}
                  label={label}
                  title="这次回复引用的依据"
                />
              )}
            </div>
          ))}
          <h3>{label(d?.question || ai?.question || f.question)}</h3>
          <textarea
            ref={input}
            aria-label="练习回答"
            maxLength={700}
            rows={2}
            placeholder={
              mode === "ask" && v.overview?.counts
                ? "可写出同一工程中的其他设备代号，询问它与本项的关系。请勿填写个人信息。"
                : "用自己的话回答，也可以向 AI 提问。请勿填写个人信息。"
            }
            value={raw}
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault();
                if (configured && !e.repeat) post();
              }
            }}
          />
          <div className="line">
            <select
              aria-label="交流方式"
              value={mode}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="answer">提交回答</option>
              <option value="ask">向 AI 提问</option>
            </select>
            {configured ? (
              <Btn
                kind="primary"
                disabled={!!busy || !raw.trim()}
                onClick={post}
              >
                {busy || "发送给 AI"}
              </Btn>
            ) : (
              <Btn onClick={settings}>配置 AI</Btn>
            )}
            <small>
              发送同一项目的相关脱敏证据和对话至所选模型 · Enter 发送
            </small>
          </div>
        </div>
      </details>
    </article>
  );
}
type Check = {
  ref: string;
  level: string;
  rule: string;
  title: string;
  evidence: string;
  advice: string;
  verify: string;
  devices: string[];
  lesson?: string;
};
const severity = new Map([
  ["问题", 5],
  ["风险", 4],
  ["待验证", 3],
  ["未知", 2],
  ["优化", 1],
]);
// Only findings actually derived from command output count as observed.
// A RUN-...-CHECK row often means there was no output to inspect.
const observed = (f: Check) =>
  /^RUN-(ROUTE-(TARGET|LEARN|SEEN)|HSRP-(STATE|UNKNOWN)|NAT-RESULT)$/.test(
    f.rule,
  );

function causeKey(f: Check, packet?: Preview["packet"]) {
  const [first] = f.devices;
  const pair = [...f.devices].sort().join("/");
  // Two different links between the same switches can have different faults.
  if (f.rule === "RT-09" || f.rule === "SIM-OSPF-PEER") {
    const ends = f.evidence.match(
      /(?:R|SW)\d+\s+(?:FastEthernet|GigabitEthernet|TenGigabitEthernet|Ethernet|Serial|Port-channel)\d+(?:\/\d+)*(?:\.\d+)?/gi,
    );
    if (ends?.length === 2) return "link:" + ends.sort().join("/");
  }
  if (f.rule === "GRAPH-helper") {
    const port = f.title.match(/Vlan\d+/i)?.[0];
    const svi = packet?.signals?.ports?.find(
      (r) => r.device === first && r.port === port,
    );
    if (svi?.net && svi.helpers?.length === 1)
      return ["relay", port, svi.net, svi.helpers[0]].join(":");
  }
  // A real interface as a DHCP gateway can be reported both in the saved
  // HSRP settings and in a simulated lease. Match the VLAN, group and pair.
  if (f.rule === "RUN-HSRP-GATEWAY" || f.rule === "SIM-DHCP-HSRP") {
    const vlan = f.evidence.match(/\bVlan(\d+)\b/i)?.[1];
    const group = f.evidence.match(/组 (\d+)/)?.[1];
    const vip = f.evidence.match(/虚拟地址 (IP\d+)/)?.[1];
    const peers = f.rule === "SIM-DHCP-HSRP" ? f.devices.slice(2) : f.devices;
    if (vlan && group && vip && peers.length === 2)
      return ["gateway", vlan, group, vip, ...[...peers].sort()].join(":");
  }
  if (
    f.rule === "RUN-HSRP-PAIR" &&
    f.evidence.includes("虚拟地址与真实接口地址相同")
  ) {
    const port = f.evidence.match(/\bVlan\d+\b/i)?.[0];
    const group = f.evidence.match(/组 (\d+)/)?.[1];
    const matches = packet?.signals?.ports?.filter(
      (row) =>
        row.port === port &&
        f.devices.includes(row.device) &&
        row.address &&
        row.virtual?.includes(row.address),
    );
    if (port && group && matches?.length === 1)
      return ["vip", matches[0].device, port, group].join(":");
  }
  if (f.rule === "SIM-HSRP-vip-equals-local") {
    const target = f.evidence.match(/\b(SW\d+|R\d+) (Vlan\d+) 组 (\d+)/i);
    if (target && first === target[1])
      return ["vip", ...target.slice(1)].join(":");
  }
  if (/^GRAPH-(pool|relay)$/.test(f.rule)) {
    const seg = f.title.match(/\bN\d+\/\d+/)?.[0];
    const range = f.evidence.match(/起始 IP\d+，结束 IP\d+/)?.[0];
    if (first && seg && range) return ["pool", first, seg, range].join(":");
  }
  if (first && f.rule === "GRAPH-cut") return "cut:" + first;
  return [f.rule, pair, f.title, f.evidence].join("|");
}

function impact(f: Check) {
  if (
    /^(LEARN-|EGRESS-|IP-0[134]|RT-07|RT-09|L2-|RUN-|GRAPH-(helper|relay|pool)|SIM-(OSPF-PEER|DHCP-HSRP|HSRP-))/.test(
      f.rule,
    )
  )
    return 3;
  if (/^GRAPH-(cut|placement|parallel)/.test(f.rule) || f.lesson) return 1;
  return 2;
}

export function reviewPriorities(v: any): Check[][] {
  const byRef = new Map<string, Check>(
    v.findings.map((f: Check) => [f.ref, f]),
  );
  const picks = new Set<string>(v.recommended || []);
  const selected = v.focus?.length
    ? (v.lessons || []).map(
        (lesson: Check) =>
          byRef.get(lesson.evidence.match(/可对照 (E\d+) 的记录/)?.[1] || "") ||
          lesson,
      )
    : v.findings;
  const candidates: Check[] = [...new Set<Check>(selected)]
    .filter((f) => severity.has(f.level))
    .sort(
      (a, b) =>
        severity.get(b.level)! - severity.get(a.level)! ||
        Number(observed(b)) - Number(observed(a)) ||
        impact(b) - impact(a) ||
        Number(picks.has(b.ref)) - Number(picks.has(a.ref)),
    );
  const causes = new Map<string, Check[]>();
  for (const f of candidates) {
    const key = causeKey(f, v.packet);
    const group = causes.get(key);
    if (group) group.push(f);
    else causes.set(key, [f]);
  }
  // At equal severity and evidence, make room for another type of problem
  // before showing more instances. Only matching underlying records merge.
  const seen = new Set<string>();
  return [...causes.values()]
    .map((group) => {
      const f = group[0];
      const key = [f.level, observed(f), f.rule].join(":");
      const repeated = seen.has(key);
      seen.add(key);
      return { group, f, repeated };
    })
    .sort(
      (a, b) =>
        severity.get(b.f.level)! - severity.get(a.f.level)! ||
        Number(observed(b.f)) - Number(observed(a.f)) ||
        Number(a.repeated) - Number(b.repeated),
    )
    .slice(0, 3)
    .map(({ group }) => group);
}

function priorityCopy(f: Check) {
  const [device, peer] = f.devices;
  if (!device || (!peer && ["RT-09", "L2-03"].includes(f.rule)))
    return [
      f.title,
      (f.advice || f.verify || "查看依据").split(/[。；\n]/)[0] + "。",
    ];
  const vlan = f.title.match(/Vlan\s*(\d+)/i)?.[1];
  switch (f.rule) {
    case "IP-03":
      return [
        f.title,
        mainPoint(f.advice || "") ||
          "核对终端 IP 和掩码，网关应在同一子网且不能与终端同址。",
      ];
    case "RT-07":
      return [
        device && peer
          ? f.title.replace("两台设备", device + " 与 " + peer + " ")
          : f.title,
        "两端用 show ip route 查同一目标。两端都选中对方时才有环路风险。",
      ];
    case "RT-09":
      return [
        device + " 和 " + peer + " 的互连口网段不同",
        "对照这根线两端的地址和掩码，再判断是否需要调整。",
      ];
    case "GRAPH-helper":
      return [
        device + (vlan ? " 的 VLAN " + vlan : "") + " 需核对 DHCP 中继",
        "核对中继指向的服务器有没有这个网段可用的地址池。",
      ];
    case "GRAPH-relay":
    case "GRAPH-pool":
      return [
        device + " 的 DHCP 地址池需核对",
        "核对可分配范围，避免把网关或服务器地址分给终端。",
      ];
    case "GRAPH-cut":
      return [
        device + " 中断可能影响业务",
        "在工程副本断开该设备，检查终端能否经其他路径访问服务。",
      ];
    case "L2-03":
      return [
        device + " 与 " + peer + " 的 Trunk 放行范围不同",
        "只核对需要跨过这根线的 VLAN 是否在两端都放行。",
      ];
    case "RUN-ROUTE-CHECK":
      return [
        "还需确认是否学到了远端路由",
        "选一个非直连网段，在路由表中核对它的来源。",
      ];
    case "RUN-HSRP-PAIR":
      if (f.evidence.includes("虚拟地址与真实接口地址相同"))
        return [
          (vlan ? "VLAN " + vlan + " 的" : "") + "虚拟网关地址与接口地址重复",
          "对照两台设备的接口地址和共享网关地址，这三个地址应各不相同。",
        ];
      return [f.title, "在同一 VLAN 核对两端组号和虚拟地址，再查看谁在转发。"];
    case "RUN-HSRP-GATEWAY":
    case "SIM-DHCP-HSRP":
      return [f.title, "如果需要主备切换，核对终端和地址池是否使用虚拟网关。"];
    default:
      return [
        f.title,
        (f.advice || f.verify || "展开依据查看本项的核对方法。").split(
          /[。；\n]/,
        )[0] + "。",
      ];
  }
}

function ReviewPriorities({
  v,
  groups,
  label,
  inspect,
  showAll,
}: {
  v: any;
  groups: Check[][];
  label: (value: string) => string;
  inspect: (index: number) => void;
  showAll: () => void;
}) {
  const locate = useMapJump(v.id);
  const ask = useGuideQuestion(v.id);
  const available = new Set(v.packet?.devices?.map((item) => item.id));
  const cards = groups.map((group, i) => {
    const f = group[0];
    const [title, step] = priorityCopy(f);
    const ids = [...new Set(group.flatMap((x) => x.devices))].filter((id) =>
      available.has(id),
    );
    return (
      <article className="engPriorityItem" key={f.ref}>
        <div className="engPriorityLabel">
          <Tag value={f.level} />
          <small>
            {observed(f)
              ? "有运行记录"
              : group.length > 1
                ? "合并 " + group.length + " 条依据"
                : f.ref}
          </small>
        </div>
        <h3>{label(title)}</h3>
        <p>{label(step)}</p>
        <FindingSolution project={v} record={f} label={label} />
        <div className="engPriorityActions">
          {!!ids.length && locate && (
            <button type="button" onClick={() => locate(ids)}>
              <MapPin /> 定位
            </button>
          )}
          {!!ids.length && ask && (
            <button
              type="button"
              onClick={() => ask(ids[0], reviewQuestion(f, ids))}
            >
              <Bot /> 问 AI
            </button>
          )}
          <button type="button" onClick={() => inspect(i)}>
            看依据 <ChevronRight />
          </button>
        </div>
      </article>
    );
  });
  return (
    <section className="engPriorities" aria-label="优先复查清单">
      <div className="engPriorityHead">
        <strong>
          {groups.length
            ? v.reviewPlan?.length || v.faults?.length || v.patStudy
              ? "其他配置复查"
              : "先查这一项"
            : "当前范围没有需优先复查的项目"}
        </strong>
        <button type="button" onClick={showAll}>
          查看全部 {v.findings.length} 条 <ChevronRight />
        </button>
      </div>
      {cards[0] || <p>仍需用实际业务验证连通性。</p>}
      {cards.length > 1 && (
        <details className="engRemaining">
          <summary>再看 {cards.length - 1} 项</summary>
          {cards.slice(1)}
        </details>
      )}
    </section>
  );
}

function Results({
  v,
  configured,
  settings,
  send,
  busy,
  recheck,
  aliases,
  designGoalsLocal = [],
  designPages = [],
  practice,
}: any) {
  const names = useLocalNames(v.id);
  const previousNames = useLocalNames(v.comparison?.id);
  const guide = useGuideProject(v);
  // Keep v unchanged for export, AI review and handing the project to practice.
  const label = (text: string) =>
    labelDevices(
      text && guide?.localAddresses
        ? guideText(text, guide.localAddresses)
        : text,
      names,
    );
  const [tab, switchTo] = useState("优先复查"),
    [priority, selectPriority] = useState(0),
    [all, open] = useState(false),
    [filter, choose] = useState("");
  const panel = React.useRef<HTMLDivElement>(null);
  const lessonRef = React.useRef<() => void>(null);
  const resultTitle = React.useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    resultTitle.current?.focus({ preventScroll: true });
  }, []);
  function backToResult() {
    if (fullReport.current) fullReport.current.open = false;
    resultTitle.current?.scrollIntoView({ block: "start" });
    resultTitle.current?.focus({ preventScroll: true });
    scrollPageTop();
  }
  const fullReport = React.useRef<HTMLDetailsElement>(null);
  const [requested, setRequested] = useState("");
  function inspect(next: string, index = 0, ref = "") {
    if (fullReport.current) fullReport.current.open = true;
    setRequested(ref);
    switchTo(next);
    if (next === "优先复查") selectPriority(index);
    if (next === "全部发现") choose("");
    requestAnimationFrame(() => {
      const selected =
        ref &&
        Array.from(
          panel.current?.querySelectorAll<HTMLElement>(".engFinding") || [],
        ).find((el) => el.dataset.ref === ref);
      const target = selected || panel.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start" });
    });
  }
  useEffect(() => {
    if (!all) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") open(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [all]);
  const items = new Map<string, { reason: string; next: string }>(
    v.ai?.items.map((t) => [t.ref, t]),
  );
  const [chosen, focusOn] = useState("");
  const checks = v.lessons || [];
  const byRef = new Map([...v.findings, ...checks].map((f) => [f.ref, f]));
  const reviewed = Array.from(items.keys(), (ref) => byRef.get(ref)).filter(
    Boolean,
  );
  const visibleCheck = checks.find((f) => f.ref === chosen) || checks[0];
  const first = useMemo(() => reviewPriorities(v), [v]);
  const comparison = v.comparison;
  const count = v.overview?.counts;
  const groups = [
    "优先复查",
    ...(v.packet && v.egress ? ["出网检查"] : []),
    ...(reviewed.length ? ["AI 点评"] : []),
    ...(v.overview?.simulation ? ["独立仿真"] : []),
    ...(v.relations?.length ? ["整网关联"] : []),
    "课堂核验",
    ...(v.findings.some((f) => f.origin === "课堂核验") ? ["运行核验"] : []),
    ...(v.rows.length ? ["报告核对"] : []),
    ...(count ? ["地址与路由"] : []),
    "全部发现",
    ...(v.comparison ? ["版本对比"] : []),
  ];
  const list =
    tab === "优先复查"
      ? first[priority] || first[0] || []
      : tab === "AI 点评"
        ? reviewed
        : tab === "独立仿真"
          ? v.findings.filter((f) => f.origin === "独立仿真")
          : tab === "课堂核验"
            ? visibleCheck
              ? [visibleCheck]
              : []
            : tab === "运行核验"
              ? v.findings.filter((f) => f.origin === "课堂核验")
              : v.findings.filter((f) => !filter || f.level === filter);
  return (
    <>
      <div className="engCard engHeader">
        <div className="engConclusion">
          <div className="engResultTitle">
            <small>
              {v.mode}　{when(v.created)}
            </small>
            <h2 tabIndex={-1} ref={resultTitle}>
              {v.title}
            </h2>
          </div>
          {reviewed.length === 0 && (
            <div className="engRequest line">
              <Btn
                kind="primary"
                disabled={!!busy}
                aria-describedby="eng-ai-scope"
                onClick={() =>
                  configured ? send({ mode: "review" }) : settings()
                }
              >
                <Sparkles />
                {configured ? "请 AI 点评" : "配置 AI 点评"}
              </Btn>
              <small id="eng-ai-scope">
                仅向 AI 发送选定的脱敏依据和课程知识。
              </small>
            </div>
          )}
          <div className="line engResultActions">
            {!!v.packet?.devices?.length && (
              <Btn kind="engRead" onClick={() => lessonRef.current?.()}>
                <BookOpen /> 读懂工程
              </Btn>
            )}
            <Btn
              onClick={() => exportReview(v)}
              title="导出使用设备代号的点评报告"
            >
              <Download />
              导出
            </Btn>
            <Btn onClick={recheck}>
              <RotateCcw />
              修改后复查
            </Btn>
            {practice && v.canPractice && (
              <Btn
                kind={reviewed.length ? "primary" : ""}
                disabled={!!busy}
                onClick={() => practice(v)}
              >
                {practiceLabel(v.mode)} <ArrowRight />
              </Btn>
            )}
          </div>
        </div>
        <div className={reviewed.length ? "engAiBrief ccLead" : "ccLead"}>
          {reviewed.length > 0 && (
            <div className="ccAi">
              <span>
                <Sparkles size={16} /> AI 点评完成
              </span>
              <Btn kind="text" onClick={() => inspect("AI 点评")}>
                查看全部点评 <ChevronRight />
              </Btn>
            </div>
          )}
          <CheckCoach
            v={v}
            label={label}
            priorities={first}
            recheck={recheck}
            evidence={(f) => {
              if (v.findings.some((item) => item.ref === f.ref))
                inspect("全部发现", 0, f.ref);
              else {
                focusOn(f.ref);
                inspect("课堂核验", 0, f.ref);
              }
            }}
          />
        </div>
        <div className="ccInspector">
          {v.design?.goals?.length ||
          v.design?.figures?.length ||
          v.design?.trials?.length ? (
            <details className="ccEvidence">
              <summary>设计目标与断线测试</summary>
              <DesignBoard
                key={"design" + v.id}
                project={v}
                goals={designGoalsLocal}
                figures={designPages}
                label={label}
              />
            </details>
          ) : null}
          <RepairBoard key={v.id} project={v} label={label} />
          <details className="ccEvidence ccMore">
            <summary>更多检查与课件对照</summary>
            <div className="line">
              {count && (
                <Btn kind="text" onClick={() => open(true)}>
                  <Network />
                  {count.devices} 台设备 · {count.links} 条链路 · 查看整网
                </Btn>
              )}
              <small>
                {v.packetVersion ? "PT " + v.packetVersion + "　" : ""}报告{" "}
                {v.claims || 0} 条 · 课件 {checks.length} 项 · 运行记录{" "}
                {v.proofs?.length || 0} 组
              </small>
              {Object.entries(v.levels).map(([k, n]) => (
                <span key={k}>
                  <Tag value={k} /> {String(n)}
                </span>
              ))}
            </div>
            {practice && !v.canPractice && (
              <p className="notice">
                这条记录未保存完整的练习材料。请重新导入材料并生成点评后开始答辩。
              </p>
            )}
            <div className="ccDeep line">
              {!!checks.length && (
                <Btn kind="text" onClick={() => inspect("课堂核验")}>
                  <ClipboardCheck />
                  查看课件对照 · {checks.length} 项
                </Btn>
              )}
              {!!v.egress?.length && (
                <Btn kind="text" onClick={() => inspect("出网检查")}>
                  出网检查 · {v.egress.length} 个候选出口
                </Btn>
              )}
              {v.overview?.simulation && (
                <Btn kind="text" onClick={() => inspect("独立仿真")}>
                  查看独立仿真
                  {v.overview.simulation.state === "partial" && " · 覆盖有限"}
                </Btn>
              )}
              <small>
                {v.proofs?.length
                  ? "运行记录只反映采集时的状态。"
                  : "未提交运行记录，业务效果待验证。"}
              </small>
            </div>
            <VerificationPanel
              key={v.id}
              v={v}
              label={label}
              inspect={inspect}
              choose={focusOn}
            />
            <ReviewPriorities
              {...{ v, label }}
              groups={first}
              showAll={() => inspect("全部发现")}
              inspect={(i) => inspect("优先复查", i)}
            />
          </details>
          <div className="engAi line ccEvery">
            <Btn kind="text" onClick={() => inspect("全部发现")}>
              全部发现 · {v.findings.length} 条 <ChevronRight />
            </Btn>
          </div>
        </div>
        {comparison && (
          <div className="engCompareSummary">
            <b>本次复查</b>
            <span>
              仍需关注 {comparison.continued.length} · 新增{" "}
              {comparison.added.length}
            </span>
            {!!comparison.missing.length && (
              <span>
                {comparison.missing.length} 条未再检出，修复效果待验证
              </span>
            )}
            {comparison.changedMode && <span>两版材料范围不同</span>}
            <Btn kind="text" onClick={() => inspect("版本对比")}>
              查看变化 <ChevronRight />
            </Btn>
          </div>
        )}
        {v.packet && (
          <TopologyWorkspace
            lessonRef={lessonRef}
            project={v}
            onNavigate={() => open(false)}
          />
        )}
        {aliases && Object.keys(aliases).length > 0 && (
          <details className="engSource">
            <summary>本次地址对照 · 仅此页面可见</summary>
            <div className="engAliases">
              {Object.entries(aliases).map(([k, t]) => (
                <span key={k}>
                  {k}　{String(t)}
                </span>
              ))}
            </div>
          </details>
        )}
      </div>
      <details ref={fullReport} className="engCard ccReport">
        <summary>查看详细报告与逐项提问</summary>
        <div className="engReviewPanel" ref={panel} tabIndex={-1}>
          <div className="engTabs">
            <Btn kind="text" onClick={backToResult}>
              返回概览
            </Btn>
            {groups.map((k) => (
              <button
                key={k}
                aria-pressed={tab === k}
                onClick={() => switchTo(k)}
              >
                {k}
              </button>
            ))}
          </div>
          {tab === "出网检查" ? (
            <EgressPanel key={v.id} v={v} label={label} />
          ) : tab === "整网关联" ? (
            <Relations
              {...{ v, items, configured, settings, send, busy, label }}
            />
          ) : tab === "报告核对" ? (
            <ReportCheck v={v} label={label} />
          ) : tab === "地址与路由" ? (
            <Inventory v={v} label={label} />
          ) : tab === "版本对比" ? (
            <>
              <p>
                对照 {v.comparison.title}
                。这里按设备代号、规则和标题匹配。设备重排或材料变化可能影响结果。未再检出的项目，请重复原来的业务测试，核对修改前后的运行记录。
              </p>
              {v.comparison.changedMode && (
                <p>两版材料类型不同，核对范围已变化。</p>
              )}
              {[
                ["added", "新增"],
                ["continued", "仍需关注"],
                ["missing", "本次未再检出 · 修复效果待验证"],
              ].map(([k, t]) => (
                <div key={k}>
                  <h3>
                    {t} · {v.comparison[k].length}
                  </h3>
                  {v.comparison[k].map((s, i) => (
                    <p key={i}>
                      {k === "missing"
                        ? labelDevices(s, previousNames)
                        : label(s)}
                    </p>
                  ))}
                </div>
              ))}
            </>
          ) : (
            <>
              {tab === "AI 点评" && (
                <small>{v.ai?.model} · 按检查项查看原因和下一步</small>
              )}
              {tab === "优先复查" && first.length > 0 && (
                <select
                  aria-label="选择优先复查项"
                  value={priority}
                  onChange={(e) => selectPriority(Number(e.target.value))}
                >
                  {first.map((group, i) => (
                    <option key={group[0].ref} value={i}>
                      {i + 1}. {label(priorityCopy(group[0])[0])} ·{" "}
                      {group.length} 条依据
                    </option>
                  ))}
                </select>
              )}
              {tab === "独立仿真" && (
                <>
                  <SimulationPanel
                    summary={v.overview.simulation}
                    label={label}
                  />
                  {v.faultNote && <p className="muted">{v.faultNote}</p>}
                </>
              )}
              {tab === "全部发现" && (
                <select
                  aria-label="筛选发现"
                  value={filter}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">全部等级</option>
                  {Object.keys(v.levels).map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              )}
              {tab === "课堂核验" && visibleCheck?.outcome && (
                <OutcomePanel
                  {...{ v, label, checks, visibleCheck, focusOn }}
                />
              )}
              {tab === "课堂核验" &&
                checks.length > 0 &&
                !visibleCheck?.outcome && (
                  <>
                    <div className="line">
                      <strong>
                        {v.focus?.length ? "自选考点" : "按作品匹配"} ·{" "}
                        {checks.length} 项
                      </strong>
                      <select
                        aria-label="切换课件考点"
                        value={visibleCheck.ref}
                        onChange={(e) => focusOn(e.target.value)}
                      >
                        {checks.map((f) => (
                          <option key={f.ref} value={f.ref}>
                            {f.area} · {label(f.title)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p>
                      课件小节　{visibleCheck.section}
                      。核验提示用于指导复测，未实测的内容不计为错误。
                    </p>
                  </>
                )}
              {tab === "运行核验" && (
                <p>
                  路由看学到了哪些前缀，NAT 看本次流量的转换，HSRP
                  看同组网关的角色与切换。
                </p>
              )}
              {!list.length && tab !== "独立仿真" && tab !== "优先复查" && (
                <p>未识别到对应课堂要求。可在复查时指定考点或添加运行记录。</p>
              )}
              {list.map((f) => (
                <Finding
                  key={f.ref}
                  {...{ v, f, configured, settings, send, busy, label }}
                  ai={items.get(f.ref)}
                  expanded={tab === "优先复查" || requested === f.ref}
                />
              ))}
            </>
          )}
        </div>
      </details>
      {all && (
        <Modal title="整网分析" wide close={() => open(false)}>
          <NetworkReview review={v.overview} id={v.id} packet={v.packet} />
        </Modal>
      )}
    </>
  );
}
function labelsFor(p: Preview | undefined, m) {
  const out = { ...m };
  for (const src of [p?.auditMap?.ips, p?.auditMap?.nets])
    for (const [k, v] of Object.entries(src || {})) out[String(v)] = k;
  return out;
}
export function EngineeringReview({
  prefix = "",
  configured,
  auth,
  settings,
  teacher = false,
  practice,
  readingFirst = false,
  initialHistory = false,
  initialId = "",
  onGuideProject,
}: any) {
  const base = prefix + "audits";
  const [view, show] = useState<any>(),
    [history, list] = useState<any[]>([]),
    [past, historyMode] = useState(initialHistory),
    [opening, setOpening] = useState(!!initialId),
    [job, wait] = useState(""),
    [error, warn] = useState(""),
    [preview, setPacket] = useState<Preview>(),
    [persist, setPersist] = useState(false),
    [file, store] = useState<File>(),
    [text, paste] = useState(""),
    [title, name] = useState(""),
    [report, attach] = useState(""),
    [mapping, match] = useState<Record<string, string>>({}),
    [focus, target] = useState<string[]>([]),
    [catalog, setCatalog] = useState<any>(),
    [scene, select] = useState("通用"),
    [targets, setTargets] = useState<string[]>([]),
    [routeGoal, setRouteGoal] = useState<RouteGoal>(),
    [exitPolicy, setExitPolicy] = useState("auto"),
    [previous, compare] = useState(""),
    [cut, truncate] = useState(false),
    [records, setRecords] = useState<Snapshot[]>([]),
    [active, mark] = useState(""),
    [batch, results] = useState<string[]>([]),
    [generation, reset] = useState(0);
  const [options, setOptions] = useState(false);
  const [pages, setPages] = useState<DesignFigure[]>([]);
  const [excluded, setExcluded] = useState<string[]>([]);
  const designTargets = useMemo(() => designGoals(text), [text]);
  const selected = designTargets.filter(
    (g) => !excluded.includes(g.scope + "-" + g.service),
  );
  const aligned = useMemo(() => alignFigures(pages, preview), [pages, preview]);
  const [progress, setProgress] = useState<Progress>();
  const controller = React.useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const optionsPanel = React.useRef<HTMLDivElement>(null);
  const optionsButton = React.useRef<HTMLButtonElement>(null);
  const actionBar = React.useRef<HTMLDivElement>(null);
  const lessonRef = React.useRef<() => void>(null);
  useEffect(() => {
    if (readingFirst && preview) lessonRef.current?.();
  }, [readingFirst, preview]);
  function revealSettings() {
    setOptions(true);
    requestAnimationFrame(() => {
      optionsPanel.current?.focus({ preventScroll: true });
      optionsPanel.current?.scrollIntoView({ block: "start" });
    });
  }
  function hideSettings() {
    setOptions(false);
    optionsButton.current?.focus({ preventScroll: true });
    actionBar.current?.scrollIntoView({ block: "nearest" });
  }
  const busy = opening ? "正在读取项目点评" : job;
  useEffect(() => {
    setOpening(!!initialId);
    if (!initialId) return;
    let active = true;
    api(base + "/" + encodeURIComponent(initialId))
      .then((v) => {
        if (active) go(v);
      })
      .catch((e) => {
        if (!active) return;
        go(undefined, true);
        warn(e.message || "无法打开这份点评，请在记录中重新选择。");
      })
      .finally(() => {
        if (active) setOpening(false);
      });
    return () => {
      active = false;
    };
  }, [base, initialId]);
  const extracted = useMemo(
    () => auditReport(text, preview, mapping),
    [text, preview, mapping],
  );
  const lectureFacts = useMemo(() => lessonSignals(text), [text]);
  // Never borrow a different draft while browsing saved reviews.
  const guideProject = past
    ? undefined
    : view
      ? view.packet
        ? view
        : undefined
      : preview;
  useEffect(() => {
    onGuideProject?.(guideProject);
    return () => onGuideProject?.(undefined);
  }, [guideProject, onGuideProject]);
  const hasText = !!(
    extracted.claims.length ||
    lectureFacts.length ||
    selected.length ||
    figureFacts(aligned).length
  );
  const ready = !!(preview || hasText) && (!(report || text.trim()) || hasText);
  const refresh = () => api(base).then(list);
  useEffect(() => {
    let mounted = true;
    api(prefix + "lesson-checks")
      .then((c) => {
        if (mounted) setCatalog(c);
      })
      .catch((e) => {
        if (mounted) warn(e.message);
      });
    api(base)
      .then((data) => {
        if (mounted) list(data);
      })
      .catch((e) => {
        if (mounted) warn(e.message);
      });
    return () => {
      mounted = false;
    };
  }, [base]);
  function top() {
    scrollPageTop();
    window.scrollTo(0, 0);
  }
  async function run(label, fn) {
    if (busy) return false;
    wait(label);
    warn("");
    try {
      await fn();
      return true;
    } catch (e: any) {
      warn(e.message || "操作未完成，请重试。");
      return false;
    } finally {
      wait("");
    }
  }
  function go(v?, past = false) {
    show(v);
    historyMode(past);
    warn("");
    top();
  }
  function clearPacket() {
    mark("");
    setPacket(undefined);
    setRouteGoal(undefined);
    setPersist(false);
    store(undefined);
    match({});
    setRecords([]);
    reset((i) => i + 1);
  }
  function clearReport() {
    setPages([]);
    setExcluded([]);
    mark("");
    paste("");
    truncate(false);
    attach("");
    match({});
  }
  function fresh() {
    if (!confirm("清空本次材料和点评设置？已保存的点评记录会保留。")) return;
    setOptions(false);
    clearPacket();
    clearReport();
    target([]);
    setTargets([]);
    name("");
    select("通用");
    setExitPolicy("auto");
    compare("");
    mark("");
    go();
  }
  async function read(f: File) {
    if (f.size > 25000000) throw Error("报告请控制在 25 MB 以内。");
    const body = new FormData();
    body.append("mode", "document");
    body.append("design", "true");
    body.append("file", f, "report." + f.name.split(".").pop());
    return api(prefix + "material", body);
  }
  async function upload(f: File, pkt: boolean) {
    try {
      if (pkt) {
        const pv = await openPacket(f);
        clearPacket();
        setPacket(pv);
        store(f);
      } else {
        const r = await read(f);
        clearReport();
        paste(r.text);
        setPages(r.figures || []);
        attach(f.name);
        truncate(!!r.cut);
      }
    } catch (err: any) {
      if (pkt ? preview : report || text.trim()) {
        throw Error(
          (err.message || "读取失败。") +
            (pkt
              ? " 仍使用原工程，请核对文件名。"
              : " 仍使用原报告，请核对内容。"),
        );
      }
      throw err;
    }
  }
  async function ai(v, req, imported = false) {
    const request = { ...req, consent: true };
    const result = await api(
      base + "/" + v.id + "/ai",
      prefix ? { ...auth.payload(), request } : request,
    );
    if (result.packet && preview && (imported || v.id === active))
      rememberReading({ ...preview, packet: result.packet });
    show(result);
  }
  async function probe(
    pv: Preview | undefined,
    raw: File | undefined,
    local: LocalGoal[],
    images: AlignedFigure[],
  ) {
    const goals = goalFacts(local),
      figures = figureFacts(images);
    if (!pv || !raw)
      return goals.length || figures.length
        ? { goals, figures, trials: [] }
        : undefined;
    const abort = new AbortController();
    controller.current = abort;
    wait("正在根据报告和工程规划故障试验");
    try {
      const result = await testDesign(
        base,
        pv.packet,
        raw,
        goals,
        figures,
        abort.signal,
        (p) => {
          setProgress(p);
          wait(
            "副本故障验证 " +
              p.done +
              " / " +
              p.total +
              "　" +
              p.devices.join("、"),
          );
        },
      );
      wait("正在汇总设计目标与业务验证结果");
      return result;
    } finally {
      controller.current = null;
      setProgress(undefined);
    }
  }
  async function create(deep: boolean) {
    const design =
      report || text.trim()
        ? await probe(preview, file, selected, aligned)
        : undefined;
    const v = await api(base, {
      design,
      project_id: teacher ? "" : currentProjectId() || "",
      packet: preview?.packet,
      exitPolicy,
      targets,
      routeGoal,
      claims: extracted.claims,
      title,
      previous,
      scene,
      focus,
      lessonVersion: catalog?.version || "",
      lessonSignals: lectureFacts,
      snapshots: records,
      truncated: !!(cut || extracted.truncated),
    });
    if (preview && v.packet) rememberReading({ ...preview, packet: v.packet });
    rememberNames(
      v.id,
      preview?.names,
      preview?.local,
      preview?.packet,
      preview?.layout,
      persist,
      preview?.auditMap,
    );
    mark(v.id);
    go(v);
    if (!teacher) recordAudit(v);
    if (deep) {
      wait("AI 正在复核关键证据");
      try {
        await ai(v, { mode: "review" }, true);
      } catch (e: any) {
        warn(
          "规则检查已保存。AI 点评未完成，可在结果页重试。" + (e.message || ""),
        );
      }
    }
    await refresh();
  }
  function recheck() {
    if (view.id !== active) {
      clearPacket();
      clearReport();
    }
    setRecords([]);
    reset((x) => x + 1);
    setOptions(false);
    compare(view.id);
    name(view.title);
    target(view.lessonVersion === catalog?.version ? view.focus || [] : []);
    select(view.scene);
    setExitPolicy(view.exitPolicy || "auto");
    setTargets(view.targets || []);
    if (view.id === active) setRouteGoal(view.routeGoal || undefined);
    go();
  }
  async function bulk(files: File[]) {
    if (!files.length || files.length > 40)
      throw Error("每批请选择 1 至 20 对同名工程和报告。");
    const groups = new Map<string, File[]>();
    for (const f of files) {
      const k = f.name.replace(/\.[^.]+$/, "").toLowerCase();
      groups.set(k, [...(groups.get(k) || []), f]);
    }
    if (
      Array.from(groups.values()).some(
        (fs) =>
          fs.length !== 2 ||
          fs.filter((f) => /\.pkt$/i.test(f.name)).length !== 1,
      )
    )
      throw Error("每组必须恰好包含一份同名工程和一份报告。");
    const logs: string[] = [],
      freq = new Map<string, number>();
    let i = 0;
    for (const fs of groups.values()) {
      i++;
      wait("批量核对 " + i + " / " + groups.size);
      try {
        const raw = fs.find((f) => /\.pkt$/i.test(f.name))!;
        const p = await openPacket(raw);
        const doc = await read(fs.find((f) => !/\.pkt$/i.test(f.name))!);
        const a = auditReport(doc.text, p);
        const lecture = lessonSignals(doc.text);
        const goals = designGoals(doc.text),
          images = alignFigures(doc.figures || [], p);
        if (
          !a.claims.length &&
          !lecture.length &&
          !goals.length &&
          !figureFacts(images).length
        )
          throw Error("未识别到报告记录");
        const t =
          "批次 " + new Date().toLocaleDateString() + " · 第 " + i + " 组";
        const design = await probe(p, raw, goals, images);
        const r = await api(base, {
          design,
          project_id: "",
          title: t,
          scene,
          focus,
          lessonVersion: catalog?.version || "",
          lessonSignals: lecture,
          packet: p.packet,
          exitPolicy,
          targets,
          claims: a.claims,
          truncated: !!(doc.cut || a.truncated),
        });
        rememberNames(
          r.id,
          p.names,
          p.local,
          p.packet,
          p.layout,
          false,
          p.auditMap,
        );
        const topics = new Set<string>(
          r.findings
            .filter((f) => ["问题", "风险"].includes(f.level))
            .map((f) => f.area),
        );
        for (const k of topics) freq.set(k, (freq.get(k) || 0) + 1);
        logs.push(
          "第 " +
            i +
            " 组 · " +
            fs[0].name +
            " · 问题 " +
            (r.levels.问题 || 0) +
            " · 风险 " +
            (r.levels.风险 || 0),
        );
      } catch (e: any) {
        if (e.name === "AbortError") throw e;
        logs.push(
          "第 " + i + " 组 · " + fs[0].name + " · 未完成，" + e.message,
        );
      }
    }
    results([
      "重复考点按组计数　" +
        (Array.from(freq)
          .sort((a, b) => b[1] - a[1])
          .map(([k, n]) => k + " " + n)
          .join(" · ") || "暂无问题或风险"),
      ...logs,
    ]);
    await refresh();
  }
  const p = preview?.packet;
  const hasDraft = !!(
    p ||
    report ||
    text ||
    previous ||
    title ||
    targets.length ||
    focus.length ||
    scene !== "通用" ||
    exitPolicy !== "auto"
  );
  const status = ready
    ? p && hasText
      ? "工程与报告可联合点评"
      : p
        ? "工程已就绪"
        : "报告已就绪"
    : report || text.trim()
      ? "请检查报告内容"
      : readingFirst
        ? "读懂工程"
        : "导入项目材料";
  return (
    <section className="eng" aria-label="工程点评">
      <div className="engBar">
        <div className="line">
          {(view || past) && (
            <Btn disabled={!!busy} onClick={() => go()}>
              <ClipboardCheck />
              返回材料
            </Btn>
          )}
          <Btn
            aria-pressed={past}
            disabled={!!busy}
            onClick={() =>
              run("读取记录", async () => {
                await refresh();
                go(undefined, true);
              })
            }
          >
            <History />
            点评记录 {history.length || ""}
          </Btn>
          <CommandIndex catalog={catalog} />
          {!view && !past && hasDraft && (
            <Btn disabled={!!busy} kind="text engReset" onClick={fresh}>
              <RotateCcw />
              清空材料
            </Btn>
          )}
        </div>
        <small>
          {prefix ? "记录仅在本人账号下查看" : "记录保存在此电脑当前用户下"} ·{" "}
          {configured ? "AI 已配置" : prefix ? "可使用规则检查" : "可离线检查"}
        </small>
      </div>
      {busy && (
        <div className="engStatus" role="status">
          {busy}…
          {progress && (
            <div className="desProgress">
              <progress
                value={progress.done}
                max={progress.total}
                aria-label="故障验证进度"
              />
              <button type="button" onClick={() => controller.current?.abort()}>
                取消本次检查
              </button>
            </div>
          )}
        </div>
      )}
      {error && (
        <div className="engStatus notice" role="alert">
          {error}{" "}
          <Btn kind="text" onClick={() => warn("")}>
            关闭
          </Btn>
        </div>
      )}
      <fieldset disabled={!!busy} aria-busy={!!busy} className="engField">
        {past ? (
          <div className="engCard">
            <h2>点评记录</h2>
            {!history.length && <p>还没有记录。导入工程或报告后即可生成。</p>}
            {history.map((h) => (
              <div className="engHistory" key={h.id}>
                <button
                  onClick={() =>
                    run("打开记录", async () =>
                      go(await api(base + "/" + h.id)),
                    )
                  }
                >
                  <b>{h.title}</b>
                  <small>
                    {when(h.created)}　{h.mode}　问题 {h.levels.问题 || 0} ·
                    风险 {h.levels.风险 || 0}　{h.model}
                  </small>
                </button>
                <ChevronRight />
                {practice && h.canPractice !== false && (
                  <Btn
                    kind="text"
                    aria-label={practiceLabel(h.mode) + " · " + h.title}
                    onClick={() =>
                      run("读取点评材料", async () => {
                        const item = await api(base + "/" + h.id);
                        if (item.canPractice) practice(item);
                        else go(item);
                      })
                    }
                  >
                    {practiceLabel(h.mode)}
                    <ArrowRight />
                  </Btn>
                )}
                <Btn
                  kind="icon"
                  aria-label="删除记录"
                  onClick={() => {
                    if (confirm("删除这份点评及其讨论记录？"))
                      run("删除记录", async () => {
                        await api(base + "/" + h.id, undefined, "DELETE");
                        forgetNames(h.id);
                        if (previous === h.id) compare("");
                        await refresh();
                      });
                  }}
                >
                  <Trash2 />
                </Btn>
              </div>
            ))}
          </div>
        ) : view ? (
          <Results
            key={view.id}
            designGoalsLocal={active === view.id ? selected : []}
            designPages={active === view.id ? aligned : []}
            {...{ v: view, configured, settings, busy, recheck, practice }}
            aliases={
              active === view.id ? labelsFor(preview, extracted.locals) : null
            }
            send={(req) => run("AI 正在复核", () => ai(view, req))}
          />
        ) : (
          <>
            <div className="engCard engImport">
              <div ref={actionBar} className="engLaunch">
                <div className="engReady" role="status">
                  <h2>
                    {ready && <CheckCircle2 />}
                    {status}
                  </h2>
                  <small>
                    {ready
                      ? p && hasText
                        ? "对照设计与实际配置，复查差异。"
                        : "可直接点评，也可补充另一份材料。"
                      : report || text.trim()
                        ? "请补充报告文字，或移除报告后再试。"
                        : readingFirst
                          ? "选择 .pkt 工程，直接查看整网和设备讲解。"
                          : "工程和报告任选一份，两份可联合检查。"}
                  </small>
                </div>
                <div className="engLaunchActions">
                  {!!p?.devices?.length && (
                    <Btn kind="engRead" onClick={() => lessonRef.current?.()}>
                      <BookOpen /> 读懂工程
                    </Btn>
                  )}
                  <button
                    type="button"
                    ref={optionsButton}
                    className="btn text"
                    aria-expanded={options}
                    aria-controls="eng-settings"
                    onClick={options ? hideSettings : revealSettings}
                  >
                    <SlidersHorizontal />
                    点评设置
                  </button>
                  <Btn
                    disabled={!ready}
                    onClick={() => run("正在核对", () => create(false))}
                    title="只执行规则检查，不调用 AI"
                  >
                    规则检查
                  </Btn>
                  <Btn
                    disabled={configured && !ready}
                    kind="primary"
                    aria-describedby="eng-disclosure"
                    onClick={() =>
                      configured
                        ? run("正在核对", () => create(true))
                        : settings()
                    }
                  >
                    <Sparkles />
                    AI 点评
                  </Btn>
                </div>
              </div>
              <div className="engDisclosure" id="eng-disclosure">
                <ShieldCheck />
                <small>
                  {!configured && <strong>点击「AI 点评」先配置 AI。 </strong>}
                  {prefix
                    ? "工程在本机解析，报告由教学服务器提取，请先脱敏。"
                    : "工程和报告在本机解析。"}
                  AI 点评含规则检查，会向模型发送脱敏证据和课程依据。
                </small>
              </div>
              <div className="engCompactStatus" aria-live="polite">
                {readingFirst && !p && !ready
                  ? "选择 .pkt 工程即可查看讲解"
                  : status}
              </div>
              {previous && (
                <p className="engRecheckNote">
                  正在对照上一版。请更换为修改后的工程或报告，重新采集命令输出。上次的运行记录不会沿用。
                </p>
              )}
              <div className="engGrid">
                <UploadBox
                  packet
                  label={file?.name}
                  load={(f) =>
                    run("正在本机解析工程并仿真", () => upload(f, true))
                  }
                  clear={clearPacket}
                  busy={busy}
                  summary={
                    p
                      ? "PT " +
                        p.version +
                        " · " +
                        p.devices.length +
                        " 台设备 · " +
                        p.cables.length +
                        " 条链路"
                      : ""
                  }
                />
                <UploadBox
                  label={report}
                  load={(f) => run("提取报告", () => upload(f, false))}
                  clear={clearReport}
                  busy={busy}
                  summary={
                    report || text
                      ? "已提取 " +
                        extracted.claims.length +
                        " 条可核对记录 · " +
                        lectureFacts.length +
                        " 个课程术语"
                      : ""
                  }
                />
              </div>
              <GoalPreview
                goals={designTargets}
                figures={aligned}
                disabled={excluded}
                toggle={setExcluded}
              />
              {preview && hasText && (
                <small className="desExplain">
                  联合点评会自动在本机副本断线、验证业务并恢复，原工程保持不变。
                </small>
              )}
              {(report || text.trim()) && !hasText && (
                <p className="notice">
                  未识别到可核对的设计。请补充地址表或协议说明，扫描图片需先转成文字。仅检查工程时请清除报告。
                </p>
              )}
              {(cut || extracted.truncated) && (
                <p className="notice">
                  只提取了部分内容，建议按章节拆分后再检查。
                </p>
              )}
              <details className="engFold">
                <summary>
                  {text || report ? "查看或编辑报告文字" : "直接粘贴报告文字"}
                </summary>
                <textarea
                  aria-label="报告文字"
                  rows={6}
                  maxLength={100000}
                  value={text}
                  onChange={(e) => {
                    mark("");
                    paste(e.target.value);
                    setExcluded([]);
                    match({});
                  }}
                  placeholder="可粘贴 VLAN 地址表、设备职责、路由协议或验收说明。"
                />
                {!!(text || report) && (
                  <Btn kind="text" onClick={clearReport}>
                    清空报告
                  </Btn>
                )}
              </details>
              {preview && !!extracted.matches.length && (
                <details className="engFold">
                  <summary>
                    核对报告中的设备 · 已关联{" "}
                    {extracted.matches.filter((m) => m.device).length} /{" "}
                    {extracted.matches.length}
                  </summary>
                  <p>
                    只在能确认时选择，保留未关联可避免把两台设备当成同一台。
                  </p>
                  {extracted.matches.map((m) => (
                    <label key={m.name} className="spread">
                      <span>
                        {m.name}　<small>{m.source}</small>
                      </span>
                      <select
                        value={m.device}
                        onChange={(e) =>
                          match({ ...mapping, [m.name]: e.target.value })
                        }
                      >
                        <option value="">未关联</option>
                        {preview.packet.devices.map((d) => (
                          <option key={d.id} value={d.id}>
                            {labelDevices(d.id, preview.names)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </details>
              )}
              <div
                className="engSettings"
                ref={optionsPanel}
                tabIndex={-1}
                id="eng-settings"
                hidden={!options}
              >
                <div className="spread">
                  <h3>点评设置</h3>
                  <Btn kind="text" onClick={hideSettings}>
                    收起设置 <ChevronDown />
                  </Btn>
                </div>
                {preview && (
                  <Runtime
                    key={generation}
                    {...{ file, preview, records, setRecords, run }}
                    online={!!prefix}
                  />
                )}
                <div className="engOptions">
                  <ObjectivePicker
                    {...{
                      catalog,
                      preview,
                      targets,
                      setTargets,
                      routeGoal,
                      setRouteGoal,
                    }}
                  />
                  <LecturePicker catalog={catalog} value={focus} set={target} />
                  <div className="engSetup">
                    <label>
                      项目名称
                      <input
                        placeholder="选填，请勿包含姓名或学号"
                        value={title}
                        maxLength={60}
                        onChange={(e) => name(e.target.value)}
                      />
                    </label>
                    <label>
                      场景
                      <select
                        value={scene}
                        onChange={(e) => select(e.target.value)}
                      >
                        {["通用", "学校", "医院", "企业", "酒店", "政务"].map(
                          (t) => (
                            <option key={t}>{t}</option>
                          ),
                        )}
                      </select>
                    </label>
                    <label>
                      出网要求
                      <select
                        value={exitPolicy}
                        onChange={(e) => setExitPolicy(e.target.value)}
                      >
                        <option value="auto">自动判断</option>
                        <option value="local">本地出口做 NAT</option>
                        <option value="upstream">由上游做 NAT</option>
                        <option value="routed">仅路由</option>
                      </select>
                    </label>
                    <label>
                      对比上一版
                      <select
                        value={previous}
                        onChange={(e) => compare(e.target.value)}
                      >
                        <option value="">不对比</option>
                        {history.map((h) => (
                          <option value={h.id} key={h.id}>
                            {h.title} · {when(h.created)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
                <div className="engSettingsEnd">
                  <small>设置会用于本次检查。</small>
                  <Btn onClick={hideSettings}>完成设置</Btn>
                </div>
              </div>
              {p && <DeviceRetention checked={persist} onChange={setPersist} />}
              {preview && (
                <TopologyWorkspace
                  lessonRef={lessonRef}
                  project={preview}
                  next="点评设置"
                  onSettings={revealSettings}
                />
              )}
              {p && <SimulationStatus packet={p} />}
              {p && (p.skipped > 0 || p.other > 0) && (
                <p>部分对象或连线未纳入分析，请对照原工程复核。</p>
              )}
            </div>
            {teacher && (
              <details className="engCard">
                <summary>教师批量复核</summary>
                <p>
                  一次最多选择 20
                  组同名工程与报告，沿用上方课堂重点，逐组进行规则检查。只在本人记录中保存，不发布分数。
                </p>
                <input
                  type="file"
                  accept={".pkt," + docTypes}
                  multiple
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    e.target.value = "";
                    run("批量检查", () => bulk(files));
                  }}
                />
                {batch.map((x, i) => (
                  <p key={i}>{x}</p>
                ))}
              </details>
            )}
          </>
        )}
      </fieldset>
    </section>
  );
}
