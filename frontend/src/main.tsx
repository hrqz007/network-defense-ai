import React, { useEffect, useState, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  Network,
  PanelsTopLeft,
  School,
  BookOpen,
  BarChart3,
  Users,
  NotebookPen,
  Mic,
  FileCheck2,
  Settings,
  Menu,
  LogOut,
  ChevronsUpDown,
  ShieldCheck,
  ChevronRight,
  KeyRound,
  UserRound,
  GraduationCap,
  ClipboardCheck,
  Library,
  Calculator,
  LoaderCircle,
} from "lucide-react";
import {
  Ctx,
  api,
  labels,
  Btn,
  Field,
  Modal,
  Empty,
  Pill,
  Next,
  find,
} from "./core";
import { Home, Cases, Manage, CalculatorPage } from "./teacher";
import { Submit, Room, Playback, History } from "./student";
import "./style.css";
const Analysis = lazy(() => import("./analysis"));
const Admin = lazy(() => import("./admin"));
function Brand() {
  return (
    <div className="brand">
      <span>
        <Network size={24} />
      </span>
      <div>
        网络问辩<small>Network Defense AI</small>
      </div>
    </div>
  );
}
function Login({ demo, login }: any) {
  const [id, setId] = useState(""),
    [pw, setPw] = useState("");
  return (
    <main className="login">
      <div className="loginWrap">
        <section className="welcome">
          <Brand />
          <div>
            <h1>
              网络规划
              <br />
              智能答辩系统
            </h1>
            <p>计算机网络 · 项目式教学</p>
          </div>
          <div className="loginSteps">
            {[
              [BookOpen, "选择建设场景"],
              [NotebookPen, "提交规划方案"],
              [Mic, "与 AI 甲方答辩"],
              [ClipboardCheck, "核对证据与评价"],
            ].map(([Icon, name]: any, i) => (
              <div key={name}>
                <Icon />
                {name}
              </div>
            ))}
          </div>
          <small>计算机网络　·　课程管理版</small>
        </section>
        <section className="sign">
          <h1>登录网络问辩</h1>
          <p className="muted">使用课程账号进入你的工作台</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              login(id, pw);
            }}
          >
            <Field
              label="账号"
              autoComplete="username"
              placeholder="请输入账号或学号"
              value={id}
              onChange={setId}
              required
            />
            <Field
              label="密码"
              autoComplete="current-password"
              type="password"
              placeholder="请输入密码"
              value={pw}
              onChange={setPw}
              required
            />
            <Btn type="submit" kind="primary">
              登录
              <ChevronRight />
            </Btn>
          </form>
          {demo && (
            <div className="demoEntry">
              <div className="sectionHead">
                <h3>演示体验</h3>
                <Pill>虚构数据 · 模拟服务</Pill>
              </div>
              <div className="two">
                {[
                  ["teacher", "教师工作台", School],
                  ["student1", "学生一", GraduationCap],
                  ["peer", "第二位教师", Users],
                  ["student2", "学生二", GraduationCap],
                  ["admin", "系统管理", ShieldCheck],
                ].map(([id, label, I]: any) => (
                  <Btn key={id} onClick={() => login(id, "NetworkDemo!")}>
                    <I />
                    {label}
                  </Btn>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
const menus = {
  teacher: [
    ["工作台", PanelsTopLeft, Home],
    ["项目案例", Library, Cases],
    ["课程与任务", School, Manage],
    ["答辩与盲评", FileCheck2, History],
    ["教学分析", BarChart3, Analysis],
    ["网络计算", Calculator, CalculatorPage],
  ],
  student: [
    ["我的任务", PanelsTopLeft, Home],
    ["方案提交", NotebookPen, Submit],
    ["答辩室", Mic, Room],
    ["学习报告", FileCheck2, History],
  ],
  admin: [["系统管理", Settings, Admin]],
};
function App() {
  const [h, setH] = useState<any>(),
    [status, setStatus] = useState<any>(),
    [page, setPage] = useState(0),
    [taskId, choose] = useState(""),
    [state, setState] = useState<any>({}),
    [menu, open] = useState(false),
    [change, show] = useState(false),
    [pass, setPass] = useState({ old: "", new: "" }),
    [loading, setLoad] = useState(false),
    [toast, msg] = useState(""),
    [logged, setLogged] = useState(false);
  function go(n: number, x = {}) {
    setState(x);
    setPage(n);
    open(false);
    window.scrollTo(0, 0);
  }
  const refresh = async () => {
    const data = await api("home");
    setH(data);
    setLogged(true);
    return data;
  };
  async function run(f: () => any, text = "", busy = true) {
    if (busy) setLoad(true);
    try {
      const v = await f();
      if (text) msg(text);
      return v;
    } catch (e: any) {
      msg(e.message || "操作失败");
    } finally {
      if (busy) setLoad(false);
    }
  }
  useEffect(() => {
    const expired = () => {
      msg("");
      setLogged(false);
      setH(null);
      choose("");
      go(0);
    };
    window.addEventListener("sessionExpired", expired);
    api("status")
      .then((v) => {
        setStatus(v);
        if (v.signed_in) refresh().catch(() => {});
      })
      .catch(() => msg("无法连接服务，请刷新页面"));
    return () => window.removeEventListener("sessionExpired", expired);
  }, []);
  useEffect(() => {
    if (toast) {
      const k = setTimeout(() => msg(""), 4900);
      return () => clearTimeout(k);
    }
  }, [toast]);
  const login = (login, password) =>
    run(async () => {
      await api("login", { login, password });
      go(0);
      await refresh();
    });
  const logout = () =>
    run(async () => {
      await api("logout", {});
      window.dispatchEvent(new Event("sessionExpired"));
    });
  const role = h?.user.role,
    items = menus[role] || [],
    entry = items[page] || items[0] || [],
    Page = entry[2],
    t = find(h?.tasks, taskId) || h?.tasks?.[0],
    g = find(h?.groups, t?.group_id),
    course = find(h?.courses, g?.course);
  return (
    <>
      {!logged ? (
        status ? (
          <Login demo={status.demo} login={login} />
        ) : (
          <Empty>正在连接教学服务…</Empty>
        )
      ) : (
        <Ctx.Provider
          value={{
            h,
            role,
            t,
            g,
            course,
            go,
            state,
            refresh,
            run,
            msg,
            choose,
          }}
        >
          <div className={"shell " + (menu ? "opened" : "")}>
            {menu && <div className="veil" onClick={() => open(false)} />}
            <aside>
              <Brand />
              <div className="roleTitle">{labels[role]}端</div>
              <nav>
                {items.map(([text, I], n) => (
                  <button
                    key={text}
                    className={page === n ? "current" : ""}
                    onClick={() => go(n)}
                  >
                    <I />
                    {text}
                  </button>
                ))}
              </nav>
              <div className="sideEnd">
                <div className="profile">
                  <b>{h.user.name[0]}</b>
                  <div>
                    {h.user.name}
                    <small>{h.user.login}</small>
                  </div>
                </div>
                <button onClick={() => show(true)}>
                  <KeyRound />
                  修改密码
                </button>
                <button onClick={logout}>
                  <LogOut />
                  退出登录
                </button>
              </div>
            </aside>
            <div className="main">
              <header>
                <Btn
                  kind="icon hamburger"
                  aria-label="导航"
                  onClick={() => open(true)}
                >
                  <Menu />
                </Btn>
                <span className="crumb">
                  {course?.name || "网络问辩"}
                  <ChevronRight />
                  {entry[0]}
                </span>
                <div className="row">
                  {h.demo && <Pill tone="amber">演示环境</Pill>}
                  {t && (
                    <label className="switch">
                      <School />
                      <select
                        aria-label="切换班级任务"
                        value={t.id}
                        onChange={(e) => {
                          choose(e.target.value);
                          go(0);
                        }}
                      >
                        {h.tasks.map((x) => (
                          <option key={x.id} value={x.id}>
                            {find(h.groups, x.group_id)?.name} / {x.name}
                          </option>
                        ))}
                      </select>
                      <ChevronsUpDown />
                    </label>
                  )}
                </div>
              </header>
              <main className="content">
                <Suspense fallback={<Empty>加载中…</Empty>}>
                  <Page key={String(page) + t?.id + JSON.stringify(state)} />
                </Suspense>
              </main>
            </div>
          </div>
          {change && (
            <Modal close={() => show(false)} title="修改登录密码">
              <Field
                type="password"
                label="原密码"
                value={pass.old}
                onChange={(old) => setPass({ ...pass, old })}
              />
              <Field
                type="password"
                label="新密码（至少 10 位）"
                value={pass.new}
                onChange={(v) => setPass({ ...pass, new: v })}
              />
              <Btn
                kind="primary"
                onClick={() =>
                  run(async () => {
                    await api("password", pass);
                    show(false);
                    setPass({ old: "", new: "" });
                    await logout();
                  }, "密码已更新，请重新登录")
                }
              >
                确认修改
              </Btn>
            </Modal>
          )}
        </Ctx.Provider>
      )}
      {loading && (
        <div className="working">
          <div>
            <LoaderCircle className="spin" />
            正在处理，请稍候
          </div>
        </div>
      )}
      {toast && (
        <button className="toast" onClick={() => msg("")} role="status">
          {toast}
        </button>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
