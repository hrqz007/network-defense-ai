import { RepairActions, type RepairSource } from "./RepairActions";
import React, { useMemo } from "react";
import { ChevronDown, ClipboardCheck, Wrench } from "lucide-react";
import { riskRemedy, type Remedy } from "./riskRemedy";
import "./remedyPanel.css";

export type FindingLike = {
  design?: unknown;
  rule?: string;
  ref?: string;
  title?: string;
  devices?: string[];
  level?: string;
  evidence?: string;
  advice?: string;
  verify?: string;
  trial?: unknown;
  outcome?: { state?: string; refs?: string[] };
};
const riskText =
  /问题|误配|不匹配|不一致|有误|超出|风险|互指|疑点|未读到|不在.{0,6}网段|未匹配|缺少|无法确认|未生效|未启用|未放行|覆盖.{0,5}地址|不合理|冲突|受阻|错误|未验证|需核对/;
const hasIssue = (f: FindingLike) =>
  !!f &&
  (/^(风险|问题|优化)$/.test(f.level || "") ||
    /有疑点|未通过/.test(f.outcome?.state || "") ||
    (f.level === "待验证" &&
      (f.rule === "EGRESS-MISSING" ||
        riskText.test([f.title, f.evidence].join(" ")))));
const keyOf = (f: FindingLike) =>
  [f.rule, f.title, f.level, f.evidence].filter(Boolean).join(" | ");

// Resolve a lesson to its actual engineering finding. A chapter heading can
// refer to a number of different VLANs, helpers or service pools.
export function findingRemedy(v: any, f?: FindingLike): Remedy | undefined {
  if (!f || f.design || !v?.packet || /^(通过|合理)$/.test(f.level || ""))
    return;
  const records: FindingLike[] = v.findings || [];
  const refs = new Set(f.outcome?.refs || []);
  const linked = records.find(
    (row) =>
      row.ref &&
      hasIssue(row) &&
      (refs.has(row.ref) ||
        (f.evidence?.match(/\bE\d+\b/g) || ([] as string[])).includes(row.ref)),
  );
  const item = linked || f;
  if (!hasIssue(item) && !hasIssue(f)) return;
  const ids = item.devices || [];
  const plan = riskRemedy(v, ids, keyOf(item));
  const trial = item.trial as
    Partial<import("./faultStudy").FaultStudy> | undefined;
  if (
    plan?.context &&
    item.rule === "FAULT-UPLINK" &&
    trial?.kind === "uplink" &&
    trial.device &&
    trial.peer &&
    trial.gateway &&
    trial.port &&
    trial.remote &&
    Array.isArray(trial.sources) &&
    trial.vlan &&
    trial.replies?.[0] &&
    trial.replies[0] > trial.replies[1]
  ) {
    plan.context = {
      ...plan.context,
      topic: "backup",
      rule: item.rule,
      trial: {
        kind: "backup",
        device: trial.device,
        port: trial.port,
        peer: trial.peer,
        remote: trial.remote,
        gateway: trial.gateway,
        vlan: trial.vlan,
        sources: trial.sources,
      },
    };
    plan.title = "备用上联没有接管";
    plan.condition = "主线中断后，原配置到网关的应答减少。";
    plan.where =
      trial.device +
      " 经备用链路到网关 " +
      trial.gateway +
      " · VLAN " +
      trial.vlan;
  }
  if (plan) return plan;
  if (!item.advice || !item.verify || item.advice === item.verify) return;
  return {
    title: item.title || "核对工程",
    devices: ids,
    where: ids.slice(0, 3).join("、") || "工程副本",
    fix: item.advice,
    verify: item.verify,
  };
}

export function reviewQuestion(f: FindingLike, ids: string[]) {
  const who = ids.filter((d) => !f.title?.includes(d)).slice(0, 3);
  const what =
    "「" + f.title + "」" + (who.length ? "（" + who.join("、") + "）" : "");
  return hasIssue(f)
    ? what + "有哪些风险，会影响谁？请结合当前工程说明。"
    : what + "说明了什么，还不能证明什么？";
}

type ReplyHints = {
  repairTopic?: string;
  intent?: string;
  addressEvidence?: { gatewayOK?: boolean }[];
  relayEvidence?: { vlan: number; pool: string };
  answer: string;
  brief?: string;
  nextStep?: string;
  configs: unknown[];
};

