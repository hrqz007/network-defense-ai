import React, { useEffect, useRef, useState } from "react";
import { AuditSource } from "./auditPractice";
import { TopologyWorkspace } from "./TopologyWorkspace";
import {
  FileText,
  ArrowUp,
  ChevronDown,
  CheckCircle2,
  Compass,
  ClipboardCheck,
  History,
  Network,
  MessagesSquare,
  Lightbulb,
  MapPin,
  FileDown,
  Maximize2,
  Paperclip,
  Send,
  ArrowRight,
  Calculator,
  ArrowLeft,
  SearchCheck,
  GraduationCap,
  Flag,
  Eye,
  PanelRightClose,
  BookOpen,
  LoaderCircle as RefreshIcon,
} from "lucide-react";
import { api, Btn, Field, Pill, Modal, scrollPageTop } from "./core";

import { NetworkReview } from "./networkReview";
import {
  DeviceDirectory,
  deviceIds,
  labelDevices,
  useLocalNames,
  localConfig,
  PacketLinks,
  PacketSummary,
} from "./packetView";
import type { Packet } from "./packet";
import "./roomDevices.css";
import "./practiceReview.css";
import { difficultyNotes } from "./setup";
import { TalkButton, Reference } from "./courseScope";

import { useMapJump } from "./ProjectGuide";
import { currentProjectId } from "./projectMemory";
import { noteLearning, skillOf, useStudentLearning } from "./studentLearning";

function lessonText(t) {
  return [
    ["benefit", "result"].includes(t.lesson_step) && "备用线路",
    t.focus,
    t.phase,
    t.question,
    t.answer,
    t.topic,
    t.review?.comment,
  ]
    .filter(Boolean)
    .join(" ");
}

// Exam grades stay hidden until the report. Project-scoped event ids make
// revisiting a turn safe, even when both the room and report see a grade.
function useRecordDefense(s) {
  useEffect(() => {
    if (!s.id || !s.project_id || currentProjectId() !== s.project_id) return;
    const latest = s.turns.length - (s.turns.at(-1)?.review ? 1 : 2);
    const begin = s.level === "教室模拟" && s.node === "done" ? 0 : latest;
    for (let i = Math.max(0, begin); i <= latest; i++) {
      const t = s.turns[i],
        status = t?.mastery || t?.review?.status;
      if (!status || !t?.review) continue;
      const result =
        t.skip || (t.hinted && status === "待验证")
          ? "help"
          : status === "独立说明"
            ? "independent"
            : status === "引导后说明"
              ? "guided"
              : status === "待验证"
                ? "seen"
                : "help";
      void noteLearning(lessonText(t), result, s.id + "-" + (i + 1));
    }
  }, [s.id, s.project_id, s.turns, s.level, s.node]);
}

function turnDevices(t) {
  return [t?.question, ...(t?.map_ids || []), ...(t?.connections || [])].join(
    " ",
  );
}

// Each reference may contain dozens of independent links or configurations.
// Prefer the exact pair, then the first relevant device, without reordering evidence.
function packetCitation(packet: Packet, focus: string, fact) {
  // Other kinds of evidence may use semicolons within a single argument.
  if (!fact.links && !/^工程配置 \d+$/.test(fact.location)) return;
  const lines: string[] = fact.detail.split("；");
  if (lines.length < 2) return;
  const ids = deviceIds(focus, packet);
  if (!ids.length) return;
  const scores = lines.map((line) => {
    const found = deviceIds(line, packet);
    const rank = ids.findIndex((id) => found.includes(id));
    if (rank < 0) return 0;
    const matched = found.filter((id) => ids.includes(id));
    return (ids.length - rank) * 3 + matched.length;
  });
  const best = Math.max(...scores);
  return { lines, hit: best ? scores.indexOf(best) : -1 };
}

function showFact(ref: number, focus: string, turn?: number) {
  window.dispatchEvent(
    new CustomEvent("showFact", { detail: { ref, focus, turn } }),
  );
}

function goToAnswer(turn: number) {
  const answer = document.getElementById("question-" + turn);
  answer?.scrollIntoView({ block: "start" });
  answer?.focus({ preventScroll: true });
}
function BackToAnswer({ turn }: { turn: number }) {
  return (
    <button
      type="button"
      className="backToAnswer"
      onClick={() => goToAnswer(turn)}
    >
      <ArrowUp size={14} /> 回到第 {turn} 轮
    </button>
  );
}

function QuestionDirectory({ s, t, fact }) {
  if (!s.packet) return null;
  const focus = turnDevices(t);
  return (
    <DeviceDirectory
      id={s.id}
      packet={s.packet}
      focus={
        deviceIds(focus, s.packet).length
          ? focus
          : [fact?.location, fact?.detail].join(" ")
      }
    />
  );
}

