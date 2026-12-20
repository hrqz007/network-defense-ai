import React, { useState } from "react";
import {
  Plus,
  UsersRound,
  Files,
  CheckCircle2,
  Mic,
  ArrowUpRight,
  ChevronRight,
  Search,
  SlidersHorizontal,
  FilePlus2,
  BookOpen,
  Trash2,
  SquarePen,
  UserPlus,
  ListChecks,
  CloudUpload,
  School,
  FolderOpen,
  ShieldCheck,
  ArrowRight,
  Clock3,
  Check,
  ClipboardList,
  Send,
  PanelLeft,
} from "lucide-react";
import {
  useApp,
  api,
  Btn,
  Field,
  Modal,
  Heading,
  Pill,
  Bar,
  Empty,
  Info,
  Links,
  Drop,
  fileForm,
  Downloads,
  Next,
  fmt,
  find,
  unique,
  caseKeys,
} from "./core";

export function Home() {
  const { h, t, role, go, g, course } = useApp();
  const [filter, set] = useState(""),
    [phase, setPhase] = useState("全部");
  if (!t)
    return (
      <>
        <Heading title={role === "teacher" ? "教师工作台" : "我的任务"} />
        <section className="panel">
          <Empty>
            还没有已发布的任务
            {role === "teacher" ? (
              <Next onClick={() => go(2)}>设置课程与任务</Next>
            ) : (
              "，请联系任课教师"
            )}
          </Empty>
        </section>
      </>
    );
  const ps = h.plans.filter((p) => p.task === t.id),
    ds = h.defenses.filter((d) => d.task === t.id),
    done = ds.filter((d) => d.state === "已完成"),
    active = ds.find((d) => d.state === "进行中");
  if (role === "student") return <StudentHome {...{ ps, ds, done, active }} />;
  const members = h.members.filter((m) => m.group_id === g.id),
    count = members.length;
  const submitted = unique(ps.map((p) => p.student)),
    finished = unique(done.map((d) => d.student)),
    pending = done.filter((d) => !h.locked.includes(d.id)).length;
  const phases = [
    "全部",
    "未提交",
    "待确认",
    "待答辩",
    "进行中",
    "待盲评",
    "已盲评",
    "已中止",
  ];
  const rows = members
    .map((m) => {
      const p = ps.find((p) => p.student === m.id),
        d = ds.find((d) => d.student === m.id && d.plan === p?.id),
        status = d
          ? d.state === "已完成"
            ? h.locked.includes(d.id)
              ? "已盲评"
              : "待盲评"
            : d.state
          : p
            ? p.confirmed
              ? "待答辩"
              : "待确认"
            : "未提交";
      return { m, p, d, status };
    })
    .filter(
      ({ m, status }) =>
        (phase === "全部" || phase === status) &&
        (m.name + m.login).includes(filter.trim()),
    );
  return (
    <>
      <Heading title="教师工作台" sub={course.term + "　/　" + g.name}>
        {course.owned && (
          <>
            <Btn onClick={() => go(2, { action: "roster" })}>
              <UserPlus />
              导入学生
            </Btn>
            <Btn kind="primary" onClick={() => go(2, { action: "task" })}>
              <Plus />
              发布任务
            </Btn>
          </>
        )}
      </Heading>
      <section className="panel overview">
        <div className="sectionHead">
          <div className="row">
            <h2>{t.name}</h2>
            <Pill tone={t.policy.active ? "" : "gray"}>
              {t.policy.active ? "已开放" : "已暂停"}
            </Pill>
          </div>
          <Btn kind="text" onClick={() => go(2)}>
            任务设置
            <ChevronRight />
          </Btn>
        </div>
        <div className="stats">
          {[
            [UsersRound, "班级学生", count, "人"],
            [Files, "已交方案", submitted, "人"],
            [Mic, "完成答辩", finished, "人"],
            [ClipboardList, "待我盲评", pending, "份"],
          ].map(([I, label, n, unit]: any, i) => (
            <button
              key={label}
              onClick={() =>
                i === 3
                  ? go(3)
                  : i === 2
                    ? go(4)
                    : i === 1
                      ? go(3)
                      : setPhase("全部")
              }
            >
              <div className={"tile t" + i}>
                <I size={21} />
              </div>
              <div>
                <div className="muted">{label}</div>
                <strong>{n}</strong>
                <small>{unit}</small>
              </div>
            </button>
          ))}
        </div>
        <div className="row progress">
          <span>教学进度</span>
          <div className="track">
            <i
              style={{
                width: (count ? (submitted * 100) / count : 0) + "%",
                background: "#bdd6ee",
              }}
            />
            <i
              style={{ width: (count ? (finished * 100) / count : 0) + "%" }}
            />
          </div>
          <span className="legend">
            已提交 {count ? Math.round((submitted * 100) / count) + "%" : "—"}
          </span>
          <span className="legend teal">
            已完成 {count ? Math.round((finished * 100) / count) + "%" : "—"}
          </span>
        </div>
      </section>
      <div className="dashGrid">
        <section className="panel list">
          <div className="sectionHead">
            <h2>学生进度</h2>
            <div className="row">
              <label className="search">
                <Search />
                <input
                  value={filter}
                  onChange={(e) => set(e.target.value)}
                  aria-label="查找学生姓名或学号"
                  placeholder="姓名或学号"
                />
              </label>
              <select
                aria-label="进度筛选"
                value={phase}
                onChange={(e) => setPhase(e.target.value)}
              >
                {phases.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>学生</th>
                  <th>建设场景</th>
                  <th>方案</th>
                  <th>当前进度</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ m, p, d, status }) => (
                  <tr key={m.id}>
                    <td>
                      <div className="person">
                        <b>{m.name[0]}</b>
                        <div>
                          {m.name}
                          <small>{m.login}</small>
                        </div>
                      </div>
                    </td>
                    <td>{p ? t.scenarios[p.scenario]?.title : "—"}</td>
                    <td>{p ? "V" + p.version : "—"}</td>
                    <td>
                      <Pill
                        tone={
                          status === "未提交"
                            ? "gray"
                            : status.startsWith("待")
                              ? "amber"
                              : ""
                        }
                      >
                        {status}
                      </Pill>
                    </td>
                    <td>
                      {p ? (
                        <Btn
                          kind="text"
                          onClick={() => go(3, { d: d?.id, p: p.id })}
                        >
                          {status === "待盲评" ? "去盲评" : "查看"}
                          <ChevronRight />
                        </Btn>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && <Empty>暂无符合条件的学生</Empty>}
          <div className="foot">共 {rows.length} 人</div>
        </section>
        <div className="stack">
          <section className="panel">
            <h2>待处理事项</h2>
            {[
              [ClipboardList, "独立盲评", pending, 3],
              [
                BookOpen,
                "待确认的方案",
                ps.filter((p) => !p.confirmed).length,
                3,
              ],
              [
                Mic,
                "正在答辩",
                ds.filter((d) => d.state === "进行中").length,
                3,
              ],
            ].map(([I, k, v, index]: any) => (
              <button key={k} className="taskRow" onClick={() => go(index)}>
                <I />
                {k}
                <b>{v}</b>
                <ChevronRight />
              </button>
            ))}
          </section>
          <section className="panel">
            <div className="sectionHead">
              <h2>评分标准</h2>
              <small>满分 100</small>
            </div>
            {t.config.rubric.map((r, i) => (
              <Bar
                key={r.name}
                label={r.name}
                value={r.max}
                total={100}
                color={
                  ["#087f78", "#3272b4", "#3272b4", "#7493ad", "#087f78"][i]
                }
              />
            ))}
          </section>
        </div>
      </div>
    </>
  );
}
function StudentHome({ ps, ds, done, active }) {
  const { h, t, go, course, g } = useApp();
  const [key, set] = useState(ps[0]?.scenario || Object.keys(t.scenarios)[0]);
  const p = ps[0];
  return (
    <>
      <Heading title={t.name} sub={course.name + "　/　" + g.name}>
        {active ? (
          <Next onClick={() => go(2, { d: active.id })}>继续答辩</Next>
        ) : p?.confirmed &&
          !done.some((d) => d.plan === p.id) &&
          (!done.length || t.policy.retake) ? (
          <Next onClick={() => go(2, { p: p.id })}>进入答辩室</Next>
        ) : done.length ? (
          <Next onClick={() => go(3)}>查看报告</Next>
        ) : (
          <Next onClick={() => go(1, { scenario: key, p: p?.id })}>
            {p ? "核对方案" : "提交方案"}
          </Next>
        )}
      </Heading>
      <div className="journey panel">
        {["选择场景", "提交方案", "确认解析", "甲方答辩", "学习报告"].map(
          (label, i) => (
            <div
              key={i}
              className={
                i <= (done.length ? 4 : p?.confirmed ? 3 : p ? 2 : 0)
                  ? "selected"
                  : ""
              }
            >
              <b>{i + 1}</b>
              {label}
            </div>
          ),
        )}
      </div>
      <div className="dashGrid">
        <section className="panel">
          <div className="sectionHead">
            <h2>建设场景</h2>
            <select
              aria-label="选择建设场景"
              value={key}
              onChange={(e) => set(e.target.value)}
            >
              {Object.entries(t.scenarios).map(([id, x]: any) => (
                <option key={id} value={id}>
                  {x.title}
                </option>
              ))}
            </select>
          </div>
          <Btn onClick={() => go(1, { scenario: key, new: true })}>
            选用此场景
          </Btn>
          <Info x={t.scenarios[key]} />
        </section>
        <div className="stack">
          <section className="panel">
            <h2>答辩安排</h2>
            <h3>
              {t.config.rounds} 轮问答 · {t.config.minutes} 分钟
            </h3>
            <p>
              开放时间　{fmt(t.config.opens)}
              <br />
              截止时间　{fmt(t.config.closes)}
            </p>
            <div className="row">
              {t.config.roles.map((k) => (
                <Pill key={k} tone="blue">
                  {k}
                </Pill>
              ))}
            </div>
          </section>
          <section className="panel">
            <h2>评分标准</h2>
            {t.config.rubric.map((v, i) => (
              <details key={i}>
                <summary>
                  {v.name} · {v.max} 分
                </summary>
                <p>{v.criteria}</p>
              </details>
            ))}
          </section>
        </div>
      </div>
    </>
  );
}
export function Cases() {
  const { h, refresh, run, msg } = useApp();
  const [key, set] = useState(h.cases[0]?.id),
    [edit, update] = useState<any>(),
    [files, setFiles] = useState<File[]>([]),
    [analysis, setA] = useState<any>(),
    [filter, search] = useState("");
  const c = find(h.cases, key),
    list = h.cases.filter((v) =>
      Object.values(v.info).join("").includes(filter),
    );
  return (
    <>
      <Heading title="项目案例中心" sub="从脱敏的项目资料中选择教学场景">
        <Btn
          kind="primary"
          onClick={() => update({ info: { reviewed: false } })}
        >
          <Plus />
          新建案例
        </Btn>
      </Heading>
      <div className="split cases">
        <section className="panel">
          <label className="search">
            <Search />
            <input
              aria-label="搜索场景或知识点"
              placeholder="搜索场景或知识点"
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {list.map((v, i) => (
            <button
              className={"item " + (v.id === key ? "active" : "")}
              onClick={() => {
                set(v.id);
                setA(null);
                setFiles([]);
              }}
              key={v.id}
            >
              <span>{String(i + 1).padStart(2, "0")}</span>
              {v.info.title}
              <ChevronRight />
            </button>
          ))}
          {!list.length && <Empty />}
        </section>
        {c ? (
          <section className="panel">
            <div className="sectionHead">
              <h2>{c.info.title}</h2>
              <div className="row">
                <Btn
                  onClick={() =>
                    update({ ...c, info: { ...c.info, reviewed: false } })
                  }
                >
                  <SquarePen />
                  编辑
                </Btn>
                <Btn
                  kind="icon"
                  aria-label="删除案例"
                  onClick={() =>
                    confirm("从案例库移除？已经发布的任务保持原样。") &&
                    run(async () => {
                      await api("cases/" + key, undefined, "DELETE");
                      set((await refresh()).cases[0]?.id);
                    })
                  }
                >
                  <Trash2 />
                </Btn>
              </div>
            </div>
            <Info x={c.info} />
            <div className="row">
              <Pill tone={c.info.reviewed ? "" : "amber"}>
                {c.info.reviewed ? "已审核脱敏" : "未审核"}
              </Pill>
              <Btn
                onClick={() =>
                  run(async () =>
                    setA(await api("cases/" + key + "/analyze", {})),
                  )
                }
              >
                分析已审核摘要
              </Btn>
            </div>
            {analysis && <p>{Object.values(analysis).join("　")}</p>}
            <details>
              <summary>背景材料 · 仅本人可见</summary>
              <p>原件只归档。仅将上方经审核的教学摘要用于模型分析。</p>
              <Links files={c.files} />
              <Drop files={files} setFiles={setFiles} />
              <Btn
                disabled={!files.length}
                onClick={() =>
                  run(async () => {
                    await api("cases/" + key + "/background", fileForm(files));
                    setFiles([]);
                    await refresh();
                  }, "已归档")
                }
              >
                上传背景材料
              </Btn>
            </details>
          </section>
        ) : (
          <Empty>请选择案例</Empty>
        )}
      </div>
      {edit && (
        <Modal title="案例设置" close={() => update(null)} wide>
          <div className="two">
            {Object.entries(caseKeys).map(([k, v], i) => (
              <Field
                key={k}
                multi={i > 4 || k === "fact"}
                label={v}
                value={edit.info[k]}
                onChange={(a) =>
                  update({ ...edit, info: { ...edit.info, [k]: a } })
                }
              />
            ))}
          </div>
          <Field
            check
            label="已核对来源并完成脱敏，教学参数与工程事实分开标注"
            value={edit.info.reviewed}
            onChange={(v) =>
              update({ ...edit, info: { ...edit.info, reviewed: v } })
            }
          />
          <div className="courseActions">
            <Btn
              kind="primary"
              onClick={() =>
                run(async () => {
                  const a = await api(
                    "cases" + (edit.id ? "/" + edit.id : ""),
                    edit.info,
                    edit.id ? "PUT" : "POST",
                  );
                  await refresh();
                  set(a.id);
                  setA(null);
                  update(null);
                }, "案例已保存")
              }
            >
              保存案例
            </Btn>
          </div>
        </Modal>
      )}
    </>
  );
}
const policies = {
  active: "对班级开放",
  multiple: "允许多次提交",
  revise: "允许修改已确认方案",
  retake: "允许重新答辩",
};
function Checks({ obj, value, set }: any) {
  return (
    <div className="row">
      {Object.entries(obj).map(([k, v]) => (
        <Field
          key={k}
          check
          label={v}
          value={value[k]}
          onChange={(b) => set({ ...value, [k]: b })}
        />
      ))}
    </div>
  );
}
function Pick({ items, value, set }: any) {
  return (
    <div className="row">
      {items.map(({ id, name }) => (
        <Field
          key={id}
          label={name}
          check
          value={value.includes(id)}
          onChange={(b) =>
            set(b ? [...value, id] : value.filter((k) => k !== id))
          }
        />
      ))}
    </div>
  );
}
export function Manage() {
  const {
    h,
    course,
    t,
    g,
    run,
    choose,
    state,
    refresh,
    msg,
    focusPrep,
    goPrep,
  } = useApp();
  const owned = h.courses.filter((v) => v.owned),
    groups = h.groups.filter((v) => find(owned, v.course));
  const [action, show] = useState(state.action || ""),
    [days, setDays] = useState(150),
    [managed, manage] = useState<any>(),
    [gid, select] = useState(find(groups, g?.id)?.id || groups[0]?.id || ""),
    [cid, setC] = useState(find(owned, course?.id)?.id || owned[0]?.id || ""),
    [name, setN] = useState(""),
    [term, setT] = useState(""),
    [peer, setPeer] = useState(""),
    [files, setFiles] = useState<File[]>([]),
    [config, set] = useState(h.defaults),
    [policy, setP] = useState(h.policy),
    [cases, setCases] = useState<string[]>([]),
    [edit, selectEdit] = useState<any>();
  const attr = (k) => ({
    value: config[k],
    onChange: (v) => set({ ...config, [k]: v }),
  });
  function open(a) {
    setN("");
    show(a);
    setP(h.policy);
  }
  function save() {
    run(async () => {
      if (action === "course") {
        const r = await api("courses", { name, term, peer });
        setC(r.id);
      }
      if (action === "group") {
        const r = await api("courses/" + cid + "/groups", { name });
        select(r.id);
      }
      if (action === "task") {
        const r = await api("tasks", {
          name,
          config,
          policy,
          cases,
          group_id: gid,
        });
        choose(r.id);
      }
      if (action === "roster") {
        const r = await api(
          "groups/" + gid + "/roster",
          (() => {
            const f = fileForm(files, "file");
            f.append("days", String(days));
            return f;
          })(),
        );
        msg("新增 " + r.count + " 名学生");
        setFiles([]);
      }
      if (action === "policy")
        await api("tasks/" + edit.id + "/policy", policy, "PUT");
      await refresh();
      show("");
      if (action !== "roster") msg("已保存");
    });
  }
  const actions = {
    course: "新建课程",
    group: "创建教学班",
    roster: "导入学生",
    task: focusPrep ? "发布原课程任务" : "发布任务",
    policy: "调整开放策略",
  };
  return (
    <>
      {managed && <Validity group={managed} close={() => manage(null)} />}
      <Heading title="课程与任务" sub="按课程建立教学班，再向班级发布任务">
        {Object.entries(actions)
          .slice(0, 4)
          .map(([k, v]) => (
            <Btn
              key={k}
              kind={k === "task" && !focusPrep ? "primary" : ""}
              onClick={() => open(k)}
              disabled={
                k === "group" ? !owned.length : k !== "course" && !groups.length
              }
            >
              {v}
            </Btn>
          ))}
        {focusPrep && (
          <Btn
            kind="primary"
            onClick={() => goPrep("publish")}
            disabled={!groups.length}
          >
            发布预答辩
          </Btn>
        )}
      </Heading>
      {h.courses.map((c) => (
        <section key={c.id} className="panel">
          <div className="sectionHead">
            <h2>
              {c.name}　<small>{c.term}</small>
            </h2>
            <Pill>{c.owned ? "负责教师" : "第二位教师"}</Pill>
          </div>
          {h.groups
            .filter((a) => a.course === c.id)
            .map((group) => (
              <div key={group.id}>
                <h3>
                  {group.name} ·{" "}
                  {h.members.filter((m) => m.group_id === group.id).length} 人{" "}
                  {c.owned && (
                    <Btn kind="text" onClick={() => manage(group)}>
                      管理有效期
                    </Btn>
                  )}
                </h3>
                {h.tasks
                  .filter((x) => x.group_id === group.id)
                  .map((v) => (
                    <div className="taskLine" key={v.id}>
                      <div>
                        <b>{v.name}</b>
                        <small>
                          {v.config.rounds} 轮 · {v.config.minutes} 分钟　截止{" "}
                          {fmt(v.config.closes)}
                        </small>
                      </div>
                      <Pill tone={v.policy.active ? "" : "gray"}>
                        {v.policy.active ? "已开放" : "已暂停"}
                      </Pill>
                      <Btn
                        onClick={() => {
                          choose(v.id);
                          msg("已切换任务");
                        }}
                      >
                        切换到此任务
                      </Btn>
                      {c.owned && (
                        <Btn
                          onClick={() => {
                            show("policy");
                            selectEdit(v);
                            setP(v.policy);
                          }}
                        >
                          开放策略
                        </Btn>
                      )}
                    </div>
                  ))}
              </div>
            ))}
        </section>
      ))}
      {!h.courses.length && <Empty>请先创建课程</Empty>}
      {action && (
        <Modal
          title={actions[action]}
          wide={action === "task"}
          close={() => show("")}
        >
          {["task", "group", "course"].includes(action) && (
            <Field label="名称" value={name} onChange={setN} />
          )}
          {action === "course" && (
            <>
              <Field label="学期" value={term} onChange={setT} />
              <Field
                label="第二位教师账号（选填）"
                value={peer}
                onChange={setPeer}
              />
            </>
          )}
          {action === "group" && (
            <Field
              label="所属课程"
              options={owned}
              value={cid}
              onChange={setC}
            />
          )}
          {["roster", "task"].includes(action) && (
            <Field
              label="教学班"
              options={groups.map((v) => ({
                id: v.id,
                name: find(owned, v.course).name + " / " + v.name,
              }))}
              value={gid}
              onChange={select}
            />
          )}
          {action === "roster" && (
            <>
              <p>
                表头为 用户名、密码 或 学号、姓名、初始密码。使用 UTF-8 CSV 或
                XLSX，账号列设为文本，密码至少 10
                位。已有学生沿用原密码和有效期。
              </p>
              <Field
                label="新账号有效天数 · 默认 150 天"
                type="number"
                min={1}
                max={3650}
                value={days}
                onChange={setDays}
              />
              <Drop
                files={files}
                setFiles={setFiles}
                accept=".csv,.xlsx"
                single
              />
            </>
          )}
          {action === "task" && (
            <>
              <h3>开放场景</h3>
              <Pick
                items={h.cases
                  .filter((a) => a.info.reviewed)
                  .map((v) => ({ id: v.id, name: v.info.title }))}
                value={cases}
                set={setCases}
              />
              <div className="two">
                {["opens", "closes"].map((k, i) => (
                  <Field
                    key={k}
                    label={["开放时间", "截止时间"][i] + "（可留空）"}
                    type="datetime-local"
                    value={
                      config[k]
                        ? new Date(
                            config[k] * 1000 -
                              new Date().getTimezoneOffset() * 60000,
                          )
                            .toISOString()
                            .slice(0, 16)
                        : ""
                    }
                    onChange={(v) =>
                      set({ ...config, [k]: v ? Date.parse(v) / 1000 : 0 })
                    }
                  />
                ))}
                {["rounds", "minutes", "followups"].map((k, i) => (
                  <Field
                    key={k}
                    type="number"
                    label={["总轮次", "时长（分钟）", "连续追问上限"][i]}
                    {...attr(k)}
                  />
                ))}
                <Field
                  label="难度"
                  options={["基础", "标准", "进阶"]}
                  {...attr("difficulty")}
                />
              </div>
              {["roles", "stages"].map((k, i) => (
                <div key={k}>
                  <h3>{i ? "答辩阶段" : "甲方角色"}</h3>
                  <Pick
                    items={h.defaults[k].map((id) => ({ id, name: id }))}
                    value={config[k]}
                    set={attr(k).onChange}
                  />
                </div>
              ))}
              <h3>
                评分量规 · 合计{" "}
                {config.rubric.reduce((s, v) => s + Number(v.max), 0)} 分
              </h3>
              {config.rubric.map((v, i) => (
                <div key={i} className="rub">
                  {["name", "max", "criteria"].map((k, j) => (
                    <Field
                      key={k}
                      aria-label={
                        "第 " +
                        (i + 1) +
                        " 项" +
                        ["评分项目", "分值", "评分依据"][j]
                      }
                      type={j === 1 ? "number" : "text"}
                      multi={j === 2}
                      rows={2}
                      value={v[k]}
                      onChange={(b) =>
                        set({
                          ...config,
                          rubric: config.rubric.map((r, n) =>
                            i === n ? { ...r, [k]: b } : r,
                          ),
                        })
                      }
                    />
                  ))}
                </div>
              ))}
            </>
          )}
          {["task", "policy"].includes(action) && (
            <>
              <h3>开放策略</h3>
              <Checks obj={policies} value={policy} set={setP} />
            </>
          )}
          <div className="actions courseActions">
            <Btn onClick={() => show("")}>取消</Btn>
            <Btn
              kind="primary"
              onClick={save}
              disabled={
                action === "roster" &&
                (!files.length ||
                  !Number.isInteger(days) ||
                  days < 1 ||
                  days > 3650)
              }
            >
              {actions[action]}
            </Btn>
          </div>
        </Modal>
      )}
    </>
  );
}
export function CalculatorPage() {
  const { run } = useApp();
  const [form, set] = useState<any>({
      tool: "子网",
      network: "192.0.2.0/27",
      other: "192.0.2.32/27",
      required: 28,
      reserved: 0,
      units: 2,
      per_unit: 24,
      percent: 0,
      items: [{ count: 2, price: 0 }],
    }),
    [res, result] = useState<any>();
  function updateItems(items) {
    set({ ...form, items });
    result(null);
  }
  const fields = {
    子网: ["network", "required", "reserved"],
    重叠: ["network", "other"],
    端口: ["units", "per_unit", "reserved", "required"],
    设备: ["required"],
    预算: ["percent"],
    带宽: ["units", "per_unit", "percent"],
  };
  const names = {
    network: "IPv4 网段",
    other: "对照网段",
    required: "需求数",
    reserved: "额外预留",
    units: form.tool === "带宽" ? "并发数" : "台数",
    per_unit: form.tool === "带宽" ? "每路 Mbps" : "每台端口数",
    percent: "变化率 %",
  };
  return (
    <>
      <Heading title="网络计算" sub="仅核算教学参数，不连接实际网络" />
      <div className="split">
        <section className="panel">
          {["tool", ...fields[form.tool]].map((k) => (
            <Field
              key={k}
              label={names[k] || "工具"}
              options={k === "tool" ? Object.keys(fields) : undefined}
              type={["network", "other"].includes(k) ? "text" : "number"}
              value={form[k]}
              onChange={(v) => {
                set({ ...form, [k]: v });
                result(null);
              }}
            />
          ))}
          {["设备", "预算"].includes(form.tool) && (
            <>
              {form.items.map((it, i) => (
                <div className="courseCalcRow" key={i}>
                  {["count", "price"].map((k) => (
                    <Field
                      label={k === "count" ? "数量" : "单价（元）"}
                      key={k}
                      type="number"
                      value={it[k]}
                      onChange={(v) =>
                        updateItems(
                          form.items.map((o, n) =>
                            n === i ? { ...o, [k]: v } : o,
                          ),
                        )
                      }
                    />
                  ))}
                  <Btn
                    kind="text"
                    disabled={form.items.length === 1}
                    aria-label={"删除第 " + (i + 1) + " 行"}
                    onClick={() =>
                      updateItems(form.items.filter((_, n) => i !== n))
                    }
                  >
                    删除
                  </Btn>
                </div>
              ))}
              <Btn
                onClick={() =>
                  updateItems([...form.items, { count: 0, price: 0 }])
                }
              >
                增加一行
              </Btn>
            </>
          )}
          <div className="courseActions">
            <Btn
              kind="primary"
              onClick={() =>
                run(async () => {
                  result(await api("calculate", form));
                  requestAnimationFrame(() =>
                    document
                      .getElementById("courseCalculation")
                      ?.scrollIntoView({ block: "nearest" }),
                  );
                })
              }
            >
              计算
            </Btn>
          </div>
        </section>
        <section className="panel" id="courseCalculation" aria-live="polite">
          <h2>计算结果</h2>
          {res ? (
            <>
              <p>{res.basis}</p>
              <dl>
                {Object.entries(res.result).map(([k, v]) => (
                  <React.Fragment key={k}>
                    <dt>{k}</dt>
                    <dd>
                      {String(v === true ? "是" : v === false ? "否" : v)}
                    </dd>
                  </React.Fragment>
                ))}
              </dl>
            </>
          ) : (
            <Empty>填写参数后计算</Empty>
          )}
        </section>
      </div>
    </>
  );
}
function Validity({ group, close }: any) {
  const { h, run, refresh, msg } = useApp();
  const people = h.members.filter((m) => m.group_id === group.id);
  const [ids, pick] = useState<string[]>([]),
    [days, setDays] = useState(150);
  function change(d) {
    if (
      !ids.length ||
      !confirm(
        "确认" +
          (d
            ? "将所选 " +
              ids.length +
              " 位学生的账号有效期从现在起重设为 " +
              d +
              " 天？"
            : "立即停用所选学生的访问权限？"),
      )
    )
      return;
    run(async () => {
      await api(
        "groups/" + group.id + "/validity",
        { students: ids, days: d },
        "PUT",
      );
      await refresh();
      pick([]);
      msg("已调整账号有效期");
    });
  }
  return (
    <Modal title={group.name + " · 学生账号有效期"} close={close} wide>
      <p>
        从本次设置起重新计时。到期后自动禁止访问，保留作业和点评。调整会影响该账号加入的所有班级。
      </p>
      <div className="row">
        <Btn
          kind="text"
          onClick={() =>
            pick(
              ids.length
                ? []
                : people.filter((p) => p.manageable).map((p) => p.id),
            )
          }
        >
          {ids.length ? "取消选择" : "选择全班"}
        </Btn>
        <Field
          label="有效天数"
          type="number"
          value={days}
          min={1}
          max={3650}
          onChange={setDays}
        />
        <Btn
          kind="primary"
          disabled={
            !ids.length || !Number.isInteger(days) || days < 1 || days > 3650
          }
          onClick={() => change(days)}
        >
          重设有效期
        </Btn>
        <Btn disabled={!ids.length} onClick={() => change(0)}>
          立即到期
        </Btn>
      </div>
      <small role="status">
        已选 {ids.length} 人 · 有效期为 1 至 3650 的整数天。
      </small>
      {people.map((v) => (
        <label key={v.id} className="check taskLine">
          <input
            type="checkbox"
            disabled={!v.manageable}
            checked={ids.includes(v.id)}
            onChange={() =>
              pick(
                ids.includes(v.id)
                  ? ids.filter((x) => x !== v.id)
                  : [...ids, v.id],
              )
            }
          />
          <span>
            {v.name}　{v.login}
          </span>
          <span>
            {!v.enabled
              ? "已停用"
              : v.expires_at <= h.now
                ? "已到期"
                : Math.ceil((v.expires_at - h.now) / 86400) + " 天"}
            　{fmt(v.expires_at)}
            {!v.manageable && " · 请联系管理员"}
          </span>
        </label>
      ))}
    </Modal>
  );
}
