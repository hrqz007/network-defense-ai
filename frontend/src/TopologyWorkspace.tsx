import { reviewQuestion, FindingSolution } from "./RemedyPanel";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Bot,
  CheckCheck,
  ChevronRight,
  GitCompare,
  LocateFixed,
  Maximize2,
  Minimize2,
  Network,
  Search,
  X,
} from "lucide-react";
import {
  deviceIds,
  labelDevices,
  useGuideProject,
  useLocalDevices,
} from "./deviceNames";
import { openPacket } from "./packetView";
import { DeviceIdentity } from "./DeviceDirectory";
import type { Preview } from "./packet";
import { MapGuide, useGuideReceiver } from "./ProjectGuide";
import { guideText } from "./guideDisplay";
import { NetworkLessonPanel } from "./NetworkLessonPanel";
import { TopologyCanvas } from "./TopologyCanvas";
import {
  topologyEvidence,
  physicalPath,
  compareTopology,
  type TopologyProject,
  type TopologyFinding,
} from "./topologyEvidence";
import "./topologyWorkspace.css";

type Project = TopologyProject & { id?: string; layout?: Preview["layout"] };
type Props = {
  project?: Project;
  focus?: string;
  round?: string;
  children?: React.ReactNode;
  lessonRef?: React.Ref<() => void>;
  onNavigate?: () => void;
  onSettings?: () => void;
  next?: "练习设置" | "点评设置";
};
type Target = { ids: string[]; cable?: number };
type Tab = "答辩" | "讲解" | "设备" | "检查" | "AI 指导";
const levels = ["问题", "风险", "待验证", "通过"] as const;
const levelLabel = (level: string) => (level === "通过" ? "本项相符" : level);

