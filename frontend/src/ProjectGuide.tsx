import { DesignAnswer, type DesignEvidence } from "./DesignAnswer";
import { RemedyPanel, replyRemedy } from "./RemedyPanel";
import type { Remedy } from "./riskRemedy";
import React, { useEffect, useRef, useState } from "react";
import { useLocalNames, labelDevices } from "./deviceNames";
import type { Packet } from "./packet";
import { guideLesson, lessonFocus } from "./guideLesson";
import { guideSelection, guideQuestion } from "./guideContext";
import { api } from "./core";
import {
  currentFolder,
  sourceProject,
  refreshBook,
  useProjectBook,
} from "./projectMemory";
import {
  Bot,
  Check,
  ChevronRight,
  Copy,
  ImagePlus,
  Layers,
  LoaderCircle,
  MessageCirclePlus,
  Network,
  Router,
  Send,
  Settings2,
  X,
  ClipboardCheck,
  MapPin,
  Waypoints,
  GraduationCap,
  History,
  ChevronDown,
  FileSearch,
} from "lucide-react";
import "./projectGuide.css";

import {
  displayBlocks,
  guideAddresses,
  guideText,
  mainPoint,
  mentionedAddresses,
  startMode,
  type GuideBlock,
} from "./guideDisplay";
import { noteLearning, useStudentLearning } from "./studentLearning";

type Help = "simple" | "example" | "start" | "walk" | "fix" | "next" | "stuck";
type Walkthrough = {
  title: string;
  plain: string;
  meaning: string;
  example: string;
  basic: string;
  steps: {
    text: string;
    check: string;
    devices: string[];
    reviewRef?: string;
  }[];
};
const helpPrompts: Record<Help, string> = {
  simple: "我没听懂。请换一个简单的说法，只讲刚才最关键的那一点。",
  example: "用刚才的问题举个例子。请用我能实际看到的现象解释。",
  start: "这个知识点我没学过。先讲它是干什么的，用白话从头说。",
  walk: "请一步一步教我，只讲第一步。告诉我点哪里、怎样算做对了。",
  fix: "这项问题怎么改？请告诉我第一步应该改什么，怎样确认它已经改好。",
  next: "接下来该做什么？还缺哪项操作结果的话，请先问我。",
  stuck: "我卡在刚才那一步了。请把这一步拆得更小，具体点哪里？",
};
type Assist = (action: Help, send: boolean) => void;
const readingHelp = ["simple", "example", "start"] as const;

/** Structured trials are already checked locally. Reveal them in small, reversible
 * steps without sending the same report or charging for each click. */
function CoachControls({
  lesson,
  project,
  assist,
  format,
  locate,
  turn,
  disabled,
}: {
  lesson?: Walkthrough;
  project?: Props["project"];
  assist: Assist;
  format: (s: string) => string;
  locate?: (ids: string[]) => void;
  turn: Turn;
  disabled?: boolean;
}) {
  const [show, pick] = useState<Help | undefined>(turn.help);
  const [stage, advance] = useState(0);
  const step = lesson?.steps[stage];
  const [stepping, setStepping] = useState(
    turn.help === "walk" ||
      turn.help === "fix" ||
      turn.help === "stuck" ||
      turn.help === "next",
  );
  const walking = !!step && stepping;
  const ref = step?.reviewRef;
  const review =
    locate &&
    project?.id &&
    ref &&
    /^E\d+$/.test(ref) &&
    project.findings?.some((f) => f.ref === ref) &&
    document.querySelector(
      '.ccWalk[data-ref="' + ref + '"], .ccPicker option[value="' + ref + '"]',
    )
      ? () =>
          window.dispatchEvent(
            new CustomEvent("nda-check-guide", {
              detail: { id: project.id, ref },
            }),
          )
      : undefined;
  const result = turn.reply;
  const example =
    lesson && show === "example"
      ? lesson.example
      : lesson && show === "start"
        ? lesson.basic
        : lesson && show === "simple"
          ? lesson.plain || lesson.basic
          : "";
  const display = (kind: Help) => {
    pick(kind);
    if (kind === "walk" || kind === "fix") {
      setStepping(true);
      advance(0);
    }
    assist(kind, !lesson);
  };
  const where = walking
    ? step?.devices
    : lesson?.steps[0]?.devices || result.locations?.[0]?.devices;
  const primary = walking
    ? null
    : turn.stepMode && !lesson
      ? (["下一步", "next"] as const)
      : (["一步一步教我", "walk"] as const);
  const explainOnly =
    !!result.intent && result.intent !== "assess" && result.intent !== "impact";
  return (
    <div className="pgTools">
      {example && (
        <div role="status" className="pgExample">
          {format(example)}
        </div>
      )}
      {walking && (
        <section className="pgWalk" aria-label="一步一步教我">
          <span>
            第 {stage + 1} 步 / 共 {lesson!.steps.length} 步
          </span>
          <div aria-live="polite">
            <b>{format(step!.text)}</b>
            <p>{format(step!.check)}</p>
          </div>
          <div className="pgActions">
            {stage > 0 && (
              <button type="button" onClick={() => advance(stage - 1)}>
                上一步
              </button>
            )}
            {where?.length && locate ? (
              <button type="button" onClick={() => locate(where)}>
                在图上看
              </button>
            ) : null}
            {review && (
              <button type="button" onClick={review}>
                去检查这条线
              </button>
            )}
            {stage + 1 < lesson!.steps.length ? (
              <button
                type="button"
                className="pgTeach"
                onClick={() => advance(stage + 1)}
              >
                下一步 <ChevronRight size={14} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setStepping(false);
                  pick(undefined);
                }}
              >
                收起步骤
              </button>
            )}
          </div>
        </section>
      )}
      <div className="pgActions">
        {primary && result.starter !== 6 && (
          <button
            className="pgTeach"
            type="button"
            disabled={!lesson && disabled}
            onClick={() => display(primary[1])}
          >
            {primary[0]}
          </button>
        )}
        {!walking && where?.length && locate ? (
          <button type="button" onClick={() => locate(where)}>
            在图上看
          </button>
        ) : null}
        {readingHelp.map((kind, i) => (
          <button
            type="button"
            key={kind}
            disabled={!lesson && disabled}
            onClick={() => display(kind)}
          >
            {["说简单一点", "举个例子", "我没学过"][i]}
          </button>
        ))}
        {!walking && !explainOnly && !result.starter && (
          <button
            type="button"
            disabled={!lesson && disabled}
            onClick={() => display("fix")}
          >
            怎么改
          </button>
        )}
        {turn.stepMode && !lesson && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => display("stuck")}
          >
            这步不会
          </button>
        )}
      </div>
      {!lesson && (
        <small>
          {disabled
            ? "请先处理输入框中的问题或图片。"
            : "教学追问会使用 AI 额度。" +
              (turn.stepMode ? "可以在下方告诉我看到的结果。" : "")}
        </small>
      )}
    </div>
  );
}

