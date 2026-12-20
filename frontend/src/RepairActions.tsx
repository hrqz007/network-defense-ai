import React, { useState, useMemo } from "react";
import { Check, Copy, Terminal } from "lucide-react";
import { verification } from "./repairCommands";
import {
  useTrialProject,
  trialKit,
  useTrialState,
  type RepairSource,
} from "./useRepairTrial";
export type { RepairSource } from "./useRepairTrial";
import { serverFields } from "./repairFields";
import type { Remedy } from "./riskRemedy";
// A plain HTTP classroom site may not expose navigator.clipboard.
// Keep a fallback within the active dialog, without disturbing the answer draft.
async function writeText(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const before = document.activeElement;
  const target = document.createElement("textarea");
  target.readOnly = true;
  target.value = text;
  target.style.cssText =
    "position:fixed;left:0;top:0;opacity:0;pointer-events:none";
  (before?.closest("dialog") || document.body).appendChild(target);
  try {
    target.focus({ preventScroll: true });
    target.select();
    if (!document.execCommand("copy")) throw new Error("unavailable");
  } finally {
    target.remove();
    if (before instanceof HTMLElement) before.focus({ preventScroll: true });
  }
}
type CopyStatus = { name: string; value: string; ok: boolean };
const CopyFeedback = React.createContext<{
  last?: CopyStatus;
  mark: (s: CopyStatus) => void;
}>({ mark: () => {} });
export function CopyScope({ children }: { children: React.ReactNode }) {
  const [last, mark] = useState<CopyStatus>();
  React.useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => mark(undefined), last.ok ? 1600 : 5000);
    return () => clearTimeout(timer);
  }, [last]);
  return (
    <CopyFeedback.Provider value={{ last, mark }}>
      {children}
    </CopyFeedback.Provider>
  );
}

export function Clipboard({
  value,
  name,
  className = "",
  children,
}: {
  value: string;
  name: string;
  className?: string;
  children: React.ReactNode;
}) {
  const { last, mark } = React.useContext(CopyFeedback);
  const active = last?.name === name && last.value === value;
  const success = active && last.ok;
  return (
    <>
      <button
        className={className}
        type="button"
        aria-label={name}
        title={name}
        onClick={async () => {
          try {
            await writeText(value);
            mark({ name, value, ok: true });
          } catch {
            mark({ name, value, ok: false });
          }
        }}
      >
        {(!success || !className) && children}
        {success ? <Check size={15} /> : <Copy size={15} />}
        {success && <span role="status">已复制</span>}
      </button>
      {active && !last.ok && <small role="status">请选中文字手动复制。</small>}
    </>
  );
}