export function TopologyWorkspace({ children, project, ...rest }: Props) {
  if (!project?.packet?.devices?.length) return <>{children}</>;
  return (
    <Workspace
      key={project.id || draftKey(project.packet)}
      {...rest}
      project={project}
    >
      {children}
    </Workspace>
  );
}
const previews = new WeakMap<object, number>();
let next = 0;
function draftKey(packet: object) {
  if (!previews.has(packet)) previews.set(packet, ++next);
  return "preview-" + previews.get(packet);
}
function Workspace({
  project,
  children,
  focus = "",
  round,
  lessonRef,
  onNavigate,
  onSettings,
  next,
}: Props & { project: Project }) {
  const { packet: p } = project;
  const local = useLocalDevices(project.id);
  const guideProject:
    (Project & { localAddresses?: Record<string, string> }) | undefined =
    useGuideProject(project);
  const names = project.names || local?.names;
  const label = (s: string) =>
    labelDevices(
      guideProject?.localAddresses
        ? guideText(s, guideProject.localAddresses)
        : s,
      names,
    );
  const evidence = useMemo(
    () => topologyEvidence(project),
    [p, project.overview, project.lessons, project.findings],
  );
  const { findings, issues, roles, cableIssues } = evidence;
  const task = useMemo(() => deviceIds(focus, p), [p, focus]);
  const [sel, set] = useState<Target>({ ids: task });
  const [jump, move] = useState(0);
  const initial: Tab = children
    ? "答辩"
    : project.findings?.length
      ? "检查"
      : "讲解";
  const [tab, setTab] = useState<Tab>(initial);
  const previousTab = useRef<Tab>(initial);
  const readingProject = useMemo(
    () => (local?.packet ? { ...project, packet: local.packet } : project),
    [project, local?.packet],
  );
  // A phone shows one surface at a time. Retain the canvas transform, the
  // draft answer and the conversation while moving between these surfaces.
  const [compact, setCompact] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 900px)").matches,
  );
  const [mapOnly, setMapOnly] = useState(!children);
  const onMap = compact && mapOnly;
  useEffect(() => {
    const media = window.matchMedia("(max-width: 900px)");
    const adapt = () => setCompact(media.matches);
    media.addEventListener("change", adapt);
    return () => media.removeEventListener("change", adapt);
  }, []);
  function show(t: Tab) {
    if (t === "AI 指导" && tab !== t) previousTab.current = tab;
    setTab(t);
    setMapOnly(false);
  }
  const [request, ask] = useState<{ prompt?: string } | null>(null);
  const [full, maximize] = useState(false);
  const [ratio, resize] = useState(68);
  const [filter, setFilter] = useState("");
  const [cursor, point] = useState(-1);
  const optionsId = React.useId();
  const query = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const search = useCallback((s: string) => {
    setFilter(s);
    point(-1);
  }, []);
  const [scope, restrict] = useState(false);
  const [level, narrow] = useState("");
  const [highlight, mark] = useState<TopologyFinding>();
  const [old, compare] = useState<Preview>();
  const [status, note] = useState("");
  const frame = useRef<HTMLDivElement>(null);
  const aside = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLElement>(null);
  const path = useMemo(() => physicalPath(p, sel.ids), [p, sel.ids]);
  const diff = useMemo(
    () => old && compareTopology(old, { packet: p, names }),
    [old, p, names],
  );
  const locate = useCallback(
    (ids: string[], cable?: number) => {
      set({ ids, cable });
      setMapOnly(true);
      move((x) => x + 1);
      search("");
      mark(undefined);
    },
    [search],
  );
  const reveal = useCallback(() => {
    requestAnimationFrame(() =>
      screen.current?.scrollIntoView({ block: "nearest" }),
    );
  }, []);
  function readLesson(id?: string) {
    locate(id ? [id] : []);
    show("讲解");
    requestAnimationFrame(() => {
      aside.current
        ?.querySelector<HTMLElement>(".netLesson h3")
        ?.focus({ preventScroll: true });
      screen.current?.scrollIntoView({ block: "nearest" });
    });
  }
  React.useImperativeHandle(lessonRef, () => () => readLesson());
  const start = (ids: string[], cable?: number, prompt?: string) => {
    set({ ids, cable });
    ask({ prompt });
    show("AI 指导");
    reveal();
  };
  const ai = useGuideReceiver(({ device, prompt, locate: ids }) => {
    onNavigate?.();
    if (ids) {
      locate(ids);
      setTab("设备");
      reveal();
      return;
    }
    if (device) {
      // The summary names one primary device and can mention several peers.
      const related = [
        ...new Set([device, ...deviceIds(prompt || "", p)]),
      ].slice(0, 4);
      locate(related);
      start(related, undefined, prompt);
    } else start(sel.ids, sel.cable, prompt);
  });
  useEffect(() => {
    locate(task);
    setTab(initial);
    setMapOnly(!children);
    restrict(false);
    narrow("");
    compare(undefined);
    note("");
  }, [round, focus, project.id]);
  useEffect(() => {
    if (!full) return;
    const close = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector("[role=dialog], dialog:modal")
      )
        return;
      if (e.key === "Escape") {
        maximize(false);
        toggle.current?.focus({ preventScroll: true });
        reveal();
      }
    };
    const loop = (e: KeyboardEvent) => {
      const host = screen.current;
      if (e.key !== "Tab" || !host || !host.contains(e.target as Node)) return;
      const focusables = Array.from(
        host.querySelectorAll<HTMLElement>(
          "button, input, textarea, select, a[href], summary, [tabindex]",
        ),
      ).filter(
        (node) =>
          node.tabIndex >= 0 &&
          !node.matches(":disabled") &&
          node.getClientRects().length,
      );
      const first = focusables[0],
        last = focusables.at(-1);
      if (first && last && e.target === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener("keydown", close);
    window.addEventListener("keydown", loop, true);
    return () => {
      window.removeEventListener("keydown", close);
      window.removeEventListener("keydown", loop, true);
    };
  }, [full]);
  useEffect(() => {
    if (aside.current) aside.current.scrollTop = 0;
  }, [tab, round, tab === "讲解" ? sel.ids : null]);
  const selection = new Set(sel.ids);
  const connected = p.cables
    .map((c, i) => ({ ...c, i }))
    .filter((c) => selection.has(c.a) || selection.has(c.b))
    .sort(
      (a, b) =>
        Number(b.i === sel.cable) - Number(a.i === sel.cable) ||
        Number(selection.has(b.a) && selection.has(b.b)) -
          Number(selection.has(a.a) && selection.has(a.b)),
    );
  const nearby = findings.filter((f) =>
    f.devices.some((id) => selection.has(id)),
  );
  const scoped = scope && sel.ids.length ? nearby : findings;
  const list = scoped.filter((f) => !level || f.level === level);
  const matches = p.devices.filter((d) =>
    (label(d.id) + " " + d.kind)
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const selectedOption =
    matches[cursor] ||
    matches.find((v) => v.id === filter.trim().toUpperCase()) ||
    matches[0];
  useEffect(() => {
    if (filter && selectedOption)
      document
        .getElementById(optionsId + "-" + selectedOption.id)
        ?.scrollIntoView({ block: "nearest" });
  }, [filter, selectedOption, optionsId]);
  function pickDevice(id: string) {
    if (tab === "讲解") return readLesson(id);
    locate([id]);
    if (tab !== "AI 指导") setTab("设备");
    query.current?.focus({ preventScroll: true });
    if (compact) query.current?.blur();
    reveal();
  }
  const device = p.devices.find((d) => d.id === sel.ids[0]);
  function select(ids: string[], cable?: number) {
    set({ ids, cable });
    search("");
    mark(undefined);
    if (tab === "检查") {
      restrict(!!ids.length);
      narrow("");
      if (aside.current) aside.current.scrollTop = 0;
    }
    if (tab === "设备" && aside.current) aside.current.scrollTop = 0;
    if (tab === "答辩" && ids.length) setTab("设备");
    if (tab === "讲解" && compact && ids.length === 1) show("讲解");
  }
  function check(f: TopologyFinding) {
    locate(f.devices, f.cableIndex);
    mark(f);
    if (window.matchMedia("(max-width:900px)").matches)
      screen.current?.scrollIntoView({ block: "start" });
  }
  const active = sel.ids.length
    ? label(sel.ids.slice(0, 3).join("、")) +
      (sel.ids.length > 3 ? " 等 " + sel.ids.length + " 台" : "")
    : "整网";
  const clamp = (v: number) => resize(Math.max(40, Math.min(78, v)));
  const legend = tab !== "答辩";
  return (
    <section
      ref={screen}
      className={"tw" + (full ? " twFull" : "")}
      data-surface={onMap ? "map" : tab}
      aria-label="交互拓扑工作区"
    >
      <div className="twTop">
        <strong>
          <Network />
          拓扑工作区
        </strong>
        <small>
          {p.devices.length} 台设备 · {p.cables.length} 条线缆
        </small>
        <div
          className="twSearch"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) search("");
          }}
        >
          <Search />
          <input
            aria-label="查找原设备名与接线"
            ref={query}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={!!filter}
            aria-controls={filter ? optionsId : undefined}
            aria-activedescendant={
              filter && selectedOption
                ? optionsId + "-" + selectedOption.id
                : undefined
            }
            placeholder="查找原设备名、代号或类型"
            value={filter}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || !filter) return;
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                search("");
              }
              if (
                (e.key === "ArrowDown" || e.key === "ArrowUp") &&
                matches.length
              ) {
                e.preventDefault();
                const pos = matches.indexOf(selectedOption);
                point(
                  (pos + matches.length + (e.key === "ArrowDown" ? 1 : -1)) %
                    matches.length,
                );
              }
              if (e.key === "Enter" && selectedOption) {
                e.preventDefault();
                pickDevice(selectedOption.id);
              }
            }}
          />
          {filter && (
            <>
              <button
                aria-label="清空查找"
                onClick={() => {
                  search("");
                  query.current?.focus();
                }}
              >
                <X />
              </button>
              <div
                className="twResults"
                id={optionsId}
                role="listbox"
                aria-label="设备搜索结果"
              >
                {!matches.length && (
                  <p role="option" aria-selected={false} aria-disabled="true">
                    未找到设备，试试原名或代号。
                  </p>
                )}
                {matches.map((d) => (
                  <button
                    key={d.id}
                    role="option"
                    id={optionsId + "-" + d.id}
                    aria-selected={selectedOption?.id === d.id}
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pickDevice(d.id)}
                  >
                    {label(d.id)} <small>{d.kind}</small>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        {!!task.length && (
          <button
            className="twBack"
            title={label(task.join("、"))}
            onClick={() => {
              locate(task);
              show(children ? "答辩" : "设备");
            }}
          >
            <LocateFixed />
            {children ? "回到本题" : "回到重点"}
          </button>
        )}
        {next && (full || !onSettings) && (
          <button
            className="twNext"
            type="button"
            onClick={() => {
              maximize(false);
              // Keep opening the settings and leaving fullscreen in one
              // discrete event. The caller moves focus on its next frame.
              if (onSettings) return onSettings();
              requestAnimationFrame(() =>
                screen.current?.parentElement
                  ?.querySelector(
                    next === "练习设置" ? ".builder .options" : ".engFoot",
                  )
                  ?.scrollIntoView({ block: "center" }),
              );
            }}
          >
            {next}
            <ChevronRight />
          </button>
        )}
        <button
          ref={toggle}
          aria-pressed={full}
          onClick={() => {
            maximize(!full);
            if (full) reveal();
          }}
        >
          {full ? <Minimize2 /> : <Maximize2 />}
          {full ? "退出全屏" : "全屏"}
        </button>
      </div>
      <div
        className="twGrid"
        ref={frame}
        style={{ "--map": ratio + "%" } as React.CSSProperties}
      >
        <div className="twLeft" hidden={compact && !onMap}>
          <div className="twMap">
            <TopologyCanvas
              packet={p}
              names={names}
              layout={project.layout || local?.layout}
              selected={sel.ids}
              cableIndex={sel.cable}
              focusKey={jump}
              onSelect={select}
              onAsk={ai ? (ids, cable) => start(ids, cable) : select}
              path={path}
              roles={legend ? roles : undefined}
              issues={legend ? issues : {}}
              cableIssues={legend ? cableIssues : undefined}
            />
          </div>
          {highlight && (
            <button className="twFlag" onClick={() => mark(undefined)}>
              {levelLabel(highlight.level)} · {label(highlight.title)} <X />
            </button>
          )}
          <div className="twFoot">
            <span title={active} aria-live="polite">
              <b>{sel.ids.length ? "当前查看" : "范围"}</b> {active}
            </span>
            {sel.ids.length > 0 && (
              <button onClick={() => select([])} title="清除所选设备">
                清除
              </button>
            )}
            {ai && (
              <button
                className="twGo"
                onClick={() => start(sel.ids, sel.cable)}
              >
                <Bot />
                {sel.ids.length ? "问 AI" : "咨询整网"}
              </button>
            )}
          </div>
        </div>
        <div
          role="separator"
          aria-label="调整拓扑图宽度"
          aria-orientation="vertical"
          aria-valuenow={ratio}
          aria-valuemin={40}
          aria-valuemax={78}
          tabIndex={0}
          className="twResize"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (
              e.currentTarget.hasPointerCapture(e.pointerId) &&
              frame.current
            ) {
              const r = frame.current.getBoundingClientRect();
              clamp(((e.clientX - r.left) / r.width) * 100);
            }
          }}
          onDoubleClick={() => resize(68)}
          onKeyDown={(e) => {
            if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
              e.preventDefault();
              clamp(ratio + (e.key === "ArrowLeft" ? -3 : 3));
            }
          }}
        />
        <div className="twSide">
          <div className="twTabs" role="group" aria-label="拓扑工作区视图">
            {compact && (
              <button
                type="button"
                aria-pressed={onMap}
                onClick={() => {
                  setMapOnly(true);
                  reveal();
                }}
              >
                拓扑
              </button>
            )}
            {(["答辩", "讲解", "设备", "检查", "AI 指导"] as Tab[])
              .filter(
                (t) => (children || t !== "答辩") && (ai || t !== "AI 指导"),
              )
              .map((t) => (
                <button
                  key={t}
                  aria-pressed={!onMap && tab === t}
                  onClick={() => {
                    show(t);
                    reveal();
                    if (t === "AI 指导" && !request) ask({});
                    if (t === "检查") restrict(false);
                  }}
                >
                  {t === "AI 指导" && !compact && <Bot />}
                  {t === "讲解" && !compact && !children ? "读懂工程" : t}
                  {t === "检查" && !compact && legend && findings.length > 0
                    ? " " + findings.length
                    : ""}
                </button>
              ))}
          </div>
          <div ref={aside} className="twPanels" hidden={onMap}>
            {children && <div hidden={tab !== "答辩"}>{children}</div>}
            {tab === "讲解" && (
              <NetworkLessonPanel
                project={readingProject}
                selected={sel.ids}
                label={label}
                open={readLesson}
                inspect={
                  (sel.ids.length === 1 ? nearby : findings).length
                    ? () => {
                        restrict(sel.ids.length === 1);
                        narrow("");
                        show("检查");
                      }
                    : undefined
                }
                ask={
                  ai
                    ? (prompt) =>
                        start(
                          sel.ids.length === 1 ? sel.ids : [],
                          undefined,
                          prompt,
                        )
                    : undefined
                }
              />
            )}
            {tab === "设备" && (
              <div className="twInfo">
                <h3>{active}</h3>
                {sel.ids.length === 1 && device ? (
                  <p>
                    {device.kind}{" "}
                    {roles[device.id] ? " · 分层推测 " + roles[device.id] : ""}{" "}
                    · {connected.length} 条接线
                  </p>
                ) : !sel.ids.length ? (
                  <p>
                    点击设备或连线查看两端接口。按住 Shift
                    多选，也可以框选一组设备。
                  </p>
                ) : (
                  <p>
                    已选 {sel.ids.length} 台设备 · {connected.length} 条相关接线
                  </p>
                )}
                {device && sel.ids.length === 1 && !!device.features.length && (
                  <p>{device.features.join(" · ")}</p>
                )}
                {sel.ids.length === 2 && (
                  <div className="twNote">
                    <b>物理候选路径</b>
                    <p>
                      {path.length
                        ? label(path.join(" → "))
                        : "未找到已知的有线连接路径"}
                    </p>
                    <small>只依据接线，不能证明业务可达。</small>
                  </div>
                )}
                <button
                  type="button"
                  className="twLink"
                  onClick={() =>
                    readLesson(sel.ids.length === 1 ? device?.id : undefined)
                  }
                >
                  <Network />
                  {sel.ids.length === 1 ? "讲解这台设备的配置" : "读懂整个工程"}
                  <ChevronRight />
                </button>
                {ai && (
                  <button
                    className="twGo"
                    onClick={() => start(sel.ids, sel.cable)}
                  >
                    <Bot />
                    {!sel.ids.length
                      ? "请 AI 分析整网"
                      : sel.ids.length === 1
                        ? "请 AI 指导这台设备"
                        : "请 AI 检查所选设备"}
                  </button>
                )}
                {nearby.length > 0 && (
                  <button
                    className="twLink"
                    onClick={() => {
                      restrict(true);
                      narrow("");
                      show("检查");
                    }}
                  >
                    <CheckCheck />
                    查看相关检查 {nearby.length} 项<ChevronRight />
                  </button>
                )}
                {!sel.ids.length && (
                  <div className="twLegend">
                    {levels.map((l) => (
                      <span key={l} data-level={l}>
                        {levelLabel(l)}
                      </span>
                    ))}
                    <small>无标记表示尚无定位依据</small>
                  </div>
                )}
                {project.id && (
                  <DeviceIdentity
                    id={project.id}
                    packet={p}
                    target={sel.ids[0] || p.devices[0].id}
                    load={(file) => openPacket(file, true)}
                  />
                )}
                <h4>{sel.ids.length ? "本端与对端" : "设备目录"}</h4>
                {!sel.ids.length
                  ? p.devices.map((d) => (
                      <button
                        className="twRow"
                        key={d.id}
                        onClick={() => locate([d.id])}
                      >
                        <strong>{label(d.id)}</strong>
                        <small>{d.kind}</small>
                      </button>
                    ))
                  : connected.map((c) => {
                      const a = selection.has(c.a);
                      return (
                        <div
                          key={c.i}
                          className={
                            "twPort" + (sel.cable === c.i ? " twPicked" : "")
                          }
                        >
                          <button
                            onClick={() =>
                              locate(a ? [c.a, c.b] : [c.b, c.a], c.i)
                            }
                            title="定位这条线缆"
                          >
                            <b>{label(a ? c.a : c.b)}</b> {a ? c.pa : c.pb}{" "}
                            {a ? c.ma : c.mb}
                            <br />↔ <b>{label(a ? c.b : c.a)}</b>{" "}
                            {a ? c.pb : c.pa} {a ? c.mb : c.ma}
                          </button>
                          <button
                            title="转到对端"
                            onClick={() => locate([a ? c.b : c.a])}
                          >
                            <ChevronRight />
                          </button>
                        </div>
                      );
                    })}
              </div>
            )}
            {tab === "检查" && (
              <div className="twInfo">
                <h3>图上检查依据 · {list.length} 项</h3>
                <p>仅列可定位的检查。点击标题定位设备，运行状态需实测。</p>
                <div className="twLegend">
                  <button aria-pressed={!level} onClick={() => narrow("")}>
                    全部 {scoped.length}
                  </button>
                  {levels.map((l) => (
                    <button
                      key={l}
                      data-level={l}
                      aria-pressed={level === l}
                      onClick={() => narrow(l === level ? "" : l)}
                    >
                      {levelLabel(l)}{" "}
                      {scoped.filter((f) => f.level === l).length}
                    </button>
                  ))}
                </div>
                {!!sel.ids.length && (
                  <label>
                    <input
                      type="checkbox"
                      checked={scope}
                      onChange={(e) => restrict(e.target.checked)}
                    />{" "}
                    仅看所选设备
                  </label>
                )}
                <details className="twCompare">
                  <summary>
                    <GitCompare /> 对比修改前的工程
                  </summary>
                  <p>
                    选择旧版 PKT，按原名、类型、相邻端口核对。文件只在本机读取。
                  </p>
                  <input
                    type="file"
                    accept=".pkt"
                    aria-label="选择旧工程"
                    disabled={status === "读取中…"}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      e.target.value = "";
                      note("读取中…");
                      compare(undefined);
                      try {
                        compare(await openPacket(file, true));
                        note("");
                      } catch (err: any) {
                        note(err.message);
                      }
                    }}
                  />
                  {status}
                  {diff && (
                    <>
                      <p>
                        匹配 {diff.matched} 台，未确认 {diff.ambiguous}{" "}
                        台，有变化 {diff.changes.length} 台。
                      </p>
                      {diff.changes.map((c) => (
                        <button
                          key={c.device}
                          onClick={() => locate([c.device])}
                        >
                          {label(c.device)} · {c.detail}
                        </button>
                      ))}
                    </>
                  )}
                </details>
                {!list.length && (
                  <p className="twNote">
                    {findings.length
                      ? "当前筛选没有结果。"
                      : "尚无可定位的检查结果。可在工程点评中运行规则检查，补充测试证据。"}
                  </p>
                )}
                {list.map((f, i) => (
                  <article
                    key={
                      f.ref ||
                      [f.rule, f.devices.join(), f.cableIndex, f.title, i].join(
                        ":",
                      )
                    }
                    className={
                      "twFinding" + (highlight === f ? " twPicked" : "")
                    }
                  >
                    <button onClick={() => check(f)}>
                      <span data-level={f.level}>{levelLabel(f.level)}</span>{" "}
                      <b>{label(f.title)}</b>
                      <small>
                        {f.source} · {label(f.devices.slice(0, 2).join("、"))}
                        {f.devices.length > 2 &&
                          ` 等 ${f.devices.length} 台`}{" "}
                        <LocateFixed size={14} />
                      </small>
                    </button>
                    <FindingSolution
                      project={readingProject}
                      record={f}
                      label={label}
                      compact
                    />
                    {(f.evidence || f.verify) && (
                      <details className="twBasis">
                        <summary>依据与验证方法</summary>
                        {f.evidence && <p>{label(f.evidence)}</p>}
                        {f.verify && <p>验证　{label(f.verify)}</p>}
                      </details>
                    )}
                    {ai && (
                      <button
                        className="twLink"
                        onClick={() => {
                          check(f);
                          start(
                            f.devices,
                            f.cableIndex,
                            reviewQuestion(f, f.devices),
                          );
                        }}
                      >
                        <Bot />问 AI
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
            {request && (
              <div hidden={tab !== "AI 指导"} className="twAssistant">
                <MapGuide
                  project={guideProject}
                  visible={tab === "AI 指导"}
                  request={request}
                  close={() => {
                    show(previousTab.current);
                    requestAnimationFrame(() =>
                      screen.current
                        ?.querySelector<HTMLButtonElement>(
                          ".twTabs [aria-pressed=true]",
                        )
                        ?.focus({ preventScroll: true }),
                    );
                  }}
                  dock={{
                    ids: sel.ids.length ? sel.ids : ["*"],
                    cable: sel.cable,
                    locate: (ids) => {
                      const pairs = p.cables.flatMap((c, i) =>
                        ids.length === 2 &&
                        ids.includes(c.a) &&
                        ids.includes(c.b)
                          ? [i]
                          : [],
                      );
                      locate(ids, pairs.length === 1 ? pairs[0] : undefined);
                      if (window.matchMedia("(max-width:900px)").matches)
                        screen.current?.scrollIntoView({ block: "start" });
                    },
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
