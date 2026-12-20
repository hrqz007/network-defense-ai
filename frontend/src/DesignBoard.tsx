import React from "react";
import { Network, MapPin, Bot, BookOpenCheck } from "lucide-react";
import { DesignFigures, type AlignedFigure } from "./designFigures";
import type { Design, Trial } from "./designTrials";
import { describeGoal, type Goal, type LocalGoal } from "./designGoals";
import { useMapJump, useGuideQuestion } from "./ProjectGuide";
import "./designBoard.css";
type Review = {
  headline?: string;
  device: string;
  role: string;
  verdict: string;
  basis: string;
  impact: string;
  steps: string[];
  acceptance: string;
  goalRefs: string[];
  figureRefs: string[];
  trialIndexes: number[];
};
const kinds = {
  internal: "内网",
  external: "外网",
  gateway: "网关",
  http: "网页",
  pat: "地址转换",
};
const goalKey = (g: Goal) => g.scope + "-" + g.service;
export function GoalPreview({
  goals,
  figures,
  disabled,
  toggle,
}: {
  goals: LocalGoal[];
  figures: AlignedFigure[];
  disabled: string[];
  toggle: (d: string[]) => void;
}) {
  if (!goals.length && !figures.length) return null;
  return (
    <section className="desBoard desPrep">
      <b>
        <BookOpenCheck size={17} /> 报告目标与图纸
      </b>
      {goals.length > 0 && (
        <details>
          <summary>
            已选 {goals.length - disabled.length} 项 ·{" "}
            {goals
              .filter((g) => !disabled.includes(goalKey(g)))
              .map(describeGoal)
              .join("、") || "按工程核查"}
          </summary>
          <small>
            取消与本组设计无关的目标，例如课程示例。原文仅供本页核对。
          </small>
          {goals.map((g) => (
            <label key={goalKey(g)}>
              <input
                type="checkbox"
                checked={!disabled.includes(goalKey(g))}
                onChange={(e) =>
                  toggle(
                    e.target.checked
                      ? disabled.filter((k) => k !== goalKey(g))
                      : [...disabled, goalKey(g)],
                  )
                }
              />
              <span>
                <b>
                  {g.ref}　{describeGoal(g)}
                </b>
                <small>{g.quote}</small>
              </span>
            </label>
          ))}
        </details>
      )}
      <DesignFigures figures={figures} />
    </section>
  );
}
function TrialDetail({
  trial: t,
  locate,
}: {
  trial: Trial;
  locate?: (ids: string[]) => void;
}) {
  const tag = t.peer
    ? t.device + " → " + t.peer + " · " + (t.port || "")
    : t.device + " 整机隔离";
  const failed = t.metrics.some(
    (m) => m.down < m.total || m.restored < m.total,
  );
  return (
    <details className="desTest">
      <summary>
        {tag}
        {" · "}
        {t.state === "unsupported"
          ? "未完成"
          : failed
            ? "有中断"
            : t.state === "partial"
              ? "覆盖有限"
              : "样本可达"}
      </summary>
      {t.state !== "unsupported" ? (
        <>
          <small>
            断开 {t.removed} 条线，等待 {t.wait}{" "}
            个仿真秒后采样。仅统计基线可用的终端或业务路径。
          </small>
          <table>
            <thead>
              <tr>
                <th>业务</th>
                <th>正常</th>
                <th>故障期间</th>
                <th>复接后</th>
              </tr>
            </thead>
            <tbody>
              {t.metrics.map((m) => (
                <tr key={m.kind}>
                  <td>
                    {kinds[m.kind]} {m.target}
                  </td>
                  <td>{m.total}</td>
                  <td className={m.down < m.total ? "desBad" : ""}>{m.down}</td>
                  <td>{m.restored}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {t.metrics
            .filter((m) => m.lost?.length || m.extra?.length || m.path?.length)
            .map((m) => (
              <details key={m.kind}>
                <summary>{kinds[m.kind]} · 查看路径与受影响终端</summary>
                {!!m.lost?.length && <p>失去应答的样本　{m.lost.join("、")}</p>}
                {!!m.extra?.length && (
                  <p>仍有图上路径但未通过　{m.extra.join("、")}</p>
                )}
                {!!m.path?.length && (
                  <p>
                    故障前去程　{m.path.join(" → ")}{" "}
                    {locate && (
                      <button type="button" onClick={() => locate(m.path)}>
                        在拓扑上查看
                      </button>
                    )}
                  </p>
                )}
              </details>
            ))}
          {t.state === "partial" && (
            <small>{t.reason || "本次仅覆盖部分设备或业务。"}</small>
          )}
        </>
      ) : (
        <p>仿真未完成。{t.reason} 请在工程副本手动核实这条路径。</p>
      )}
    </details>
  );
}
export function DesignAdvice({
  data: r,
  label,
}: {
  data: Review;
  label: (s: string) => string;
}) {
  return (
    <div className="desAdvice">
      <p>
        <b>报告依据</b>　{label(r.basis)}
      </p>
      {r.impact && <p>{label(r.impact)}</p>}
      {r.steps?.length > 0 && (
        <>
          <b>如何改进</b>
          <ol>
            {r.steps.map((s, i) => (
              <li key={i}>{label(s)}</li>
            ))}
          </ol>
        </>
      )}
      <p>
        <b>验收方法</b>　{label(r.acceptance)}
      </p>
    </div>
  );
}
export function DesignBoard({
  project: v,
  goals,
  figures,
  label,
}: {
  project: any;
  goals: LocalGoal[];
  figures: AlignedFigure[];
  label: (s: string) => string;
}) {
  const locate = useMapJump(v.id),
    ask = useGuideQuestion(v.id);
  const d: Design | undefined = v.design;
  if (!d || !(d.goals.length || d.trials.length || d.figures.length))
    return null;
  const notes = (v.findings as { ref: string; design?: Review }[])
    .filter((f) => f.design)
    .map((f) => ({ ...f.design!, ref: f.ref }));
  const indices = new Set(notes.flatMap((r) => r.trialIndexes));
  const conflicts = notes.filter((r) => r.verdict === "目标冲突").length;
  const measured = d.trials.filter((t) => t.state !== "unsupported").length;
  return (
    <section className="desBoard" aria-label="设计目标核对">
      <div className="desTop">
        <b>
          <Network size={18} /> 设计目标核对
        </b>
        <small>
          {d.goals.length} 项目标 · {d.figures.length} 幅图匹配 · 完成{" "}
          {measured}/{d.trials.length} 项仿真
          {d.trials.some((t) => t.state === "partial")
            ? "（部分覆盖 " +
              d.trials.filter((t) => t.state === "partial").length +
              " 项）"
            : ""}
          {conflicts ? " · " + conflicts + " 项目标冲突" : ""}
        </small>
      </div>
      <div className="desInner">
        {d.goals.length > 0 && (
          <details className="desGoals">
            <summary>{d.goals.map(describeGoal).join("、")}</summary>
            {d.goals.map((g) => {
              const local = goals.find(
                (a) => a.ref === g.ref && goalKey(a) === goalKey(g),
              );
              return (
                <p key={goalKey(g)}>
                  <b>
                    {g.ref}　{describeGoal(g)}
                  </b>
                  {local && <small>{local.quote}</small>}
                </p>
              );
            })}
          </details>
        )}
        <DesignFigures
          figures={figures}
          onDevice={locate ? (id) => locate([id]) : undefined}
        />
        {!figures.length && !!d.figures.length && (
          <small>保留图号和设备代号，原图需重新导入报告查看。</small>
        )}
        {notes.map((r) => (
          <details key={r.ref} className="desCase" data-device={r.device}>
            <summary>
              <span className={r.verdict === "目标冲突" ? "desBad" : "desKind"}>
                {r.verdict}
              </span>
              　
              {r.headline
                ? label(r.headline)
                : label(r.device) + " · " + r.role}{" "}
              <small>{r.ref}</small>
            </summary>
            <DesignAdvice data={r} label={label} />
            {r.trialIndexes?.map(
              (i) =>
                d.trials[i] && (
                  <TrialDetail
                    key={i}
                    trial={d.trials[i]}
                    locate={locate || undefined}
                  />
                ),
            )}
            <div className="desLinks">
              {locate && (
                <button type="button" onClick={() => locate([r.device])}>
                  <MapPin size={15} />
                  定位设备
                </button>
              )}
              {ask && (
                <button
                  type="button"
                  onClick={() =>
                    ask(
                      r.device,
                      "请结合报告目标、图纸和实测结果解释 " +
                        r.device +
                        " 的设计是否合理，如何改进和验收？",
                    )
                  }
                >
                  <Bot size={16} />问 AI
                </button>
              )}
            </div>
          </details>
        ))}
        {d.trials.map(
          (t, i) =>
            !indices.has(i) && (
              <TrialDetail key={i} trial={t} locate={locate || undefined} />
            ),
        )}
        <small className="desFoot">
          {d.trials.length
            ? "已在独立副本抽测。仅代表所测业务，未测切换时延。"
            : "未做故障复测，需另行验证业务。"}
          　{d.trials.length >= 12 ? "本次优先抽测 12 项。" : ""}
        </small>
      </div>
    </section>
  );
}