export function replyRemedy(
  v: any,
  ids: string[],
  question: string,
  reply: ReplyHints,
  previous?: Remedy,
) {
  if (
    !v?.packet ||
    !ids.length ||
    (reply.addressEvidence &&
      !reply.addressEvidence.some((r) => r.gatewayOK === false)) ||
    reply.intent === "practice" ||
    reply.repairTopic === "pat-ok" ||
    reply.configs?.length
  )
    return;
  // Prefer the exact defect including the two endpoints. Do not transfer a
  // solution to an unrelated issue just because the device also occurs there.
  const hintType = reply.repairTopic;
  const rule =
    hintType === "backup" ||
    /备用(?:上联|线路|路径)|主线断开|主链路断开/.test(question)
      ? "FAULT-UPLINK"
      : hintType === "network" ||
          /(?:直连|接口|端口|互联).*(?:网段|子网|不匹配)/.test(question)
        ? "RT-09"
        : hintType === "ip" || /默认网关.*不匹配/.test(question)
          ? "IP-03"
          : /默认路由.*(?:互指|环路)/.test(question)
            ? "RT-07"
            : "";
  if (rule) {
    const records = (v.findings || []).filter(
      (x: FindingLike) =>
        x.rule === rule &&
        x.devices?.some((id) => ids.includes(id)) &&
        hasIssue(x),
    );
    const record =
      records.find((x: FindingLike) =>
        ids.every((id) => x.devices?.includes(id)),
      ) || records.find((x: FindingLike) => x.devices?.includes(ids[0]));
    if (record) return findingRemedy(v, record);
    if (rule === "FAULT-UPLINK") {
      const fault = v.packet.simulation?.faults?.find(
        (t) =>
          t.kind === "uplink" &&
          [t.device, t.peer, t.alternate].some((d) => ids.includes(d)) &&
          t.replies[0] > t.replies[1],
      );
      if (fault)
        return findingRemedy(v, {
          trial: fault,
          rule,
          level: "风险",
          title: "备用上联没有接管",
          devices: [fault.device, fault.peer, fault.alternate],
        });
    }
    if (rule === "RT-09")
      return riskRemedy(v, ids, "RT-09 | 直连接口网段不同 | 风险");
  }
  if (reply.addressEvidence)
    return riskRemedy(v, ids, "IP-03 | 网关不在本机网段 | 风险");
  if (reply.relayEvidence) {
    if (reply.relayEvidence.pool === "matched") return;
    return riskRemedy(
      v,
      ids,
      "GRAPH-helper | Vlan" + reply.relayEvidence.vlan + " 的中继目标 | 风险",
    );
  }
  const quoted = question.match(/「([^」]+)」/)?.[1];
  if (quoted) {
    const match = (v.findings || []).filter(
      (f: FindingLike) =>
        f.title === quoted && f.devices?.some((d) => ids.includes(d)),
    );
    if (match.length === 1) return findingRemedy(v, match[0]);
  }
  const body = [reply.brief, reply.answer, reply.nextStep]
    .filter(Boolean)
    .join(" ");
  const direct =
    /如何处理|怎么办|怎么(?:改|解决|修|处理)|哪儿改|解决方案|整改|修复/.test(
      question,
    );
  if (
    direct &&
    previous &&
    !/vlan\s*\d|dhcp|hsrp|[a-z]+\d+|路由|聚合|地址池|中继|网关|掩码|接口|无线|出口/i.test(
      question,
    )
  )
    return previous;
  if (!reply.intent && !direct && !riskText.test(body)) return;
  const topic =
    /snoop|DHCP|VLAN\s*\d|Trunk|HSRP|RIP|OSPF|NAT|聚合|中继|路由|地址池|网关|无线|出口|访问控制|网段/i;
  const specific = topic.test(question);
  const triggered = direct || reply.intent === "assess" || riskText.test(body);
  const broad =
    !specific &&
    ids.length === 1 &&
    ids[0] !== "*" &&
    (reply.intent === "inventory" ||
      reply.intent === "why" ||
      reply.intent === "impact" ||
      reply.intent === "assess" ||
      direct);
  if (!triggered && !broad) return;
  // A generic "why" on a server must still surface its confirmed bad pool,
  // even if the prose merely mentions the possible effect of a bad gateway.
  if (broad) {
    const record = (v.findings || []).find(
      (f: FindingLike) =>
        f.devices?.[0] === ids[0] &&
        /^(风险|问题)$/.test(f.level || "") &&
        f.rule !== "GRAPH-cut",
    );
    // Do not turn a conditional teaching example ("如果未放行…") into a diagnosis.
    return (record && findingRemedy(v, record)) || riskRemedy(v, ids);
  }
  if (!triggered) return;
  const plan = riskRemedy(v, ids, specific ? question : body);
  if (!direct && plan?.condition?.startsWith("现有证据未定位")) return;
  return plan;
}

type Props = {
  project: RepairSource;
  plan?: Remedy;
  label: (s: string) => string;
  expanded?: boolean;
  heading?: string;
  compact?: boolean;
};
export function RemedyPanel({
  project,
  plan,
  label,
  expanded = false,
  heading = "解决方案",
  compact = false,
}: Props) {
  if (!plan) return null;
  const title = label(plan.title);
  const condition = plan.condition ? label(plan.condition) : "";
  const fix = label(plan.fix),
    where = label(plan.where),
    verify = label(plan.verify);
  const canRestore = !/\b(?:IP\d+|N\d+\/\d+)\b/.test(
    [title, condition, fix, where, verify].join(" "),
  );
  return (
    <details
      className={"remedyBox" + (compact ? " rmCompact" : "")}
      open={expanded || undefined}
    >
      <summary>
        <Wrench size={15} />
        <strong>{heading}</strong>
        <span>{title}</span>
        <ChevronDown size={16} />
      </summary>
      <div className="rmContent">
        {condition && <p className="rmReason">{condition}</p>}
        <div className="rmField">
          <b>在哪里改</b>
          <p>{where}</p>
        </div>
        <RepairActions plan={plan} label={label} project={project}>
          <div className="rmField rmVerify">
            <b>
              <ClipboardCheck />
              怎样算改好
            </b>
            <p>{verify}</p>
          </div>
          {!canRestore && (
            <small className="rmAlias">
              IP、N 后的数字是代号。请重新导入工程查看实际地址，勿直接填入。
            </small>
          )}
        </RepairActions>
      </div>
    </details>
  );
}
export function FindingSolution({
  project,
  record,
  label,
  expanded = false,
  compact = false,
}: {
  project: any;
  record: FindingLike;
  label: Props["label"];
  expanded?: boolean;
  compact?: boolean;
}) {
  const plan = useMemo(() => findingRemedy(project, record), [project, record]);
  return <RemedyPanel {...{ project, plan, label, expanded, compact }} />;
}