type Reply = {
  starter?: number;
  walkthrough?: Walkthrough;
  designRef?: string;
  design?: DesignEvidence;
  repairTopic?: string;
  addressEvidence?: {
    port?: string;
    address?: string;
    net?: string;
    gateway?: string;
    virtual?: string[];
    gatewayOK?: boolean;
  }[];
  relayEvidence?: { vlan: number; pool: string };
  intent?: "overview" | "inventory" | "why" | "impact" | "assess" | "practice";
  mentorSource?: "model" | "mixed" | "local";
  brief?: string;
  nextStep?: string;
  diagnostics?: GuideBlock[];
  auxiliaryChecks?: boolean;
  locations?: { devices: string[]; reason: string }[];
  notices?: string[];
  answer: string;
  configs: GuideBlock[];
  verify: string[];
  missing: string[];
  cautions: string[];
  references: string[];
  model: string;
  memory: string;
};
type Turn = {
  help?: Help;
  stepMode?: boolean;
  number: number;
  focus?: string;
  question: string;
  image: boolean;
  context: string;
  addressKeys: string[];
  reply: Reply;
  remedy?: Remedy;
  group: string;
  provider: string;
};
type Props = {
  project?: {
    project_id?: string;
    design?: unknown;
    findings?: Array<{ ref: string }>;
    id?: string;
    packet?: Packet;
    localAddresses?: Record<string, string>;
    names?: Record<string, string>;
    audit?: { id: string };
    pictures?: Array<{ url: string }>;
    images?: string[];
  };
  presets: Record<string, { name: string }>;
  config: { provider: string; configured: boolean };
  configure: () => void;
  configuring: boolean;
  auth?: { payload: () => object };
};

