import React, { useEffect, useRef, useState } from "react";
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
import { api, Btn, Field, Pill, Modal } from "./core";

import { TalkButton, Reference } from "./courseScope";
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
export function Material({ s, enlarge, report = false, act, busy }: any) {
  const [correct, editing] = useState(false),
    [ref, point] = useState("0"),
    [note, write] = useState("");
  const [tab, change] = useState("focus");
  useEffect(() => {
    const show = (ev: any) => {
      change("focus");
      requestAnimationFrame(() => {
        const el = document.getElementById("fact-" + ev.detail);
        el?.scrollIntoView({ block: "center", behavior: "smooth" });
        el?.focus({ preventScroll: true });
      });
    };
    window.addEventListener("showFact", show);
    return () => window.removeEventListener("showFact", show);
  }, []);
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
            s.mode === "generate"
              ? "项目委托"
              : s.mode === "image"
                ? "拓扑点评"
                : "方案点评",
          ],
          ["raw", "原始材料"],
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
        {s.images.length > 0 && tab !== "steps" && (
          <div className="imageList">
            {s.images.map((url, i) => (
              <button key={i} onClick={() => enlarge(url)}>
                <img src={url} alt={"拓扑材料 " + (i + 1)} />
                <span>
                  图 {i + 1} <Maximize2 />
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
            <p className="brief">{project.brief}</p>
            {s.online &&
              !report &&
              s.mode !== "generate" &&
              s.turns.length === 1 &&
              (s.edits?.length || 0) < 3 && (
                <Btn kind="text" disabled={busy} onClick={() => editing(true)}>
                  识别有误？补充或更正材料 <ArrowRight />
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
                    ...project.facts.map((v, i) => ({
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
                  提交后重做点评和第一问并清空本题草稿。只发送文字，不重复上传图片，可能产生服务费用。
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
                <p>{a.verdict}</p>
              </div>
            )}
            {s.mode === "image" && (
              <>
                <Fold items={a.strengths} title="合理之处" open />
                <Fold items={a.risks} title="风险与影响" open />
              </>
            )}
            <h3>{s.mode === "generate" ? "项目条件" : "材料中的依据"}</h3>
            {project.facts.map((x, i) => (
              <div
                className={
                  "pFact" + (!report && t?.ref === i + 1 ? " hit" : "")
                }
                key={i}
              >
                <b id={"fact-" + (i + 1)} tabIndex={-1}>
                  {i + 1}　{x.location}
                </b>
                <div>{x.detail}</div>
              </div>
            ))}
            <Fold items={project.unknown} title="还需确认" open />
            {s.mode === "document" && (
              <>
                <Fold items={a.strengths} title="已有依据" open />
                <Fold items={a.risks} title="需要补充" open />
              </>
            )}
            {s.mode === "generate" && (
              <div className="opinion">
                <b>本次重点</b>
                <p>{a.verdict}</p>
              </div>
            )}
          </>
        )}
        {tab === "raw" && (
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
                    <div>{l}</div>
                  </div>
                ))}
                <Fold title="建议验证" items={a.tests} open />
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
function Answer({ s, act, busy, studio }: any) {
  const [answer, set] = useState(s.draft),
    [saved, show] = useState(""),
    lastSaved = useRef(s.draft),
    typing = useRef(false);
  const t = s.turns.at(-1),
    n = s.turns.length,
    guide = s.level === "引导练习";
  useEffect(() => {
    if (busy || answer === lastSaved.current) return;
    const t = window.setTimeout(() => {
      api((studio?.prefix || "") + "runs/" + s.id + "/action", {
        turn: n,
        kind: "draft",
        text: answer,
      })
        .then(() => {
          lastSaved.current = answer;
          show("草稿已保存");
        })
        .catch(() => show("草稿未保存"));
    }, 400);
    return () => clearTimeout(t);
  }, [answer, busy]);
  function send() {
    if (answer.trim() && !busy) act("answer", answer);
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
      {t.hinted && (
        <div className="method">
          <Lightbulb />
          <div>{t.hint}</div>
        </div>
      )}
      <textarea
        aria-label="我的回答"
        value={answer}
        onChange={(e) => {
          set(e.target.value);
          show("");
        }}
        onCompositionStart={() => (typing.current = true)}
        onCompositionEnd={() => (typing.current = false)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.ctrlKey && !typing.current) {
            e.preventDefault();
            send();
          }
        }}
        rows={3}
        maxLength={2600}
        placeholder="用自己的话回答，试着结合设计依据、参数或验证结果…"
        disabled={busy}
      />
      <div className="spread">
        <div className="line">
          {guide && !t.hinted && (
            <Btn kind="text" disabled={busy} onClick={() => act("hint")}>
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
        {saved || "Ctrl + Enter 提交"}　{answer.length} / 2600
      </small>
    </div>
  );
}
function Transcript({ s, all = false, locate, studio, busy }: any) {
  return (
    <>
      {s.turns.map((t, i) => {
        const fact = s.project.facts[t.ref - 1];
        return (
          <div className="oneQA" key={i} id={"question-" + (i + 1)}>
            <div className="line who">
              <span className="mentor">
                <MessagesSquare />
              </span>
              <b>{t.role}</b>
              <small>第 {i + 1} 轮</small>
              <Pill tone={t.follow ? "amber" : "blue"}>
                {t.follow ? "继续追问" : t.phase}
              </Pill>
            </div>
            {t.source === "outline" && (
              <details className="outlineNote">
                <summary>已按项目提纲整理本题，未重复请求模型</summary>
                <span>
                  {t.reason}。本题使用已保存的项目材料和考察点，你可以照常回答。
                </span>
              </details>
            )}
            {t.change && <div className="notice">模拟变更　{t.change}</div>}
            {fact && (
              <button
                type="button"
                className="citation"
                title="定位材料"
                onClick={() =>
                  locate
                    ? locate(t.ref)
                    : window.dispatchEvent(
                        new CustomEvent("showFact", { detail: t.ref }),
                      )
                }
              >
                <MapPin />
                <span>
                  {fact.location}　{fact.detail}
                </span>
              </button>
            )}
            <p className="question">{t.question}</p>
            {(all || s.level === "引导练习") && (
              <TalkButton {...{ s, i, studio, busy }} />
            )}
            {t.answer && <p className="myAnswer">{t.answer}</p>}
            {t.review && (all || s.level === "引导练习") && (
              <div className="feedbackRow">
                <b>{t.review.status}</b>　{t.review.comment}
                {t.review.gap && <p>再想一步　{t.review.gap}</p>}
                <Reference value={t.reference} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
export function Room({ s, studio, act, busy, enlarge, pending }: any) {
  const box = useRef<HTMLDivElement>(null);
  const [tab, change] = useState("chat");
  const n = s.turns.length;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    function follow() {
      if (el) el.scrollTop = el.scrollHeight;
    }
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(el);
    return () => observer.disconnect();
  }, [n, tab, pending]);
  return (
    <>
      <div className="mobileSwitch seg">
        {[
          ["chat", "答辩对话"],
          ["mat", s.mode === "image" ? "拓扑点评" : "查看材料"],
        ].map(([id, label]) => (
          <button
            key={id}
            className={tab === id ? "on" : ""}
            onClick={() => change(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className={"pgrid session " + tab}>
        <Material s={s} enlarge={enlarge} act={act} busy={busy} />
        <section className="paper convo">
          <div className="roundTitle">
            <div className="spread">
              <div className="line">
                <b>模拟答辩</b>
                <small>{s.turns.at(-1).topic}</small>
              </div>
              <b>
                {n} / {s.limit} 轮
              </b>
            </div>
            <div className="segProgress">
              {Array.from({ length: s.limit }, (_, i) => (
                <span key={i} className={i < n ? "active" : ""} />
              ))}
            </div>
          </div>
          <div className="thread" ref={box}>
            <Transcript
              s={s}
              studio={studio}
              busy={busy}
              locate={(ref) => {
                if (window.innerWidth <= 790) change("mat");
                window.dispatchEvent(
                  new CustomEvent("showFact", { detail: ref }),
                );
              }}
            />
          </div>
          {pending ? (
            <div className="thinking">
              <RefreshIcon className="spin" /> {pending}…
            </div>
          ) : (
            <Answer key={n} {...{ s, act, busy, studio }} />
          )}
        </section>
      </div>
      <Trace {...{ s, studio }} />
    </>
  );
}
export function Report({ s, studio, enlarge }: any) {
  const a = s.report;
  const gaps = Object.entries(s.learning_memory?.unresolved || {}).filter(
    ([k]) => studio.curriculum?.catalog.some((v) => k === v.id),
  );
  return (
    <>
      <div className="pgrid reviewGrid">
        <article className="paper reviewLead">
          <Pill>练习复盘 · 仅供自查</Pill>
          <h1>下一次，你可以这样讲</h1>
          <p>{a.summary}</p>
          {gaps.length > 0 && (
            <div className="courseRef">
              <b>还需要验证的知识点</b>
              {gaps.map(([k, g]) => (
                <p key={k}>
                  {k} {studio.curriculum.catalog.find((v) => v.id === k)?.name}
                  　{String(g)}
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
            </div>
          )}
          <h2>答辩前补做</h2>
          {a.todo.map((x, i) => (
            <div className="seq" key={i}>
              <strong>{i + 1}</strong>
              <div>{x}</div>
            </div>
          ))}
          <div className="try">
            <b>再练一题</b>　{a.retry}
          </div>
          {a.resources.length > 0 && (
            <p>原理实验室推荐　{a.resources.join("、")}</p>
          )}
        </article>
        <section className="paper reviewLead">
          <h2>五项自查</h2>
          <p className="muted">权重沿用课程标准，不生成正式成绩。</p>
          {a.checks.map((x, i) => (
            <div key={i} className="crit">
              <div className="spread">
                <b>
                  {studio.rubric[i].name}　{studio.rubric[i].max}%
                </b>
                {x.turn > 0 ? (
                  <button
                    onClick={() =>
                      document
                        .getElementById("question-" + x.turn)
                        ?.scrollIntoView({ behavior: "smooth" })
                    }
                  >
                    查看第 {x.turn} 轮 <ArrowRight />
                  </button>
                ) : (
                  <small>待补证据</small>
                )}
              </div>
              <div>{x.advice}</div>
            </div>
          ))}
        </section>
      </div>
      <div className="pgrid reviewBottom">
        <section className="paper recapList">
          <h2>答辩回放</h2>
          <Transcript s={s} studio={studio} all />
        </section>
        <div>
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
