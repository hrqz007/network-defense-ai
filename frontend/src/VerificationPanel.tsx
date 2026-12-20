import { RemedyPanel, findingRemedy } from "./RemedyPanel";
import React, { useState } from "react";
import {
  Activity,
  Check,
  ClipboardCopy,
  MapPin,
  ChevronRight,
} from "lucide-react";
import { useMapJump } from "./ProjectGuide";
import "./verification.css";

type Trial = {
  action: "link" | "power";
  gateway: string;
  kind: "uplink" | "hsrp" | "channel";
  status: string;
  vlan?: number;
  primary: string;
  backup: string;
  total: number;
  commands: string[];
  replies: number[];
  control?: number[];
  active?: string[];
  joined?: number[];
};
type RemoteTarget = {
  device: string;
  label: string;
  sent: number;
  arrived: number;
  replies: number;
  verified: boolean;
  patControl?: { exempt: string; restored: string };
};
type Row = {
  ref: string;
  rule: string;
  key?: string;
  title: string;
  level: string;
  devices: string[];
  advice: string;
  evidence: string;
  study?: {
    status: string;
    commands: string[];
    report?: string;
    headline?: string;
    caption?: string;
    control?: string;
    items: [string, string][];
    gate?: string[];
    lab?: {
      status: string;
      details: string[];
      tested?: number;
      counts?: {
        targets?: RemoteTarget[];
        xauth?: string;
        assigned?: boolean;
        quick: number;
      };
    };
    runtime?: string;
  };
  impact?: string;
  trial?: Trial;
  outcome?: {
    command: string;
    next: string;
    reason?: string;
    config: string;
    target: string;
    where: string;
    state: string;
    refs: string[];
  };
};
const names = { uplink: "备用上联", hsrp: "主备切换", channel: "聚合断线" };
const shorten = (s: string) =>
  s.replaceAll("FastEthernet", "Fa").replaceAll("GigabitEthernet", "Gi");
const heading = (c: Row) =>
  c.study && !c.key
    ? c.title
    : c.trial
      ? names[c.trial.kind] + " · " + c.trial.status
      : c.rule === "PAT-CONTROL"
        ? "出站 PAT 对照"
        : c.key === "6-5.2"
          ? "入站映射"
          : c.outcome?.target || c.title;

function CopyLine({ line }: { line: string }) {
  const [copied, set] = useState("");
  return (
    <div className="vxCmd">
      <code>{line}</code>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(line);
            set("已复制");
          } catch {
            set("请手动复制");
          }
        }}
      >
        {copied === "已复制" ? <Check /> : <ClipboardCopy />}
        {copied || "复制"}
      </button>
    </div>
  );
}

function Phases({ t }: { t: Trial }) {
  return (
    <div className="vxPhase" aria-label="同一批终端到网关的应答次数">
      {["正常", t.action === "power" ? "断电" : "断线", "恢复"].map(
        (title, i) => (
          <div key={i} data-lost={t.replies[i] < t.total}>
            <span>{title}</span>
            <strong>
              {t.replies[i]} / {t.total}
            </strong>
            <div aria-hidden="true">
              <i style={{ width: (100 * t.replies[i]) / t.total + "%" }} />
            </div>
            {t.control && <small>终端间 {t.control[i]} / 4</small>}
            {t.active && <small>主网关 {t.active[i] || "待查"}</small>}
            {t.joined && <small>成员 {t.joined[i]}</small>}
          </div>
        ),
      )}
    </div>
  );
}