function Commands({
  block,
  title,
  readonly,
}: {
  block: GuideBlock;
  title: string;
  readonly: boolean;
}) {
  const [status, set] = useState("");
  const [copiedLine, selectLine] = useState(-1);
  const code = useRef<HTMLElement>(null);
  const paged = readonly && block.commands.length > 1;
  // Packet Tracer executes a pasted line only after receiving its terminator.
  // Keep the exact same trailing newline in the fallback selection and copy.
  const body = block.commands.join("\n") + "\n";
  const mode = startMode(block.commands, block.device);
  async function copy(index = -1) {
    const line = index >= 0;
    selectLine(-1);
    try {
      await navigator.clipboard.writeText(
        line ? block.commands[index] + "\n" : body,
      );
      selectLine(index);
      set(line ? "" : "已复制");
    } catch {
      const target = line
        ? code.current?.querySelectorAll(".pgSingleLine")[index]
        : code.current;
      if (target) {
        const range = document.createRange();
        range.selectNodeContents(target);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      set("已选中，请手动复制");
    }
  }
  return (
    <section className="pgCommands">
      <div>
        <b>{title}</b>
        <button type="button" aria-live="polite" onClick={() => copy()}>
          {status ? <Check /> : <Copy />}
          {status || "复制命令"}
        </button>
      </div>
      <small className="pgMode">
        {readonly ? "只读检查" : "在副本中配置"} · {mode}
        {paged && " · 建议逐条复制"}
      </small>
      {!readonly && block.note && <p className="pgBefore">{block.note}</p>}
      <pre tabIndex={0} aria-label={title + "的命令"}>
        <code ref={code}>
          {paged
            ? block.commands.map((line, i) => (
                <span className="pgReadLine" key={i}>
                  <span className="pgSingleLine">{line + "\n"}</span>
                  <button
                    type="button"
                    aria-label={`复制第 ${i + 1} 条检查命令`}
                    title={copiedLine === i ? "已复制本条" : "只复制这条命令"}
                    onClick={() => copy(i)}
                  >
                    {copiedLine === i ? <Check /> : <Copy />}
                  </button>
                </span>
              ))
            : body}
        </code>
      </pre>
      {readonly && block.note && <p className="pgObserve">{block.note}</p>}
    </section>
  );
}

function CommandGroup({
  blocks,
  format,
  shown,
  readonly = false,
}: {
  blocks: GuideBlock[];
  format: (s: string) => string;
  shown: string[];
  readonly?: boolean;
}) {
  const [index, select] = useState(0);
  const current = Math.min(index, blocks.length - 1);
  if (!blocks.length) return null;
  return (
    <>
      {blocks.length > 1 && (
        <div
          className="pgDevices"
          role="group"
          aria-label={readonly ? "选择要检查的设备" : "选择要配置的设备"}
        >
          {blocks.map((b, i) => (
            <button
              type="button"
              key={i}
              onClick={() => select(i)}
              aria-pressed={current === i}
              title={format(b.device)}
            >
              {i + 1} · {format(b.device)}
            </button>
          ))}
        </div>
      )}
      {blocks.map((b, i) => (
        <div key={i} hidden={current !== i}>
          <Commands
            key={b.commands.join("\n")}
            title={format(b.device)}
            block={{
              ...b,
              note: format(distinctLines([b.note || ""], shown)[0] || ""),
            }}
            readonly={readonly}
          />
        </div>
      ))}
    </>
  );
}

// Compare complete statements only. Two clauses differing in a port, a VLAN
// or a condition must never collapse into one.
function distinctLines(lines: string[], shown: string[] = []) {
  const key = (s: string) =>
    s
      .trim()
      .replace(/\s+/g, " ")
      .replace(/[。!！?？]$/, "");
  const seen = new Set(shown.map(key));
  return lines.filter((s) => {
    const id = key(s);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function TurnHeading({
  turn,
  past,
  expanded,
  toggle,
}: {
  turn: Pick<Turn, "number" | "context" | "question" | "image">;
  past: boolean;
  expanded: boolean;
  toggle: () => void;
}) {
  const question = turn.question;
  const long =
    turn.context.length > 38 || question.length > 35 || /[\r\n]/.test(question);
  const content = (
    <>
      <span className="pgTurnMeta">
        <b>第 {turn.number} 轮</b>
        <span>{turn.context || "通用提问"}</span>
        {turn.image && <ImagePlus aria-label="附有截图" />}
        {(past || long) && (
          <span className="pgFold">
            {past ? (expanded ? "收起" : "回看") : expanded ? "收起" : "全文"}
            <ChevronDown />
          </span>
        )}
      </span>
      <span className="pgQuestion">{question}</span>
    </>
  );
  return past || long ? (
    <button
      type="button"
      className="pgOriginal"
      aria-expanded={expanded}
      onClick={toggle}
    >
      {content}
    </button>
  ) : (
    <div className="pgOriginal">{content}</div>
  );
}

function Response({
  project,
  turn,
  past = false,
  assist,
  disableHelp,
  names,
  addresses,
  locate,
}: {
  project?: Props["project"];
  turn: Turn;
  past?: boolean;
  assist?: Assist;
  disableHelp?: boolean;
  names?: Record<string, string>;
  addresses?: Record<string, string>;
  locate?: (ids: string[]) => void;
}) {
  const [expanded, expand] = useState(false);
  const block = useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    if (!past || !expanded || !block.current) return;
    const pane = block.current.closest<HTMLElement>(".pgLog");
    if (pane)
      pane.scrollTop +=
        block.current.getBoundingClientRect().top -
        pane.getBoundingClientRect().top -
        10;
  }, [expanded, past]);
  const a = turn.reply;
  const local = guideAddresses(turn.addressKeys, addresses);
  const format = (s: string) =>
    labelDevices(guideText(s, local), turn.context ? names : undefined);
  const guided = a.walkthrough;
  const lesson = !!a.intent && !guided;
  const writes = displayBlocks(a.configs, local, false);
  const checks = displayBlocks(a.diagnostics, local, true);
  const hasWrites = writes.blocks.length > 0;
  const hasChecks = checks.blocks.length > 0;
  const withheld = writes.withheld || checks.withheld;
  const short = (s?: string) => (s ? mainPoint(s) : "");
  const brief =
    guided?.title ||
    (lesson && a.brief) ||
    (writes.withheld ? "配置参数不完整，先核对接口和地址。" : "") ||
    short(a.brief) ||
    short(a.answer) ||
    (hasWrites
      ? "按下面的设备分别配置，先确认端口用途。"
      : hasChecks
        ? "先核对下面的设备状态。"
        : "需要补充信息才能确定下一步。");
  const practice = !turn.context && !turn.image && !hasWrites && !withheld;
  const next =
    distinctLines(
      [
        practice ? a.nextStep || "" : short(a.missing[0]),
        practice || writes.withheld ? "" : short(a.nextStep),
        practice ? short(a.missing[0]) : "",
        short(a.verify[0]),
      ],
      [brief],
    )[0] || "";
  const shown = [brief, next];
  const locations = locate ? a.locations || [] : [];
  const note = distinctLines(a.notices || [], shown)[0];
  const notice = withheld
    ? writes.withheld
      ? "已收起这组配置，避免只改一端。"
      : "已收起参数不完整的检查命令。"
    : short(note);
  const conditions = distinctLines(
    [...(a.notices || []), ...a.cautions],
    [...shown, notice],
  );
  const verify = distinctLines(
    [...(hasWrites && a.nextStep ? [a.nextStep] : []), ...a.verify],
    shown,
  );
  const missing = distinctLines(a.missing, shown);
  const detail = distinctLines(a.answer.split(/(?<=[。！？])|\n/), [
    ...shown,
    ...conditions,
    ...verify,
    ...missing,
    notice,
  ]).join("\n");
  const deferredChecks = hasWrites || a.auxiliaryChecks;
  const more =
    !!detail ||
    missing.length > 0 ||
    verify.length > 0 ||
    conditions.length > 0 ||
    a.references.length > 0 ||
    hasWrites ||
    hasChecks;
  return (
    <article
      ref={block}
      className={past ? "pgTurn pgPast" : "pgTurn pgCurrent"}
      aria-label={`第 ${turn.number} 轮问答`}
    >
      <TurnHeading
        turn={turn}
        past={past}
        expanded={expanded}
        toggle={() => expand(!expanded)}
      />
      <div className="pgBody" hidden={past && !expanded}>
        {!!a.starter && (
          <small className="pgEvidenceSource">
            空白练习 · 第 {a.starter} / 6 步 · 设备和地址仅作示例
          </small>
        )}
        <div className="pgLead">
          <Bot size={19} />
          <p className="pgAnswer">{format(brief)}</p>
        </div>
        {guided && (
          <>
            <p className="pgExplanation">{format(guided.meaning)}</p>
            <small className="pgEvidenceSource">
              {a.design?.goalRefs?.length
                ? "报告 " + a.design.goalRefs.join("、") + " · "
                : ""}
              {a.design?.figureRefs?.join("、") || ""}{" "}
              {a.design?.observations?.length
                ? "仿真结果 · 未测切换时间"
                : "结合工程与报告"}
            </small>
          </>
        )}
        {a.design && !guided && <DesignAnswer data={a.design} />}
        {lesson && (
          <>
            {distinctLines([a.answer, a.nextStep || ""], [brief]).map(
              (part, i) => (
                <p key={i} className="pgExplanation">
                  {format(part)}
                </p>
              ),
            )}
            {a.addressEvidence && a.addressEvidence.length > 3 && (
              <details className="pgAddressList">
                <summary>全部地址记录 · {a.addressEvidence.length} 项</summary>
                {a.addressEvidence.map((r, i) => (
                  <p key={i}>
                    {format(
                      [
                        r.port,
                        r.address,
                        r.net,
                        r.gateway && "网关 " + r.gateway,
                        r.virtual?.length && "虚拟网关 " + r.virtual.join("、"),
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    )}
                  </p>
                ))}
              </details>
            )}
            {(a.addressEvidence || a.relayEvidence) &&
              /\b(IP\d+|N\d+\/\d+)\b/.test(format(brief + " " + a.answer)) &&
              !turn.remedy && (
                <small className="pgEvidenceSource">
                  这里显示的是地址代号。重新导入原工程可在本机查看实际地址。
                </small>
              )}
            {a.mentorSource && a.mentorSource !== "model" && (
              <small className="pgEvidenceSource">
                {a.mentorSource === "local"
                  ? "根据本地工程整理"
                  : "已用工程记录补充说明"}
              </small>
            )}
          </>
        )}
        {!lesson && !guided && next && <p className="pgNext">{format(next)}</p>}
        {!!a.starter && <p className="pgExplanation">{format(a.verify[0])}</p>}
        {!past && assist && ((!hasChecks && !hasWrites) || guided) && (
          <CoachControls
            lesson={guided}
            project={project}
            assist={assist}
            format={format}
            locate={locate}
            turn={turn}
            disabled={disableHelp}
          />
        )}
        <RemedyPanel
          project={project || {}}
          plan={turn.remedy}
          label={format}
          compact
          expanded
        />
        {!lesson && notice && <div className="pgNotice">{format(notice)}</div>}
        {!lesson && hasWrites && (
          <CommandGroup blocks={writes.blocks} format={format} shown={shown} />
        )}
        {!lesson &&
          hasChecks &&
          (deferredChecks ? (
            <details className="pgChecks">
              <summary>
                查看只读检查命令 · {checks.blocks.length} 台设备
              </summary>
              <CommandGroup
                blocks={checks.blocks}
                format={format}
                shown={shown}
                readonly
              />
            </details>
          ) : (
            <CommandGroup
              blocks={checks.blocks}
              format={format}
              shown={shown}
              readonly
            />
          ))}
        {!past && assist && !guided && (hasChecks || hasWrites) && (
          <CoachControls
            assist={assist}
            format={format}
            locate={locate}
            turn={turn}
            disabled={disableHelp}
          />
        )}
        {locations.length > 0 && (!guided || past) && (
          <div className="pgJump">
            {locations.map((item, i) => (
              <button
                type="button"
                key={i}
                className="pgLocate"
                title={format(item.reason)}
                aria-label={"在图上定位 " + format(item.devices.join(" — "))}
                onClick={() => locate?.(item.devices)}
              >
                <MapPin />
                {item.devices.join(" ↔ ")}
              </button>
            ))}
          </div>
        )}
        {!lesson && more && (
          <details className="pgMore">
            <summary>查看详细依据与验证方法</summary>
            {guided && a.design && (
              <>
                <DesignAnswer data={a.design} />
                <ol>
                  {a.design.steps.map((s, i) => (
                    <li key={i}>{format(s)}</li>
                  ))}
                </ol>
              </>
            )}
            {!guided && detail && <p className="pgReason">{format(detail)}</p>}
            {verify.length > 0 && (
              <>
                <h4>如何验证</h4>
                <ol>
                  {verify.map((s, i) => (
                    <li key={i}>{format(s)}</li>
                  ))}
                </ol>
              </>
            )}
            {missing.length > 0 && (
              <>
                <h4>还需确认</h4>
                <ul>
                  {missing.map((s, i) => (
                    <li key={i}>{format(s)}</li>
                  ))}
                </ul>
              </>
            )}
            {conditions.length > 0 && (
              <>
                <h4>操作前留意</h4>
                <ul>
                  {conditions.map((s, i) => (
                    <li key={i}>{format(s)}</li>
                  ))}
                </ul>
              </>
            )}
            {(hasWrites || hasChecks) && (
              <p className="pgPasteHelp">
                在工程副本的相应设备上点 Paste 或按 Shift +
                Insert。末行停住时按回车，遇到 --More-- 按空格翻页。
              </p>
            )}
            {a.references.length > 0 && (
              <>
                <h4>参考课件</h4>
                {a.references.map((s, i) => (
                  <div key={i}>{s}</div>
                ))}
              </>
            )}
            <small>{a.model}</small>
          </details>
        )}
      </div>
    </article>
  );
}

type PromptList = ReadonlyArray<readonly [typeof Router, string, string]>;
const suggestions: PromptList = [
  [
    GraduationCap,
    "按题目规划网络",
    "我的项目题目是……\n请带我从零开始设计。先说第一步需要弄清楚什么。",
  ],
  [
    FileSearch,
    "看截图找问题",
    "请看这张截图。我现在该先点哪里、看什么？没看清的地方请问我。",
  ],
  [
    Router,
    "配置路由器",
    "两台路由器怎样配置静态路由？请用示例地址给出两端命令和回程验证方法。",
  ],
  [
    Layers,
    "配置链路聚合",
    "两台交换机之间怎样做二层 LACP 链路聚合？请分别给出两端命令和判断成功的依据。",
  ],
  [
    Network,
    "排查 DHCP",
    "电脑自动获取不到 IP 地址，该怎样从接入端口逐步排查到 DHCP 服务器？",
  ],
] as const;
const groupSuggestions: PromptList = [
  [
    Waypoints,
    "核对两端接口与配置",
    "请按我选中的设备和连线核对两端端口、VLAN 和配置，指出不一致的证据及验证命令。",
  ],
  [
    Router,
    "生成分设备配置方案",
    "根据选中的设备和已有接线，给出逐台配置建议、命令和验证方法。先列前提，保留现有业务。",
  ],
  [
    ClipboardCheck,
    "逐跳分析不通的原因",
    "请给出候选路径，逐跳说明该查哪些端口、状态和路由信息，区分工程线索和实测结果。",
  ],
];

const networkSuggestions: PromptList = [
  [
    Network,
    "从整网开始讲",
    "帮我讲解整个网络。终端怎样接入，哪些设备负责转发？",
  ],
  [
    Waypoints,
    "找出关键设备",
    "哪些设备对整个网络影响最大？请结合已有连接解释。",
  ],
  [
    ClipboardCheck,
    "找出可能被忽略的配置问题",
    "这个网络有哪些配置可能有问题，但平时还能通信？请先讲证据最充分的一项。",
  ],
];
const deviceSuggestions: PromptList = [
  [
    Network,
    "读懂这台设备",
    "这台设备是干什么的？先用一个具体例子讲清它已经做了什么。",
  ],
  [
    Waypoints,
    "配置对了吗",
    "这台设备的配置做对了吗？有单线断开或整机停机时才会暴露的问题吗？",
  ],
  [
    Network,
    "检查这台设备的接法",
    "根据这台设备和相邻端口判断接法是否合理，指出一项最需要验证的地方。",
  ],
  [
    Router,
    "分步配置这台设备",
    "根据现有接线和已保存的配置，说明这台设备下一步该怎样配置。请区分已有设置、建议命令和需要我补充的参数。",
  ],
  [
    ClipboardCheck,
    "验证配置是否生效",
    "我应在这台设备和对端分别做哪些检查？请说明命令、预期结果和异常时的排查顺序。",
  ],
] as const;

// Kept only while this component is mounted. A changed packet must never
// inherit another project's screenshot, answer history or compressed memory.
const draftIds = new WeakMap<Packet, string>();
let seq = 0;
function scope(project: Props["project"]) {
  if (project?.id) return project.id;
  if (project?.audit) return project.audit.id;
  if (!project?.packet) return "general";
  const p = project.packet;
  if (!draftIds.has(p)) draftIds.set(p, "draft-" + ++seq);
  return draftIds.get(p);
}

type Request = {
  device?: string;
  prompt?: string;
  locate?: string[];
  file?: File;
  submit?: boolean;
};
type Dock = { ids: string[]; cable?: number; locate: (ids: string[]) => void };
const LaunchContext = React.createContext<{
  props: Props;
  receiver: React.RefObject<((req: Request) => void) | null>;
  record?: string;
  open: (device?: string, prompt?: string) => void;
  compose: (req: Request) => void;
} | null>(null);

export function useGeneralGuide() {
  return React.useContext(LaunchContext)?.open || (() => {});
}
export function GuideHome() {
  const launch = React.useContext(LaunchContext);
  const [draft, edit] = useState("");
  const shot = useRef<HTMLInputElement>(null);
  if (!launch) return null;
  function start(file?: File) {
    launch?.compose({
      prompt: draft.trim() || (file ? suggestions[1][2] : ""),
      file,
      submit: !file && !!draft.trim() && !!launch.props.config.configured,
    });
    edit("");
  }
  return (
    <section className="pgHome" aria-label="项目起步">
      <h2>
        <Bot size={22} />
        AI 项目指导
      </h2>
      <textarea
        aria-label="首页项目问题"
        maxLength={3000}
        value={draft}
        onChange={(e) => edit(e.target.value)}
        placeholder="说说项目要求，或粘贴拓扑、配置截图…"
        onKeyDown={(e) => {
          if (
            e.key === "Enter" &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing &&
            e.keyCode !== 229
          ) {
            e.preventDefault();
            if (!e.repeat) start();
          }
        }}
        onPaste={(e) => {
          const f = e.clipboardData.files[0];
          if (f) {
            e.stopPropagation();
            e.preventDefault();
            start(f);
          }
        }}
      />
      <div className="pgChoices">
        <input
          ref={shot}
          type="file"
          hidden
          aria-label="上传项目指导截图"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) start(f);
          }}
        />
        {suggestions.slice(0, 2).map(([Icon, title, prompt], i) => (
          <button
            type="button"
            key={title}
            onClick={() =>
              i === 1
                ? shot.current?.click()
                : launch.open(undefined, draft.trim() || prompt)
            }
          >
            <Icon />
            {title}
          </button>
        ))}
        <button type="button" onClick={() => start()}>
          向 AI 提问 <ChevronRight />
        </button>
      </div>
    </section>
  );
}
export function useGuideReceiver(receive: (req: Request) => void) {
  const receiver = React.useContext(LaunchContext)?.receiver;
  useEffect(() => {
    if (!receiver) return;
    receiver.current = receive;
    return () => {
      if (receiver.current === receive) receiver.current = null;
    };
  }, [receiver, receive]);
  return !!receiver;
}
export function useMapJump(record: string) {
  const launch = React.useContext(LaunchContext);
  const receiver = record && launch?.record === record ? launch.receiver : null;
  const [ready, setReady] = useState("");
  // The map registers in a sibling effect. Read after both have mounted so
  // a fresh report gets a locate button without waiting for a second render.
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setReady(receiver?.current ? record : "");
    });
    return () => {
      active = false;
    };
  }, [receiver, record]);
  if (!receiver || (ready !== record && !receiver.current)) return;
  return (ids: string[]) => receiver.current?.({ locate: ids });
}
export function useGuideQuestion(record: string) {
  const launch = React.useContext(LaunchContext);
  return launch?.record === record ? launch.open : undefined;
}
export function MapGuide({
  project,
  dock,
  request,
  close,
  visible,
}: {
  project: Props["project"];
  dock: Dock;
  request: Request | null;
  close: () => void;
  visible: boolean;
}) {
  const launch = React.useContext(LaunchContext);
  const book = useProjectBook();
  if (!launch) return null;
  return (
    <GuideDesk
      key={
        book.active + ":" + (currentFolder(book)?.epoch ?? 0) + scope(project)
      }
      {...launch.props}
      {...{ project, dock, request, close, visible }}
    />
  );
}

