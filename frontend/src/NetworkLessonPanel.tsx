import { RemedyPanel } from "./RemedyPanel";
import { riskRemedy } from "./riskRemedy";
import React, { useMemo } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  ChevronRight,
  FileSearch,
} from "lucide-react";
import { networkLesson } from "./networkLesson";
import { deviceIds } from "./deviceNames";
import type { TopologyProject } from "./topologyEvidence";
import "./networkLesson.css";

type Props = {
  project: TopologyProject;
  selected: string[];
  label: (text: string) => string;
  open: (id?: string) => void;
  inspect?: () => void;
  ask?: (prompt: string) => void;
};

export function NetworkLessonPanel({
  project,
  selected,
  label,
  open,
  inspect,
  ask,
}: Props) {
  const id = selected.length === 1 ? selected[0] : undefined;
  const lesson = useMemo(() => networkLesson(project, id), [project, id]);
  const plan = useMemo(
    () => (id ? riskRemedy(project, [id]) : undefined),
    [project, id],
  );
  const { packet } = project;
  const { title, role, facts, why, impact, checks, ports, lines } = lesson;
  const shortRole =
    id && role.startsWith(id + " ")
      ? role.slice(id.length + 1).replace(/^是[^，。]{1,10}，(?=直连)/, "")
      : role;
  const path = facts.find((f) => f.includes("→"));
  const preview = id ? 3 : 2;
  const steps = id
    ? deviceIds(ports.map((p) => p.peer).join(" "), packet)
    : selected.length > 1
      ? selected
      : deviceIds(path || [role, ...facts, why, impact].join(" "), packet);
  // Only aliases and the student's question belong in the AI draft.
  const prompt = id
    ? `请解释 ${id} 为什么这样配置，对哪些设备有影响？请用当前工程中的一个例子说明。`
    : "请讲解整个网络如何分工，用当前工程中的一个例子说明配置怎样影响业务。";
  function reveal(event: React.SyntheticEvent<HTMLDetailsElement>) {
    const row = event.currentTarget;
    const panel = row.closest<HTMLElement>(".twPanels");
    if (!row.open || !panel) return;
    // An expanded row near the lower edge must reveal its content in the pane.
    const box = row.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    const overlap = box.bottom - bounds.bottom + 8;
    if (overlap > 0)
      panel.scrollTop += Math.min(
        overlap,
        Math.max(0, box.top - bounds.top - 8),
      );
  }
  return (
    <section className="netLesson" aria-label="读懂工程">
      <div className="nlNav">
        {id || selected.length > 1 ? (
          <button type="button" onClick={() => open()}>
            <ArrowLeft />
            整网导览
          </button>
        ) : (
          <small>本机讲解 · 无需 API</small>
        )}
        <select
          aria-label="选择要讲解的设备"
          value={id || ""}
          onChange={(e) => open(e.target.value || undefined)}
        >
          <option value="">选设备看配置</option>
          {packet.devices.map(({ id }) => (
            <option value={id} key={id}>
              {label(id)}
            </option>
          ))}
        </select>
      </div>
      <div key={id || "*"}>
        <div aria-live="polite" aria-atomic="true">
          <h3 tabIndex={-1}>{label(title)}</h3>
          <p className="nlRole">{label(shortRole)}</p>
        </div>
        {!id && !selected.length && path && steps.length > 1 && (
          <div className="nlStart">
            <b>先跟着一条线走</b>
            <p>{label(steps[0])} 的线接到了 {label(steps[1])}。点第二台，看看它又接了谁。</p>
            <small>这是接线图。要知道能不能通信，还需要试一试。</small>
          </div>
        )}
        {steps.length > 0 && (
          <div className="nlSteps">
            <small>
              {id ? "点一下，看线的另一头" : selected.length > 1 ? "选一台看看" : "从这里开始"}
            </small>
            {steps.slice(0, 3).map((peer) => (
              <button type="button" key={peer} onClick={() => open(peer)}>
                {label(peer)} <ArrowRight />
              </button>
            ))}
          </div>
        )}
        <div className="nlActions">
          {inspect && (
            <button type="button" onClick={inspect}>
              <FileSearch />
              查看相关检查
            </button>
          )}
          {ask && id && (
            <button
              type="button"
              className="nlVerify"
              onClick={() =>
                ask(
                  `${id} 的配置做对了吗？有没有平时能通信，出故障时才会暴露的问题？请区分已确认和待验证的地方。`,
                )
              }
            >
              配置对了吗
            </button>
          )}
          {ask && (
            <button type="button" className="nlAsk" onClick={() => ask(prompt)}>
              <Bot />
              追问 AI
            </button>
          )}
        </div>
        {facts.length > 0 && (
          <>
            <h4>{id ? "做了哪些配置" : "网络怎么连接"}</h4>
            <ul>
              {facts.slice(0, preview).map((fact, i) => (
                <li key={i}>{label(fact)}</li>
              ))}
            </ul>
            {facts.length > preview && (
              <details onToggle={reveal}>
                <summary>
                  其余{id ? "配置" : "整网信息"} · {facts.length - preview} 项
                </summary>
                <ul>
                  {facts.slice(preview).map((fact, i) => (
                    <li key={i}>{label(fact)}</li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
        {why && (
          <>
            <h4>{id ? "为什么这样配" : "这样设计的作用"}</h4>
            <p>{label(why)}</p>
          </>
        )}
        {impact && (
          <>
            <h4>对全网的影响</h4>
            <p>{label(impact)}</p>
          </>
        )}
        {checks.length > 0 && (
          <div className="nlCheck">
            <b>即使能通，也要核对</b>
            <p>{label(checks[0])}</p>
            {checks.length > 1 && (
              <details onToggle={reveal}>
                <summary>再看 {checks.length - 1} 项</summary>
                {checks.slice(1).map((text, i) => (
                  <p key={i}>{label(text)}</p>
                ))}
              </details>
            )}
          </div>
        )}
        <RemedyPanel
          project={project}
          key={id}
          plan={plan}
          label={label}
          compact
          expanded
        />
        <small>讲解依据工程中保存的配置，实际效果需结合运行结果判断。</small>
        {ports.length > 0 && (
          <details className="nlEvidence" onToggle={reveal}>
            <summary>端口与接线 · {ports.length} 项</summary>
            {ports.map(({ port, peer, setting }, i) => {
              const to = deviceIds(peer, packet)[0];
              return (
                <div className="nlPort" key={i}>
                  <b>{label(port)}</b>
                  {to ? (
                    <button type="button" onClick={() => open(to)}>
                      {label(peer)} <ChevronRight />
                    </button>
                  ) : (
                    <span>{label(peer)}</span>
                  )}
                  {setting && <small>{label(setting)}</small>}
                </div>
              );
            })}
          </details>
        )}
        {lines.length > 0 && (
          <details className="nlEvidence" onToggle={reveal}>
            <summary>查看配置摘录 · {lines.length} 行</summary>
            <small>仅在本机展示，供对照阅读。</small>
            <pre>{lines.join("\n")}</pre>
          </details>
        )}
      </div>
    </section>
  );
}