function Connections({ lines }: any) {
  if (!lines?.length) return null;
  return (
    <div className="edgeList" aria-label="本题涉及的连接">
      <span>相关连接</span>
      {lines.slice(0, 3).map((v) => (
        <b key={v}>{v}</b>
      ))}
      {lines.length > 3 && (
        <details>
          <summary>另有 {lines.length - 3} 条连接</summary>
          {lines.slice(3).map((v) => (
            <b key={v}>{v}</b>
          ))}
        </details>
      )}
    </div>
  );
}
function revealReply(event: React.SyntheticEvent<HTMLDetailsElement>) {
  // On short screens, reveal the answer controls without scrolling past the question.
  const panel = event.currentTarget;
  if (!panel.open) return;
  const viewport = document.getElementById("appViewport");
  const question = panel.closest(".focusBody")?.querySelector(".question");
  const area = panel.closest(".replyArea");
  if (!viewport || !question || !area) return;
  const bounds = viewport.getBoundingClientRect();
  const shift = Math.min(
    question.getBoundingClientRect().top - bounds.top - 12,
    area.getBoundingClientRect().bottom - bounds.bottom + 12,
  );
  if (shift > 0) viewport.scrollBy(0, shift);
}
function EdgeFocus({
  lines,
  points,
  temporary,
  url,
}: {
  lines?: string[];
  points?: Record<string, [number, number]>;
  temporary?: string[];
  url?: string;
}) {
  const [pos, choose] = useState(0);
  const [failed, setFailed] = useState(false);
  const [ratio, resize] = useState(1);
  if (!url || !lines?.length || !points) return null;
  function hasPoint(name: string) {
    const p = points?.[name];
    return (
      Array.isArray(p) &&
      p.length === 2 &&
      p.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)
    );
  }
  const pairs = lines
    .map((line) => line.split(" — "))
    .filter(
      (pair) =>
        pair.length === 2 && pair[0] !== pair[1] && pair.every(hasPoint),
    );
  if (!pairs.length) return null;
  const [left, right] = pairs[pos] ?? pairs[0];
  const [x1, y1] = points[left],
    [x2, y2] = points[right];
  // The crop is an ordinary preview of the original. Never draw an inferred cable.
  const width = Math.max(
    0.22,
    Math.abs(x2 - x1) + 0.13,
    ((Math.abs(y2 - y1) + 0.15) * 2.4) / ratio,
  );
  const height = (width * ratio) / 2.4;
  const x = Math.min(
    Math.max(0, (x1 + x2 - width) / 2),
    Math.max(0, 1 - width),
  );
  const y = Math.min(
    Math.max(0, (y1 + y2 - height) / 2),
    Math.max(0, 1 - height),
  );
  const pct = (value: number) => String(100 * value) + "%";
  return (
    <details className="edgeFocus" onToggle={revealReply}>
      <summary>在原图上定位本题设备</summary>
      {failed ? (
        <p role="status">
          原图加载失败，可先按上方连接作答。{" "}
          <button type="button" onClick={() => setFailed(false)}>
            重新加载
          </button>
        </p>
      ) : (
        <>
          <div className="edgeCrop">
            <img
              src={url}
              alt={left + " 和 " + right + " 在原图中的位置"}
              loading="lazy"
              onError={() => setFailed(true)}
              onLoad={(event) =>
                resize(
                  event.currentTarget.naturalWidth /
                    event.currentTarget.naturalHeight,
                )
              }
              style={{
                width: pct(1 / width),
                left: pct(-x / width),
                top: pct(-y / height),
              }}
            />
            {[left, right].map((name, i) => (
              <span
                key={name}
                aria-hidden="true"
                className={"pin pin" + i}
                style={{
                  left: pct((points[name][0] - x) / width),
                  top: pct((points[name][1] - y) / height),
                }}
              />
            ))}
          </div>
          <div className="edgeControls">
            <div className="edgeLegend" aria-live="polite">
              <span>
                <i className="pin pin0" />
                {left}
              </span>
              <span>
                <i className="pin pin1" />
                {right}
              </span>
            </div>
            {pairs.length > 1 && (
              <div className="edgePages">
                <button
                  type="button"
                  onClick={() => choose(pos - 1)}
                  disabled={pos === 0}
                >
                  上一条
                </button>
                <span>
                  {pos + 1} / {pairs.length}
                </span>
                <button
                  type="button"
                  onClick={() => choose(pos + 1)}
                  disabled={pos >= pairs.length - 1}
                >
                  下一条
                </button>
              </div>
            )}
          </div>
          <small>
            {temporary &&
              [left, right].some((name) => temporary.includes(name)) &&
              "临时代号 " +
                [left, right]
                  .filter((name) => temporary.includes(name))
                  .join("、") +
                "。"}
            设备标记来自自动识别，请对照原图核实名称和连线。
          </small>
        </>
      )}
    </details>
  );
}
function NetworkMap({ network, label }: any) {
  if (!network?.links?.length && !network?.conflicts?.length) return null;
  return (
    <details className="networkMap">
      <summary>
        核对网络结构 · {Object.keys(network.devices).length} 个设备或设备组 ·{" "}
        {network.links.length} 处连接
      </summary>
      <p>以下只表示材料中的连接。实际转发路径和连通性还要用配置与测试核对。</p>
      {!!network.conflicts.length && (
        <p>设备类型有冲突，已排除 {label(network.conflicts.join("、"))}</p>
      )}
      {network.boundary_paths?.map((path: string[]) => (
        <p key={path.join("|")}>
          <b>边界附近的相邻设备</b>　{label(path.join(" — "))}
        </p>
      ))}
      {network.paths.length > 0 && (
        <>
          <b>从终端出发的一条可能路径</b>
          <p>{label(network.paths[0].join(" → "))}</p>
        </>
      )}
      {network.links.map(({ a, b, ref }) => (
        <button
          type="button"
          key={a + "|" + b}
          className="netPair"
          onClick={() => showFact(ref, a + " " + b)}
        >
          <span>
            {label(a)} · {network.devices[a]} — {label(b)} ·{" "}
            {network.devices[b]}
          </span>
          <small>依据 {ref}</small>
        </button>
      ))}
    </details>
  );
}
function List({ items }: any) {
  return (
    <ul>
      {items.map((v, i) => (
        <li key={i}>{v}</li>
      ))}
    </ul>
  );
}
function Fold({ title, items, open = false }: any) {
  if (!items?.length) return null;
  return (
    <details open={open}>
      <summary>{title}</summary>
      <List items={items} />
    </details>
  );
}
function Tools({ s }: any) {
  if (!s.tools.length) return null;
  return (
    <details>
      <summary>网络参数核算 · {s.tools.length}</summary>
      {s.tools.map((item, i) => (
        <div key={i} className="toolFact">
          <b>{item.input.tool}核算</b>
          <small>{item.basis}</small>
          <div>
            {Object.entries(item.input)
              .filter(
                ([k, v]: any) =>
                  k !== "tool" && v && (!Array.isArray(v) || v.length),
              )
              .map(([k, v]: any) => (
                <div key={k}>
                  {
                    (
                      {
                        network: "网段",
                        other: "比较网段",
                        required: "需求",
                        reserved: "预留",
                        units: "数量",
                        per_unit: "每单位",
                        percent: "变化百分数",
                        items: "清单",
                      } as any
                    )[k]
                  }
                  　{typeof v === "object" ? JSON.stringify(v) : v}
                </div>
              ))}
          </div>
          <div>
            {Object.entries(item.result).map(([k, v]: any) => (
              <div key={k}>
                {k}　{typeof v === "boolean" ? (v ? "是" : "否") : v}
              </div>
            ))}
          </div>
        </div>
      ))}
    </details>
  );
}
function ReportReview({ data, show }: any) {
  if (!data) return null;
  const sections = Object.entries(data.sections || {}).filter(
    ([k]) => k !== "其他",
  );
  return (
    <section className="reportReview" aria-label="报告核对">
      <strong>报告核对</strong>
      <p>
        已筛选 {data.indexed} 条技术材料，核算 {data.address_rows} 行地址。
      </p>
      {data.declared_pairs > 0 && (
        <p>接口表列出 {data.declared_pairs} 对设备连接。</p>
      )}
      {data.graph_source?.startsWith("图") && (
        <p>下方连接取自{data.graph_source}。图中代号与正文分别核对。</p>
      )}
      {show && !!data.checks?.length && (
        <div className="reportChecks">
          <strong>建议回看原表</strong>
          {data.checks.map((c, i) => (
            <p key={i}>
              {c.message}
              <small>{c.locations.join("　/　")}</small>
            </p>
          ))}
        </div>
      )}
      {show && !!data.coverage?.length && (
        <details>
          <summary>设计与测试对照 · {data.coverage.length} 项</summary>
          <p>
            位置由关键词匹配。请核对是否测试了同一对象，截图中的结果还需自行确认。
          </p>
          {data.coverage.map((item) => (
            <p key={item.focus}>
              <b>{item.focus}</b>　{item.design}
              <small>
                {item.record
                  ? "相关记录 · " + item.record
                  : "未匹配到明确的结果文字"}
              </small>
              {item.verify}
            </p>
          ))}
        </details>
      )}
      <details>
        <summary>查看材料类型</summary>
        <p>
          {sections.map(([name, num]) => name + " " + num).join("　·　") ||
            "仅有简短说明或图片"}
        </p>
        <small>
          按内容整理，测试记录仍需结合原图和测试条件核实。仅核算明确给出的地址与掩码。
        </small>
      </details>
    </section>
  );
}

