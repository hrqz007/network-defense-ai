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
  Library,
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
import { Setup, initial } from "./setup";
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
          <Btn
            kind="primary"
            disabled={!t.scope.length || !t.name.trim()}
            onClick={() => publish(t)}
          >
            <Send />
            发布到本班
          </Btn>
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
  return (
    <section className="panel prepForm">
      <h2>提交作品</h2>
      <p>{task.instructions}</p>
      <Drop files={files} setFiles={pick} />
      <small>
        最多 6 份，共 50 MB。支持 Word、PDF、PPT、Excel、文本、PNG、JPG。Packet
        Tracer 工程仅归档，请另附拓扑截图或说明。
      </small>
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
      <Btn
        kind="primary"
        disabled={!files.length || files.length > 6}
        onClick={() => {
          const fd = fileForm(files);
          fd.append("note", note);
          send(fd);
        }}
      >
        <UploadCloud />
        提交作品给教师
      </Btn>
    </section>
  );
}
function Author({ w, t, d, update }: any) {
  const blank = { text: "", lesson: t.scope[0] };
  const [qs, write] = useState(w.questions.length ? w.questions : [blank]);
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
                write([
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
      <section className="panel prepForm">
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
        <Btn disabled={qs.length >= 30} onClick={() => write([...qs, blank])}>
          <Plus />
          添加问题
        </Btn>
        <div className="actionsPrep">
          {[false, true].map((send) => (
            <Btn
              key={String(send)}
              kind={send ? "primary" : ""}
              disabled={qs.some((v) => !v.text.trim())}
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
            multi
            value={summary}
            maxLength={2400}
            onChange={write}
          />
          <div className="actionsPrep">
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
          <details key={i} className="panel reviewPack" open={i === 0}>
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
function StudentWork({ w, t, d, auth, update, showFiles }: any) {
  const [index, select] = useState(0),
    [a, edit] = useState<string[]>(
      w.questions.map((q, i) => w.notes[i] ?? w.answers[i] ?? ""),
    );
  const item = w.questions[index],
    editable = t.active && ["returned", "answering"].includes(w.status);
  const count = a.filter((v) => v.trim()).length;
  const card = item && find(d.curriculum.catalog, item.lesson);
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
            onClick={() => {
              select(i);
              if (innerWidth < 900)
                document
                  .querySelector(".writing")
                  ?.scrollIntoView({ block: "start" });
            }}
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
      <section className="panel writing">
        {!item ? (
          <Empty>等待教师提问</Empty>
        ) : (
          <>
            <div className="sectionHead">
              <span>第 {index + 1} 题</span>
              <small>
                已答 {count} / {a.length} 题
              </small>
            </div>
            <h2>{item.text}</h2>
            <details className="courseRef">
              <summary>课程参考　·　{label(d, item.lesson)}</summary>
              <p>{card?.source}</p>
              <small>关键概念　{card?.tags.join(" · ")}</small>
            </details>
            {editable && (
              <Discussion
                key={index}
                turn={index + 1}
                route={workPath(w.id) + "/talk/" + index}
                auth={auth}
                manual
                material={w.material}
              />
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
                <div className="actionsPrep">
                  <Btn onClick={() => save(false)}>保存草稿</Btn>
                  <Btn
                    kind="primary"
                    disabled={count !== a.length}
                    onClick={() => save(true)}
                  >
                    提交全部回答
                  </Btn>
                </div>
                <small>草稿仅自己可见，离开本页前请保存。</small>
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

function PracticeOnline({ t, d, auth, prior, back, submitted }: any) {
  const { h, run, msg } = useApp();
  const [draft, edit] = useState<any>({
      ...initial,
      scope: t?.scope || [],
      limit: t?.rounds || 5,
      topic: t?.name || "",
    }),
    [session, set] = useState<any>(prior),
    [busy, wait] = useState(false),
    [zoom, show] = useState(""),
    [help, guide] = useState(false);
  const studio = {
    ...d,
    locked: !!t,
    demo: h.demo,
    prefix: "prep/",
    repeatGaps: t
      ? undefined
      : (keys: string[]) => {
          edit({ ...initial, scope: keys });
          set(null);
          window.scrollTo(0, 0);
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
    }
  }
  function start(online) {
    if (online && !auth.key) {
      auth.configure();
      return;
    }
    progress(() =>
      api(root.slice(0, -1), {
        assignment: t?.id || "",
        provider: auth.provider,
        mode: draft.mode,
        level: draft.level,
        scope: draft.scope,
        topic: draft.topic,
        limit: draft.limit,
        text: draft.text,
        images: online
          ? draft.pictures.filter((p) => p.selected).map((p) => p.url)
          : [],
        online,
        consent: online,
      }),
    );
  }
  function act(kind, text = "", finish = false, ref = 0) {
    if (
      session.online &&
      kind !== "hint" &&
      (!auth.key || auth.provider !== session.provider)
    ) {
      auth.configure();
      return;
    }
    return progress(() =>
      api(root + session.id + "/action", {
        turn: session.turns.length,
        kind,
        text,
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
              {s.online ? studio.presets[s.provider]?.name : "示例练习"} ·{" "}
              {s.level} · {s.limit} 轮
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
  const { h, role, run, msg, go, state } = useApp();
  const teacher = role === "teacher";
  const [d, set] = useState<any>(),
    [page, nav] = useState("home"),
    [newId, prepare] = useState(0),
    [id, pick] = useState(""),
    [w, put] = useState<any>(),
    [prior, replay] = useState<any>(),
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
    put(null);
    pick("");
    replay(null);
    nav("home");
    run(refresh, "", false);
  };
  function enter(task, work?, tab = "task") {
    pick(task?.id || "");
    put(work);
    nav(tab);
    window.scrollTo(0, 0);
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
  async function updated(v) {
    put(v);
    show(false);
    await refresh();
    window.scrollTo(0, 0);
  }
  function update(op, x) {
    run(
      async () =>
        updated(
          await api(workPath(w.id) + "/" + op, { ...x, revision: w.revision }),
        ),
      op === "answers" && !x.submit ? "草稿已保存" : "已保存",
    );
  }
  const current = d.works.find((row) => row.id === w?.id);
  const individual = d.runs.filter((r) => !r.assignment);
  return (
    <div className="prep">
      {page !== "home" && (
        <Btn
          kind="text"
          onClick={() => {
            if (teacher && w) {
              put(null);
              run(refresh, "", false);
            } else back();
          }}
        >
          <ChevronLeft />
          {teacher && w ? "返回作品列表" : "全部任务"}
        </Btn>
      )}
      <Heading
        title={t ? t.name : page === "practice" ? "自主练习" : "在线预答辩"}
        sub={
          t
            ? [
                mode(t),
                groupName(h, t),
                teacher && w ? nameOf(h, w) : "",
                current ? marks[current.status] : "",
              ]
                .filter(Boolean)
                .join("　·　")
            : teacher
              ? "按教学班发布任务，查看作品、提问和点评。"
              : "平时自选范围练习，或完成教师发布的任务。"
        }
      >
        {page !== "practice" && (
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
        {teacher && page === "home" && (
          <Btn kind="primary" onClick={() => compose(true)}>
            <Plus />
            发布预答辩
          </Btn>
        )}
        {!teacher && (
          <Btn onClick={auth.configure}>
            <Settings2 />
            {key.key ? d.presets[key.provider].name + " · " : ""}AI 设置
          </Btn>
        )}
      </Heading>
      {page === "home" && (
        <>
          {!teacher && (
            <section className="panel freePrep">
              <div>
                <h2>
                  <Library />
                  自主练习
                </h2>
                <p>自由选择章节、实验或项目答辩，记录只在个人账户显示。</p>
              </div>
              <Btn kind="primary" onClick={() => practice(null)}>
                自选范围练习 <ArrowRight />
              </Btn>
            </section>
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
            {d.tasks.map((task) => {
              const a = entry(task, d),
                n = a.filter((r) => r.status === "submitted").length;
              return (
                <button
                  key={task.id}
                  className="taskPrep"
                  onClick={() => access(task)}
                >
                  <span>
                    <b>{task.name}</b>
                    <small>
                      {mode(task)} · {groupName(h, task)} · {task.scope.length}{" "}
                      个知识点 · {fmt(task.created)}
                    </small>
                  </span>
                  <Pill tone={task.active ? "blue" : "amber"}>
                    {!task.active
                      ? "已暂停"
                      : teacher
                        ? a.length + " 份 · " + n + " 待点评"
                        : a.length
                          ? marks[a[0].status]
                          : task.mode === "manual"
                            ? "提交作品"
                            : "开始练习"}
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
                <p className="muted">完成第一轮练习后，可在这里查看或继续。</p>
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
                    <span>{r.stage === "done" ? "查看复盘" : "继续练习"}</span>
                    <ChevronRight size={16} />
                  </button>
                  <Btn
                    kind="icon"
                    aria-label="删除个人练习"
                    onClick={() => {
                      if (confirm("删除本次自主练习和记忆？"))
                        run(async () => {
                          await api("prep/runs/" + r.id, undefined, "DELETE");
                          await refresh();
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
            key={prior?.id || t?.id || "self-" + newId}
            {...{ d, t, auth, prior, back }}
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
                <p>{t.instructions || "按题目要求逐项说明。"}</p>
                <ScopePicker locked curriculum={d.curriculum} scope={t.scope} />
              </section>
              <section className="panel">
                <h2>班级进度</h2>
                {h.members
                  .filter((m) => m.group_id === t.group_id)
                  .map((m) => {
                    const r = entry(t, d).find((v) => v.student === m.id);
                    return (
                      <button
                        className="taskPrep"
                        key={m.id}
                        disabled={!r}
                        onClick={() => openWork(t, r)}
                      >
                        <span>
                          <b>{m.name}</b>
                          <small>
                            {m.login}
                            {r ? " · " + fmt(r.updated) : ""}
                          </small>
                        </span>
                        <Pill>{r ? marks[r.status] : "尚未提交"}</Pill>
                        {r && <ChevronRight size={16} />}
                      </button>
                    );
                  })}
              </section>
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
                      <Review key={w.id + w.status} {...{ w, t, d, update }} />
                    </>
                  )}
                </>
              ) : (
                <StudentWork
                  key={w.id + w.status + String(w.questions.length)}
                  {...{ w, t, d, auth, update }}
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
  );
}