export function RepairActions({
  project,
  plan,
  label,
  children,
}: {
  children: React.ReactNode;
  project: RepairSource;
  plan: Remedy;
  label: (s: string) => string;
}) {
  const source = useTrialProject(project);
  const p = source.packet;
  const [selection, pick] = useState("");
  const kit = useMemo(
    () => trialKit(source, plan, selection),
    [source, plan, selection],
  );
  const run = useTrialState(kit?.job, kit?.missing);
  const choice = run?.state === "passed" ? run.choice : undefined;
  const host = choice?.probe?.kind === "host" ? choice.probe : undefined;
  const form = useMemo(
    () =>
      p && !kit?.choices.length
        ? serverFields(p, plan, source.ledger)
        : undefined,
    [p, plan, source, kit],
  );
  const how = (detail: string) => (
    <div className="rmField">
      <b>怎么改</b>
      <p>{label(detail)}</p>
    </div>
  );
  if (!p || !kit)
    return (
      <>
        {how(plan.fix)}
        {children}
      </>
    );
  const { choices, choose } = kit;
  // Read-only inspection stays available even when the worker cannot run.
  // Do not expose a proposed write, or choose a path on behalf of the user.
  const options = choose
    ? choices.filter((c) => c.label === selection)
    : choices;
  const fallback = verification(p, plan);
  const checks = choice
    ? verification(p, plan, choice)
    : options.reduce((rows, c) => {
        for (const block of verification(p, plan, c)) {
          if (!rows.some((b) => b.device === block.device)) rows.push(block);
        }
        return rows;
      }, fallback);

  const { topic } = plan.context!;
  const pc = plan.devices.find((id) =>
    p.devices.some(
      (d) =>
        d.id === id &&
        /^PC\d+$/.test(id) &&
        ["终端", "笔记本"].includes(d.kind),
    ),
  );
  const hostCheck =
    form || topic === "lease"
      ? "该网段的测试电脑"
      : ["ip", "gateway"].includes(topic)
        ? pc
        : undefined;
  const missing =
    !choices.length &&
    !form &&
    (
      {
        channel:
          "需要确认同一对端的可用成员口、组号和协商模式。不能把正在使用的端口改入其他聚合组。",
        mutual:
          "需要确认正确的下一跳和回程网段。仅凭互指不能直接删除默认路由。",
        helper: "需要确认客户端网段和唯一可用的 DHCP 服务器，再改中继。",
        nat: "请先确定由哪台设备转换、内外接口及允许出网的源网段。",
        trunk: "需要确认具体端口及两端计划承载的 VLAN。",
        off: "需确认关闭的是哪一个实际接口。",
        snoop: "先确认应受保护的 VLAN 和合法服务器回复的入口。",
      } as Record<string, string>
    )[topic];
  return (
    <CopyScope>
      {run && (
        <div className="rmTest" data-state={run.state} role="status">
          <strong>
            {run.state === "running"
              ? "正在副本中执行并复测…"
              : run.state === "passed"
                ? "副本仿真通过"
                : "暂不提供修改命令"}
          </strong>
          {run.result && (
            <>
              {!choice && <span>{run.result.reason}</span>}
              {run.result.metrics.map((m, i) => (
                <div className="rmMetric" key={i}>
                  <span>
                    {m.label}
                    {m.lower ? "（越少越好）" : ""}
                  </span>
                  <b>
                    {m.before}/{m.total} → {m.after}/{m.total}
                  </b>
                </div>
              ))}
              {choice && (
                <small>
                  {run.result.lines
                    ? "已执行 " + run.result.lines + " 行 · "
                    : ""}
                  {run.result.mapped
                    ? "已核对 " + run.result.mapped + " 处接口映射 · "
                    : ""}
                  仅验证所测业务，原文件未改动
                </small>
              )}
            </>
          )}
        </div>
      )}
      {(!run || choice) &&
        how(
          choice?.condition ||
            (form && form.values.length === 4
              ? "在服务器核对地址池，避开网关、静态地址和小组预留地址。"
              : plan.fix),
        )}
      {host && (
        <div className="rmFields">
          <strong>{label(host.device)} · 静态地址</strong>
          {[
            ["IP 地址", host.ip],
            ["子网掩码", host.mask],
            ["默认网关", host.gateway],
          ].map(([field, value]) => (
            <div key={field}>
              <span>{field}</span>
              <Clipboard name={"复制 " + field} value={value}>
                <code>{value}</code>
              </Clipboard>
            </div>
          ))}
          <small>请先核对地址分配表，三个字段一起确认。</small>
        </div>
      )}
      {(choose || !!choice?.blocks.length) && (
        <section className="rmRepair" aria-label="配置验证">
          {choose && (
            <label>
              按设计选择改法
              <select value={selection} onChange={(e) => pick(e.target.value)}>
                <option value="">选择后在副本中验证</option>
                {choices.map((x) => (
                  <option key={x.label} value={x.label}>
                    {label(x.label)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {choice && (
            <>
              {choice.blocks.map(({ device, commands }, i) => {
                const content = commands.join("\n");
                return (
                  <div className="rmCode" key={device + content}>
                    <div className="rmCodeHead">
                      <strong>
                        <Terminal size={16} />{" "}
                        {choice.blocks.length > 1 ? i + 1 + " · " : ""}
                        {label(device)}
                      </strong>
                      <Clipboard
                        name={"复制配置 " + label(device)}
                        value={content + "\n"}
                        className="rmCopyConfig"
                      >
                        复制配置
                      </Clipboard>
                    </div>
                    <small>工程副本 · 打开 CLI，从 &gt; 提示符开始粘贴</small>
                    <pre>
                      <code>{content}</code>
                    </pre>
                  </div>
                );
              })}
            </>
          )}
        </section>
      )}
      {form && (
        <div className="rmFields">
          <strong>{label(form.server)} · Services → DHCP</strong>
          <small>
            服务下发尚未验证。先核对以下字段，再用测试电脑重新获取地址。
          </small>
          <span>{form.values.map(([field]) => field).join(" · ")}</span>
        </div>
      )}
      {missing && (
        <small className="rmMissing">暂不生成修改命令。{missing}</small>
      )}
      {children}
      {hostCheck && (
        <div className="rmVerifyCommands rmCommands">
          <small>复测 · {label(hostCheck)} → Desktop → Command Prompt</small>
          <Clipboard
            name="复制终端核验命令 ipconfig /all"
            value={"ipconfig /all\n"}
          >
            <code>ipconfig /all</code>
          </Clipboard>
        </div>
      )}
      {checks.length > 0 && (
        <div className="rmVerifyCommands rmCommands">
          <small>
            {choice ? "复测命令" : "只读检查"} · 在对应设备的 # 提示符下使用
          </small>
          {checks.map(({ device, commands }) => (
            <div className="rmCheckSet" key={device}>
              <strong>{label(device)}</strong>
              {commands.map((c) => (
                <Clipboard
                  name={"复制只读命令 " + c + " · " + label(device)}
                  key={c}
                  value={c + "\n"}
                >
                  <code>{c}</code>
                </Clipboard>
              ))}
            </div>
          ))}
        </div>
      )}
    </CopyScope>
  );
}
