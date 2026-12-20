import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  FlaskConical,
  LoaderCircle,
  Info,
} from "lucide-react";
import { findingRemedy, RemedyPanel, type FindingLike } from "./RemedyPanel";
import {
  useTrialProject,
  trialKit,
  useTrialState,
  type RepairSource,
} from "./useRepairTrial";
import type { Remedy } from "./riskRemedy";
type Row = {
  plan: Remedy;
  refs: string[];
  kit: NonNullable<ReturnType<typeof trialKit>>;
};
function Entry({
  row,
  project,
  label,
  show,
  toggle,
}: {
  row: Row;
  project: RepairSource;
  label: (s: string) => string;
  show: boolean;
  toggle: () => void;
}) {
  const state = useTrialState(row.kit.job, row.kit.missing);
  const ok = state?.state === "passed";
  const wait = state?.state === "running";
  const probe = state?.choice?.probe;
  const result = state?.result?.metrics.find((x) => x.before !== x.after);
  const who =
    probe?.kind === "host"
      ? probe.device
      : state?.choice?.blocks.map((b) => b.device).join("、") ||
        row.plan.devices.slice(0, 2).join("、");
  const title = probe?.kind === "host" ? "终端地址与网关" : row.plan.title;
  return (
    <div className="rvRow" data-state={state?.state}>
      <button type="button" aria-expanded={show} onClick={toggle}>
        <span>
          {ok ? <CheckCircle2 /> : wait ? <LoaderCircle /> : <Info />}
          {ok
            ? "已通过"
            : wait
              ? "复测中"
              : row.kit.choose
                ? "待选方案"
                : "未验证"}
        </span>
        <b>
          {title} · {who}
        </b>
        <small>
          {result && ok
            ? result.label +
              " " +
              result.before +
              "/" +
              result.total +
              " → " +
              result.after +
              "/" +
              result.total
            : row.refs.join("、")}
        </small>
        <ChevronDown />
      </button>
      {show && (
        <RemedyPanel
          project={project}
          plan={row.plan}
          label={label}
          expanded
          heading={row.refs.join("、")}
        />
      )}
    </div>
  );
}
export function RepairBoard({
  project,
  label,
}: {
  project: RepairSource & { findings?: FindingLike[] };
  label: (s: string) => string;
}) {
  const source = useTrialProject(project);
  const [selected, set] = useState("");
  const rows = useMemo(() => {
    if (!source.packet?.signals) return [];
    const collected = new Map<string, Row>();
    for (const f of project.findings || []) {
      if (!f.ref || !["风险", "问题"].includes(f.level || "")) continue;
      const plan = findingRemedy({ ...project, packet: source.packet }, f);
      if (!plan?.context) continue;
      const kit = trialKit(source, plan);
      if (!kit?.choices.length) continue;
      const key = kit.job?.key || f.ref;
      const same = collected.get(key);
      if (same) same.refs.push(f.ref);
      else collected.set(key, { kit, plan, refs: [f.ref] });
      if (collected.size >= 12) break;
    }
    return Array.from(collected.values());
  }, [source, project]);
  if (!rows.length) return null;
  return (
    <details className="ccEvidence ccRepair">
      <summary>查看试改结果 · {rows.length} 项</summary>
      <section className="rvBoard" aria-label="自动修复验证">
        <header>
          <strong>
            <FlaskConical /> 修复验证
          </strong>
          <small>在本机副本逐项复测 · 展开查看结果</small>
        </header>
        {rows.map((row) => (
          <Entry
            key={row.refs[0]}
            row={row}
            project={project}
            label={label}
            show={selected === row.refs[0]}
            toggle={() => set(selected === row.refs[0] ? "" : row.refs[0])}
          />
        ))}
      </section>
    </details>
  );
}
