import React, { createContext, useContext, useState } from "react";
import {
  X,
  ChevronDown,
  Download,
  UploadCloud,
  Files,
  ArrowRight,
  Inbox,
} from "lucide-react";
export function AppFrame({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div id="appViewport">{children}</div>
      <footer className="projectCredit" aria-label="版权声明">
        Copyright (c) 2026
        包头师范学院-人工智能科研虚拟教研室、计算机网络课程教学团队
      </footer>
    </>
  );
}

export function scrollPageTop() {
  document.getElementById("appViewport")?.scrollTo(0, 0);
}

export const Ctx = createContext<any>({});
export const useApp = () => useContext(Ctx);
export const labels = { student: "学生", teacher: "教师", admin: "管理员" };
export const scoreNames = {
  ai: "AI 首次独立评分",
  repeat: "AI 重复评分",
  blind: "教师首次盲评",
  second: "第二教师盲评",
  review: "教师复核",
  final: "最终成绩",
};
export const caseKeys = {
  title: "场景名称",
  fact: "真实项目事实或虚构背景",
  source: "资料来源及页码",
  users: "使用对象",
  scope: "建设范围",
  need: "业务需求",
  constraints: "设计约束",
  parameters: "教学模拟参数",
  knowledge: "课程知识点",
  deliverables: "预期提交成果",
  acceptance: "验收条件",
};
export const feedbackKeys = {
  mastered: "已掌握与已讨论",
  improve: "待改进知识",
  issues: "方案问题",
  change: "变更应对",
  verify: "验证建议",
  ability: "能力评价",
  next_step: "下一步学习",
};
export const fmt = (t: number) =>
  t ? new Date(t * 1000).toLocaleString("zh-CN", { hour12: false }) : "不限";
