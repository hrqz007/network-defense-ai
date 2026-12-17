import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Network,
  Settings2,
  BookOpen,
  MessagesSquare,
  Clock3,
  MonitorCheck,
  ChevronRight,
  ChevronLeft,
  KeyRound,
  ExternalLink,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  LoaderCircle,
  ShieldCheck,
  TriangleAlert,
  ArrowUpRight,
  Compass,
  History,
  ArrowRight,
  Plus,
  X,
  ScanLine,
  Lightbulb,
  RefreshCw,
} from "lucide-react";
import { AppFrame, scrollPageTop, api, Btn, Field, Modal, Pill } from "./core";
import { Setup, initial } from "./setup";
import { Room, Report, Material } from "./practiceRoom";
import "./style.css";
import "./practice.css";

function Settings({ studio, close, save }: any) {
  const c = studio.config;
  const [provider, setProvider] = useState(c.provider),
    [workspace, setWS] = useState(c.workspace),
    [secret, setSecret] = useState(""),
    [visible, eye] = useState(false),
    [remember, setRemember] = useState(c.remember),
    [info, tell] = useState(""),
    [error, err] = useState(""),
    [busy, work] = useState("");
  const v = studio.presets[provider];
  const kept =
    c.configured && c.provider === provider && workspace === c.workspace;
  const data = { provider, workspace, key: secret.trim(), remember };
  async function act(k: string) {
    if (busy) return;
    if (
      k === "probe" &&
      !confirm("向所选服务商发送一条简短的文字测试，可能产生费用。继续吗？")
    )
      return;
    if (k === "forget" && !confirm("清除本机保存的密钥？练习记录会保留。"))
      return;
    err("");
    tell("");
    work(k);
    try {
      if (k === "probe") {
        const x = await api("probe", data);
        tell("文字连接成功 · " + x.model);
        return;
      }
      if (k === "forget") await api("profile", undefined, "DELETE");
      else await api("profile", data, "PUT");
      setSecret("");
      await save();
    } catch (e: any) {
      err(e.message);
    } finally {
      work("");
    }
  }
  return (
    <Modal title="AI 设置" close={close}>
      <div className="keybox">
        <p className="muted">
          选择服务商，粘贴自己的 API Key 即可。地址、对话和识图模型已配好。
        </p>
        <Field
          label="模型服务商"
          value={provider}
          options={Object.keys(studio.presets).map((k) => ({
            id: k,
            name: studio.presets[k].name,
          }))}
          onChange={(x) => {
            setProvider(x);
            setSecret("");
            setWS(x === c.provider ? c.workspace : "");
            err("");
            tell("");
          }}
        />
        <div className="preset">
          <div className="line">
            <ScanLine />{" "}
            <span>
              {v.model === v.vision
                ? "对话与读图"
                : "文字 " + v.model + " · 读图"}
              　<b style={{ marginLeft: 8 }}>{v.vision}</b>
            </span>
          </div>
          <div>
            {workspace
              ? "https://" +
                workspace +
                ".cn-beijing.maas.aliyuncs.com/compatible-mode/v1"
              : v.url}
          </div>
        </div>
        {provider === "qwen" && (
          <details>
            <summary>百炼业务空间专属域名（可选）</summary>
            <Field
              label="北京业务空间 ID"
              value={workspace}
              onChange={(x) => {
                setWS(x.trim());
                setSecret("");
              }}
            />
          </details>
        )}
        <div className="spread">
          <b>API Key</b>
          <a href={v.keys} target="_blank" rel="noreferrer">
            获取密钥 <ExternalLink />
          </a>
        </div>
        <div className="pass">
          <input
            aria-label="API Key"
            type={visible ? "text" : "password"}
            autoComplete="off"
            spellCheck={false}
            value={secret}
            onChange={(e) => {
              setSecret(e.target.value);
              err("");
              tell("");
            }}
            placeholder={
              kept ? "已设置，留空保留原密钥" : "粘贴 " + v.name + " 的 API Key"
            }
          />
          <Btn
            kind="icon"
            aria-label={visible ? "隐藏密钥" : "显示密钥"}
            onClick={() => eye(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </Btn>
        </div>
        {c.canRemember && (
          <Field
            check
            label="在这台个人电脑上用 Windows 加密记住密钥"
            value={remember}
            onChange={setRemember}
          />
        )}
        <small>
          默认只保留至启动窗口关闭。保存设置不会发起测试。测试和 AI
          练习使用你的服务商额度，图片只在首次读图时发送。公共电脑请勿勾选记住密钥。
        </small>
        {error && <div className="notice">{error}</div>}
        {info && <div className="ok">{info}</div>}
        <div className="spread">
          <div>
            {(c.configured || c.problem) && (
              <Btn kind="text" disabled={!!busy} onClick={() => act("forget")}>
                <Trash2 />
                清除密钥
              </Btn>
            )}
          </div>
          <div className="line">
            <Btn
              disabled={!!busy || (!kept && !secret.trim())}
              onClick={() => act("probe")}
            >
              {busy === "probe" ? "正在测试…" : "测试连接"}
            </Btn>
            <Btn
              kind="primary"
              disabled={!!busy || (!kept && !secret.trim())}
              onClick={() => act("save")}
            >
              保存设置
            </Btn>
          </div>
        </div>
      </div>
    </Modal>
  );
}
function Guides({ studio, onPick }: any) {
  const [idx, sel] = useState(3);
  const g = studio.guides[idx];
  return (
    <div className="pgrid guideGrid">
      <section className="paper navlist">
        {studio.guides.map((x, i) => (
          <button
            key={x.title}
            onClick={() => sel(i)}
            className={i === idx ? "selected" : ""}
          >
            <span>{String(i + 1).padStart(2, "0")}</span>
            {x.title}
            <ChevronRight />
          </button>
        ))}
      </section>
      <article className="paper guide">
        <div className="spread">
          <h2>{g.title}</h2>
          <Pill>虚构练习条件</Pill>
        </div>
        <p>
          {g.goal} {g.sample}。
        </p>
        <h3>可以按这三步准备</h3>
        {g.steps.map((v, i) => (
          <div className="seq" key={v}>
            <strong>{i + 1}</strong>
            <div>{v}</div>
          </div>
        ))}
        <div className="try">
          <b>想一想</b>　如果{g.change}，原设计中最先要核对什么？
        </div>
        <p className="muted">
          涉及知识　{g.knowledge}
          <br />
          原理实验室　{g.lab}
        </p>
        <Btn kind="primary" onClick={() => onPick(g.title)}>
          用这个方向出题 <ArrowRight />
        </Btn>
      </article>
    </div>
  );
}
function Previous({ studio, resume, remove, home }: any) {
  if (!studio.history.length)
    return (
      <section className="paper nothing">
        <History />
        <h2>还没有练习记录</h2>
        <p>完成第一轮后，可以在这里继续练习或查看复盘。</p>
        <Btn kind="primary" onClick={home}>
          新建模拟答辩
        </Btn>
      </section>
    );
  return (
    <section className="paper previous">
      {studio.history.map((r) => (
        <div key={r.id} className="record">
          <button onClick={() => resume(r.id)}>
            <span>
              <b>{r.title}</b>{" "}
              <Pill tone={r.node === "done" ? "" : "blue"}>
                {r.node === "done" ? "已复盘" : "可继续"}
              </Pill>
              <small>
                {studio.modes[r.mode]}　·　{r.online ? "AI" : "示例"}　·　
                {r.progress} 轮　·　
                {new Date(r.updated).toLocaleString("zh-CN", { hour12: false })}
              </small>
            </span>
            <span>
              {r.node === "done" ? "查看复盘" : "继续练习"}
              <ChevronRight />
            </span>
          </button>
          <Btn kind="icon" aria-label="删除练习" onClick={() => remove(r.id)}>
            <Trash2 />
          </Btn>
        </div>
      ))}
    </section>
  );
}
function App() {
  const [studio, show] = useState<any>(),
    [page, navigate] = useState("home"),
    [cfg, settings] = useState(false),
    [draft, edit] = useState<any>(initial),
    [session, put] = useState<any>(),
    [error, err] = useState(""),
    [busy, work] = useState(false),
    [pulse, tick] = useState<any>(),
    [zoom, enlarge] = useState(""),
    [received, saved] = useState(false);
  const [scale, magnify] = useState(100);
  useEffect(() => {
    magnify(100);
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") enlarge("");
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [zoom]);
  const active = useRef(false);
  async function refresh() {
    const s = await api("studio");
    show(s);
    return s;
  }
  useEffect(() => {
    refresh()
      .then(async (s) => {
        const id = location.hash.slice(1);
        if (s.history.some((h) => h.id === id)) await openRun(id);
      })
      .catch((e) => err(e.message));
  }, []);
  function go(p: string) {
    if (active.current) return;
    err("");
    put(null);
    tick(null);
    navigate(p);
    history.replaceState(null, "", location.pathname);
    scrollPageTop();
    if (p === "history") refresh().catch((e) => err(e.message));
  }
  function select(r) {
    put(r);
    history.replaceState(null, "", "#" + r.id);
    navigate("run");
  }
  async function guard(fn) {
    if (active.current) return;
    active.current = true;
    err("");
    work(true);
    try {
      await fn();
    } catch (e: any) {
      err(e.message);
    } finally {
      active.current = false;
      work(false);
      tick(null);
    }
  }
  async function step(r, watch = false) {
    select(r);
    if (["ready", "done"].includes(r.node)) return;
    const path = "runs/" + r.id;
    let running = true;
    const progress = async () => {
      try {
        let ps = await api(path + "/status");
        if (running) tick(ps);
        return ps;
      } catch {
        return null;
      }
    };
    const timer = window.setInterval(progress, 850);
    try {
      if (watch) {
        while ((await progress())?.busy)
          await new Promise((res) => setTimeout(res, 800));
        select(await api(path));
      } else select(await api(path + "/continue", {}));
    } catch (e) {
      try {
        select(await api(path));
      } catch {}
      throw e;
    } finally {
      running = false;
      clearInterval(timer);
    }
  }
  async function openRun(id) {
    await guard(async () => {
      const r = await api("runs/" + id);
      select(r);
      scrollPageTop();
      if (r.busy) await step(r, true);
      else if (r.can_recover) {
        select(await api("runs/" + id + "/continue?recover_only=true", {}));
      }
    });
  }
  function start(online) {
    if (online && !studio.config.configured) {
      settings(true);
      return;
    }
    guard(async () => {
      const r = await api("runs", {
        mode: draft.mode,
        topic: draft.topic,
        text: draft.text,
        level: draft.level,
        limit: draft.limit,
        scope: draft.scope,
        provider: studio.config.provider,
        images: online
          ? draft.pictures.filter((p) => p.selected).map((p) => p.url)
          : [],
        online,
        consent: online,
      });
      saved(false);
      edit({ ...initial });
      scrollPageTop();
      await step(r);
    });
  }
  async function act(kind, text = "", finish = false, ref = 0) {
    if (
      session.online &&
      kind !== "hint" &&
      (!studio.config.configured || studio.config.provider !== session.provider)
    ) {
      settings(true);
      return;
    }
    return guard(async () => {
      const r = await api("runs/" + session.id + "/action", {
        kind,
        text,
        finish,
        ref,
        turn: session.turns.length,
      });
      await step(r);
    });
  }
  function remove(id) {
    if (!confirm("删除本次练习及保存在本机的图文记录？删除后无法恢复。"))
      return;
    guard(async () => {
      await api("runs/" + id, undefined, "DELETE");
      await refresh();
    });
  }
  const config = studio?.config,
    run = page === "run",
    card = run && session,
    ready = card?.node === "ready",
    done = card?.node === "done",
    needsRestart =
      !studio?.version &&
      card?.node === "ask" &&
      card.error?.includes("结构或引用"),
    waitingInChat = busy && !ready && !done && card?.turns?.length > 0,
    p = pulse || card;
  function replay(r) {
    edit({
      ...initial,
      mode: r.mode,
      topic: r.topic || r.project?.title || "",
      text: r.text,
      level: r.level,
      limit: r.limit,
      scope: r.scope || [],
      pictures: r.images.map((url, i) => ({
        url,
        where: "图 " + (i + 1),
        selected: true,
      })),
    });
    go("home");
  }
  if (!studio)
    return <div className="nothing">{error || "正在打开学生模拟答辩室…"}</div>;
  const menus = [
    ["home", "模拟答辩", MessagesSquare],
    ["guides", "项目指南", Compass],
    ["history", "练习记录", Clock3],
  ];
  return (
    <div className="studentApp">
      <div className="pnav">
        <div className="navin">
          <button className="pbrand" disabled={busy} onClick={() => go("home")}>
            <span>
              <Network />
            </span>
            网络问辩
          </button>
          <div className="ptabs">
            {menus.map(([id, label, Icon]: any) => (
              <button
                key={id}
                disabled={busy}
                className={
                  page === id || (run && id === "home") ? "current" : ""
                }
                onClick={() => go(id)}
              >
                <Icon />
                {label}
              </button>
            ))}
          </div>
          <button
            className="apiGear"
            disabled={busy}
            onClick={() => settings(true)}
          >
            <i className={config.configured ? "green" : ""} />
            {config.configured
              ? studio.presets[config.provider].name
              : "未配置"}
            <span />
            <Settings2 /> AI 设置
          </button>
        </div>
      </div>
      <main className={"practiceMain" + (run ? " inRun" : "")}>
        {!run && (
          <div className="spread ptitle">
            <div>
              <h1>
                {
                  {
                    home: "开始一次模拟答辩",
                    guides: "项目指南",
                    history: "练习记录",
                  }[page]
                }
              </h1>
              <p>
                {
                  {
                    home: "选一种方式，让 AI 扮演甲方，陪你把网络设计讲清楚。",
                    guides:
                      "先看不同项目怎么做，再用自己的方案练习说明和验证。",
                    history:
                      "记录只保存在这台电脑的当前用户下，可以随时接着练。",
                  }[page]
                }
              </p>
            </div>
            {page !== "home" && (
              <Btn kind="primary" onClick={() => go("home")}>
                <Plus />
                新建练习
              </Btn>
            )}
          </div>
        )}
        {config.problem && (
          <p className="notice">上次保存的密钥无法解密，请在本机重新填写。</p>
        )}
        {received && !run && (
          <div className="ok">
            <CheckCircle2 /> 设置已保存。点击开始答辩时才会发送材料。
            <Btn kind="icon" aria-label="关闭提示" onClick={() => saved(false)}>
              <X />
            </Btn>
          </div>
        )}
        {error && (
          <div role="alert" className="notice line">
            <TriangleAlert />
            {error}
            <Btn kind="icon" aria-label="关闭提示" onClick={() => err("")}>
              <X />
            </Btn>
          </div>
        )}
        {page === "home" && (
          <Setup
            {...{ draft, edit, studio, start, busy, enlarge }}
            settings={() => settings(true)}
            guides={() => go("guides")}
          />
        )}
        {page === "guides" && (
          <Guides
            studio={studio}
            onPick={(topic) => {
              edit({ ...initial, topic });
              go("home");
            }}
          />
        )}
        {page === "history" && (
          <Previous
            {...{ studio, remove }}
            resume={openRun}
            home={() => go("home")}
          />
        )}
        {card && (
          <>
            <div className="spread runHead">
              <div className="line">
                <Btn
                  kind="icon"
                  disabled={busy}
                  aria-label="返回练习记录"
                  onClick={() => go("history")}
                >
                  <ChevronLeft />
                </Btn>
                <h2>
                  {card.project?.title || card.topic || studio.modes[card.mode]}
                </h2>
                <Pill tone={card.online ? "blue" : "amber"}>
                  {card.online
                    ? studio.presets[card.provider].name
                    : "示例练习"}
                </Pill>
              </div>
              <div className="line">
                {done ? (
                  <>
                    <Btn onClick={() => window.print()}>打印 / PDF</Btn>
                    <Btn kind="primary" onClick={() => replay(card)}>
                      <RefreshCw />
                      再练一次
                    </Btn>
                  </>
                ) : (
                  <small>
                    {card.level}　·　{card.limit} 轮
                  </small>
                )}
              </div>
            </div>
            {!ready && !done && !waitingInChat && (
              <div className="paper preparation">
                {busy ? <LoaderCircle className="spin" /> : <TriangleAlert />}
                <h2>{busy ? studio.nodes[p.node] : "练习已暂停"}</h2>
                <p>
                  {busy
                    ? "正在按步骤处理，完成后自动进入下一步。"
                    : "已保留上次进度，继续时从「" +
                      studio.nodes[card.node] +
                      "」开始。"}
                  {card.error && !error && !needsRestart
                    ? " " + card.error
                    : ""}
                </p>
                <div className="line milestones">
                  {Array.from(new Set((p.events || []).map((v) => v.step))).map(
                    (x: any) => (
                      <span key={x}>
                        <CheckCircle2 /> {studio.nodes[x]}
                      </span>
                    ),
                  )}
                </div>
                {needsRestart && (
                  <p className="notice">
                    此窗口仍连接旧版后台。请重新双击「启动网络问辩.bat」，在新窗口的「练习记录」中继续本次练习。
                  </p>
                )}
                {!busy && !needsRestart && (
                  <div className="line">
                    <Btn onClick={() => replay(card)}>调整材料</Btn>
                    <Btn kind="primary" onClick={() => guard(() => step(card))}>
                      从本步继续 <ArrowRight />
                    </Btn>
                  </div>
                )}
                {busy && (
                  <small>
                    本次练习已经收到{" "}
                    {typeof p.calls === "number" ? p.calls : p.calls.length}{" "}
                    次模型响应
                  </small>
                )}
              </div>
            )}
            {ready &&
              card.online &&
              (!config.configured || config.provider !== card.provider) && (
                <div className="line notice">
                  已恢复题目。提交回答前，请在右上角「AI
                  设置」中配置本次练习使用的{" "}
                  {studio.presets[card.provider].name} 密钥。
                </div>
              )}
            {(ready || waitingInChat) && (
              <Room
                key={card.id}
                {...{ studio, busy, act, enlarge }}
                pending={waitingInChat ? studio.nodes[p.node] : ""}
                s={card}
              />
            )}
            {done && (
              <Report
                studio={{
                  ...studio,
                  repeatGaps: (scope: string[]) => {
                    edit({ ...initial, scope });
                    go("home");
                  },
                }}
                enlarge={enlarge}
                s={card}
              />
            )}
          </>
        )}
      </main>
      {cfg && (
        <Settings
          studio={studio}
          close={() => settings(false)}
          save={async () => {
            let v = await refresh();
            settings(false);
            saved(v.config.configured);
            err("");
          }}
        />
      )}
      {zoom && (
        <div role="dialog" className="imgLayer" onClick={() => enlarge("")}>
          <button onClick={() => enlarge("")}>
            <X /> 关闭
          </button>
          <div className="zoomBar" onClick={(e) => e.stopPropagation()}>
            <button
              aria-label="缩小"
              disabled={scale <= 50}
              onClick={() => magnify((v) => v - 25)}
            >
              −
            </button>
            <span>{scale}%</span>
            <button
              aria-label="放大"
              disabled={scale >= 350}
              onClick={() => magnify((v) => v + 25)}
            >
              ＋
            </button>
          </div>
          <img
            style={{ width: scale + "%" }}
            src={zoom}
            onClick={(e) => e.stopPropagation()}
            alt="放大查看拓扑材料"
          />
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <AppFrame>
    <App />
  </AppFrame>,
);