export function GuideLaunch({
  record,
  device,
}: {
  record?: string;
  device?: string;
}) {
  const launch = React.useContext(LaunchContext);
  if (!launch || (record && launch.record !== record)) return null;
  return (
    <button
      type="button"
      className={device ? "pgDeviceLink" : "pgLaunch"}
      aria-haspopup="dialog"
      onClick={() => launch.open(device)}
    >
      <Bot />
      {device ? "请 AI 指导这台设备" : "AI 指导"}
    </button>
  );
}

export function ProjectGuide({
  children,
  disabled,
  ...props
}: React.PropsWithChildren<Props & { disabled?: boolean }>) {
  const book = useProjectBook();
  const identity = book.active + ":" + (currentFolder(book)?.epoch ?? 0);
  const [dialog, update] = useState<{
    identity: string;
    request: Request | null;
  }>();
  const request = dialog?.identity === identity ? dialog.request : undefined;
  const open = (request: Request | null) => update({ identity, request });
  const receiver = useRef<((req: Request) => void) | null>(null);
  if (disabled) return <>{children}</>;
  return (
    <LaunchContext.Provider
      value={{
        record: props.project?.packet ? props.project.id : undefined,
        props,
        receiver,
        compose: open,
        open: (device, prompt) =>
          receiver.current
            ? receiver.current({ device, prompt })
            : open({ device, prompt }),
      }}
    >
      {children}
      {request !== undefined && (request || !props.project?.packet) && (
        <GuideDesk
          key={identity + scope(props.project)}
          {...props}
          visible={!!request && !props.configuring}
          request={request}
          close={() => open(null)}
        />
      )}
    </LaunchContext.Provider>
  );
}

