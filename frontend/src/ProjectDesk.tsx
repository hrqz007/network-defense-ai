import React, { useState, useEffect, useRef, useLayoutEffect } from "react";
import {
  Bot,
  Folder,
  FolderPlus,
  PencilLine,
  NotebookPen,
  ListChecks,
  ArrowRight,
  MessagesSquare,
  BookOpen,
  History,
  Trash2,
  RefreshCw,
  ArrowUpRight,
  FileText,
} from "lucide-react";
import { Btn, Modal, Field } from "./core";
import {
  currentFolder,
  changeBook,
  refreshBook,
  useProjectBook,
  type Activity,
} from "./projectMemory";
import { GuideHome, useGeneralGuide } from "./ProjectGuide";
import "./projectDesk.css";
import { LearningPanel } from "./LearningPanel";

type Props = {
  online?: boolean;
  audit: (id?: string, reading?: boolean) => void;
  practice: (id?: string) => void;
  resume: (id: string) => void;
  onSwitch: () => void;
};
const names = {
  guide: "AI 建议",
  note: "我的进度",
  audit: "工程检查",
  run: "模拟答辩",
};
const fmt = (t: number) =>
  new Date(t).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
function ProgressText({ text }: { text: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  const [clipped, setClipped] = useState(false);
  const [expanded, expand] = useState(false);
  useLayoutEffect(() => {
    const node = line.current;
    if (!node || expanded) return;
    const measure = () => setClipped(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [expanded, text]);
  return (
    <>
      <p ref={line} className={expanded ? "" : "pdPreview"}>
        {text}
      </p>
      {(expanded || clipped) && (
        <button
          type="button"
          className="pdExpand"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          {expanded ? "收起" : "查看全文"}
        </button>
      )}
    </>
  );
}
export function ProjectDesk({
  online,
  audit,
  practice,
  resume,
  onSwitch,
}: Props) {
  const b = useProjectBook(),
    p = currentFolder(b);
  const guide = useGeneralGuide();
  const homeEntry = useRef<HTMLDivElement>(null);
  function focusGuide() {
    const input = homeEntry.current?.querySelector("textarea");
    input?.focus({ preventScroll: true });
    input?.scrollIntoView({ block: "nearest" });
  }
  const [panel, show] = useState(""),
    [title, setTitle] = useState(""),
    [goal, setGoal] = useState(""),
    [note, setNote] = useState(""),
    [error, alert] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    void refreshBook();
  }, []);
  const entries = [...(p?.events || [])].reverse();
  const check = entries.find((e) => e.kind === "audit"),
    run = entries.find((e) => e.kind === "run"),
    last = entries[0];
  const continueRun =
    run?.source &&
    !run.done &&
    (!check || entries.indexOf(run) < entries.indexOf(check));
  const step =
    last?.next ||
    last?.summary ||
    p?.goal ||
    "从项目要求开始，先确定业务需求与网络分区。";
  function open(type: string) {
    alert("");
    setTitle(type === "edit" ? p?.title || "" : "");
    setGoal(type === "edit" ? p?.goal || "" : "");
    setNote("");
    show(type);
  }
  async function update(op: string, data: Record<string, string> = {}) {
    if (busy) return;
    lock(true);
    alert("");
    try {
      await changeBook(op, data);
      if (["select", "create", "remove"].includes(op)) onSwitch();
      if (op !== "forget") show("");
    } catch (e: any) {
      alert(e.message);
    } finally {
      lock(false);
    }
  }
  function view(e: Activity) {
    if (e.source && e.kind === "audit") audit(e.source);
    else if (e.source && e.kind === "run") resume(e.source);
    else
      guide(
        undefined,
        "我想继续这个项目。" +
          e.summary +
          (e.next ? " 上次建议 " + e.next : "") +
          " 请给我一个可以动手做的步骤。",
      );
  }
  const issue = error || b.error;
  return (
    <section className="pd" aria-label="我的项目">
      <div className="pdTools">
        <Folder size={19} />
        <select
          aria-label="切换项目"
          value={b.active}
          disabled={busy || b.revision < 0}
          onChange={(e) => update("select", { id: e.target.value })}
        >
          {b.projects.map((v) => (
            <option key={v.id} value={v.id}>
              {v.title}
            </option>
          ))}
          <option value="">临时练习 · 不记入档案</option>
        </select>
        {p && (
          <button
            type="button"
            title="编辑项目名称和目标"
            aria-label="编辑项目"
            onClick={() => open("edit")}
          >
            <PencilLine />
          </button>
        )}
        <button type="button" className="pdNew" onClick={() => open("create")}>
          <FolderPlus />
          新建项目
        </button>
        {p && (
          <button type="button" onClick={() => open("journal")}>
            <History />
            项目档案
          </button>
        )}
        {p && (
          <button type="button" onClick={() => open("note")}>
            <NotebookPen />
            记进度
          </button>
        )}
      </div>
      {issue && !panel && (
        <div role="alert" className="notice">
          {issue}
          <button
            type="button"
            onClick={() => {
              alert("");
              void refreshBook();
            }}
          >
            刷新
          </button>
        </div>
      )}
      {p && (p.goal || last) && (
        <div className="pdResume">
          <div>
            <b>
              {last
                ? (last.next ? "下一步" : names[last.kind]) +
                  " · " +
                  fmt(last.at)
                : "项目目标"}
            </b>
            <ProgressText key={p.id + step} text={step} />
          </div>
          {last && (
            <button type="button" onClick={() => view(last)}>
              {" "}
              {last.kind === "run"
                ? last.done
                  ? "回看复盘"
                  : "继续答辩"
                : last.kind === "audit"
                  ? "查看检查"
                  : "接着问"}{" "}
              <ArrowUpRight />
            </button>
          )}
        </div>
      )}
      <div className="studyHeader">
        <h1>今天想做什么？</h1>
        <LearningPanel
          key={b.active}
          ask={(k) =>
            guide(
              undefined,
              "我想学" + k + "。请从我可能遇到的现象讲起，先教我做第一步。",
            )
          }
        />
      </div>
      <div className="pdSteps pdMentor">
        <button type="button" onClick={focusGuide}>
          <Bot />
          <span>
            <b>教我做项目</b>
            <small>说出要求，或贴一张截图</small>
          </span>
          <ArrowRight />
        </button>
        <button type="button" onClick={() => audit(undefined, true)}>
          <BookOpen />
          <span>
            <b>带我读懂网络</b>
            <small>点一台设备，看它有什么用</small>
          </span>
          <ArrowRight />
        </button>
        <button type="button" onClick={() => audit()}>
          <ListChecks />
          <span>
            <b>帮我检查项目</b>
            <small>找到问题，跟着步骤改</small>
          </span>
          <ArrowRight />
        </button>
        <button
          type="button"
          onClick={() =>
            continueRun
              ? resume(run.source!)
              : practice(check?.canPractice ? check.source : undefined)
          }
        >
          <MessagesSquare />
          <span>
            <b>{continueRun ? "继续模拟答辩" : "陪我练习答辩"}</b>
            <small>
              {continueRun
                ? "接着上次的问题练习"
                : check?.canPractice
                  ? "用刚检查的作品练习"
                  : "从自己熟悉的内容开始"}
            </small>
          </span>
          <ArrowRight />
        </button>
      </div>
      <div ref={homeEntry}>
        <GuideHome key={b.active} />
      </div>
      {(online || continueRun || check?.canPractice) && (
        <div className="studyOther">
          <button type="button" onClick={() => practice()}>
            <BookOpen size={16} />
            {online ? "自选范围练习" : "用新材料练习"}
            <ArrowRight size={15} />
          </button>
        </div>
      )}
      {panel && (
        <Modal
          title={
            (
              {
                create: "新建项目",
                edit: "编辑项目",
                note: "记录项目进度",
                journal: "项目档案",
              } as Record<string, string>
            )[panel]
          }
          close={() => show("")}
          wide={panel === "journal"}
        >
          <div className="pdDialog">
            {issue && (
              <p role="alert" className="notice">
                {issue}
              </p>
            )}
            {(panel === "create" || panel === "edit") && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (title.trim() && !busy)
                    void update(panel, { title, goal });
                }}
              >
                <Field
                  label="项目名称"
                  required
                  value={title}
                  autoFocus
                  maxLength={60}
                  onChange={setTitle}
                  placeholder="例如，医院网络规划与设计"
                />
                <Field
                  label="设计目标与老师的要求"
                  multi
                  maxLength={380}
                  value={goal}
                  onChange={setGoal}
                  placeholder="例如，门诊和住院分区，终端自动获取地址，验证主备切换。"
                />
                <p>
                  请只填写技术要求。指导时会参考目标和近期摘要，单独保存各个项目的进度。
                </p>
                <Btn
                  kind="primary"
                  disabled={!title.trim() || busy}
                  type="submit"
                >
                  {busy ? "正在保存…" : "保存项目"}
                </Btn>
              </form>
            )}
            {panel === "note" && (
              <>
                <Field
                  label="今天完成了什么？下一步做什么？"
                  multi
                  autoFocus
                  maxLength={200}
                  value={note}
                  onChange={setNote}
                  onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
                    if (
                      e.key === "Enter" &&
                      e.ctrlKey &&
                      !e.nativeEvent.isComposing &&
                      !e.repeat &&
                      note.trim()
                    ) {
                      e.preventDefault();
                      void update("note", { text: note });
                    }
                  }}
                  placeholder="例如，已划分 VLAN 30，下一步核对地址池。"
                />
                <p>仅记入个人档案。可按 Ctrl + Enter 保存。</p>
                <Btn
                  kind="primary"
                  disabled={!note.trim() || busy}
                  onClick={() => update("note", { text: note })}
                >
                  保存进度
                </Btn>
              </>
            )}
            {panel === "journal" && p && (
              <>
                <h3>{p.title}</h3>
                {p.goal && <p>{p.goal}</p>}
                <p>
                  保存在{online ? "当前学生账号" : "本机当前 Windows 用户"}
                  下。只记指导摘要，原始聊天和截图不写入档案。新检查优先，历史建议需重新核对。
                </p>
                <div className="pdActions">
                  <Btn onClick={() => open("edit")}>
                    <PencilLine />
                    编辑项目
                  </Btn>
                  <Btn onClick={() => open("note")}>
                    <NotebookPen />
                    记进度
                  </Btn>
                  <Btn onClick={() => void refreshBook()}>
                    <RefreshCw />
                    刷新
                  </Btn>
                </div>
                {check && (
                  <div className="pdLatest">
                    <b>最近检查</b>
                    <p>
                      {check.summary} · 运行记录 {check.proofs || 0} 组
                    </p>
                    {check.comparison && (
                      <p>
                        复查新增 {check.comparison.added} 项，仍存在{" "}
                        {check.comparison.continued} 项，未再检出{" "}
                        {check.comparison.missing} 项。是否修好还要复测。
                      </p>
                    )}
                    <Btn
                      onClick={() => {
                        show("");
                        view(check);
                      }}
                    >
                      <FileText />
                      打开检查
                    </Btn>
                    {check.canPractice && (
                      <Btn
                        onClick={() => {
                          show("");
                          practice(check.source);
                        }}
                      >
                        带入本次作品练习
                      </Btn>
                    )}
                  </div>
                )}
                {run?.topics?.length ? (
                  <p>最近需巩固的知识　{run.topics.join("、")}</p>
                ) : null}
                {p.earlier.length > 0 && (
                  <p>更早讨论过　{p.earlier.join("、")}</p>
                )}
                {!entries.length && (
                  <p>还没有项目记录。首次指导、检查或答辩后会自动生成摘要。</p>
                )}
                {entries.map((e) => (
                  <div className="pdEvent" key={e.key}>
                    <div>
                      <b>
                        {names[e.kind]}
                        {e.kind === "guide" ? " · 待核实" : ""}
                      </b>
                      <small>{fmt(e.at)}</small>
                    </div>
                    <p>{e.summary}</p>
                    {e.next && <p>{e.next}</p>}
                    {e.issues?.map((s, i) => (
                      <p key={i}>
                        {i + 1}. {s}
                      </p>
                    ))}
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          show("");
                          view(e);
                        }}
                      >
                        {e.source ? "查看原记录" : "接着问"} <ArrowUpRight />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            confirm(
                              "从档案中移除这条摘要？原检查和练习记录会保留。",
                            )
                          )
                            void update("forget", { event: e.key });
                        }}
                      >
                        移除摘要
                      </button>
                    </div>
                  </div>
                ))}
                <div className="pdActions">
                  <Btn
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "清空本项目的摘要和进度？原检查、练习记录和项目目标保留。",
                        )
                      )
                        void update("reset");
                    }}
                  >
                    清空项目记忆
                  </Btn>
                  <Btn
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm("删除本项目档案和记忆？原检查和练习记录保留。")
                      )
                        void update("remove");
                    }}
                  >
                    <Trash2 />
                    删除档案
                  </Btn>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}