export function VerificationPanel({
  v,
  label,
  inspect,
  choose,
}: {
  v: any;
  label: (s: string) => string;
  inspect: (s: string) => void;
  choose: (s: string) => void;
}) {
  const [active, set] = useState("");
  const locate = useMapJump(v.id);
  const records: Row[] = [...v.findings, ...(v.lessons || [])];
  const refs: string[] = v.reviewPlan || [];
  const byRef = new Map(records.map((f) => [f.ref, f]));
  const goals = refs.map((r) => byRef.get(r)).filter((c): c is Row => !!c);
  const tests = records.filter(
    (f) =>
      (f.study && !f.key) ||
      f.trial ||
      f.rule === "PAT-CONTROL" ||
      (f.key === "6-5.4" && f.outcome?.target === "NAT 选流"),
  );
  const ids = new Set(
    goals.flatMap((c) => [c.ref, ...(c.outcome?.refs || [])]),
  );
  const rows = v.focus?.length
    ? goals
    : [...goals, ...tests.filter((f) => !ids.has(f.ref))];
  const c = rows.find((c) => c.ref === active) || rows[0];
  if (!c) return null;
  const plan = findingRemedy(v, c);
  const source =
    c.outcome?.refs
      .map((k) => byRef.get(k))
      .find((f) => f?.study || f?.trial || f?.rule === "PAT-CONTROL") || c;
  const study = source.study;
  const remote = study?.lab?.counts?.targets;
  const control = remote?.find(
    (r) =>
      r.patControl?.restored === "translated" &&
      r.patControl.exempt !== "other",
  );
  const t = source.trial,
    pat = source.rule === "PAT-CONTROL" ? v.patStudy : null;
  const ai = v.ai?.items?.find((item) => item.ref === c.ref);
  const cmd =
    study?.commands ||
    t?.commands ||
    (pat
      ? ["show ip nat translations"]
      : c.outcome?.command
        ? [c.outcome.command]
        : []);
  const target = study
    ? source.devices
    : t
      ? source.devices.slice(0, 3)
      : c.devices.slice(0, 4);
  const at = study
    ? source.devices[0]
    : t
      ? t.action === "power"
        ? t.gateway
        : source.devices[0]
      : pat?.device || c.outcome?.where;
  const text = study
    ? source.evidence
    : t
      ? t.action === "power"
        ? "主网关 " + t.gateway + " · " + shorten(t.primary)
        : shorten(t.primary)
      : c.outcome?.reason || c.outcome?.config || c.evidence;
  const step = t || study ? source.advice : c.outcome?.next || c.advice;
  const status = study
    ? study.runtime
      ? "提交的运行记录 · " + study.status
      : remote
        ? "VPN 自动核验 · 隔离仿真"
        : "独立仿真 · " + study.status
    : t
      ? "独立仿真"
      : c.outcome?.state || "仿真样本";
  return (
    <section className="engPriorities vxPanel" aria-label="技术生效核验">
      <div className="engPriorityHead">
        <strong>
          <Activity aria-hidden />
          技术生效核验
        </strong>
        <small>{rows.length} 项 · 先看第一项</small>
      </div>
      <div className="vxTabs" aria-label="切换核验项">
        {rows.map((r) => (
          <button
            type="button"
            key={r.ref}
            aria-pressed={r.ref === c.ref}
            onClick={() => set(r.ref)}
          >
            {heading(r)}
          </button>
        ))}
      </div>
      <div className="vxBody" key={c.ref}>
        <div>
          <small>
            {status}
            {t?.action === "power"
              ? " · 在副本中关闭主网关并重新上电"
              : t
                ? " · 在工程副本中断开并恢复连线"
                : ""}
            {study?.report && " · 报告" + study.report}
          </small>
          <h3>{label(study?.headline || text)}</h3>
          {study && (
            <div className="vxStudy">
              {remote && study.lab ? (
                <>
                  <div className="vxRemoteSteps" aria-label="本次模拟接入">
                    {["XAUTH 认证", "地址下发", "隧道协商"].map((step) => (
                      <span key={step}>
                        <Check aria-hidden />
                        {step}
                      </span>
                    ))}
                  </div>
                  {remote.length > 0 && (
                    <ul className="vxRemote" aria-label="内网抽测结果">
                      {remote.map((r) => (
                        <li key={r.device} data-pass={r.verified}>
                          {locate ? (
                            <button
                              type="button"
                              onClick={() => locate([r.device])}
                              title="在拓扑中定位"
                            >
                              <MapPin aria-hidden />
                              {label(r.device)}
                            </button>
                          ) : (
                            <b>{label(r.device)}</b>
                          )}
                          <span>{r.label}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <small>
                    仅验证本次模拟的 ICMP 往返。真实账号和具体应用仍需单独核实。
                  </small>
                  <details className="vxProtocol">
                    <summary>查看实验条件和依据</summary>
                    {study.lab.details.map((d) => (
                      <p key={d}>{label(d)}</p>
                    ))}
                    {remote.map((r) => (
                      <p key={r.device}>
                        {label(r.device)}　发出 {r.sent} · 到达 {r.arrived} ·
                        匹配回包 {r.replies}
                      </p>
                    ))}
                    {study.gate && (
                      <p>
                        地址分配　
                        {["允许", "拒绝", "超时"]
                          .map((k, i) => k + "时" + study.gate![i])
                          .join("，")}
                      </p>
                    )}
                    {study.items.length > 0 && (
                      <p>
                        {study.items
                          .map(([title, count]) => title + " " + count)
                          .join(" · ")}
                      </p>
                    )}
                  </details>
                </>
              ) : (
                <>
                  {study.lab && (
                    <section className="vxProtocol" aria-label="隔离协议实验">
                      <strong>隔离实验</strong> {study.lab.status}
                      {study.lab.details.length > 0 && (
                        <details>
                          <summary>查看实验条件和依据</summary>
                          {study.lab.details.map((detail) => (
                            <p key={detail}>{detail}</p>
                          ))}
                        </details>
                      )}
                    </section>
                  )}
                  {study.caption && <small>{study.caption}</small>}
                  {study.items.length > 0 && (
                    <dl>
                      {study.items.map(([stage, result]) => (
                        <div key={stage}>
                          <dt>{stage}</dt>
                          <dd>{result}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {study.gate && (
                    <p>
                      地址分配对照　
                      {["允许", "拒绝", "超时"]
                        .map((k, i) => k + "时" + study.gate![i])
                        .join("，")}
                    </p>
                  )}
                  {study.control && <small>{study.control}</small>}
                  {study.items.length > 0 && <small>{source.impact}</small>}
                </>
              )}
            </div>
          )}
          {t && (
            <>
              <small>
                到网关的应答{t.vlan ? " · VLAN " + t.vlan : ""} · 每台发 4 次
              </small>
              <Phases t={t} />
            </>
          )}
          {pat && (
            <small>
              对照只停用副本中的 PAT，核对同一出口、来源、目标和协议。
            </small>
          )}
        </div>
        <div className="vxNext">
          {plan ? (
            <RemedyPanel
              project={v}
              key={c.ref}
              plan={plan}
              label={label}
              expanded
              compact
            />
          ) : (
            <>
              <b>下一步</b>
              <p>{label(shorten(step))}</p>
            </>
          )}
          {remote && control && !study?.runtime && (
            <div className="vxPatNote">
              <strong>回包对照 · {label(control.device)}</strong>
              <p>
                仅让这次回包跳过 PAT 后，
                {control.patControl?.exempt === "reply"
                  ? "回包恢复匹配"
                  : "保留了原地址，但路径规则不完整"}
                。恢复原配置后，地址再次被改写。
              </p>
            </div>
          )}
          {remote && !study?.runtime && (
            <small>修改副本后重新导入即可复测，无需粘贴命令输出。</small>
          )}
          {!plan?.commands?.length && cmd.length > 0 && (
            <>
              <small>{label(at || "目标设备")} · 只读核对</small>
              {cmd.map((line) => (
                <CopyLine line={line} key={line} />
              ))}
            </>
          )}
        </div>
      </div>
      <div className="vxFoot">
        {locate && !!target.length && (
          <button type="button" onClick={() => locate(target)}>
            <MapPin />
            定位设备
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (c.key) choose(c.ref);
            inspect(c.key ? "课堂核验" : "独立仿真");
          }}
        >
          看依据
          <ChevronRight />
        </button>
        <small>
          {study
            ? "仅使用教学副本。无需提供口令或密钥。"
            : v.faultNote && t
              ? v.faultNote
              : "仅按当前材料核对，缺少证据时请补测。"}
        </small>
      </div>
      {ai && (
        <details className="engSource">
          <summary>查看本项 AI 点评</summary>
          <p>{label(ai.reason)}</p>
          <p>{label(ai.next)}</p>
        </details>
      )}
    </section>
  );
}
