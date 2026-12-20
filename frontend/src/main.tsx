import React, { useEffect, useState, useRef, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  Network,
  PanelsTopLeft,
  MonitorPlay,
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
  AppFrame,
  scrollPageTop,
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
const Prep = lazy(() => import("./prep"));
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
function Login({ demo, login, prep }: any) {
  const [id, setId] = useState(""),
    [pw, setPw] = useState("");
  return (
    <main className="login">
      <div className="loginWrap">
        <section className="welcome">
          <Brand />
          <div>
            <h1>
              {prep ? "计算机网络" : "网络规划"}
              <br />
              {prep ? "模拟答辩" : "智能答辩系统"}
            </h1>
            <p>
              {prep
                ? "用自己的设计，练习讲清每一次选择"
                : "计算机网络 · 项目式教学"}
            </p>
          </div>
          <div className="loginSteps">
            {(prep
              ? [
                  [BookOpen, "自选或按教师指定范围练习"],
                  [NotebookPen, "上传方案或拓扑图"],
                  [Mic, "围绕作品逐题讨论"],
                  [ClipboardCheck, "查看反馈并重练薄弱项"],
                ]
              : [
                  [BookOpen, "选择建设场景"],
                  [NotebookPen, "提交规划方案"],
                  [Mic, "与 AI 甲方答辩"],
                  [ClipboardCheck, "核对证据与评价"],
                ]
            ).map(([Icon, name]: any, i) => (
              <div key={name}>
                <Icon />
                {name}
              </div>
            ))}
          </div>
          <small>
            {prep
              ? "预答辩用于练习，正式答辩在教室进行。"
              : "计算机网络　·　课程管理版"}
          </small>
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
                <Pill>虚构账号 · 自配 AI 可能计费</Pill>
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
    ["在线预答辩", MonitorPlay, Prep],
  ],
  student: [
    ["我的任务", PanelsTopLeft, Home],
    ["方案提交", NotebookPen, Submit],
    ["答辩室", Mic, Room],
    ["学习报告", FileCheck2, History],
    ["在线预答辩", MonitorPlay, Prep],
  ],
  admin: [["系统管理", Settings, Admin]],
};
function Expiry({ h, refresh }: any) {
  const [seconds, set] = useState(h.user.expires_at - h.now);
  useEffect(() => {
    const start = Date.now();
    let fetching = false;
    const tick = () => {
      const left =
        h.user.expires_at - h.now - Math.floor((Date.now() - start) / 1000);
      set(left);
      if (left <= 0 && !fetching) {
        fetching = true;
        refresh()
          .catch(() => {})
          .finally(() => {
            fetching = false;
          });
      }
    };
    tick();
    const timer = window.setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [h.user.expires_at, h.now]);
  return (
    <small title={new Date(h.user.expires_at * 1000).toLocaleString()}>
      剩余{" "}
      {seconds >= 86400
        ? Math.ceil(seconds / 86400) + " 天"
        : Math.max(0, Math.ceil(seconds / 60)) + " 分钟"}
    </small>
  );
}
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
  const draftPending = useRef(false);
  const sidebar = useRef<HTMLElement>(null);
  const canLeave = () =>
    !draftPending.current || confirm("回答还未保存，确定放弃修改并离开？");
  useEffect(() => {
    if (!menu) return;
    const small = matchMedia("(max-width: 1050px)");
    const restore = document.querySelector(".hamburger");
    const closeMenu = () => open(false);
    const drawer = sidebar.current;
    if (!drawer || !small.matches) {
      closeMenu();
      return;
    }
    drawer
      .querySelector<HTMLButtonElement>("button.current,button.closeCourseMenu")
      ?.focus();
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMenu();
      }
    };
    small.addEventListener("change", closeMenu);
    drawer.addEventListener("keydown", escape);
    return () => {
      small.removeEventListener("change", closeMenu);
      drawer.removeEventListener("keydown", escape);
      if (
        restore instanceof HTMLElement &&
        !document.querySelector('[role="dialog"]')
      )
        restore.focus({ preventScroll: true });
    };
  }, [menu]);
  function go(n: number, x = {}, force = false) {
    if (!force && !canLeave()) return;
    setState(x);
    setPage(n);
    open(false);
    scrollPageTop();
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
      go(0, {}, true);
    };
    window.addEventListener("sessionExpired", expired);
    api("status")
      .then((v) => {
        setStatus(v);
        if (v.signed_in)
          refresh()
            .then((data) => {
              if (v.prep_home && data.user.role !== "admin")
                go(menus[data.user.role].length - 1);
            })
            .catch(() => {});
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
      const data = await refresh();
      go(
        status?.prep_home && data.user.role !== "admin"
          ? menus[data.user.role].length - 1
          : 0,
      );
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
  const focusPrep = !!status?.prep_home && role !== "admin";
  const goPrep = (jump = "home") => go(items.length - 1, { jump });
  const links = items.map(([text, I, screen], n) => (
    <button
      key={text}
      aria-current={page === n ? "page" : undefined}
      className={page === n ? "current" : ""}
      onClick={() => (screen === Prep ? goPrep() : go(n))}
    >
      <I />
      {text}
    </button>
  ));
  return (
    <>
      {!logged ? (
        status ? (
          <Login prep={status.prep_home} demo={status.demo} login={login} />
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
            draftPending,
            focusPrep,
            goPrep,
          }}
        >
          <div className={"shell " + (menu ? "opened" : "")}>
            {menu && <div className="veil" onClick={() => open(false)} />}
            <aside id="course-navigation" ref={sidebar} aria-label="课程导航">
              <Brand />
              <button className="closeCourseMenu" onClick={() => open(false)}>
                收起导航
              </button>
              <div className="roleTitle">{labels[role]}端</div>
              <nav>
                {focusPrep ? (
                  <>
                    {links.at(-1)}
                    {role === "student" ? (
                      <>
                        <button onClick={() => goPrep("new")}>
                          <Library />
                          新建练习
                        </button>
                        <button onClick={() => goPrep("tasks")}>
                          <ClipboardCheck />
                          任务列表
                        </button>
                        <button onClick={() => goPrep("history")}>
                          <BookOpen />
                          练习记录
                        </button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => goPrep("publish")}>
                          <NotebookPen />
                          新建预答辩
                        </button>
                        {links[2]}
                        {links[5]}
                      </>
                    )}
                    {(role === "teacher" || h.tasks.length > 0) && (
                      <details
                        className="legacyPages"
                        open={
                          Page !== Prep &&
                          Page !== Manage &&
                          Page !== CalculatorPage
                        }
                      >
                        <summary>其他课程工具</summary>
                        {links
                          .slice(0, -1)
                          .filter(
                            (_, n) => role !== "teacher" || ![2, 5].includes(n),
                          )}
                      </details>
                    )}
                  </>
                ) : (
                  links
                )}
              </nav>
              <div className="sideEnd">
                <div className="profile">
                  <b>{h.user.name[0]}</b>
                  <div>
                    {h.user.name}
                    <small>{h.user.login}</small>
                    {h.user.expires_at && <Expiry h={h} refresh={refresh} />}
                  </div>
                </div>
                <button
                  onClick={() => {
                    open(false);
                    show(true);
                  }}
                >
                  <KeyRound />
                  修改密码
                </button>
                <button
                  onClick={() => {
                    if (canLeave()) logout();
                  }}
                >
                  <LogOut />
                  退出登录
                </button>
              </div>
            </aside>
            <div className="main" inert={menu}>
              <header>
                <Btn
                  kind="icon hamburger"
                  aria-label="导航"
                  aria-controls="course-navigation"
                  aria-expanded={menu}
                  onClick={() => open(true)}
                >
                  <Menu />
                </Btn>
                <span className="crumb">
                  {Page === Prep ? "网络问辩" : course?.name || "网络问辩"}
                  <ChevronRight />
                  {entry[0]}
                </span>
                <div className="row">
                  {h.demo && <Pill tone="amber">演示环境</Pill>}
                  {Page === Prep && (
                    <span className="row courseUser">
                      <UserRound size={18} />
                      {h.user.name}
                    </span>
                  )}
                  {Page !== Prep &&
                    !(
                      focusPrep &&
                      (Page === Manage || Page === CalculatorPage)
                    ) &&
                    t && (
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
                  <Page
                    key={
                      Page === Prep
                        ? "prep"
                        : String(page) + t?.id + JSON.stringify(state)
                    }
                  />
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
        <div className="working" role="status">
          <div>
            <LoaderCircle className="spin" />
            正在处理，请稍候
          </div>
        </div>
      )}
      {toast && (
        <div role="status">
          <button className="toast" onClick={() => msg("")} title="关闭提示">
            {toast}
          </button>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <AppFrame>
    <App />
  </AppFrame>,
);