function GuideDesk({
  project,
  dock: canvas,
  config,
  presets,
  auth,
  configure,
  request,
  visible,
  close,
}: Props & {
  request: Request | null;
  dock?: Dock;
  visible: boolean;
  close: () => void;
}) {
  const book = useProjectBook();
  const learner = useStudentLearning();
  // Looking at an adjacent wire shouldn't discard this lesson or silently
  // start a fresh chat. A separate user selection still opens its own group.
  const [peek, viewWire] = useState<{
    request: Request | null;
    origin: Dock;
    target: string;
  }>();
  const preview =
    canvas && peek?.request === request && peek?.target === canvas.ids.join(",")
      ? peek
      : undefined;
  const dock = preview?.origin || canvas;
  useEffect(() => {
    if (peek && !preview) viewWire(undefined);
  }, [peek, preview]);
  const locate =
    canvas && dock
      ? (ids: string[]) => {
          viewWire({ request, origin: dock, target: ids.join(",") });
          canvas.locate(ids);
        }
      : undefined;
  const folder = currentFolder(book);
  const bound =
    project?.project_id || sourceProject(project?.id || project?.audit?.id);
  const [mode, setMode] = useState("直接指导");
  const [recall, remember] = useState(true);
  const frame = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const sequence = useRef(0);
  const [historyOpen, browse] = useState(false);
  const handled = useRef<Request | null>(null);
  const [manual, pick] = useState("");
  const [attachProject, include] = useState(true);
  const ids = dock ? (attachProject ? dock.ids : []) : manual ? [manual] : [];
  const target = ids[0] || "";
  const useMemory =
    recall &&
    (!dock || attachProject) &&
    !!folder &&
    (!bound || bound === folder.id);
  const group =
    (useMemory ? "project/" : "private/") +
    ids.join(",") +
    "/" +
    (attachProject ? (dock?.cable ?? "") : "");
  useEffect(() => {
    if (request?.device) pick(request.device);
    if (request && request !== handled.current) {
      handled.current = request;
      if (request.prompt !== undefined)
        edit(
          request.prompt,
          request.device && !dock ? JSON.stringify([request.device]) : draftKey,
        );
      if (request.file) choose(request.file);
      if (request.submit && request.prompt && !image) void send(request.prompt);
    }
    if (request && dock) include(true);
    if (request && dock && window.matchMedia("(pointer:fine)").matches)
      editor.current?.focus({ preventScroll: true });
  }, [request]);
  // Keep unfinished questions with their device. Changing attachment or memory
  // preferences must not erase the question being composed.
  const draftKey = JSON.stringify(dock ? [dock.ids, dock.cable] : [manual]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[draftKey] || "";
  function edit(text: string, key = draftKey) {
    setDrafts((previous) => {
      const copy = { ...previous };
      if (text) copy[key] = text;
      else delete copy[key];
      return copy;
    });
  }
  const [image, attach] = useState("");
  const [consent, agree] = useState(false);
  const [reading, read] = useState(false);
  const [error, alert] = useState("");
  const [waiting, wait] =
    useState<
      Pick<
        Turn,
        "number" | "group" | "context" | "provider" | "question" | "image"
      >
    >();
  const asking = !!waiting;
  const [turns, save] = useState<Turn[]>([]);
  const provider = presets[config.provider].name;
  const current = useLocalNames(project?.id);
  const names = project?.names || current;
  const p = project?.packet;
  const pictures = (
    project?.pictures?.map((v) => v.url) ||
    project?.images ||
    []
  ).filter((v) => /^data:image\/(png|jpeg|webp);base64,/.test(v));
  const selected =
    target === "*"
      ? "工程概览"
      : target
        ? labelDevices(ids.join("、"), names) +
          (dock?.cable != null ? " · 第 " + (dock.cable + 1) + " 条线缆" : "")
        : "";
  const lastTurn = [...turns]
    .reverse()
    .find((t) => t.group === group && t.provider === config.provider);
  const memory = lastTurn?.reply.memory || "";
  const inProgress =
    waiting?.group === group && waiting.provider === config.provider;
  const hasHistory =
    turns.length > 1 || (turns.length > 0 && (inProgress || !lastTurn));
  const browsing = historyOpen && hasHistory;
  const history = turns.filter((t) => browsing || inProgress || t !== lastTurn);
  const activeDraft = useRef(draftKey);
  React.useLayoutEffect(() => {
    activeDraft.current = draftKey;
    setImage("");
  }, [draftKey]);
  React.useLayoutEffect(() => {
    browse(false);
  }, [draftKey, group, config.provider, request, visible]);

  useEffect(() => {
    if (dock) return;
    const d = frame.current!;
    if (visible) {
      d.showModal();
      if (window.matchMedia("(pointer:fine)").matches) editor.current?.focus();
    } else d.close();
    return () => d.close();
  }, [visible]);
  useEffect(() => {
    agree(false);
  }, [config.provider]);
  React.useLayoutEffect(() => {
    // The current turn starts at the top of its own scroll surface. Do not
    // scroll the whole page or the canvas when an answer arrives.
    if (visible && log.current) log.current.scrollTop = 0;
  }, [visible, browsing, group, config.provider, inProgress, lastTurn]);

  // Native details toggle events are non-bubbling, including in the dock.
  useEffect(() => {
    const pane = log.current;
    if (!pane) return;
    pane.addEventListener("toggle", revealDetails, true);
    return () => pane.removeEventListener("toggle", revealDetails, true);
  }, []);
  function revealDetails(event: Event) {
    const item = event.target;
    if (!(item instanceof HTMLDetailsElement) || !item.open) return;
    // Mounting an open solution also dispatches a native toggle event.
    // Never let it scroll the question, diagnosis or history header out of sight.
    if (item.classList.contains("remedyBox")) return;
    const pane = log.current;
    if (!pane) return;
    const bounds = pane.getBoundingClientRect();
    const rect = item.getBoundingClientRect();
    if (rect.bottom > bounds.bottom) {
      pane.scrollTop += Math.min(
        rect.bottom - bounds.bottom + 10,
        Math.max(0, rect.top - bounds.top - 10),
      );
    }
  }

  function setImage(url: string) {
    if (
      url &&
      url.length > 4 * Math.ceil((5 * 1024 * 1024) / 3) + url.indexOf(",") + 1
    ) {
      alert("图片超过 5 MB，请裁剪关键区域后重新上传。");
      return;
    }
    alert("");
    agree(false);
    attach(url);
  }
  function choose(file?: File) {
    if (!file || reading || asking) return;
    if (
      !/^image\/(png|jpeg|webp)$/.test(file.type) ||
      file.size > 5 * 1024 * 1024 ||
      !file.size
    ) {
      alert("请选择 5 MB 以内的 PNG、JPEG 或 WebP 图片。");
      return;
    }
    const reader = new FileReader();
    read(true);
    reader.onload = () => {
      if (activeDraft.current === draftKey) setImage(String(reader.result));
    };
    reader.onerror = () => alert("无法读取截图，请重新选择。");
    reader.onloadend = () => read(false);
    reader.readAsDataURL(file);
  }
  function learn(turn: Turn, action?: Help) {
    if (!useMemory || !learner.persistent || currentFolder()?.id !== folder?.id)
      return;
    const result = turn.reply;
    const evidence = [
      turn.question,
      result.walkthrough?.title,
      result.brief,
      result.answer,
    ]
      .filter(Boolean)
      .join(" ");
    void noteLearning(
      evidence,
      action === "start"
        ? "new"
        : action === "walk" || action === "next"
          ? "guided"
          : action
            ? "help"
            : "seen",
    );
  }
  function assist(help: Help, remote: boolean) {
    if (!lastTurn) return;
    learn(lastTurn, help);
    if (remote) {
      if (help === "walk" || help === "next" || help === "stuck")
        setMode("分步教学");
      if (help === "fix") setMode("直接指导");
      void send(helpPrompts[help], help);
    }
  }
  async function send(message = draft, help?: Help) {
    if (pending.current || reading || (!message.trim() && !image)) return;
    if (!config.configured) {
      configure();
      return;
    }
    if (image && !consent) {
      alert("请先核对并确认截图已脱敏。");
      return;
    }
    alert("");
    pending.current = true;
    browse(false);
    try {
      const question = guideQuestion(message.trim(), names, target);
      const source = p ? { ...project, packet: p } : undefined;
      const focused =
        source && help && lastTurn?.focus && !image
          ? [lastTurn.focus]
          : source && !image && dock?.cable == null
            ? lessonFocus(source, ids, question, lastTurn?.focus)
            : ids;
      const context = source
        ? guideSelection(source, focused, question, dock?.cable)
        : "";
      const lesson =
        context && source && !image ? guideLesson(source, focused) : "";
      const focus =
        context && focused.length === 1 && focused[0] !== "*"
          ? focused[0]
          : undefined;
      const personal = useMemory && learner.needs;
      const actualMode =
        help === "fix"
          ? "直接指导"
          : help === "walk" || help === "next" || help === "stuck"
            ? "分步教学"
            : help
              ? "原理讲解"
              : mode;
      const submission = {
        help,
        stepMode: actualMode === "分步教学",
        number: sequence.current + 1,
        question: message.trim() || "请根据截图给出配置建议和验证方法。",
        image: !!image,
        context: context
          ? focused === ids
            ? selected
            : focused[0] === "*"
              ? "工程概览"
              : labelDevices(focused.join("、"), names)
          : "",
        group,
        provider: config.provider,
      };
      wait(submission);
      const reply: Reply = await api(auth ? "prep/guide" : "guide", {
        ...auth?.payload(),
        question,
        ...(context &&
        source?.design &&
        source.id &&
        /^[0-9a-f]{32}$/.test(source.id)
          ? { audit_id: source.id }
          : {}),
        project_id: useMemory ? folder?.id : "",
        student_level: learner.level,
        need_topics: personal || [],
        help_action: help || "",
        design_ref:
          context && !image && focus === lastTurn?.focus
            ? lastTurn?.reply.designRef || ""
            : "",
        guidance_mode: actualMode,
        ...(lesson ? { lesson } : {}),
        context,
        memory: focus !== lastTurn?.focus ? "" : memory,
        ...(image ? { image, consent } : {}),
      });
      // For a loaded engineering project, model text is never a runnable patch.
      // Only commands attached by the local trial after real probes may be copied.
      const guarded = !!source?.packet && !!context;
      if (guarded && reply.configs?.length) {
        reply.configs = [];
        reply.notices = [
          "仅展示通过本机副本验证的修改命令。",
          ...(reply.notices || []),
        ];
      }
      if (useMemory) void refreshBook();
      if (!help) learn({ ...submission, reply, addressKeys: [] });
      const remedy =
        source &&
        context &&
        !image &&
        !reply.design &&
        !(help && readingHelp.some((k) => k === help))
          ? replyRemedy(
              source,
              focused,
              question,
              reply,
              focus && focus === lastTurn?.focus ? lastTurn?.remedy : undefined,
            )
          : undefined;
      sequence.current = submission.number;
      save((prev) => [
        ...prev.slice(-29),
        {
          ...submission,
          stepMode: !!reply.starter || submission.stepMode,
          remedy,
          addressKeys: mentionedAddresses(
            context +
              " " +
              lesson +
              " " +
              (remedy ? JSON.stringify(remedy) : ""),
          ),
          focus,
          reply,
        },
      ]);
      setDrafts((prev) => {
        // A second request can have prefilled the editor while we waited.
        if (prev[draftKey] !== message) return prev;
        const copy = { ...prev };
        delete copy[draftKey];
        return copy;
      });
      if (activeDraft.current === draftKey) setImage("");
    } catch (e: any) {
      alert(
        (activeDraft.current === draftKey ? "" : selected + " · ") +
          (e.message || "指导请求没有完成，请重试。"),
      );
    } finally {
      pending.current = false;
      wait(undefined);
    }
  }
  function reset() {
    if (!confirm("清除当前项目各设备的指导对话、对话摘要和草稿，重新开始吗？"))
      return;
    save([]);
    setDrafts({});
    sequence.current = 0;
    browse(false);
    setImage("");
  }

  return (
    <dialog
      ref={frame}
      open={dock ? true : undefined}
      className={dock ? "projectGuide pgDock" : "projectGuide"}
      aria-label="AI 项目指导"
      role={dock ? "region" : visible ? "dialog" : undefined}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (dock && e.key === "Escape" && !e.nativeEvent.isComposing) close();
      }}
      onPaste={(e) => {
        e.stopPropagation();
        if (browsing) return;
        const f = e.clipboardData.files[0];
        if (f) {
          e.preventDefault();
          choose(f);
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!browsing) choose(e.dataTransfer.files[0]);
      }}
      onClick={(e) => {
        if (e.target === frame.current) close();
      }}
    >
      <div className="pgFrame">
        <div className="pgHead">
          <span>
            <Bot />
          </span>
          <div>
            <h2>AI 项目指导</h2>
            <small>
              {provider} · {config.configured ? "使用个人额度" : "尚未配置密钥"}
            </small>
          </div>
          {hasHistory && (
            <button
              type="button"
              className="pgBrowse"
              aria-expanded={browsing}
              onClick={() => browse(!browsing)}
            >
              <History />
              {browsing ? "返回问答" : "历史 " + turns.length}
            </button>
          )}
          <button
            className="pgReset"
            disabled={
              asking || reading || !(turns.length || draft || image || target)
            }
            onClick={reset}
          >
            <MessageCirclePlus />
            新对话
          </button>
          <button title="关闭指导" aria-label="关闭指导" onClick={close}>
            <X />
          </button>
        </div>
        {dock && (
          <label className="pgContext" hidden={browsing}>
            <input
              type="checkbox"
              disabled={asking}
              aria-label="附带工程信息"
              checked={attachProject}
              onChange={(e) => include(e.currentTarget.checked)}
            />
            <span>
              {selected ? "附带 " + selected : "本轮不附工程"}
              {turns.length > 0 && !memory ? " · 本轮独立提问" : ""}
            </span>
          </label>
        )}
        {preview && !browsing && (
          <div className="pgPreview">
            正在看 {canvas?.ids.join(" ↔ ")}，继续讲原问题。
            <button type="button" onClick={() => viewWire(undefined)}>
              改问所选设备
            </button>
          </div>
        )}
        {!dock && p && (
          <label className="pgContext" hidden={browsing}>
            <Network />
            项目依据
            <select
              value={target}
              disabled={asking}
              aria-label="指导关联设备"
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">本轮不附工程</option>
              <option value="*">工程概览 · {p.devices.length} 台设备</option>
              {p.devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {labelDevices(d.id, names)} · {d.kind}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="pgOptions" hidden={browsing}>
          <select
            aria-label="指导方式"
            value={mode}
            disabled={asking}
            onChange={(e) => setMode(e.target.value)}
          >
            {["直接指导", "分步教学", "原理讲解"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          {folder &&
          (!bound || bound === folder.id) &&
          (!dock || attachProject) ? (
            <label title={"读取并保存项目摘要 · " + folder.title}>
              <input
                type="checkbox"
                checked={recall}
                disabled={asking}
                onChange={(e) => remember(e.target.checked)}
              />
              项目记忆
            </label>
          ) : (
            <small>仅本次对话</small>
          )}
        </div>
        <div className="pgLog" ref={log} aria-live="polite">
          {browsing && (
            <div className="pgHistoryTitle">
              本次指导记录 · 点击问题查看完整问答
            </div>
          )}
          <div
            hidden={!browsing}
            className="pgHistory"
            key={browsing ? "open" : "closed"}
          >
            {history
              .slice()
              .reverse()
              .map((turn) => (
                <Response
                  project={project}
                  key={turn.number}
                  past
                  turn={turn}
                  names={names}
                  addresses={project?.localAddresses}
                  locate={dock?.locate}
                />
              ))}
          </div>
          <div hidden={browsing} className="pgActive">
            {!lastTurn && !inProgress && (
              <div className="pgStart">
                <h2>
                  {ids.length > 1
                    ? "想怎样检查选中的设备？"
                    : target && target !== "*"
                      ? "想了解这台设备的什么？"
                      : target === "*"
                        ? "想从哪里读懂这个网络？"
                        : "项目做到哪一步了？"}
                </h2>
                {!dock && <p>选一个问题，或直接输入目标、粘贴截图。</p>}
                <div className="pgTopics">
                  {(ids.length > 1
                    ? groupSuggestions
                    : target && target !== "*"
                      ? deviceSuggestions
                      : target === "*"
                        ? networkSuggestions
                        : suggestions
                  ).map(([Icon, title, prompt]) => (
                    <button
                      key={title}
                      onClick={() => {
                        if (Icon === FileSearch && !image) {
                          upload.current?.click();
                          return;
                        }
                        edit(prompt);
                        editor.current?.focus();
                      }}
                    >
                      <Icon />
                      <span>{title}</span>
                      <ChevronRight />
                    </button>
                  ))}
                </div>
                <small>
                  {useMemory
                    ? "会参考并保存「" + folder?.title + "」的摘要。"
                    : "本轮不读写项目摘要。"}
                  对话不会提交给老师。
                </small>
              </div>
            )}
            {inProgress && waiting ? (
              <div className="pgPending" role="status">
                <div className="pgOriginal">
                  <span className="pgTurnMeta">
                    <b>第 {waiting.number} 轮</b>
                    <span>{waiting.context || "通用提问"}</span>
                  </span>
                  <span className="pgQuestion">{waiting.question}</span>
                </div>
                <div className="pgWaiting">
                  <LoaderCircle className="spin" />
                  {waiting.image
                    ? "正在读图并核对配置…"
                    : "正在核对工程和课程资料…"}
                </div>
              </div>
            ) : !browsing && lastTurn ? (
              <Response
                project={project}
                key={lastTurn.number}
                turn={lastTurn}
                assist={assist}
                disableHelp={!!(image || draft || asking || reading)}
                names={names}
                addresses={project?.localAddresses}
                locate={locate}
              />
            ) : null}
          </div>
        </div>
        <div className="pgCompose" hidden={browsing}>
          {waiting && !inProgress && (
            <small role="status">
              正在等待第 {waiting.number} 轮的回复，稍后可从历史查看。
            </small>
          )}
          {error && (
            <div role="alert" className="pgError">
              {error}
            </div>
          )}
          {!image && !!pictures.length && (
            <div className="pgPictures">
              附上已有截图
              {pictures.map((src, i) => (
                <button
                  aria-label={"附上图 " + (i + 1)}
                  key={i}
                  disabled={asking || reading}
                  onClick={() => setImage(src)}
                >
                  <img alt={"图 " + (i + 1)} src={src} />
                </button>
              ))}
            </div>
          )}
          {image && (
            <div className="pgAttach">
              <img src={image} alt="本轮待发送截图" />
              <label>
                <input
                  type="checkbox"
                  disabled={asking}
                  checked={consent}
                  onChange={(e) => agree(e.target.checked)}
                />
                已遮盖密码和个人信息，同意将这张图发给 {provider}
              </label>
              <button
                aria-label="移除截图"
                disabled={asking}
                onClick={() => setImage("")}
              >
                <X />
              </button>
            </div>
          )}
          <div className="pgInput">
            <textarea
              ref={editor}
              rows={3}
              aria-label="项目指导问题"
              value={draft}
              maxLength={3000}
              readOnly={asking}
              onChange={(e) => edit(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  e.keyCode !== 229
                ) {
                  e.preventDefault();
                  if (!e.repeat) void send();
                }
              }}
              placeholder={
                image
                  ? "想重点看什么？也可以直接发送截图。"
                  : "输入问题，或粘贴截图…"
              }
            />
            <div>
              <input
                type="file"
                ref={upload}
                hidden
                aria-label="选择指导截图"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  choose(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                disabled={asking || reading}
                onClick={() => upload.current?.click()}
              >
                <ImagePlus />
                {image ? "更换截图" : "上传截图"}
              </button>
              {config.configured ? (
                <>
                  <small>Enter 发送 · Shift + Enter 换行</small>
                  <button
                    className="pgSend"
                    disabled={
                      asking ||
                      reading ||
                      (!draft.trim() && !image) ||
                      (!!image && !consent)
                    }
                    onClick={() => void send()}
                  >
                    {asking ? "处理中" : "发送"}
                    <Send />
                  </button>
                </>
              ) : (
                <button
                  className="pgSend pgSetup"
                  type="button"
                  onClick={configure}
                  title="打开 AI 设置，填写个人 API Key"
                >
                  <Settings2 />
                  设置 AI
                </button>
              )}
            </div>
          </div>
          <small>
            {target ? "附设备代号、端口和配置摘要。" : ""}
            {memory ? "附对话摘要。" : ""}
            {!config.configured
              ? "先填写个人 API Key，设置后可继续提问。"
              : lastTurn?.reply.intent
                ? "可追问判断依据。"
                : lastTurn?.reply.configs.length
                  ? "请先在副本核对命令。"
                  : ""}
          </small>
        </div>
      </div>
    </dialog>
  );
}