export const unique = (a: any[]) => new Set(a).size;
export const find = (a: any[], k: string) => a?.find((x) => x.id === k);
export async function api(
  path: string,
  body?: any,
  method = body === undefined ? "GET" : "POST",
) {
  const form = body instanceof FormData;
  const r = await fetch("/api/" + path, {
    method,
    headers: {
      "x-nda": "1",
      ...(!form && body !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body: form ? body : JSON.stringify(body),
  });
  if (!r.ok) {
    if (r.status === 401 && path !== "login")
      window.dispatchEvent(new Event("sessionExpired"));
    throw Error(
      (await r.json().catch(() => ({}))).detail ||
        "服务暂时不可用，请检查网络后重试",
    );
  }
  return r.json();
}
export function Btn({ children, kind = "", ...props }: any) {
  return (
    <button type="button" className={"btn " + kind} {...props}>
      {children}
    </button>
  );
}
export function Empty({ children }: any) {
  return (
    <div className="empty">
      <Inbox size={30} />
      {children || "暂无数据"}
    </div>
  );
}
export function Pill({ children, tone = "" }: any) {
  return <span className={"pill " + tone}>{children}</span>;
}
export function Heading({ title, sub, children }: any) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        {sub && <div className="muted">{sub}</div>}
      </div>
      <div className="row">{children}</div>
    </div>
  );
}
export function Bar({ label, value, total, color }: any) {
  return (
    <div className="barRow">
      <span>{label}</span>
      <div className="track">
        <i
          style={{
            width:
              (total ? Math.min(100, Math.max(0, (value * 100) / total)) : 0) +
              "%",
            background: color,
          }}
        />
      </div>
      <b>
        {value ?? "—"}
        {total ? <small> / {total}</small> : null}
      </b>
    </div>
  );
}
export function useDialogFocus<T extends HTMLElement>(
  close: () => void,
  active = true,
) {
  const box = React.useRef<T>(null);
  React.useLayoutEffect(() => {
    if (!active || !box.current) return;
    const opener = document.activeElement;
    const el = box.current;
    if (!el.contains(opener)) el.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, [active]);
  function handleKey(e: React.KeyboardEvent) {
    if (
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.keyCode === 229 ||
      (e.target as Element).closest('[role="dialog"],dialog') !== box.current
    )
      return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== "Tab") return;
    const tabs = Array.from(
      box.current!.querySelectorAll<HTMLElement>(
        'button, a[href], input, textarea, select, summary, [tabindex], [contenteditable="true"]',
      ),
    ).filter(
      (el) =>
        el.tabIndex >= 0 &&
        !el.matches(":disabled") &&
        el.getClientRects().length &&
        getComputedStyle(el).visibility === "visible",
    );
    const current = tabs.indexOf(document.activeElement as HTMLElement);
    if (
      current < 0 ||
      (e.shiftKey ? current === 0 : current === tabs.length - 1)
    ) {
      e.preventDefault();
      (e.shiftKey ? tabs.at(-1) : tabs[0])?.focus();
    }
  }
  return {
    ref: box,
    onKeyDown: handleKey,
    tabIndex: -1,
    role: "dialog",
    "aria-modal": true,
  };
}
export function Modal({ title, children, close, wide = false }: any) {
  const focus = useDialogFocus<HTMLElement>(close);
  return (
    <div className="shade">
      <section
        {...focus}
        aria-label={title}
        className={"dialog " + (wide ? "wide" : "")}
      >
        <div className="sectionHead">
          <h2>{title}</h2>
          <Btn kind="icon" aria-label="关闭" onClick={close}>
            <X />
          </Btn>
        </div>
        <div className="dialogbody">{children}</div>
      </section>
    </div>
  );
}
export function Field({
  label,
  value,
  onChange,
  options,
  multi,
  check,
  ...p
}: any) {
  return (
    <label className={check ? "check" : "field"}>
      {!check && label}
      {check ? (
        <>
          <input
            type="checkbox"
            checked={!!value}
            onChange={(e) => onChange(e.target.checked)}
            {...p}
          />
          {label}
        </>
      ) : options ? (
        <select value={value} onChange={(e) => onChange(e.target.value)} {...p}>
          {options.map((v) => (
            <option key={v.id ?? v} value={v.id ?? v}>
              {v.name ?? v}
            </option>
          ))}
        </select>
      ) : multi ? (
        <textarea
          rows={3}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          {...p}
        />
      ) : (
        <input
          value={value ?? ""}
          onChange={(e) =>
            onChange(
              p.type === "number" && e.target.value !== ""
                ? Number(e.target.value)
                : e.target.value,
            )
          }
          {...p}
        />
      )}
    </label>
  );
}
export function Drop({
  files,
  setFiles,
  accept = ".docx,.pptx,.pdf,.xlsx,.md,.markdown,.txt,.png,.jpg,.jpeg,.pkt,.pkz",
  single = false,
}: any) {
  const [active, set] = useState(false);
  function add(list: FileList | null) {
    if (list)
      setFiles(
        single ? Array.from(list).slice(0, 1) : [...files, ...Array.from(list)],
      );
  }
  return (
    <>
      <label
        className={"drop " + (active ? "over" : "")}
        onDragOver={(e) => {
          e.preventDefault();
          set(true);
        }}
        onDragLeave={() => set(false)}
        onDrop={(e) => {
          e.preventDefault();
          set(false);
          add(e.dataTransfer.files);
        }}
      >
        <UploadCloud size={30} />
        <strong>拖入文件或点击选择</strong>
        <small>{accept.replaceAll(",", " · ")}</small>
        <input
          type="file"
          aria-label={single ? "选择文件" : "选择一个或多个文件"}
          multiple={!single}
          accept={accept}
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {files.map((f, i) => (
        <div className="row file" key={i}>
          <Files />
          {f.name}
          <small>{(f.size / 1024).toFixed(0)} KB</small>
          <Btn
            kind="icon"
            aria-label={"移除 " + f.name}
            onClick={() => setFiles(files.filter((_, k) => k !== i))}
          >
            <X />
          </Btn>
        </div>
      ))}
    </>
  );
}
export function fileForm(files: File[], key = "files") {
  const f = new FormData();
  files.forEach((v) => f.append(key, v));
  return f;
}
export function Downloads({ path, title = "导出", report = false }: any) {
  return (
    <details className="down">
      <summary className="btn">
        <Download />
        {title}
        <ChevronDown />
      </summary>
      <div>
        {(report
          ? ["pdf", "docx", "json"]
          : ["xlsx", "csv", "docx", "pdf", "json"]
        ).map((fmt) => (
          <a key={fmt} href={"/api/" + path + "." + fmt}>
            {fmt.toUpperCase()}
          </a>
        ))}
      </div>
    </details>
  );
}
export function Info({ x }: any) {
  return (
    <>
      <div className="fact">
        <Pill tone="blue">资料摘要</Pill>
        <p>{x.fact}</p>
        <small>{x.source}</small>
      </div>
      <h3>教学任务</h3>
      <dl>
        {Object.entries(caseKeys)
          .slice(3)
          .map(([k, l]) => (
            <React.Fragment key={k}>
              <dt>{l}</dt>
              <dd>{x[k]}</dd>
            </React.Fragment>
          ))}
      </dl>
    </>
  );
}
export function Links({ files = [] }: any) {
  return (
    <div className="row">
      {files
        .filter((f) => f.kind !== "预览")
        .map((f) => (
          <a key={f.id} className="download" href={"/api/assets/" + f.id}>
            <Download />
            {f.name} · {f.kind}
          </a>
        ))}
    </div>
  );
}
export function Next({ children, ...p }: any) {
  return (
    <Btn kind="primary" {...p}>
      {children}
      <ArrowRight />
    </Btn>
  );
}
