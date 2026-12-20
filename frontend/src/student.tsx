import React, { useState, useEffect, useRef } from "react";
import {
  api,
  useApp,
  Btn,
  Field,
  Modal,
  Drop,
  fileForm,
  Heading,
  Pill,
  Info,
  Downloads,
  Links,
  Empty,
  find,
  Next,
  fmt,
  feedbackKeys,
  scoreNames,
  Bar,
} from "./core";
import {
  ZoomIn,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  FileText,
  Send,
  Mic,
  Clock3,
  Paperclip,
  Save,
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  ScanSearch,
  SquarePen,
  MapPin,
  MessagesSquare,
  BookOpen,
  RotateCcw,
} from "lucide-react";
function useLoad(path: string) {
  const { run } = useApp(),
    [v, set] = useState<any>();
  useEffect(() => {
    let ok = true;
    if (path)
      run(
        async () => {
          const r = await api(path);
          if (ok) set(r);
        },
        "",
        false,
      );
    return () => {
      ok = false;
    };
  }, [path]);
  return [v, set];
}
function Photo({ id }: any) {
  const [big, set] = useState(false);
  return (
    <>
      <button className="photo" onClick={() => set(true)}>
        <img loading="lazy" src={"/api/assets/" + id} alt="材料预览" />
        <ZoomIn />
      </button>
      {big && (
        <Modal close={() => set(false)} title="证据原图预览" wide>
          <div className="zoom">
            <img src={"/api/assets/" + id} alt="放大图" />
          </div>
        </Modal>
      )}
    </>
  );
}
function DocumentView({ p, refId, select, images, toggle }: any) {
  const b = p.blocks[refId - 1] || p.blocks[0],
    source = find(p.files, b.source);
  return (
    <section className="panel doc">
      <div className="sectionHead">
        <h2>
          <FileText />
          方案材料 · V{p.version}
        </h2>
        <small>
          {b.id} / {p.blocks.length}
        </small>
      </div>
      <div className="pager">
        <Btn
          kind="icon"
          aria-label="上一处"
          disabled={b.id === 1}
          onClick={() => select(b.id - 1)}
        >
          <ChevronLeft />
        </Btn>
        <select
          value={b.id}
          aria-label="定位到原文"
          onChange={(e) => select(Number(e.target.value))}
        >
          {p.blocks.map((item) => (
            <option key={item.id} value={item.id}>
              {item.id}　{item.loc} · {item.text.slice(0, 18)}
            </option>
          ))}
        </select>
        <Btn
          kind="icon"
          aria-label="下一处"
          disabled={b.id === p.blocks.length}
          onClick={() => select(b.id + 1)}
        >
          <ChevronRight />
        </Btn>
      </div>
      <div className="docBody" key={b.id}>
        <small>{source?.name}</small>
        {p.blocks
          .filter(
            (v) => v.source === b.source && v.id >= b.id && v.id <= b.id + 4,
          )
          .map((x) => (
            <div
              key={x.id}
              className={"fragment " + (x.id === b.id ? "target" : "")}
            >
              <button onClick={() => select(x.id)}>
                <MapPin />
                {x.loc} · 材料 {x.id}
              </button>
              {x.img && <Photo id={x.img} />}
              {x.img && toggle && (
                <Field
                  check
                  label="图像已脱敏，允许视觉解析"
                  value={images.includes(x.img)}
                  onChange={(val) =>
                    toggle(
                      val
                        ? [...images, x.img]
                        : images.filter((n) => n !== x.img),
                    )
                  }
                />
              )}
              <p>{x.text}</p>
            </div>
          ))}
      </div>
      <Links files={p.files} />
    </section>
  );
}
export function Submit() {
  const { t, h, run, go, state, refresh } = useApp();
  const plans = h.plans.filter((v) => v.task === t?.id);
  const [scenario, set] = useState(
      state.scenario ||
        plans[0]?.scenario ||
        Object.keys(t?.scenarios || {})[0],
    ),
    [files, setFiles] = useState<File[]>([]);
  const id = state.p || (!state.new && plans[0]?.id);
  if (!t) return <Empty>暂无任务</Empty>;
  if (id) return <Confirmation id={id} />;
  async function upload() {
    const form = fileForm(files);
    form.append("scenario", scenario);
    const p = await api("tasks/" + t.id + "/plans", form);
    await refresh();
    go(1, { p: p.id });
  }
  return (
    <>
      <Heading title="提交网络规划方案" sub={t.name}>
        {plans.length > 0 && (
          <Btn onClick={() => go(1, { p: plans[0].id })}>查看历史版本</Btn>
        )}
      </Heading>
      <div className="split">
        <section className="panel">
          <Field
            label="选择建设场景"
            options={Object.entries(t.scenarios).map(([id, v]: any) => ({
              id,
              name: v.title,
            }))}
            value={scenario}
            onChange={set}
          />
          <Drop files={files} setFiles={setFiles} />
          <p className="muted">
            单个文件不超过 25 MB，合计不超过 50
            MB。请将工程文件与方案、对应拓扑或模拟截图一起提交。PKT、PKZ
            仅保存，系统不会读取工程内容。
          </p>
          <p className="notice">
            上传前移除姓名、学号、真实网络地址和账号信息。只使用教学参数，截图请检查边角与窗口标题。
          </p>
          <div className="courseActions">
            <small role="status">
              {files.length
                ? "已选 " + files.length + " 份文件"
                : "请先选择文件"}
            </small>
            <Next disabled={!files.length} onClick={() => run(upload)}>
              上传并解析
            </Next>
          </div>
        </section>
        <section className="panel">
          <h2>场景说明</h2>
          <Info x={t.scenarios[scenario]} />
        </section>
      </div>
    </>
  );
}
function Confirmation({ id }) {
  const { t, h, go, run, refresh } = useApp(),
    [p, set] = useLoad("plans/" + id),
    [refId, select] = useState(1),
    [images, toggle] = useState<string[]>([]);
  if (!p) return <Empty>读取方案中…</Empty>;
  const modify = (i, k, v) =>
    set({
      ...p,
      fields: p.fields.map((f, j) => (i === j ? { ...f, [k]: v } : f)),
    });
  return (
    <>
      <Heading
        title={p.confirmed ? "已确认的方案" : "核对方案解析"}
        sub={t.scenarios[p.scenario].title + " · " + fmt(p.created)}
      >
        <select
          value={id}
          aria-label="方案版本"
          onChange={(e) => go(1, { p: e.target.value })}
        >
          {h.plans
            .filter((v) => v.task === t.id)
            .map((x) => (
              <option key={x.id} value={x.id}>
                版本 V{x.version}
              </option>
            ))}
        </select>
        {t.policy.multiple && (!p.confirmed || t.policy.revise) && (
          <Btn onClick={() => go(1, { new: true, scenario: p.scenario })}>
            提交新版本
          </Btn>
        )}
        {p.confirmed ? (
          <Next onClick={() => go(2, { p: id })}>进入答辩室</Next>
        ) : (
          <>
            <Btn
              onClick={() =>
                confirm(
                  "确认方案文本已脱敏？解析将替换当前未保存的编辑。正式环境中的图片仅可由教师审核发送。",
                ) &&
                run(
                  async () =>
                    set({
                      ...p,
                      fields: await api("plans/" + id + "/analyze", {
                        approved: true,
                        images,
                      }),
                    }),
                  "解析完成，请逐项核对",
                )
              }
            >
              <ScanSearch />
              辅助解析
            </Btn>
            <Btn
              kind="primary"
              onClick={() =>
                confirm("确认后本版本冻结，后续修改需另交新版本。") &&
                run(async () => {
                  await api("plans/" + id + "/confirm", { fields: p.fields });
                  set({ ...p, confirmed: true });
                  await refresh();
                }, "已确认方案")
              }
            >
              确认并锁定
            </Btn>
          </>
        )}
      </Heading>
      <div className="split room">
        <DocumentView
          {...{
            p,
            refId,
            select,
            images,
            toggle: h.demo && !p.confirmed ? toggle : null,
          }}
        />
        <section className="panel fields">
          <div className="sectionHead">
            <h2>方案要点</h2>
            <Pill>{p.fields.length} 项</Pill>
          </div>
          <p className="muted">
            选择要点查看对应原文。可补充或纠正提取结果，引用编号对应左侧材料。
            {h.demo
              ? "模拟服务只使用规则提取，不识别图像语义。"
              : "需要图像解析时请先联系教师审核。"}
          </p>
          {p.fields.map((f, i) => (
            <details
              key={f.name}
              onToggle={(e) => {
                if (e.currentTarget.open && f.refs.length) select(f.refs[0]);
              }}
            >
              <summary>
                <span>{f.name}</span>
                <Pill
                  tone={
                    f.status === "文档明确说明"
                      ? ""
                      : f.status === "尚未提供"
                        ? "gray"
                        : "amber"
                  }
                >
                  {f.status}
                </Pill>
              </summary>
              <Field
                multi
                rows={4}
                aria-label={f.name}
                value={f.value}
                disabled={p.confirmed}
                onChange={(v) => modify(i, "value", v)}
              />
              <div className="row">
                {f.refs.map((j) => (
                  <Btn key={j} kind="text" onClick={() => select(j)}>
                    材料 {j}
                  </Btn>
                ))}
              </div>
              {!p.confirmed && (
                <>
                  <Field
                    label="证据状态"
                    options={p.states}
                    value={f.status}
                    onChange={(v) => modify(i, "status", v)}
                  />
                  <Field
                    label="关联证据（可多选）"
                    options={p.blocks.map((b) => ({
                      id: b.id,
                      name: b.id + " · " + b.loc + " " + b.text.slice(0, 25),
                    }))}
                    value={f.refs[0] || ""}
                    onChange={(v) =>
                      modify(
                        i,
                        "refs",
                        Array.from(new Set([...f.refs, Number(v)])),
                      )
                    }
                  />
                  <div className="row">
                    <Btn onClick={() => modify(i, "refs", [refId])}>
                      仅关联当前材料 {refId}
                    </Btn>
                    <Btn onClick={() => modify(i, "refs", [])}>清除关联</Btn>
                  </div>
                </>
              )}
            </details>
          ))}
        </section>
      </div>
    </>
  );
}
function Evidence({ files, n }: any) {
  const fs = files.filter((f) => f.turn === n);
  return (
    <>
      <Links files={fs} />
      {fs
        .filter((f) => f.kind === "预览")
        .map((f) => (
          <Photo key={f.id} id={f.id} />
        ))}
    </>
  );
}
function QA({ q, select, details, files }: any) {
  return (
    <article className="exchange">
      <div className="row">
        <Pill tone="blue">第 {q.n} 轮</Pill>
        <strong>{q.role}</strong>
        <small>{q.stage}</small>
      </div>
      {q.change && (
        <p className="notice">
          <b>临时模拟变更</b>　{q.change}
        </p>
      )}
      <button
        className="cite"
        onClick={() => {
          select(q.ref);
          requestAnimationFrame(() => {
            const panel = document.querySelector(".docBody");
            panel?.scrollTo(0, 0);
            if (matchMedia("(max-width:740px)").matches)
              panel?.scrollIntoView({ block: "center" });
          });
        }}
      >
        <MapPin />
        材料 {q.ref}　{q.quote}
        <ChevronRight />
      </button>
      <p className="question">
        {q.question.slice(q.question.indexOf("」\n") + 2)}
      </p>
      {q.answer && <div className="answer">{q.answer}</div>}
      <Evidence files={files} n={q.n} />
      {details && (
        <details>
          <summary>回答分析与核算依据</summary>
          <p>
            {details.review.comment}　{details.review.action}　
            {details.review.verify}
          </p>
          {details.tools.map((v, i) => (
            <div key={i}>
              <strong>{v.input.tool}</strong>
              <p>{v.basis}</p>
              <pre>{JSON.stringify(v, null, 2)}</pre>
            </div>
          ))}
        </details>
      )}
    </article>
  );
}
export function Room() {
  const { h, t, go, state, refresh, run } = useApp();
  const ds = h.defenses.filter((v) => v.task === t?.id);
  const d = ds.find((v) => v.state === "进行中"),
    p =
      find(h.plans, state.p) ||
      h.plans.find((v) => v.task === t?.id && v.confirmed);
  const [ok, set] = useState(false);
  if (d) return <Conversation id={d.id} pid={d.plan} />;
  if (!t || !p)
    return (
      <Empty>
        请先上传方案并确认解析<Next onClick={() => go(1)}>前往方案提交</Next>
      </Empty>
    );
  return (
    <>
      <Heading title="甲方答辩室" sub={t.name} />
      <section className="panel ready">
        <h2>
          {t.scenarios[p.scenario].title} · V{p.version}
        </h2>
        <h3>
          {t.config.rounds} 轮　{t.config.minutes} 分钟　{t.config.difficulty}
          难度
        </h3>
        <p>{t.config.stages.join("　/　")}</p>
        <p>
          每次只回答一个主要问题。说明本人负责的设计、取舍和验证依据。上传截图时区分预计结果与实际观察，工程附件仅供教师下载。
        </p>
        <p>
          临时需求只用于模拟。计时在收到第一题后开始。断线后请用同一账号回到答辩室。
        </p>
        <Field
          check
          label={
            "已核对材料和图片脱敏，回答中仅使用模拟参数。" +
            (h.demo
              ? "当前使用独立模拟服务。"
              : "允许向已配置的外部模型发送必要的脱敏内容。")
          }
          value={ok}
          onChange={set}
        />
        <Next
          disabled={!ok || (!t.policy.retake && ds.length > 0)}
          onClick={() =>
            run(async () => {
              const v = await api("plans/" + p.id + "/start", {
                approved: true,
              });
              await refresh();
              go(2, { d: v.id });
            })
          }
        >
          开始答辩
        </Next>
      </section>
    </>
  );
}
async function streamAnswer(
  path: string,
  x: any,
  progress: (v: string) => void,
) {
  const resp = await fetch("/api/" + path + "/stream", {
    method: "POST",
    headers: { "x-nda": "1", "Content-Type": "application/json" },
    body: JSON.stringify(x),
  });
  if (!resp.ok || !resp.body)
    throw Error((await resp.json()).detail || "请重新连接答辩室");
  const reader = resp.body.pipeThrough(new TextDecoderStream()).getReader();
  let part = "",
    buffer = "";
  while (true) {
    const packet = await reader.read();
    if (packet.done) break;
    buffer += packet.value;
    const events = buffer.split("\n\n");
    buffer = events.pop() || "";
    for (const event of events) {
      if (!event.startsWith("data: ")) continue;
      const v = JSON.parse(event.slice(6));
      if (v.error) throw Error(v.error);
      if (v.delta) {
        part += v.delta;
        progress(part);
      }
      if (v.status) progress(v.status);
      if (v.result) return v.result;
    }
  }
  throw Error("连接已中断，返回答辩室可恢复已保存进度");
}
function Conversation({ id, pid }) {
  const { run, refresh, t, go, msg } = useApp();
  const path = "defenses/" + id;
  const [d, update] = useLoad(path),
    [p] = useLoad("plans/" + pid),
    [refId, select] = useState(1),
    [text, write] = useState(""),
    [time, tick] = useState(0),
    [saved, status] = useState(""),
    [sending, set] = useState(false),
    [progress, notify] = useState("");
  const last = d?.turns.at(-1),
    log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!last) return;
    select(last.ref);
    write(d.draft || "");
    status(d.draft ? "已恢复草稿" : "");
    const delta = Date.now() / 1000 - d.now;
    const f = () =>
      tick(Math.max(0, Math.ceil(d.due + delta - Date.now() / 1000)));
    f();
    const timer = setInterval(f, 1000);
    log.current?.scrollTo({ top: log.current.scrollHeight });
    return () => clearInterval(timer);
  }, [last?.n]);
  const save = async () => {
    status("正在暂存…");
    try {
      await api(path + "/draft", { n: last.n, text }, "PUT");
      status("已暂存");
    } catch {
      status("暂存失败，请重试");
    }
  };
  useEffect(() => {
    if (!last || sending || (!text && !d.draft)) return;
    const k = setTimeout(save, 900);
    return () => clearTimeout(k);
  }, [text, sending, last?.n]);
  async function send() {
    set(true);
    notify("已加入答辩队列…");
    try {
      const v = await streamAnswer(path, { n: last.n, text }, notify);
      if (v.state === "已完成") {
        await refresh();
        go(3, { d: id, p: pid });
        await run(
          () => api(path + "/evaluate", {}),
          "已生成评价，等待教师发布",
          false,
        );
      } else {
        const next = await api(path);
        update(next);
        write("");
        status("");
      }
    } finally {
      set(false);
    }
  }
  if (!d || !p) return <Empty>正在恢复答辩…</Empty>;
  return (
    <>
      <div className="panel roundHead">
        <div>
          <h2>{last.stage}</h2>
          <small>{last.role}</small>
        </div>
        <div className="roundProgress">
          <span>
            第 {last.n} / {t.config.rounds} 轮
          </span>
          <div className="track">
            <i style={{ width: (last.n * 100) / t.config.rounds + "%" }} />
          </div>
        </div>
        <strong>
          <Clock3 />
          {String(Math.floor(time / 60)).padStart(2, "0")}:
          {String(time % 60).padStart(2, "0")}
        </strong>
      </div>
      <div className="split room">
        <DocumentView {...{ p, refId, select }} />
        <section className="panel chat">
          <div className="conversation" ref={log}>
            {d.turns.map((q) => (
              <QA key={q.n} {...{ q, select, files: d.files }} />
            ))}
          </div>
          {sending && (
            <div className="notice" role="status">
              {progress}
            </div>
          )}
          {time > 0 ? (
            <div className="compose">
              <textarea
                value={text}
                disabled={sending}
                onChange={(e) => write(e.target.value)}
                aria-label="答辩回答"
                placeholder="输入你的回答，说明设计依据或验证过程…"
                maxLength={4000}
                onKeyDown={(e) => {
                  if (
                    e.key !== "Enter" ||
                    e.shiftKey ||
                    e.nativeEvent.isComposing ||
                    e.keyCode === 229
                  )
                    return;
                  e.preventDefault();
                  if (!e.repeat && text.trim() && !sending)
                    run(send, "", false);
                }}
              />
              <small>Enter 提交 · Shift + Enter 换行</small>
              <div className="row">
                <label className="attach courseAttach">
                  <Paperclip />
                  验证附件
                  <input
                    type="file"
                    aria-label="验证附件"
                    disabled={sending}
                    accept=".png,.jpg,.jpeg,.pkt,.pkz"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      e.target.value = "";
                      run(async () => {
                        const form = fileForm([f], "file");
                        form.append("n", last.n);
                        update({
                          ...d,
                          files: await api(path + "/evidence", form),
                        });
                      }, "附件已归档");
                    }}
                  />
                </label>
                <Btn kind="text" disabled={sending} onClick={save}>
                  <Save />
                  {saved || "暂存"}
                </Btn>
                <Btn
                  kind="primary"
                  disabled={!text.trim() || sending}
                  onClick={() => run(send, "", false)}
                >
                  {last.n === t.config.rounds ? "提交并结束" : "提交回答"}
                  <Send />
                </Btn>
              </div>
            </div>
          ) : (
            <Btn
              disabled={sending}
              onClick={() =>
                run(async () => {
                  await api(path + "/close", {});
                  await refresh();
                  go(3);
                })
              }
            >
              时间已到，归档已答内容
            </Btn>
          )}
        </section>
      </div>
    </>
  );
}
export function History() {
  const { h, t, role, go, state } = useApp();
  const [key, set] = useState("");
  if (!t) return <Empty>暂无任务</Empty>;
  if (state.p) return <Playback id={state.d} pid={state.p} />;
  const teacher = role === "teacher";
  const ps = h.plans.filter((v) => v.task === t.id);
  const entries = ps
    .flatMap((p) => {
      const ds = h.defenses.filter((d) => d.plan === p.id);
      return (ds.length ? ds : [null]).map((d) => ({
        p,
        d,
        m: find(h.members, p.student),
      }));
    })
    .filter((x) =>
      JSON.stringify([
        x.m?.name,
        x.m?.login,
        x.d?.code,
        t.scenarios[x.p.scenario].title,
      ]).includes(key),
    );
  return (
    <>
      <Heading
        title={teacher ? "答辩回放与独立盲评" : "个人学习报告"}
        sub={t.name}
      >
        {teacher && (
          <>
            <Downloads
              title="答辩记录"
              path={"tasks/" + t.id + "/export/records"}
            />
            <Downloads
              title="成绩明细"
              path={"tasks/" + t.id + "/export/grades"}
            />
          </>
        )}
      </Heading>
      <section className="panel list">
        <div className="sectionHead">
          <h2>方案与答辩记录</h2>
          <input
            value={key}
            aria-label="按编号或场景筛选"
            placeholder="按编号或场景筛选"
            onChange={(e) => set(e.target.value)}
          />
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>{teacher ? "学生" : "版本"}</th>
                <th>场景</th>
                <th>答辩编号</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(({ p, d, m }) => (
                <tr key={d?.id || p.id}>
                  <td>
                    {m?.name}　V{p.version}
                  </td>
                  <td>{t.scenarios[p.scenario].title}</td>
                  <td>{d?.code || "—"}</td>
                  <td>
                    <Pill tone={!d ? "gray" : ""}>
                      {d?.state || "待答辩"}
                      {d ? " · " + d.rounds + " 轮" : ""}
                    </Pill>
                  </td>
                  <td>
                    <Btn
                      kind="text"
                      onClick={() => go(3, { p: p.id, d: d?.id })}
                    >
                      {teacher &&
                      d?.state === "已完成" &&
                      !h.locked.includes(d.id)
                        ? "独立盲评"
                        : d
                          ? "回放与报告"
                          : "查看方案"}
                      <ChevronRight />
                    </Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!entries.length && <Empty>暂无记录</Empty>}
      </section>
    </>
  );
}
export function Playback({ id, pid }) {
  const { h, role, course, go, run, refresh, t } = useApp();
  const [p, update] = useLoad("plans/" + pid),
    [d, setD] = useLoad(id ? "defenses/" + id : ""),
    [review, setR] = useState<any>(null),
    [refId, select] = useState(1),
    [images, toggle] = useState<string[]>([]),
    [tab, show] = useState("记录");
  const path = "defenses/" + id,
    teacher = role === "teacher",
    done = d?.state === "已完成",
    own = teacher && course.owned;
  async function reload() {
    setD(await api(path));
    await refresh();
  }
  async function reveal() {
    setR(await api(path + "/review"));
  }
  if (!p || (id && !d)) return <Empty>正在读取材料…</Empty>;
  return (
    <>
      <Heading
        title={
          teacher && done && !d.locked
            ? "独立盲评"
            : d
              ? "答辩回放"
              : "方案详情"
        }
        sub={
          (d?.code || "") +
          "　" +
          t.scenarios[p.scenario].title +
          " · V" +
          p.version
        }
      >
        <Btn onClick={() => go(3)}>
          <ArrowLeft />
          返回列表
        </Btn>
        {d && d.state !== "进行中" && (
          <Downloads report title="下载报告" path={path + "/report"} />
        )}
        {teacher && done && d.locked && !review && (
          <Btn kind="primary" onClick={() => run(reveal)}>
            查看评分与复核
          </Btn>
        )}
        {own && d?.state === "进行中" && (
          <Btn
            onClick={() =>
              confirm("确认中止并归档？已答内容会被保留。") &&
              run(() => api(path + "/close", {}).then(reload))
            }
          >
            中止归档
          </Btn>
        )}
      </Heading>
      <div className={"split replay " + (teacher && done ? "rating" : "")}>
        <div className="evidenceSide">
          <div className="tabs">
            {[...(d ? ["记录"] : []), "材料", "解析"].map((v) => (
              <button
                key={v}
                className={
                  tab === v || (!d && tab === "记录" && v === "材料")
                    ? "active"
                    : ""
                }
                onClick={() => show(v)}
              >
                {v === "记录" ? "答辩记录" : "方案" + v}
              </button>
            ))}
          </div>
          {tab === "材料" || (!d && tab === "记录") ? (
            <>
              <DocumentView
                {...{
                  p,
                  refId,
                  select,
                  images,
                  toggle: teacher && !p.confirmed ? toggle : null,
                }}
              />
              {teacher && !p.confirmed && (
                <Btn
                  onClick={() =>
                    confirm(
                      "确认文本及勾选图片已脱敏，允许发送所选材料用于模型解析？",
                    ) &&
                    run(
                      async () =>
                        update({
                          ...p,
                          fields: await api("plans/" + pid + "/analyze", {
                            approved: true,
                            images,
                          }),
                        }),
                      "已更新解析，请学生刷新核对",
                    )
                  }
                >
                  审核并解析所选材料
                </Btn>
              )}
            </>
          ) : tab === "解析" ? (
            <section className="panel">
              {p.fields.map((v) => (
                <div className="fragment" key={v.name}>
                  <b>{v.name}　</b>
                  <small>
                    {v.status}
                    {v.corrected ? " · 学生已更正" : ""}
                  </small>
                  <p>{v.value}</p>
                  {v.refs.map((n) => (
                    <Btn
                      key={n}
                      kind="text"
                      onClick={() => {
                        select(n);
                        show("材料");
                      }}
                    >
                      材料 {n}
                    </Btn>
                  ))}
                </div>
              ))}
            </section>
          ) : (
            <section className="panel record">
              {d.turns.map((q, i) => (
                <QA
                  key={i}
                  q={q}
                  files={d.files}
                  details={review?.analysis[i]}
                  select={(n) => {
                    select(n);
                    show("材料");
                  }}
                />
              ))}
            </section>
          )}
        </div>
        <div className="stack">
          {teacher && done && !d.locked && (
            <Rating
              key="independent"
              kind="independent"
              after={reload}
              path={path}
            />
          )}
          {teacher && done && d.locked && !review && (
            <section className="panel">
              <h2>
                <ShieldCheck />
                独立评分已锁定
              </h2>
              <p>现在可以查看模型建议、核算依据及已提交的评分。</p>
              <Next onClick={() => run(reveal)}>查看评分与复核</Next>
            </section>
          )}
          {review && (
            <>
              <section className="panel">
                <h2>评分档案</h2>
                {review.scores.map((v) => (
                  <details key={v.id}>
                    <summary>
                      {scoreNames[v.kind]} · 第 {v.seq} 次　
                      {v.total ?? "待复核"}
                    </summary>
                    {v.parts.map((x, i) => (
                      <div key={i} className="fragment">
                        <b>
                          {x.name}　{x.points ?? "待复核"}
                        </b>
                        <p>
                          {x.reason}　{x.deduction}
                        </p>
                        {x.turn && (
                          <small>
                            第 {x.turn} 轮　材料 {x.ref}「{x.quote}」
                          </small>
                        )}
                        {x.review && <p className="notice">{x.review}</p>}
                      </div>
                    ))}
                    <p>{v.note}</p>
                  </details>
                ))}
                <div className="row">
                  <Btn
                    onClick={() =>
                      run(async () => {
                        await api(path + "/evaluate", {});
                        await reveal();
                      }, "已核对评价和反馈")
                    }
                  >
                    生成缺失评价
                  </Btn>
                  <Btn
                    onClick={() =>
                      run(async () => {
                        await api(path + "/evaluate?repeat=true", {});
                        await reveal();
                      })
                    }
                  >
                    AI 重复评分
                  </Btn>
                </div>
              </section>
              {own && (
                <>
                  <Rating
                    key="review"
                    kind="review"
                    after={async () => {
                      await reload();
                      await reveal();
                    }}
                    path={path}
                  />
                  <section className="panel">
                    <h2>反馈与研究</h2>
                    <Field
                      check
                      label="公开最终成绩、教师评语和学习反馈"
                      value={d.published}
                      onChange={(value) =>
                        run(async () => {
                          await api(path + "/publish", { value }, "PUT");
                          await reload();
                        })
                      }
                    />
                    <Field
                      check
                      label={
                        h.demo
                          ? "选入演示配对（不会进入正式研究）"
                          : "已获研究授权，选为该学生唯一研究样本"
                      }
                      value={d.selected}
                      onChange={(value) =>
                        run(async () => {
                          await api(path + "/sample", { value }, "PUT");
                          await reload();
                        })
                      }
                    />
                  </section>
                </>
              )}
            </>
          )}
          {!teacher && d?.final && (
            <section className="panel">
              <h2>最终成绩　{d.final.total} 分</h2>
              {d.final.parts.map((v, i) => (
                <div key={v.name}>
                  <Bar
                    label={v.name}
                    value={v.points}
                    total={t.config.rubric[i].max}
                  />
                  <small>{v.reason}</small>
                </div>
              ))}
              <p>{d.final.note}</p>
            </section>
          )}
          {review?.feedback || d?.feedback ? (
            <Feedback f={review?.feedback || d.feedback} />
          ) : (
            !teacher && (
              <section className="panel">
                <h2>学习反馈</h2>
                <p>教师尚未公开反馈。答辩结束后可以下载个人问答记录。</p>
                {done && (
                  <Btn
                    onClick={() =>
                      run(
                        () => api(path + "/evaluate", {}),
                        "评价已生成，等待教师发布",
                      )
                    }
                  >
                    检查反馈生成状态
                  </Btn>
                )}
              </section>
            )
          )}
          {!d && (
            <section className="panel">
              <Info x={t.scenarios[p.scenario]} />
            </section>
          )}
        </div>
      </div>
    </>
  );
}
function Feedback({ f }: any) {
  return (
    <section className="panel">
      <h2>学习反馈</h2>
      {Object.entries(feedbackKeys).map(([k, v]) => (
        <div key={k}>
          <h3>{v}</h3>
          <p>{f[k]}</p>
        </div>
      ))}
      {f.resources.length > 0 && (
        <>
          <h3>原理实验室</h3>
          <p>{f.resources.join("、")}</p>
          <a href="/lab" rel="noreferrer" target="_blank">
            获取实验室，按以上名称检索
          </a>
        </>
      )}
    </section>
  );
}
function Rating({ kind, after, path }: any) {
  const { t, run } = useApp(),
    rub = t.config.rubric,
    blind = kind === "independent";
  const [points, set] = useState<any[]>(rub.map(() => "")),
    [reasons, write] = useState<string[]>(rub.map(() => "")),
    [note, memo] = useState(""),
    [mode, change] = useState(kind);
  const complete = points.every((v) => v !== "");
  function submit() {
    if (
      !confirm(
        blind
          ? "独立评分提交即锁定，无法修改。确定提交？"
          : mode === "final"
            ? "最终成绩将追加保存，需重新公开反馈。确认提交？"
            : "保存本次复核记录？",
      )
    )
      return;
    run(async () => {
      await api(path + "/scores", {
        kind: mode,
        points: points.map((v) => (v === "" ? null : Number(v))),
        reasons,
        note,
      });
      await after();
    }, "评分已封存");
  }
  return (
    <section className="panel scoring">
      <div className="sectionHead">
        <h2>{blind ? "独立评分量规" : "教师评价"}</h2>
        <Pill>
          {complete
            ? points.reduce((a, b) => a + Number(b), 0) + " / 100"
            : "未填项待复核"}
        </Pill>
      </div>
      {blind ? (
        <p className="notice">
          请仅依据本次材料独立评分。证据不足时留空并注明原因。提交锁定后才能查看其他评价。
        </p>
      ) : (
        <Field
          label="保存为"
          options={[
            { id: "review", name: "教师复核评分" },
            { id: "final", name: "最终课程成绩" },
          ]}
          value={mode}
          onChange={change}
        />
      )}
      {rub.map((r, i) => (
        <div key={r.name} className="scoreRow">
          <div className="sectionHead">
            <strong>
              {r.name} · {r.max} 分
            </strong>
            <input
              aria-label={r.name}
              type="number"
              min={0}
              max={r.max}
              step="0.5"
              placeholder="待核"
              value={points[i]}
              onChange={(e) =>
                set(points.map((a, k) => (k === i ? e.target.value : a)))
              }
            />
          </div>
          <small>{r.criteria}</small>
          <input
            value={reasons[i]}
            onChange={(e) =>
              write(reasons.map((a, k) => (k === i ? e.target.value : a)))
            }
            aria-label={r.name + " · 给分依据"}
            placeholder="给分依据、材料位置或待核原因"
          />
        </div>
      ))}
      <Field multi label="综合意见" value={note} onChange={memo} />
      <div className="courseActions">
        <small role="status">
          已填 {points.filter((v) => v !== "").length} / {rub.length} 项
        </small>
        <Btn kind="primary" onClick={submit}>
          <ShieldCheck />
          {blind
            ? "提交并锁定独立评分"
            : mode === "final"
              ? "确认最终成绩"
              : "保存复核记录"}
        </Btn>
      </div>
    </section>
  );
}
