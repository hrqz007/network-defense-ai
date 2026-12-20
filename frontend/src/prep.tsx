import { useStudentLearning } from "./studentLearning";
import { EngineeringReview } from "./EngineeringReview";
import { GuideLaunch, ProjectGuide } from "./ProjectGuide";
import { ProjectDesk } from "./ProjectDesk";
import { useProjects, currentProjectId, refreshBook } from "./projectMemory";
import { forgetNames, setDeviceOwner, useGuideProject } from "./packetView";
import React, { useEffect, useState, useRef } from "react";
import {
  ChevronLeft,
  Plus,
  Folder,
  BookOpen,
  PencilLine,
  MessageSquareText,
  Settings2,
  RefreshCw,
  UploadCloud,
  FileText,
  ListChecks,
  Trash2,
  Send,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  X,
  Eye,
  EyeOff,
} from "lucide-react";
import {
  useApp,
  scrollPageTop,
  api,
  Btn,
  Field,
  Drop,
  fileForm,
  Pill,
  Heading,
  Empty,
  Modal,
  fmt,
  find,
} from "./core";
import { ScopePicker, Discussion, Reference } from "./courseScope";
import { auditSelection, bindPracticeNames } from "./auditPractice";
import { Setup, initial, practiceMaterials } from "./setup";
import { Room, Report } from "./practiceRoom";
import "./practice.css";
import "./prep.css";