export function Material({
  s,
  enlarge,
  report = false,
  act,
  busy,
  target,
}: any) {
  const names = useLocalNames(s.id);
  const label = (text: string) => labelDevices(text, names);
  const [correct, editing] = useState(false),
    [ref, point] = useState(String(s.turns.at(-1)?.ref || 0)),
    [note, write] = useState("");
  const [tab, change] = useState("focus");
  const [active, pick] = useState<
    { ref: number; focus: string; turn?: number } | undefined
  >(target);
  useEffect(() => {
    const show = (ev: any) => {
      change("focus");
      pick(ev.detail);
    };
    window.addEventListener("showFact", show);
    return () => window.removeEventListener("showFact", show);
  }, []);
  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      const title = document.getElementById("fact-" + active.ref);
      const el =
        title?.parentElement?.querySelector<HTMLElement>(".pktCited") || title;
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      el?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
  const project = s.project,
    a = s.diagnosis,
    t = s.turns.at(-1),
    teach = report || s.level === "引导练习";
  return (
    <section className="paper evidence">
      <div className="subtabs">
        {[
          [
            "focus",
            s.packet
              ? "工程分析"
              : s.mode === "generate"
                ? "项目委托"
                : s.mode === "image"
                  ? s.online
                    ? "拓扑点评"
                    : "看图自练"
                  : "方案点评",
          ],
          ...(s.overview && report ? [["overview", "整网分析"]] : []),
          [
            "raw",
            s.audit_context ? "点评材料" : s.packet ? "工程明细" : "原始材料",
          ],
          ["steps", "准备思路"],
        ].map(([id, name]) => (
          <button
            key={id}
            onClick={() => change(id)}
            className={tab === id ? "active" : ""}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="matBody">
        {s.packet && tab !== "overview" && (
          <DeviceDirectory
            id={s.id}
            packet={s.packet}
            focus={active?.focus || turnDevices(t)}
          />
        )}
        {s.images.length > 0 && tab !== "steps" && (
          <div className="imageList">
            {s.images.map((url, i) => (
              <button key={i} onClick={() => enlarge(url)}>
                <img src={url} alt={"拓扑材料 " + (i + 1)} />
                <span>
                  图 {i + 1} {s.figure_locations?.[i]} <Maximize2 />
                </span>
              </button>
            ))}
          </div>
        )}
        {tab === "focus" && (
          <>
            {s.mode === "generate" && (
              <Pill>虚构项目 · {s.online ? "AI 生成" : "内置示例"}</Pill>
            )}
            <p className="brief">{label(project.brief)}</p>
            <ReportReview data={s.report_review} show={teach} />
            <NetworkMap network={s.network} label={label} />
            {s.online &&
              !report &&
              s.mode !== "generate" &&
              s.node === "ready" &&
              (s.edits?.length || 0) < 4 && (
                <Btn kind="text" disabled={busy} onClick={() => editing(true)}>
                  补充或更正材料 <ArrowRight />
                </Btn>
              )}
            {correct && (
              <Modal title="补充或更正材料" close={() => editing(false)}>
                <Field
                  label="更正位置"
                  value={ref}
                  onChange={point}
                  options={[
                    { id: "0", name: "补充一条新信息" },
                    ...(s.packet ? [] : project.facts).map((v, i) => ({
                      id: String(i + 1),
                      name: i + 1 + " · " + v.location,
                    })),
                  ]}
                />
                {+ref > 0 && <p>{project.facts[+ref - 1]?.detail}</p>}
                <textarea
                  aria-label="更正说明"
                  rows={4}
                  placeholder="写下这里实际的连接或设计意图，比如 SW2 还有一条备用上联。"
                  maxLength={400}
                  value={note}
                  onChange={(e) => write(e.target.value)}
                />
                <p className="muted">
                  {s.packet
                    ? "只补充设计说明，不改写工程接线。本题草稿将清空。"
                    : "替换依据会撤回用过它的题目和评价，保留其他已答题。本题草稿将清空。仅发送文字，不重传图片。"}
                </p>
                <Btn
                  kind="primary"
                  disabled={!note.trim() || busy}
                  onClick={() => {
                    editing(false);
                    act("correct", note, false, +ref);
                  }}
                >
                  更正后重新提问
                </Btn>
              </Modal>
            )}
            {s.edits?.length > 0 && (
              <small>已根据你的 {s.edits.length} 条补充重新点评。</small>
            )}
            {s.mode !== "generate" && (
              <div className="opinion">
                <b>初步判断</b>
                <p>{label(a.verdict)}</p>
              </div>
            )}
            {s.mode !== "generate" && teach && (
              <>
                <Fold items={a.strengths?.map(label)} title="合理之处" />
                <Fold items={a.risks?.map(label)} title="风险与影响" />
              </>
            )}
            <h3>{s.mode === "generate" ? "项目条件" : "材料中的依据"}</h3>
            {project.facts.map((x, i) => {
              const current = (active?.ref || (!report && t?.ref)) === i + 1;
              const cited =
                s.packet && current
                  ? packetCitation(s.packet, active?.focus || turnDevices(t), x)
                  : undefined;
              const back =
                report && current && active?.turn ? (
                  <BackToAnswer turn={active.turn} />
                ) : null;
              return (
                <div className={"pFact" + (current ? " hit" : "")} key={i}>
                  <b id={"fact-" + (i + 1)} tabIndex={-1}>
                    {i + 1}　{x.category && x.category + " · "}
                    {label(x.location)}
                    {x.origin && " · " + x.origin}
                  </b>
                  {(!cited || cited.hit < 0) && back}
                  {x.header && (
                    <small className="reportHeader">{x.header}</small>
                  )}
                  {x.rows ? (
                    x.detail.split("；").map((line, k) => (
                      <div key={k}>
                        {x.rows[k]}　{label(line)}
                      </div>
                    ))
                  ) : s.packet &&
                    (x.links || /^工程配置 \d+$/.test(x.location)) ? (
                    (cited?.lines || x.detail.split("；")).map((line, k) =>
                      k === cited?.hit ? (
                        <div className="pktCited" tabIndex={-1} key={k}>
                          <strong>本题相关</strong> {label(line)}
                          {back}
                        </div>
                      ) : (
                        <div key={k}>{label(line)}</div>
                      ),
                    )
                  ) : (
                    <div>{label(x.detail)}</div>
                  )}
                </div>
              );
            })}
            <Fold items={project.unknown?.map(label)} title="还需确认" open />
            {s.mode === "generate" && (
              <div className="opinion">
                <b>本次重点</b>
                <p>{a.verdict}</p>
              </div>
            )}
          </>
        )}
        {tab === "overview" && s.overview && (
          <NetworkReview review={s.overview} id={s.id} packet={s.packet} />
        )}
        {tab === "raw" && s.audit_context && (
          <AuditSource s={s} review={report} />
        )}
        {tab === "raw" && s.packet && (
          <>
            <PacketSummary
              packet={s.packet}
              showByDefault
              names={names}
              local={localConfig(s.id)}
            />
            {s.text && <p>补充说明　{s.text}</p>}
          </>
        )}
        {tab === "raw" && !s.packet && !s.audit_context && (
          <>
            <h3>{s.topic || "本次输入"}</h3>
            <p>
              {s.text ||
                (s.images.length
                  ? "图片为本次提交的原始材料预览。"
                  : s.topic
                    ? "根据你的方向生成项目。"
                    : "由 AI 自由生成练习题。")}
            </p>
          </>
        )}
        {tab === "steps" && (
          <>
            {teach ? (
              <>
                <h3>项目怎么做</h3>
                {project.steps.map((l, i) => (
                  <div className="seq" key={i}>
                    <strong>{i + 1}</strong>
                    <div>{label(l)}</div>
                  </div>
                ))}
                <Fold title="建议验证" items={a.tests?.map(label)} open />
                <Tools s={s} />
              </>
            ) : (
              <div className="nothing">
                教室模拟中，准备思路和核算结果会在复盘时显示。
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
function Trace({ s, studio }: any) {
  const counts: any = {};
  s.events.forEach((e) => (counts[e.step] = (counts[e.step] || 0) + 1));
  return (
    <details className="trace">
      <summary>
        处理记录　{Object.keys(counts).length} 类步骤 · {s.calls.length}{" "}
        次答辩模型响应
      </summary>
      {s.discussion_usage && (
        <div>
          另有逐题讨论共 {s.discussion_usage.calls} 次
          {s.discussion_usage.tokens != null &&
            "，" + s.discussion_usage.tokens + " tokens"}
        </div>
      )}
      {Object.keys(counts).map((k) => (
        <div key={k}>
          {studio.nodes[k]}　× {counts[k]}
        </div>
      ))}
      {s.calls.length > 0 && (
        <small>
          使用 {Array.from(new Set(s.calls.map((c) => c.model))).join("、")}。
          {s.calls.every((c) => c.tokens != null)
            ? "已报告 " +
              s.calls.reduce((a, c) => a + c.tokens, 0) +
              " tokens。"
            : "部分服务未报告用量。"}
          实际费用以服务商账单为准。
        </small>
      )}
    </details>
  );
}
// Everyday examples give a different setting, never the answer to this project.
function lessonTools(t, topic: string) {
  const q = t.question;
  const compare =
    t.lesson_step === "result" || /变化|断开|断线|对比|影响/.test(q);
  const test = t.lesson_step === "website" || /验证|测试|怎样检查|怎么查|怎么试/.test(q);
  const access = /网站|网页/.test(q);
  const hints: [string[], string, string][] = [
    [
      ["备用线路", "HSRP", "链路聚合", "生成树"],
      "想想去学校有两条路，今天其中一条在修路。",
      "把网线当作一段路，先想想路的一头和另一头各是谁。",
    ],
    [
      ["DHCP", "IP 地址", "子网掩码", "默认网关"],
      "新同学住进宿舍，先得知道自己住哪间房。想想谁能告诉他。",
      "把一台电脑想成刚搬来的同学。先想它需要知道哪些地址。",
    ],
    [
      ["DNS"],
      "想给朋友打电话，只记得姓名时你平时怎么找号码？",
      "网址里方便记住的名字叫域名。想想电脑联系网站时还需要什么。",
    ],
    [
      ["VLAN", "Trunk"],
      "两个班在同一栋楼里上课，怎么知道一份通知该交给哪个班？",
      "先把一组需要互相通信的电脑看成一个班。想想消息要到哪个班。",
    ],
    [
      ["网络分层", "交换机", "路由器"],
      "机房的电脑先接到教室里的交换机，几间教室再接到楼里的交换机。题里这台更像哪一台？",
      "先从一台电脑出发，沿着线看它先连到哪台设备。",
    ],
    [
      ["NAT"],
      "宿舍里几台电脑共用一个对外地址。外面的回复回来，怎么知道该交给谁？",
      "先想哪台电脑要上网，再看看消息从哪里离开内网。",
    ],
    [
      ["连通性测试", "服务器"],
      "在一台电脑上能打开校内网站，换到另一台再试，会看到什么？",
      "先选一台电脑和一个目标，想想怎样才算联系上了。",
    ],
    [
      ["静态路由", "默认路由", "RIP", "OSPF"],
      "给外地同学寄包裹，先交给附近的快递站。想想下一站要怎样选。",
      "让电脑发出一条消息，先看看它的目的地在本地还是外面。",
    ],
    [
      ["ACL", "VPN"],
      "同一栋楼里，有的房间刷校园卡就能进，有的还需要老师授权。",
      "先找谁想访问谁，再想应该让他进去吗。",
    ],
    [
      ["无线网络"],
      "在教学楼从教室走到走廊，手机上网的体验可能会变。",
      "先想手机离开网线后，靠什么和网络联系。",
    ],
  ];
  const matched = hints.find(([terms]) => terms.includes(topic));
  const example = access
    ? "想想你用手机看学校官网时，看到什么才算成功。"
    : matched?.[1] ||
      (compare
        ? "平时能打通电话，换个地方后再拨一次。想想两次的结果是否相同。"
        : "想想项目里的一台电脑。少了题目里的这项设置，它做哪件事可能会遇到麻烦？");
  const start = access
    ? "先把自己当成一个要打开网页的同学。"
    : matched?.[2] || "先把自己想成正在用这张网的人。想一件你要做的事。";
  const first = compare
    ? t.scene
      ? "只读题目前的实验记录，找出哪一步发生了变化。"
      : "想想做这件事之前，电脑原本能做什么。"
    : test
      ? "先选一台电脑，说说你想用它做什么。"
      : start;
  const sentence = compare
    ? "试着说“原来……，后来……”。"
    : test
      ? "试着说“我会在……上试一下……”。"
      : /层|属于/.test(q)
        ? "试着说“我猜是……，因为它连着……”。"
        : "试着说“我觉得……，因为……”。";
  return {
    start,
    example,
    steps: [
      first,
      t.hint || "回到自己的工程，找一条与题目有关的线索。",
      sentence,
    ],
  };
}

function Answer({ s, act: perform, busy: processing, studio, names }: any) {
  const [answer, set] = useState(s.draft),
    [saved, show] = useState(""),
    [waiting, wait] = useState(false),
    busy = processing || waiting,
    mounted = useRef(false),
    drafts = useRef(Promise.resolve()),
    lastSaved = useRef(s.draft),
    typing = useRef(false),
    input = useRef<HTMLTextAreaElement>(null),
    locked = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!busy) {
      if (window.innerWidth > 790 && !document.querySelector('[role="dialog"]'))
        input.current?.focus({ preventScroll: true });
    }
  }, [busy]);
  const t = s.turns.at(-1),
    n = s.turns.length,
    guide = s.level === "引导练习";
  const [help, helpWith] = useState(""),
    [step, stepTo] = useState(0);
  const jump = useMapJump(s.id);
  const ids = s.packet ? deviceIds(turnDevices(t), s.packet) : [];
  const { needs } = useStudentLearning();
  const topic = skillOf(lessonText(t)) || "";
  const support = lessonTools(t, topic);
  function offer(action: string) {
    helpWith(help === action ? "" : action);
    stepTo(0);
    if (!action || help === action) return;
    if (
      action === "我没学过" &&
      s.project_id &&
      currentProjectId() === s.project_id
    ) {
      void noteLearning(lessonText(t), "new", s.id + "-" + n);
    }
    if (!t.hinted) void act("hint", answer);
  }
  // A hint can persist the draft before the debounced save fires.
  useEffect(() => {
    lastSaved.current = s.draft;
  }, [s.draft]);
  useEffect(() => {
    if (busy) return;
    let current = true;
    const t = window.setTimeout(() => {
      drafts.current = drafts.current.then(async () => {
        if (!current || locked.current || answer === lastSaved.current) return;
        try {
          await api((studio?.prefix || "") + "runs/" + s.id + "/action", {
            turn: n,
            revision: s.revision || 0,
            kind: "draft",
            text: answer,
          });
          lastSaved.current = answer;
          if (current) show("草稿已保存");
        } catch {
          if (current) show("草稿未保存");
        }
      });
    }, 400);
    return () => {
      current = false;
      clearTimeout(t);
    };
  }, [answer, busy, s.draft, s.id, n, s.revision, studio?.prefix]);
  // Draft and turn actions share the same per-run lock on the server.
  async function act(...args: any[]) {
    if (busy || locked.current) return;
    locked.current = true;
    wait(true);
    try {
      await drafts.current;
      if (mounted.current) await perform(...args);
    } finally {
      locked.current = false;
      if (mounted.current) wait(false);
    }
  }
  function send() {
    if (answer.trim()) void act("answer", answer);
  }
  function finish() {
    if (
      !confirm(
        answer.trim()
          ? "提交当前回答并结束练习，进入复盘？"
          : "结束本次练习？当前未答题不参与复盘。",
      )
    )
      return;
    if (answer.trim()) act("answer", answer, true);
    else act("finish");
  }
  return (
    <div className="compose">
      {guide && (
        <div className="defenseHelp">
          <div className="line" role="group" aria-label="答题帮助">
            {["一步一步教我", "举个例子", "我没学过"].map((name) => (
              <button
                type="button"
                key={name}
                disabled={busy}
                aria-pressed={help === name}
                onClick={() => offer(name)}
              >
                {name}
              </button>
            ))}
            {jump && ids.length > 0 && (
              <button type="button" disabled={busy} onClick={() => jump(ids)}>
                <MapPin size={15} />
                在图上看
              </button>
            )}
          </div>
          {help && t.hinted ? (
            <div className="defenseCoach" role="status">
              {help === "一步一步教我" ? (
                <>
                  <b>第 {step + 1} 步</b>　
                  {labelDevices(support.steps[step], names)}
                  <div className="line">
                    {step > 0 && (
                      <Btn kind="text" onClick={() => stepTo(step - 1)}>
                        上一步
                      </Btn>
                    )}
                    <Btn
                      kind="text"
                      onClick={() => {
                        if (step < 2) stepTo(step + 1);
                        else input.current?.focus();
                      }}
                    >
                      {step < 2 ? "下一步" : "我来试试"}
                    </Btn>
                  </div>
                </>
              ) : (
                <>
                  {help === "举个例子"
                    ? support.example
                    : "没关系，我们从头看。" + support.start}
                  <Btn kind="text" onClick={() => offer("一步一步教我")}>
                    带我试试 <ArrowRight />
                  </Btn>
                </>
              )}
            </div>
          ) : !t.hinted && !help && needs.includes(topic) ? (
            <small>想再练练{topic}？点“一步一步教我”就能跟着想。</small>
          ) : null}
        </div>
      )}
      {t.hinted && !help && (
        <div className="method" role="status">
          <Lightbulb />
          <div>
            <b>提示</b>　{labelDevices(t.hint, names)}
          </div>
        </div>
      )}
      <textarea
        aria-label="我的回答"
        value={answer}
        ref={input}
        onChange={(e) => {
          set(e.target.value);
          show("");
        }}
        onCompositionStart={() => (typing.current = true)}
        onCompositionEnd={() => (typing.current = false)}
        onKeyDown={(e) => {
          if (
            e.key !== "Enter" ||
            e.shiftKey ||
            typing.current ||
            e.nativeEvent.isComposing ||
            e.nativeEvent.keyCode === 229
          )
            return;
          e.preventDefault();
          if (!e.repeat) send();
        }}
        rows={3}
        maxLength={2600}
        placeholder="用自己的话说一句就好，不用背书…"
        disabled={busy}
      />
      <div className="spread">
        <div className="line">
          {guide && !t.simplified && (
            <Btn
              kind="text"
              disabled={busy}
              title={
                s.online
                  ? "保留草稿，重新调用一次提问服务"
                  : "保留草稿，换个问法"
              }
              onClick={() => act("simplify", answer)}
            >
              <RefreshIcon />
              换个简单问法
            </Btn>
          )}
          {guide && s.turns.at(-2)?.deferred && (
            <Btn
              kind="text"
              disabled={busy}
              onClick={() => act("reveal", answer)}
            >
              看上题示范
            </Btn>
          )}
          {guide && !t.hinted && (
            <Btn
              kind="text"
              disabled={busy}
              onClick={() => act("hint", answer)}
            >
              <Lightbulb />
              给我提示
            </Btn>
          )}
          <Btn
            kind="text"
            disabled={busy}
            onClick={() => {
              if (!answer.trim() || confirm("放弃当前草稿并跳过这道题？"))
                act("skip");
            }}
          >
            暂时不会
          </Btn>
          {!s.assignment_id && (n > 1 || answer.trim()) && n < s.limit && (
            <Btn kind="text" disabled={busy} onClick={finish}>
              提前复盘
            </Btn>
          )}
        </div>
        <Btn kind="primary" disabled={busy || !answer.trim()} onClick={send}>
          {n === s.limit ? "提交并复盘" : "提交回答"}
          <Send />
        </Btn>
      </div>
      <small>
        Enter 提交 · Shift + Enter 换行　<span role="status">{saved}</span>　
        {answer.length} / 2600
      </small>
    </div>
  );
}
function FeedbackText({ turn, label }: any) {
  const { status, comment, gap } = turn.review;
  // Older replies sometimes append an optional exercise to a correct answer.
  // Fold only explicit extensions; never truncate a correction or condition.
  const detail = status === "已说明" ? comment?.indexOf("。还可以试试") : -1;
  return (
    <>
      <b>{turn.mastery || status}</b>　
      {label(detail > 0 ? comment.slice(0, detail + 1) : comment)}
      {gap && gap !== comment && (
        <p>
          {status === "待验证" ? "核对方法" : "再想一步"}　{label(gap)}
        </p>
      )}
      {detail > 0 && (
        <details className="defenseExtend">
          <summary>延伸练习</summary>
          <p>{label(comment.slice(detail + 1))}</p>
        </details>
      )}
    </>
  );
}

function Transcript({ s, all = false, locate, studio, busy }: any) {
  const names = useLocalNames(s.id);
  const label = (text: string) => labelDevices(text, names);
  return (
    <>
      {s.turns.map((t, i) => {
        const fact = s.project.facts[t.ref - 1];
        const focus = turnDevices(t);
        const cited = fact && s.packet && packetCitation(s.packet, focus, fact);
        const excerpt = cited?.lines[cited.hit] ?? fact?.detail;
        return (
          <div
            className="oneQA"
            key={i}
            id={"question-" + (i + 1)}
            tabIndex={-1}
          >
            <div className="line who">
              <span className="mentor">
                <MessagesSquare />
              </span>
              <b>{t.role}</b>
              <small>第 {i + 1} 轮</small>
              {all && (
                <button
                  type="button"
                  className="reviewTop"
                  onClick={() => {
                    const heading = document.getElementById("reviewStart");
                    heading?.scrollIntoView({ block: "start" });
                    heading?.focus({ preventScroll: true });
                  }}
                >
                  <ArrowUp /> 返回复盘
                </button>
              )}
              <Pill tone={t.follow ? "amber" : "blue"}>
                {t.difficulty && t.difficulty + " · "}
                {t.follow ? "再试一步" : t.phase}
              </Pill>
            </div>
            {t.simplify_failed && (
              <small>改写后难度仍不合适，保留原题和草稿。可查看提示。</small>
            )}
            {t.simplified && !t.simplify_failed && (
              <details className="outlineNote">
                <summary>已换成基础题 · 查看原题</summary>
                <span>{label(t.original_question)}</span>
              </details>
            )}
            {t.source === "outline" && (
              <details className="outlineNote">
                <summary>已按项目提纲整理本题，未重复请求模型</summary>
                <span>
                  {t.reason}。本题使用已保存的项目材料和考察点，你可以照常回答。
                </span>
              </details>
            )}
            {t.change && (
              <div className="notice">模拟变更　{label(t.change)}</div>
            )}
            {fact && (
              <button
                type="button"
                className="citation"
                title="定位到材料中的对应依据"
                onClick={() => (locate || showFact)(t.ref, focus, i + 1)}
              >
                <MapPin />
                <span>
                  {label(fact.location)}　{label(excerpt)}
                </span>
              </button>
            )}
            {t.scene && <p className="defenseScene">{label(t.scene)}</p>}
            <p className="question">{label(t.question)}</p>
            <Connections lines={t.connections?.map(label)} />
            <QuestionDirectory {...{ s, t, fact }} />
            {!s.packet && (
              <EdgeFocus
                lines={t.connections}
                points={s.network?.points}
                temporary={s.network?.temporary}
                url={s.images?.[(s.network?.figure || 1) - 1]}
              />
            )}
            {(all || s.level === "引导练习") && (
              <TalkButton {...{ s, i, studio, busy, names }} />
            )}
            {t.answer && <p className="myAnswer">{t.answer}</p>}
            {t.review && (all || s.level === "引导练习") && (
              <div className="feedbackRow">
                <FeedbackText turn={t} label={label} />
                <Reference value={t.reference} names={names} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
function Clarify({ s, act, busy, enlarge, names }: any) {
  const [note, write] = useState("");
  const used = (s.edits?.length || 0) >= 4;
  return (
    <section className="paper focusRoom clarifyCard">
      <div className="line">
        <Pill>补充材料 · 不计轮次</Pill>
        <small>
          已完成 {s.turns.length} / {s.limit} 轮
        </small>
      </div>
      <h2>{labelDevices(s.clarification, names)}</h2>
      {s.packet && (
        <DeviceDirectory id={s.id} packet={s.packet} focus={s.clarification} />
      )}
      {s.question_failed && (
        <div className="line">
          <p>{s.question_failed}</p>
          <Btn disabled={busy} onClick={() => act("retry_question")}>
            按原材料重新提问
          </Btn>
        </div>
      )}
      {s.level === "引导练习" && s.turns.at(-1)?.review && (
        <p>上轮反馈　{labelDevices(s.turns.at(-1).review.comment, names)}</p>
      )}
      <p className="muted">
        不用辨认小字。可以写清谁需要用什么服务，以及你选择的接入方式。
      </p>
      {s.images?.length > 0 && (
        <div className="line">
          {s.images.map((v, i) => (
            <Btn key={i} onClick={() => enlarge(v)}>
              <Maximize2 />
              放大图 {i + 1}
            </Btn>
          ))}
        </div>
      )}
      {used ? (
        <p className="notice">
          本次补充次数已用完。请带着完整的说明重新开始练习，原记录仍可回看。
        </p>
      ) : (
        <>
          <textarea
            value={note}
            onChange={(e) => write(e.target.value)}
            maxLength={400}
            rows={3}
            aria-label="项目说明"
            placeholder="例如，门诊电脑通过交换机共用一台网络打印机。"
          />
          <div className="spread">
            <small>只发送补充文字，保留已读取的材料。</small>
            <Btn
              kind="primary"
              disabled={!note.trim() || busy}
              onClick={() => act("correct", note)}
            >
              补充后继续 <ArrowRight />
            </Btn>
          </div>
        </>
      )}
    </section>
  );
}
// The observation already pairs the project's original names with their
// map identifiers. Keep the one-line follow-up short in the narrow sidebar.
function promptLine(turn, label) {
  const scene = turn.scene || "";
  if (turn.difficulty !== "入门" || !scene) return label(turn.question);
  return turn.question.replace(
    /(?:PC|SW|AP|SRV|R|FW|DEV|WAN)\d+/g,
    (id: string) =>
      new RegExp("(?<![A-Z0-9])" + id + "(?![A-Z0-9])").test(scene)
        ? id
        : label(id),
  );
}
export function Room({ s, studio, act, busy, enlarge, pending }: any) {
  useRecordDefense(s);
  const names = useLocalNames(s.id);
  const label = (text: string) => labelDevices(text, names);
  const [target, chooseTarget] = useState<{ ref: number; focus: string }>();
  const [view, open] = useState<"network" | "material" | "history" | "">("");
  const n = s.turns.length,
    t = s.turns.at(-1),
    prev = s.turns.at(-2);
  const guided = s.level === "引导练习";
  // Keep the draft and selected link across updates, reset the whole panel on a new question.
  const key = [s.id, s.revision, n, t?.simplified].join("-");
  const lines = Array.from(new Set<string>(t?.connections ?? []));
  useEffect(() => {
    open("");
    scrollPageTop();
  }, [key]);
  if (s.clarification)
    return (
      <>
        <AuditSource s={s} />
        <Clarify key={key} {...{ s, act, busy, enlarge, names }} />
      </>
    );
  if (!t)
    return (
      <div className="paper thinking" role="status">
        <RefreshIcon className="spin" /> {pending || "正在整理项目"}
      </div>
    );
  const saved = s.project.facts[t.ref - 1];
  const last = prev?.review;
  function locate(ref?: number, focus = turnDevices(t)) {
    chooseTarget(ref ? { ref, focus } : undefined);
    open("material");
  }
  return (
    <div className="focusRoom">
      <TopologyWorkspace
        project={s}
        onNavigate={() => open("")}
        focus={
          s.packet && !deviceIds(turnDevices(t), s.packet).length
            ? [saved?.location, saved?.detail].join(" ")
            : turnDevices(t)
        }
        round={key}
      >
        <section className="paper focusPaper">
          <div className="roundTitle">
            <div className="spread">
              <div className="line">
                <b>
                  第 {n} / {s.limit} 轮
                </b>
                <Pill tone={t.follow ? "amber" : "blue"}>
                  {t.difficulty && t.difficulty + " · "}
                  {t.phase}
                </Pill>
              </div>
              <div className="line focusNav">
                {!pending && (
                  <button
                    type="button"
                    className="jumpToReply"
                    disabled={busy}
                    onClick={(e) => {
                      const answer = e.currentTarget
                        .closest(".focusPaper")
                        ?.querySelector<HTMLTextAreaElement>(
                          ".compose textarea",
                        );
                      answer?.focus({ preventScroll: true });
                      answer?.scrollIntoView({ block: "start" });
                    }}
                  >
                    去回答
                  </button>
                )}
                {s.overview && (
                  <Btn kind="text" onClick={() => open("network")}>
                    <Network />
                    整网分析
                  </Btn>
                )}
                <Btn kind="text" onClick={() => locate()}>
                  <FileText />
                  查看材料
                </Btn>
                {n > 1 && (
                  <Btn kind="text" onClick={() => open("history")}>
                    <History />
                    作答记录 {n - 1}
                  </Btn>
                )}
              </div>
            </div>
            <AuditSource s={s} />
            <div className="segProgress">
              {Array.from({ length: s.limit }, (_, i) => (
                <span key={i} className={i < n ? "active" : ""} />
              ))}
            </div>
          </div>
          <div className="focusBody" key={key}>
            {s.mode === "generate" &&
              n === 1 &&
              (s.project.brief.length > 90 ? (
                <details className="commission">
                  <summary>查看项目委托</summary>
                  <p>{s.project.brief}</p>
                </details>
              ) : (
                <p className="commission">{s.project.brief}</p>
              ))}
            {t.change && <p className="notice">模拟条件　{label(t.change)}</p>}
            {guided && last && (
              <details
                className="lastFeedback"
                data-retry={["需修正", "需补充"].includes(last.status) || undefined}
              >
                <summary>
                  <b>上轮反馈 · {prev.mastery || last.status}</b>
                  <span>{label(prev.lead_feedback || last.comment)}</span>
                  <ChevronDown />
                </summary>
                {prev.scene && <p>{label(prev.scene)}</p>}
                <p>{label(prev.question)}</p>
                <p className="myAnswer">{prev.answer}</p>
                <FeedbackText turn={prev} label={label} />
                {prev.deferred ? (
                  <p>先试试这一问，答后会显示完整示范。</p>
                ) : (
                  <Reference value={prev.reference} names={names} />
                )}
              </details>
            )}
            <div className="spread focusInfo">
              <span>{t.follow ? "沿着你的回答再想一步" : label(t.topic)}</span>
              {saved && s.mode !== "document" && (
                <button
                  type="button"
                  className="factLink"
                  onClick={() => locate(t.ref)}
                >
                  <MapPin />
                  查看依据 {t.ref}
                </button>
              )}
            </div>
            {s.can_upgrade && (
              <div className="notice">
                这是旧版未答题。
                <Btn kind="text" disabled={busy} onClick={() => act("upgrade")}>
                  按现有作品重新提问
                </Btn>
                不重传原图，保留已答记录。
              </div>
            )}
            {t.scene && <p className="defenseScene">{label(t.scene)}</p>}
            <h2 className="question" aria-live="polite">
              {promptLine(t, label)}
            </h2>
            {s.mode === "document" && saved && (
              <button
                type="button"
                className="reportSource"
                onClick={() => locate(t.ref)}
              >
                <MapPin size={15} />
                {saved.category || saved.kind} · {saved.location}
                {saved.origin && " · " + saved.origin}
              </button>
            )}
            <Connections lines={lines.map(label)} />
            <div className="replyArea">
              {s.packet ? (
                <PacketLinks
                  packet={s.packet}
                  lines={lines}
                  names={names}
                  onToggle={revealReply}
                />
              ) : (
                <EdgeFocus
                  lines={lines}
                  points={s.network?.points}
                  temporary={s.network?.temporary}
                  url={s.images?.[(s.network?.figure || 1) - 1]}
                />
              )}
              <div className="replyContent">
                {t.simplify_failed && (
                  <small>
                    改写后难度仍不合适，保留原题和草稿。可查看提示。
                  </small>
                )}
                {t.simplified && !t.simplify_failed && (
                  <details className="outlineNote">
                    <summary>查看原题</summary>
                    {label(t.original_question)}
                  </details>
                )}
                {pending ? (
                  <div className="thinking" role="status">
                    {t.answer && <p className="myAnswer">{t.answer}</p>}
                    <RefreshIcon className="spin" /> {pending}…
                  </div>
                ) : (
                  <Answer {...{ s, act, busy, studio, names }} />
                )}
              </div>
            </div>
            {guided && t.seen_example && prev?.reference && (
              <div className="method">
                上题示范　
                {label(prev.reference.example || prev.reference.principle)}
              </div>
            )}
            <div className="spread focusExtras">
              <div className="line">
                {guided && !pending && (
                  <TalkButton {...{ s, i: n - 1, studio, busy, names }} />
                )}
                {s.online && s.mode !== "generate" && (
                  <Btn kind="text" disabled={busy} onClick={() => locate()}>
                    更正材料
                  </Btn>
                )}
              </div>
              {n < s.limit && !pending && !t.answer && (
                <label className="nextDifficulty">
                  后续难度
                  <select
                    aria-label="后续难度"
                    title="从下一题起使用，遇到困难时会先给一个简单追问"
                    disabled={busy}
                    value={s.difficulty || "入门"}
                    onChange={(e) => act("difficulty", e.target.value)}
                  >
                    {Object.keys(difficultyNotes).map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {t.mastery && !pending && <small>{t.mastery}</small>}
              {s.revision > 0 && <small>材料已更新 {s.revision} 次</small>}
            </div>
          </div>
        </section>
      </TopologyWorkspace>
      {t.source === "outline" && <small>已按保存的项目材料恢复本题。</small>}
      {t.source === "experience" && <small>这道题已根据项目材料简化。</small>}
      <Trace {...{ s, studio }} />
      {view === "network" && s.overview && (
        <Modal title="整网分析" wide close={() => open("")}>
          <NetworkReview review={s.overview} id={s.id} packet={s.packet} />
        </Modal>
      )}
      {view === "material" && (
        <Modal title="项目材料与分析" wide close={() => open("")}>
          <Material {...{ s, enlarge, act, busy, target }} />
        </Modal>
      )}
      {view === "history" && (
        <Modal title="作答记录" wide close={() => open("")}>
          <Transcript
            s={{ ...s, turns: s.turns.slice(0, -1) }}
            {...{ studio, busy, locate }}
          />
        </Modal>
      )}
    </div>
  );
}

export function Report({ s, studio, enlarge }: any) {
  useRecordDefense(s);
  const names = useLocalNames(s.id);
  const label = (text: string) => labelDevices(text, names);
  const a = s.report;
  const priority = s.turns[a.priority_turn - 1];
  const independent = s.turns.filter((t) => t.mastery === "独立说明").length;
  const assisted = s.turns.filter((t) => t.mastery === "引导后说明").length;
  const heading =
    {
      需修正: "先纠正这一点",
      需补充: "先补充一个要点",
      待验证: s.online ? "先核对这项证据" : "先对照参考回答",
    }[priority?.review?.status] || "下一步";
  const gaps = Object.entries(s.learning_memory?.unresolved || {}).filter(
    ([k]) => studio.curriculum?.catalog.some((v) => k === v.id),
  );
  return (
    <>
      <div className="pgrid reviewGrid" tabIndex={-1} id="reviewStart">
        <article className="paper reviewLead">
          <Pill>练习复盘 · 仅供自查</Pill>
          <AuditSource s={s} review />
          {independent + assisted > 0 && (
            <p className="defenseProgress">
              {[
                independent > 0 && "独立说清 " + independent + " 题",
                assisted > 0 && "跟着提示说清 " + assisted + " 题",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <h1>{heading}</h1>
          <div className="defenseAction">
            {priority?.scene && <p>{label(priority.scene)}</p>}
            {priority && <b>{promptLine(priority, label)}</b>}
            {priority?.review?.comment && ["需修正", "需补充"].includes(priority.review.status) && (
              <p>{label(priority.review.comment)}</p>
            )}
            {a.todo[0] && <p>{label(a.todo[0])}</p>}
            {priority && (
              <Btn kind="text" onClick={() => goToAnswer(a.priority_turn)}>
                回看第 {a.priority_turn} 轮 <ArrowRight />
              </Btn>
            )}
          </div>
          {s.turns.length > 0 && (
            <div role="group" aria-label="按轮次回放" className="reviewJump">
              <b>答辩回放</b>
              {s.turns.map((t, i) => (
                <button
                  type="button"
                  key={i}
                  aria-label={"回放第 " + (i + 1) + " 轮"}
                  title={label(t.question)}
                  onClick={() => goToAnswer(i + 1)}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          )}
          {a.summary?.length > 90 ? (
            <details className="defenseExtend">
              <summary>查看完整点评</summary>
              <p>{label(a.summary)}</p>
            </details>
          ) : (
            <p>{label(a.summary)}</p>
          )}
          {a.todo.length > 1 && (
            <details className="defenseExtend">
              <summary>其他建议 · {a.todo.length - 1} 项</summary>
              {a.todo.slice(1).map((x, i) => (
                <p key={i}>{label(x)}</p>
              ))}
            </details>
          )}
          {gaps.length > 0 && (
            <details className="courseRef">
              <summary>还需练习 · {gaps.length} 个知识点</summary>
              {gaps.map(([k, g]) => (
                <p key={k}>
                  {k} {studio.curriculum.catalog.find((v) => v.id === k)?.name}
                  　{label(String(g))}
                </p>
              ))}
              {studio.repeatGaps && (
                <Btn
                  kind="text"
                  onClick={() => studio.repeatGaps(gaps.map(([k]) => k))}
                >
                  按这些薄弱点再练 <ArrowRight />
                </Btn>
              )}
            </details>
          )}
          {!priority && a.retry && (
            <div className="try">
              <b>再练一题</b>　{label(a.retry)}
            </div>
          )}
          {a.resources.length > 0 && (
            <p>原理实验室推荐　{a.resources.join("、")}</p>
          )}
        </article>
        <section className="paper reviewLead">
          <h2>五项自查</h2>
          <p className="muted">按课程权重列出，展开看依据与建议。仅供练习。</p>
          {a.checks.map((x, i) => (
            <details key={i} className="crit">
              <summary>
                <b>
                  {studio.rubric[i].name}　{studio.rubric[i].max}%
                </b>
                <small>
                  {x.turn > 0 ? "第 " + x.turn + " 轮" : "待补证据"}
                </small>
              </summary>
              <div>{label(x.advice)}</div>
              {x.turn > 0 && (
                <button type="button" onClick={() => goToAnswer(x.turn)}>
                  查看第 {x.turn} 轮 <ArrowRight />
                </button>
              )}
            </details>
          ))}
        </section>
      </div>
      <TopologyWorkspace
        project={s}
        focus={turnDevices(priority) || a.summary}
      />
      <div className="pgrid reviewBottom">
        <section className="paper recapList">
          <h2>答辩回放</h2>
          {s.retired?.length > 0 && (
            <details>
              <summary>前提已更正 · {s.retired.length} 轮不纳入评价</summary>
              {s.retired.map((v, i) => (
                <div key={i}>
                  <p>{label(v.question)}</p>
                  <p>{v.answer}</p>
                </div>
              ))}
            </details>
          )}
          <Transcript s={s} studio={studio} all />
        </section>
        <div className="reviewMaterials">
          <Material s={s} enlarge={enlarge} report />
          <div className="paper miniTools">
            <Tools s={s} />
            <Trace s={s} studio={studio} />
          </div>
        </div>
      </div>
    </>
  );
}