const marks = {
  waiting: "待教师提问",
  answering: "待学生回答",
  submitted: "待教师点评",
  returned: "待补充",
  reviewed: "已点评",
};
const mode = (t) => (t.mode === "manual" ? "人工预答辩" : "教师指定范围");
const workPath = (id) => "prep/works/" + id;
const label = (d, k) => {
  const c = find(d.curriculum.catalog, k);
  return c ? c.id + " " + c.name : k;
};
const entry = (t, d) => d.works.filter((w) => w.assignment === t.id);
const groupName = (h, t) => find(h.groups, t.group_id)?.name || "";
const nameOf = (h, w) => h.members?.find((m) => m.id === w.student)?.name || "";
function taskInfo(task, d, teacher) {
  const works = entry(task, d);
  const waiting = works.filter((w) => w.status === "waiting").length;
  const submitted = works.filter((w) => w.status === "submitted").length;
  const work = works[0];
  const run = d.runs.find((v) => v.assignment === task.id);
  if (!task.active) return { text: "已暂停", rank: 4 };
  if (teacher)
    return {
      text:
        [waiting && waiting + " 待提问", submitted && submitted + " 待点评"]
          .filter(Boolean)
          .join(" · ") || works.length + " 份作品",
      rank: waiting || submitted ? 0 : 2,
    };
  if (work) {
    const action = {
      answering: "去回答",
      returned: "按点评补充",
      reviewed: "查看点评",
    };
    return {
      text: action[work.status] || marks[work.status],
      rank: ["answering", "returned"].includes(work.status) ? 0 : 3,
    };
  }
  if (task.mode === "manual") return { text: "提交作品", rank: 1 };
  return {
    text: !run ? "开始练习" : run.stage === "done" ? "提交给教师" : "继续练习",
    rank: run ? 0 : 1,
  };
}
function ClassProgress({ h, t, d, openWork }) {
  const [query, search] = useState(""),
    [filter, choose] = useState("");
  const works = new Map(entry(t, d).map((v) => [v.student, v] as const));
  const rows = h.members
    .filter((m) => m.group_id === t.group_id)
    .map((m) => {
      const work: any = works.get(m.id);
      const status = work?.status || "missing";
      return { m, work, status };
    });
  const options = [
    ["", "全部"],
    ...Object.entries(marks),
    ["missing", "尚未提交"],
  ];
  const filtered = rows.filter(
    ({ m, status }) =>
      (!filter || status === filter) &&
      (m.name + " " + m.login)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="panel">
      <div className="sectionHead">
        <h2>班级进度</h2>
        <small>
          {rows.length} 人 · 已交 {rows.filter((r) => r.work).length} 份
        </small>
      </div>
      <div className="prepFilters">
        <input
          type="search"
          aria-label="查找学生"
          placeholder="姓名或用户名"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="筛选提交状态"
          value={filter}
          onChange={(e) => choose(e.target.value)}
        >
          {options.map(([key, name]) => (
            <option key={key} value={key}>
              {name}（
              {key ? rows.filter((r) => r.status === key).length : rows.length}
              ）
            </option>
          ))}
        </select>
      </div>
      {filtered.map(({ m, work, status }) => (
        <button
          className="taskPrep"
          key={m.id}
          disabled={!work}
          onClick={() => openWork(t, work)}
        >
          <span>
            <b>{m.name}</b>
            <small>
              {m.login}
              {work ? " · " + fmt(work.updated) : ""}
            </small>
          </span>
          <Pill
            tone={
              ["submitted", "waiting"].includes(status) && t.active
                ? "amber"
                : "gray"
            }
          >
            {work ? marks[status] : "尚未提交"}
          </Pill>
          {work && <ChevronRight size={16} />}
        </button>
      ))}
      {!filtered.length && (
        <p className="muted">
          {rows.length
            ? "没有符合条件的学生，请调整筛选。"
            : "班级暂无学生，请先导入账号。"}
        </p>
      )}
    </section>
  );
}
function Account({ auth, close, save, providers }: any) {
  const [d, set] = useState(auth.payload()),
    [show, toggle] = useState(false);
  return (
    <Modal title="个人 AI 设置" close={close}>
      <div className="prepForm">
        <p>
          使用自己的服务商和额度。密钥只在本页内存中保留，离开在线预答辩或刷新后清除。请求经课程服务器转发，程序不会把密钥存入数据库。
        </p>
        <Field
          label="服务商"
          options={Object.keys(providers).map((id) => ({
            id,
            name: providers[id].name,
          }))}
          value={d.provider}
          onChange={(provider) => set({ provider, key: "", workspace: "" })}
        />
        <small>
          对话 {providers[d.provider].model}　·　读图{" "}
          {providers[d.provider].vision}
        </small>
        {d.provider === "qwen" && (
          <Field
            label="百炼工作空间 ID（可选）"
            value={d.workspace}
            onChange={(workspace) => set({ ...d, workspace })}
          />
        )}
        <div className="row">
          <Field
            type={show ? "text" : "password"}
            label="API Key"
            autoComplete="off"
            value={d.key}
            onChange={(key) => set({ ...d, key })}
          />
          <Btn
            kind="icon"
            aria-label="切换密钥显示"
            onClick={() => toggle(!show)}
          >
            {show ? <EyeOff /> : <Eye />}
          </Btn>
        </div>
        <div className="sectionHead">
          <Btn
            onClick={() =>
              save({ provider: "deepseek", key: "", workspace: "" })
            }
          >
            清除密钥
          </Btn>
          <Btn
            kind="primary"
            disabled={d.key.trim().length < 6}
            onClick={() => save({ ...d, key: d.key.trim() })}
          >
            本页使用
          </Btn>
        </div>
      </div>
    </Modal>
  );
}
function Create({ d, close, publish }: any) {
  const { h, go } = useApp();
  const groups = h.groups.filter((g) => find(h.courses, g.course)?.owned);
  const [t, edit] = useState<any>({
    name: "",
    group_id: groups[0]?.id || "",
    scope: [],
    mode: "manual",
    rounds: 5,
    instructions: "",
  });
  const prop = (k) => ({
    value: t[k],
    onChange: (v) => edit({ ...t, [k]: v }),
  });
  return (
    <Modal title="发布预答辩" close={close}>
      {!groups.length ? (
        <div>
          <p>先建立课程和教学班，再导入学生账号。</p>
          <Btn onClick={() => go(2)}>课程与任务</Btn>
        </div>
      ) : (
        <div className="prepForm">
          <div className="practiceBranch">
            {[
              ["manual", "人工预答辩"],
              ["scoped", "教师指定范围"],
            ].map(([id, name]) => (
              <button
                key={id}
                aria-pressed={t.mode === id}
                className={t.mode === id ? "on" : ""}
                onClick={() => edit({ ...t, mode: id })}
              >
                {name}
              </button>
            ))}
          </div>
          <small>
            {t.mode === "manual"
              ? "学生上传作品，你逐份下发问题，学生可与个人 AI 讨论并提交回答。"
              : "锁定考察范围和轮数，学生选择练习材料，用自己的 AI 作答训练并主动提交。"}
          </small>
          <Field
            label="教学班"
            options={groups.map((g) => ({
              id: g.id,
              name: find(h.courses, g.course).name + " / " + g.name,
            }))}
            {...prop("group_id")}
          />
          <Field
            label="任务名称"
            placeholder="例如 校园网方案预答辩"
            maxLength={100}
            {...prop("name")}
          />
          <Field
            label="任务说明"
            multi
            placeholder="明确应用情境、需要说明的技术和应提交的证据。"
            maxLength={1500}
            {...prop("instructions")}
          />
          <ScopePicker
            curriculum={d.curriculum}
            scope={t.scope}
            required
            set={(scope) => edit({ ...t, scope })}
          />
          {t.mode === "scoped" && (
            <Field
              label="提问轮数"
              options={[3, 5, 8, 10]}
              value={t.rounds}
              onChange={(n) => edit({ ...t, rounds: +n })}
            />
          )}
          <div className="courseActions">
            <small role="status">
              {!t.name.trim()
                ? "请填写任务名称"
                : !t.scope.length
                  ? "请选择考察范围"
                  : "已选 " + t.scope.length + " 个知识点"}
            </small>
            <Btn
              kind="primary"
              disabled={!t.scope.length || !t.name.trim()}
              onClick={() => publish(t)}
            >
              <Send />
              发布到本班
            </Btn>
          </div>
        </div>
      )}
    </Modal>
  );
}
function Materials({ w, close }: any) {
  return (
    <Modal title="查看作品" wide close={close}>
      <div className="prepForm">
        {w.material.note && <p>{w.material.note}</p>}
        {w.material.files.map((f) => (
          <a
            key={f.id}
            href={"/api/" + workPath(w.id) + "/files/" + f.id}
            download
          >
            {f.name}　下载原件
          </a>
        ))}
        {w.material.blocks.map((b) => (
          <div key={b.id} className="proofBlock">
            <small>
              {w.material.files.find((f) => f.id === b.source)?.name} · {b.loc}
            </small>
            <p>{b.text}</p>
            {b.img && (
              <img
                alt={b.loc}
                loading="lazy"
                src={"/api/" + workPath(w.id) + "/files/" + b.img}
              />
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}
function SubmitFiles({ task, send }: any) {
  const [files, pick] = useState<File[]>([]),
    [note, edit] = useState("");
  const problem =
    files.length > 6
      ? "最多提交 6 个文件，请移除多余文件。"
      : files.some((f) => !f.size || f.size > 25_000_000)
        ? "请移除空文件或超过 25 MB 的文件。"
        : files.reduce((sum, f) => sum + f.size, 0) > 50_000_000
          ? "文件合计超过 50 MB，请减小文件后再交。"
          : files.some(
                (f) =>
                  !/\.(docx|pdf|pptx|xlsx|md|markdown|txt|png|jpg|jpeg|pkt|pkz)$/i.test(
                    f.name,
                  ),
              )
            ? "请移除不支持的文件，压缩包请先解压。"
            : files.length &&
                files.every((f) => /\.(pkt|pkz)$/i.test(f.name)) &&
                !note.trim()
              ? "单交工程时，请写设计说明或另附拓扑截图。"
              : "";
  return (
    <section className="panel prepForm">
      <h2>提交作品</h2>
      {task.instructions.length > 150 ? (
        <details>
          <summary>查看任务说明</summary>
          <p>{task.instructions}</p>
        </details>
      ) : (
        <p>{task.instructions}</p>
      )}
      <Drop files={files} setFiles={pick} />
      <small>最多 6 份，单份 25 MB，合计 50 MB。工程文件只供教师下载。</small>
      <Field
        label="设计说明"
        multi
        value={note}
        maxLength={3000}
        onChange={edit}
      />
      <small>
        提交后负责教师可查看原件和预览。不会自动发送给 AI。请先遮盖敏感信息。
      </small>
      {problem && (
        <small role="status" className="prepIssue">
          {problem}
        </small>
      )}
      <div className="courseActions">
        <small role="status">
          {files.length ? "已选 " + files.length + " 份文件" : "请先选择文件"}
        </small>
        <Btn
          kind="primary"
          disabled={!files.length || !!problem}
          onClick={() => {
            const fd = fileForm(files);
            fd.append("note", note);
            send(fd);
          }}
        >
          <UploadCloud />
          提交作品给教师
        </Btn>
      </div>
    </section>
  );
}
function Author({ w, t, d, update }: any) {
  const blank = { text: "", lesson: t.scope[0] };
  const [qs, write] = useState(w.questions.length ? w.questions : [blank]);
  const duplicate = qs.findIndex(
    (q, i) =>
      q.text.trim() &&
      qs.slice(0, i).some((prev) => prev.text.trim() === q.text.trim()),
  );
  const questionList = useRef<HTMLElement>(null);
  function addQuestion(next) {
    write(next);
    requestAnimationFrame(() => {
      const area =
        questionList.current?.querySelectorAll("textarea")[next.length - 1];
      if (!area) return;
      area.focus({ preventScroll: true });
      area.setSelectionRange(area.value.length, area.value.length);
      area.scrollIntoView({ block: "center" });
    });
  }
  function change(i, patch) {
    write(qs.map((q, n) => (n === i ? { ...q, ...patch } : q)));
  }
  return (
    <div className="prepGrid author">
      <section className="panel proofList">
        <h2>学生作品</h2>
        <p>{w.material.note}</p>
        {w.material.files.map((f) => (
          <a
            key={f.id}
            href={"/api/" + workPath(w.id) + "/files/" + f.id}
            download
          >
            <FileText size={15} /> {f.name}　下载
          </a>
        ))}
        {w.material.blocks.map((b) => (
          <div className="proofBlock" key={b.id}>
            <small>
              {w.material.files.find((f) => f.id === b.source)?.name} · {b.loc}
            </small>
            <p>{b.text}</p>
            {b.img && (
              <a
                href={"/api/" + workPath(w.id) + "/files/" + b.img}
                target="_blank"
                rel="noreferrer"
              >
                <img
                  loading="lazy"
                  alt={b.loc}
                  src={"/api/" + workPath(w.id) + "/files/" + b.img}
                />
              </a>
            )}
            <Btn
              kind="text"
              disabled={qs.length >= 30}
              onClick={() =>
                addQuestion([
                  ...qs.filter((q) => q.text.trim()),
                  {
                    ...blank,
                    text: "结合材料 " + b.id + "（" + b.loc + "），",
                  },
                ])
              }
            >
              引用此处提问
            </Btn>
          </div>
        ))}
      </section>
      <section className="panel prepForm" ref={questionList}>
        <h2>针对作品提问</h2>
        <small>每题关联一个课程知识点。可先保存草稿，一次下发 1–30 题。</small>
        {qs.map((q, i) => (
          <div className="qedit" key={i}>
            <div className="sectionHead">
              <b>第 {i + 1} 题</b>
              <select
                aria-label={"第 " + (i + 1) + " 题知识点"}
                value={q.lesson}
                onChange={(e) => change(i, { lesson: e.target.value })}
              >
                {t.scope.map((k) => (
                  <option value={k} key={k}>
                    {label(d, k)}
                  </option>
                ))}
              </select>
              <Btn
                kind="icon"
                aria-label="删除问题"
                disabled={qs.length === 1}
                onClick={() => write(qs.filter((_, n) => i !== n))}
              >
                <Trash2 />
              </Btn>
            </div>
            <textarea
              aria-label={"问题 " + (i + 1)}
              placeholder="写下针对这份作品的追问…"
              value={q.text}
              maxLength={800}
              onChange={(e) => change(i, { text: e.target.value })}
            />
          </div>
        ))}
        <Btn
          disabled={qs.length >= 30}
          onClick={() => addQuestion([...qs, blank])}
        >
          <Plus />
          添加问题
        </Btn>
        {duplicate >= 0 && (
          <small role="status" className="prepIssue">
            第 {duplicate + 1} 题与前面重复，请合并或改写。
          </small>
        )}
        <div className="actionsPrep courseActions">
          {[false, true].map((send) => (
            <Btn
              key={String(send)}
              kind={send ? "primary" : ""}
              disabled={duplicate >= 0 || qs.some((v) => !v.text.trim())}
              onClick={() => {
                if (
                  !send ||
                  confirm("确认下发全部问题？学生收到后即可开始作答。")
                )
                  update("questions", { questions: qs, send });
              }}
            >
              {send ? "下发全部问题" : "保存问题草稿"}
            </Btn>
          ))}
        </div>
      </section>
    </div>
  );
}
function Review({ w, update, d, t }: any) {
  const [comments, edit] = useState(w.questions.map(() => "")),
    [summary, write] = useState("");
  const submit = (revise) => update("review", { comments, summary, revise });
  return (
    <section className="panel prepForm">
      <h2>{w.status === "submitted" ? "逐题点评" : "问题与回答"}</h2>
      {w.questions.map((q, i) => (
        <div key={i} className="qedit">
          <small>{label(d, q.lesson)}</small>
          <h3>
            {i + 1}. {q.text}
          </h3>
          <p className="submittedAnswer">
            {w.answers[i] || "学生尚未提交回答"}
          </p>
          {w.status === "submitted" && t.active && (
            <Field
              label={"第 " + (i + 1) + " 题点评"}
              multi
              value={comments[i]}
              maxLength={1600}
              onChange={(v) => edit(comments.map((a, j) => (j === i ? v : a)))}
            />
          )}
        </div>
      ))}
      {w.status === "submitted" && t.active && (
        <>
          <Field
            label="总体点评"
            id="prep-overall"
            multi
            value={summary}
            maxLength={2400}
            onChange={write}
          />
          <div className="actionsPrep courseActions">
            {!summary.trim() && (
              <Btn
                kind="text"
                onClick={() => document.getElementById("prep-overall")?.focus()}
              >
                填写总体点评
              </Btn>
            )}
            <Btn disabled={!summary.trim()} onClick={() => submit(true)}>
              退回补充
            </Btn>
            <Btn
              kind="primary"
              disabled={!summary.trim()}
              onClick={() => submit(false)}
            >
              发布最终点评
            </Btn>
          </div>
        </>
      )}
    </section>
  );
}
function Journal({ w }: any) {
  return (
    <>
      {w.journal
        .slice()
        .reverse()
        .map((j, i) => (
          <details
            key={i}
            className="panel reviewPack"
            open={i === 0 && w.status === "reviewed"}
          >
            <summary>
              第 {w.journal.length - i} 次教师点评　·　
              {j.revise ? "请补充后重新提交" : "已完成"}　{fmt(j.at)}
            </summary>
            <p>{j.summary}</p>
            {j.answers.map((a, n) => (
              <div className="proofBlock" key={n}>
                <b>
                  {n + 1}　{w.questions[n].text}
                </b>
                <p>{a}</p>
                <p className="teacherComment">{j.comments[n]}</p>
              </div>
            ))}
          </details>
        ))}
    </>
  );
}
function StudentWork({ w, t, d, auth, update, showFiles, draftPending }: any) {
  const feedback = w.status === "returned" ? w.journal.at(-1) : null;
  const [index, select] = useState(() => {
      const first = feedback
        ? feedback.comments.findIndex((c) => c?.trim())
        : w.questions.findIndex((_, i) => !w.notes[i]?.trim());
      return Math.max(0, first);
    }),
    [a, edit] = useState<string[]>(
      w.questions.map((q, i) => w.notes[i] ?? w.answers[i] ?? ""),
    );
  const item = w.questions[index],
    editable = t.active && ["returned", "answering"].includes(w.status);
  const count = a.filter((v) => v.trim()).length;
  const card = item && find(d.curriculum.catalog, item.lesson);
  const nextMissing = a.findIndex((v, i) => i > index && !v.trim());
  const next = nextMissing >= 0 ? nextMissing : a.findIndex((v) => !v.trim());
  const dirty = a.some(
    (v, i) => v.trim() !== (w.notes[i] ?? w.answers[i] ?? "").trim(),
  );
  useEffect(() => {
    if (!editable || !dirty) return;
    draftPending.current = true;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      draftPending.current = false;
      window.removeEventListener("beforeunload", warn);
    };
  }, [editable, dirty, draftPending]);
  const writing = useRef<HTMLElement>(null);
  function switchQuestion(i: number) {
    select(i);
    requestAnimationFrame(() => {
      writing.current?.focus({ preventScroll: true });
      writing.current?.scrollIntoView({ block: "start" });
    });
  }
  const save = (submit) => {
    if (!submit || confirm("将全部回答提交给教师？个人 AI 讨论不会一同提交。"))
      update("answers", { answers: a, submit });
  };
  return (
    <div className="prepGrid">
      <section className="panel qlist">
        <h2>
          <ListChecks />
          {t.mode === "manual" ? "教师问题" : "任务问题"}
        </h2>
        {w.questions.map((q, i) => (
          <button
            type="button"
            key={i}
            className={i === index ? "selected" : ""}
            aria-current={i === index ? "step" : undefined}
            onClick={() => switchQuestion(i)}
          >
            <b>{String(i + 1).padStart(2, "0")}</b>
            <span>{q.text}</span>
            {a[i]?.trim() && <CheckCircle2 size={15} />}
          </button>
        ))}
        {!item && (
          <p className="muted">作品已交，等待老师下发问题。稍后刷新查看。</p>
        )}
        <hr />
        <h2>
          <Folder />
          我的作品
        </h2>
        <div className="sectionHead">
          <span>{w.material.files[0]?.name || w.material.note || t.name}</span>
          {!!w.material.files.length && (
            <Btn kind="text" onClick={showFiles}>
              查看作品
            </Btn>
          )}
        </div>
        <hr />
        <h2>
          <BookOpen />
          考察范围
        </h2>
        <div className="scopeMini">
          {t.scope.map((k) => (
            <details key={k}>
              <summary>{label(d, k)}</summary>
              <small>{find(d.curriculum.catalog, k)?.source}</small>
            </details>
          ))}
        </div>
      </section>
      <section
        className="panel writing"
        ref={writing}
        tabIndex={-1}
        aria-label={"第 " + (index + 1) + " 题"}
      >
        {!item ? (
          <Empty>等待教师提问</Empty>
        ) : (
          <>
            <div className="sectionHead">
              <span className="wideNumber">第 {index + 1} 题</span>
              <select
                className="compactNumber"
                aria-label="切换题目"
                value={index}
                onChange={(e) => switchQuestion(Number(e.target.value))}
              >
                {w.questions.map((q, i) => (
                  <option key={i} value={i}>
                    第 {i + 1} 题{a[i]?.trim() ? " · 已答" : ""}
                  </option>
                ))}
              </select>
              <small>
                已答 {count} / {a.length} 题
              </small>
            </div>
            <h2>{item.text}</h2>
            {feedback && (
              <aside className="prepFeedback">
                <b>老师请你补充</b>
                <p>{feedback.summary}</p>
                {feedback.comments[index]?.trim() && (
                  <p>本题建议　{feedback.comments[index]}</p>
                )}
              </aside>
            )}
            <details className="courseRef">
              <summary>课程参考　·　{label(d, item.lesson)}</summary>
              <p>{card?.source}</p>
              <small>关键概念　{card?.tags.join(" · ")}</small>
            </details>
            {editable && (
              <details className="prepDiscuss" key={index}>
                <summary>和 AI 讨论本题 · 不随答案提交</summary>
                <Discussion
                  turn={index + 1}
                  route={workPath(w.id) + "/talk/" + index}
                  auth={auth}
                  manual
                  material={w.material}
                />
              </details>
            )}
            <hr />
            <h3>
              <PencilLine />
              我的回答
            </h3>
            {editable ? (
              <>
                <textarea
                  rows={5}
                  maxLength={4000}
                  value={a[index] || ""}
                  aria-label="我的回答"
                  placeholder="结合自己的方案，用自己的话说明设计依据…"
                  onChange={(e) =>
                    edit(a.map((v, i) => (i === index ? e.target.value : v)))
                  }
                />
                <div className="actionsPrep courseActions">
                  <Btn onClick={() => save(false)}>保存草稿</Btn>
                  {next >= 0 && next !== index && (
                    <Btn onClick={() => switchQuestion(next)}>
                      去答第 {next + 1} 题 <ChevronRight />
                    </Btn>
                  )}
                  {feedback && index + 1 < a.length && next < 0 && (
                    <Btn onClick={() => switchQuestion(index + 1)}>
                      下一题 <ChevronRight />
                    </Btn>
                  )}
                  <Btn
                    kind="primary"
                    disabled={count !== a.length}
                    onClick={() => save(true)}
                  >
                    提交全部回答
                  </Btn>
                </div>
                <small role="status">
                  {dirty
                    ? "离开前请保存草稿。"
                    : w.notes.length
                      ? "草稿已保存，仅自己可见。"
                      : "草稿仅自己可见。"}
                  {count < a.length
                    ? "还剩 " + (a.length - count) + " 题。"
                    : "确认后再提交，AI 讨论不会交给老师。"}
                </small>
              </>
            ) : (
              <p className="submittedAnswer">
                {w.answers[index] || "暂未提交"}
              </p>
            )}
            {w.references && <Reference value={w.references[index]} />}
          </>
        )}
      </section>
    </div>
  );
}

function PracticeOnline({
  onGuideProject,
  t,
  d,
  auth,
  prior,
  back,
  submitted,
  linked,
  changeAudit,
}: any) {
  const { h, run, msg } = useApp();
  const study = useStudentLearning();
  const [draft, edit] = useState<any>({
      ...initial,
      difficulty: study.level,
      scope: t?.scope || [],
      limit: t?.rounds || 5,
      topic: t?.name || "",
      ...(!t && !prior && linked),
    }),
    [session, set] = useState<any>(prior),
    [busy, wait] = useState(false),
    [zoom, show] = useState(""),
    [help, guide] = useState(false);
  useEffect(() => {
    onGuideProject(session || draft);
    return () => onGuideProject(undefined);
  }, [session, draft, onGuideProject]);
  function repeatReview(keys) {
    edit({
      ...initial,
      ...auditSelection(session),
      scope: keys,
      difficulty: session.difficulty || initial.difficulty,
      level: session.level,
      limit: session.limit,
    });
    set(null);
    scrollPageTop();
  }
  const studio = {
    ...d,
    locked: !!t,
    demo: h.demo,
    prefix: "prep/",
    repeatGaps: t
      ? undefined
      : (keys: string[]) => {
          if (session?.audit_context?.id) return repeatReview(keys);
          edit({
            ...initial,
            scope: keys,
            difficulty: session?.difficulty || initial.difficulty,
          });
          set(null);
          scrollPageTop();
        },
    auth,
    config: { provider: auth.provider, configured: !!auth.key },
  };
  const root = "prep/runs/";
  const guard = useRef(false);
  async function progress(work) {
    if (guard.current) return;
    guard.current = true;
    wait(true);
    let id = session?.id;
    try {
      let s = await work();
      if (!id) bindPracticeNames(s.id, draft);
      id = s.id;
      set(s);
      if (!["done", "ready"].includes(s.node)) {
        if (s.online && (!auth.key || auth.provider !== s.provider)) {
          auth.configure();
          return;
        }
        s = await api(
          root + s.id + "/continue",
          s.online ? auth.payload() : {},
        );
        set(s);
      }
    } catch (e: any) {
      if (id)
        try {
          set(await api(root + id));
        } catch {}
      msg(e.message);
    } finally {
      wait(false);
      guard.current = false;
      if (!t) void refreshBook();
    }
  }
  function start(online) {
    if (online && !auth.key) {
      auth.configure();
      return;
    }
    progress(() =>
      api(root.slice(0, -1), {
        project_id:
          t ||
          (draft.audit?.project_id &&
            draft.audit.project_id !== currentProjectId())
            ? ""
            : currentProjectId(),
        assignment: t?.id || "",
        provider: auth.provider,
        mode: draft.mode,
        level: draft.level,
        difficulty: draft.difficulty,
        need_topics:
          t ||
          (draft.audit?.project_id &&
            draft.audit.project_id !== currentProjectId())
            ? []
            : study.needs,
        scope: draft.scope,
        limit: draft.limit,
        ...practiceMaterials(draft, online),
        online,
        consent: online,
      }),
    );
  }
  function act(kind, text = "", finish = false, ref = 0) {
    if (
      session.online &&
      kind !== "hint" &&
      kind !== "reveal" &&
      kind !== "difficulty" &&
      (!auth.key || auth.provider !== session.provider)
    ) {
      auth.configure();
      return;
    }
    return progress(() =>
      api(root + session.id + "/action", {
        turn: session.turns.length,
        revision: session.revision || 0,
        kind,
        ...(kind === "difficulty" ? { difficulty: text } : { text }),
        finish,
        ref,
      }),
    );
  }
  const s = session;
  return (
    <div className="studentApp webPractice">
      {!s ? (
        <Setup
          draft={draft}
          changeAudit={() => changeAudit(draft)}
          edit={edit}
          studio={studio}
          start={start}
          busy={busy}
          enlarge={show}
          settings={auth.configure}
          guides={() => guide(true)}
        />
      ) : (
        <>
          <div className="sectionHead">
            <b>{s.project?.title || s.topic}</b>
            <small>
              {s.online
                ? studio.presets[s.provider]?.name
                : s.packet
                  ? "工程自练"
                  : s.audit_context
                    ? "点评自练"
                    : "示例练习"}{" "}
              · {s.level} · {s.limit} 轮
            </small>
          </div>
          {s.node === "ready" ? (
            <Room
              s={s}
              studio={studio}
              act={act}
              busy={busy}
              enlarge={show}
              pending=""
            />
          ) : s.node === "done" ? (
            <>
              {!t && s.audit_context?.id && (
                <Btn onClick={() => repeatReview(s.scope || [])}>
                  <RefreshCw /> 按本次点评再练
                </Btn>
              )}
              {t && (
                <div className="panel sectionHead">
                  <span>
                    提交后教师可查看项目名称、题干和回答。私人讨论和草稿不会提交。
                  </span>
                  <Btn
                    kind="primary"
                    onClick={() => {
                      if (confirm("确认向教师提交本次练习的题目和回答？"))
                        run(async () =>
                          submitted(await api(root + s.id + "/submit", {})),
                        );
                    }}
                  >
                    提交给教师
                  </Btn>
                </div>
              )}
              <Report s={s} studio={studio} enlarge={show} />
            </>
          ) : (
            <div className="panel prepWait">
              <h2>{studio.nodes[s.node]}</h2>
              <p>
                {busy
                  ? "正在按当前范围处理，离开后可从记录继续。"
                  : s.error || "已保留当前进度"}
              </p>
              {!busy && (
                <Btn
                  kind="primary"
                  onClick={() => progress(() => api(root + s.id))}
                >
                  从本步继续
                </Btn>
              )}
            </div>
          )}
        </>
      )}
      {help && (
        <Modal title="项目指南" close={() => guide(false)}>
          {d.guides.map((g) => (
            <div className="proofBlock" key={g.title}>
              <b>{g.title}</b>
              <p>{g.goal}</p>
              <Btn
                kind="text"
                onClick={() => {
                  edit({ ...draft, topic: g.title });
                  guide(false);
                }}
              >
                选此方向
              </Btn>
            </div>
          ))}
        </Modal>
      )}
      {zoom && (
        <Modal title="材料预览" close={() => show("")} wide>
          <img style={{ maxWidth: "100%" }} src={zoom} alt="作品预览" />
        </Modal>
      )}
    </div>
  );
}

export default function Prep() {
  const { h, role, run, msg, go, state, draftPending } = useApp();
  const [guideProject, setGuideProject] = useState<any>();
  const currentGuide = useGuideProject(guideProject);
  useEffect(
    () => setDeviceOwner(h.user.id || h.user.login),
    [h.user.id, h.user.login],
  );
  const teacher = role === "teacher";
  useProjects(teacher ? "" : h.user.id || h.user.login, true);
  const [readingFirst, setReadingFirst] = useState(false);
  const [auditId, targetAudit] = useState("");
  const [d, set] = useState<any>(),
    [page, nav] = useState("home"),
    [newId, prepare] = useState(0),
    [id, pick] = useState(""),
    [w, put] = useState<any>(),
    [prior, replay] = useState<any>(),
    [linked, linkAudit] = useState<any>(),
    [reviewList, browse] = useState(false),
    [create, compose] = useState(false),
    [files, show] = useState(false),
    [settings, configure] = useState(false);
  const [key, keep] = useState({
    provider: "deepseek",
    key: "",
    workspace: "",
  });
  const auth = { ...key, payload: () => key, configure: () => configure(true) };
  const refresh = async () => {
    const data = await api("prep/desk");
    set(data);
    return data;
  };
  useEffect(() => {
    put(null);
    pick("");
    replay(null);
    linkAudit(null);
    browse(false);
    show(false);
    configure(false);
    compose(teacher && state.jump === "publish");
    if (state.jump === "new") prepare((id) => id + 1);
    nav(!teacher && state.jump === "new" ? "practice" : "home");
    let active = true;
    run(
      async () => {
        await refresh();
        if (active && ["tasks", "history"].includes(state.jump)) {
          requestAnimationFrame(() =>
            document
              .getElementById("prep-" + state.jump)
              ?.scrollIntoView({ block: "start" }),
          );
        }
      },
      "",
      false,
    );
    return () => {
      active = false;
    };
  }, [state]);
  if (!d) return <Empty>正在打开在线预答辩…</Empty>;
  const t = find(d.tasks, id);
  const back = () => {
    if (draftPending.current && !confirm("回答还未保存，确定放弃修改并返回？"))
      return;
    setReadingFirst(false);
    targetAudit("");
    put(null);
    pick("");
    replay(null);
    linkAudit(null);
    browse(false);
    nav("home");
    scrollPageTop();
    run(refresh, "", false);
  };
  function enter(task, work?, tab = "task") {
    pick(task?.id || "");
    put(work);
    nav(tab);
    scrollPageTop();
  }
  const openWork = (task, v) =>
    run(async () => enter(task, await api(workPath(v.id))));
  function practice(task, r?) {
    run(async () => {
      replay(r ? await api("prep/runs/" + r.id) : null);
      enter(task, null, "practice");
    });
  }
  function access(task) {
    return run(async () => {
      const fresh = await refresh();
      const latest = find(fresh.tasks, task.id);
      if (!latest) return msg("当前课程已更新。");
      if (teacher) return enter(latest);
      const work = entry(latest, fresh)[0];
      if (work) return enter(latest, await api(workPath(work.id)));
      if (!latest.active) return msg("教师已暂停本次任务。");
      if (latest.mode === "scoped") {
        const r = fresh.runs.find((v) => v.assignment === latest.id);
        replay(r ? await api("prep/runs/" + r.id) : null);
        return enter(latest, null, "practice");
      }
      enter(latest);
    });
  }
  async function updated(v, keepPosition = false) {
    put(v);
    show(false);
    await refresh();
    if (!keepPosition) scrollPageTop();
  }
  function update(op, x) {
    run(
      async () =>
        updated(
          await api(workPath(w.id) + "/" + op, { ...x, revision: w.revision }),
          (op === "answers" && !x.submit) || (op === "questions" && !x.send),
        ),
      op === "answers" && !x.submit ? "草稿已保存" : "已保存",
    );
  }
  const current = d.works.find((row) => row.id === w?.id);
  const individual = d.runs.filter((r) => !r.assignment);
  const tasks = d.tasks
    .map((task) => ({ task, ...taskInfo(task, d, teacher) }))
    .sort((a, b) => a.rank - b.rank);
  const pendingTasks = tasks.filter((t) => t.rank < 2).length;
  return (
    <ProjectGuide
      key={h.user.id || h.user.login}
      project={currentGuide}
      config={{ provider: key.provider, configured: !!key.key }}
      presets={d.presets}
      configure={auth.configure}
      configuring={settings}
      auth={auth}
      disabled={teacher}
    >
      <div className={"prep prep-" + page}>
        {page !== "home" && (
          <Btn
            kind="text"
            onClick={() => {
              if (teacher && w) {
                put(null);
                scrollPageTop();
                run(refresh, "", false);
              } else back();
            }}
          >
            <ChevronLeft />
            {teacher && w ? "返回作品列表" : "全部任务"}
          </Btn>
        )}
        <Heading
          title={
            page === "audit"
              ? "网络工程点评"
              : t
                ? t.name
                : page === "practice"
                  ? "自主练习"
                  : "在线预答辩"
          }
          sub={
            page === "audit"
              ? "对照工程和设计报告，核实课堂重点。"
              : t
                ? [
                    mode(t),
                    groupName(h, t),
                    teacher && w ? nameOf(h, w) : "",
                    current ? marks[current.status] : "",
                  ]
                    .filter(Boolean)
                    .join("　·　")
                : page === "practice" && (linked?.audit || prior?.audit_context)
                  ? "从自己的点评记录开始练习，练习结果仅自己可见。"
                  : teacher
                    ? "按教学班发布任务，查看作品、提问和点评。"
                    : "平时自选范围练习，或完成教师发布的任务。"
          }
        >
          {page !== "practice" && page !== "audit" && (
            <Btn
              onClick={() =>
                run(async () => {
                  await refresh();
                  if (w) put(await api(workPath(w.id)));
                })
              }
            >
              <RefreshCw />
              刷新
            </Btn>
          )}
          {!teacher && page === "home" && pendingTasks > 0 && (
            <Btn
              kind="primary"
              onClick={() =>
                document
                  .getElementById("prep-tasks")
                  ?.scrollIntoView({ block: "start" })
              }
            >
              <ListChecks />
              待办任务 {pendingTasks}
            </Btn>
          )}
          {teacher && page === "home" && (
            <Btn kind="primary" onClick={() => compose(true)}>
              <Plus />
              发布预答辩
            </Btn>
          )}
          {teacher && page === "home" && (
            <Btn onClick={() => enter(null, null, "audit")}>工程点评</Btn>
          )}
          {!teacher && <GuideLaunch />}
          {(!teacher || page === "audit") && (
            <Btn onClick={auth.configure}>
              <Settings2 />
              {key.key ? d.presets[key.provider].name + " · " : ""}AI 设置
            </Btn>
          )}
        </Heading>
        {page === "audit" && (
          <section className="studentApp">
            <EngineeringReview
              readingFirst={readingFirst}
              initialId={auditId}
              onGuideProject={setGuideProject}
              prefix="prep/"
              initialHistory={reviewList}
              practice={
                teacher
                  ? undefined
                  : (v) => {
                      replay(null);
                      linkAudit({ ...linked, ...auditSelection(v), scope: [] });
                      enter(null, null, "practice");
                    }
              }
              teacher={teacher}
              configured={!!key.key}
              settings={auth.configure}
              auth={auth}
            />
          </section>
        )}
        {page === "home" && (
          <>
            {!teacher && (
              <ProjectDesk
                online
                audit={(id, reading) => {
                  setReadingFirst(!!reading);
                  targetAudit(id || "");
                  enter(null, null, "audit");
                }}
                resume={(id) => practice(null, { id })}
                practice={(id) => {
                  if (!id) return practice(null);
                  run(async () => {
                    const v = await api("prep/audits/" + id);
                    replay(null);
                    linkAudit(auditSelection(v));
                    enter(null, null, "practice");
                  });
                }}
                onSwitch={() => {
                  replay(null);
                  linkAudit(null);
                  setGuideProject(undefined);
                }}
              />
            )}
            <section className="panel" id="prep-tasks">
              <div className="sectionHead">
                <h2>
                  <ListChecks />
                  {teacher ? "已发布任务" : "教师任务"}
                </h2>
                {teacher && (
                  <Btn kind="text" onClick={() => go(2)}>
                    班级与账号 <ChevronRight />
                  </Btn>
                )}
              </div>
              {!d.tasks.length && (
                <Empty>
                  {teacher
                    ? "先发布一次预答辩任务。"
                    : "暂无教师任务，可以先自主练习。"}
                </Empty>
              )}
              {tasks.map(({ task, text, rank }) => {
                return (
                  <button
                    key={task.id}
                    className="taskPrep"
                    onClick={() => access(task)}
                  >
                    <span>
                      <b>{task.name}</b>
                      <small>
                        {mode(task)} · {groupName(h, task)} ·{" "}
                        {task.scope.length} 个知识点 · {fmt(task.created)}
                      </small>
                    </span>
                    <Pill
                      tone={rank < 2 ? "amber" : task.active ? "blue" : "gray"}
                    >
                      {text}
                    </Pill>
                    <ChevronRight size={17} />
                  </button>
                );
              })}
            </section>
            {!teacher && (
              <section className="panel" id="prep-history">
                <h2>
                  <BookOpen />
                  个人练习记录
                </h2>
                {!individual.length && (
                  <p className="muted">
                    完成第一轮练习后，可在这里查看或继续。
                  </p>
                )}
                {individual.map((r) => (
                  <div className="sectionHead" key={r.id}>
                    <button
                      className="taskPrep"
                      onClick={() => practice(null, r)}
                    >
                      <span>
                        <b>{r.title_text}</b>
                        <small>
                          {r.progress} 轮 · {fmt(r.updated)}
                        </small>
                      </span>
                      <span>
                        {r.stage === "done" ? "查看复盘" : "继续练习"}
                      </span>
                      <ChevronRight size={16} />
                    </button>
                    <Btn
                      kind="icon"
                      aria-label="删除个人练习"
                      onClick={() => {
                        if (confirm("删除本次自主练习和记忆？"))
                          run(async () => {
                            await api("prep/runs/" + r.id, undefined, "DELETE");
                            forgetNames(r.id);
                            await Promise.all([refresh(), refreshBook()]);
                          });
                      }}
                    >
                      <Trash2 />
                    </Btn>
                  </div>
                ))}
              </section>
            )}
          </>
        )}
        {page === "practice" && (
          <>
            {t && <p className="taskDesc">{t.instructions}</p>}
            <PracticeOnline
              onGuideProject={setGuideProject}
              key={prior?.id || t?.id || "self-" + newId}
              {...{ d, t, auth, prior, back, linked }}
              changeAudit={({ level, limit, difficulty }) => {
                setReadingFirst(false);
                targetAudit("");
                linkAudit({ level, limit, difficulty });
                browse(true);
                replay(null);
                enter(null, null, "audit");
              }}
              submitted={(v) => {
                enter(t, v);
                refresh();
              }}
            />
          </>
        )}
        {page === "task" && t && (
          <>
            {!t.active && <p className="notice">任务已暂停，仅供查阅。</p>}
            {teacher && !w && (
              <>
                <section className="panel">
                  <div className="sectionHead">
                    <h2>任务要求</h2>
                    <Btn
                      onClick={() =>
                        run(async () => {
                          await api("prep/tasks/" + id + "/active", {
                            active: !t.active,
                          });
                          await refresh();
                        })
                      }
                    >
                      {t.active ? "暂停任务" : "重新开放"}
                    </Btn>
                  </div>
                  <details>
                    <summary>
                      查看说明与考察范围 · {t.scope.length} 个知识点
                    </summary>
                    <p>{t.instructions || "按题目要求逐项说明。"}</p>
                    <ScopePicker
                      locked
                      curriculum={d.curriculum}
                      scope={t.scope}
                    />
                  </details>
                </section>
                <ClassProgress key={t.id} {...{ h, t, d, openWork }} />
              </>
            )}
            {!teacher && !w && t.active && (
              <SubmitFiles
                task={t}
                send={(fd) =>
                  run(
                    async () =>
                      updated(await api("prep/tasks/" + id + "/upload", fd)),
                    "作品已提交",
                  )
                }
              />
            )}
            {w && (
              <>
                <Journal w={w} />
                {teacher ? (
                  <>
                    {w.status === "waiting" && t.active ? (
                      <Author {...{ w, t, d, update }} />
                    ) : (
                      <>
                        {!!w.material.files?.length && (
                          <Btn onClick={() => show(true)}>查看作品</Btn>
                        )}
                        <Review
                          key={w.id + w.status}
                          {...{ w, t, d, update }}
                        />
                      </>
                    )}
                  </>
                ) : (
                  <StudentWork
                    key={w.id + w.status + String(w.questions.length)}
                    {...{ w, t, d, auth, update }}
                    draftPending={draftPending}
                    showFiles={() => show(true)}
                  />
                )}
              </>
            )}
          </>
        )}
        {files && <Materials w={w} close={() => show(false)} />}
        {settings && (
          <Account
            auth={auth}
            providers={d.presets}
            save={(x) => {
              keep(x);
              configure(false);
            }}
            close={() => configure(false)}
          />
        )}
        {create && (
          <Create
            d={d}
            close={() => compose(false)}
            publish={(x) =>
              run(async () => {
                await api("prep/tasks", x);
                await refresh();
                compose(false);
              }, "已发布")
            }
          />
        )}
      </div>
    </ProjectGuide>
  );
}
