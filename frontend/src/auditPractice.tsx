import { localPacket } from "./deviceNames";
import React from "react";
import { ClipboardCheck, History, ArrowRight } from "lucide-react";
import { Btn } from "./core";
import {
  labelDevices,
  DeviceRetention,
  localConfig,
  localAuditMap,
  localNames,
  localLayout,
  rememberNames,
  retainedNames,
  useLocalNames,
} from "./packetView";

/** Local display only. Never send the preview back as an engineering record. */
export function auditSelection(source) {
  const a = source.audit_context || source;
  const counts = source.overview?.counts;
  return {
    audit: {
      id: a.id,
      project_id: source.project_id,
      title: a.title,
      mode: a.mode,
      claims: a.claims,
      documentSignals: a.documentSignals ?? a.termCount,
      counts,
      proofs: Array.isArray(a.proofs) ? a.proofs.length : a.proofs || 0,
      areas: [
        ...new Set<string>(
          (a.items || a.findings || []).map((f) => f.area).filter(Boolean),
        ),
      ].slice(0, 6),
      localId: source.id,
      keepDeviceNames: retainedNames(source.id),
    },
    mode:
      counts ||
      source.packet ||
      a.mode?.includes("工程") ||
      a.mode?.includes("联合")
        ? "image"
        : "document",
  };
}

export function bindPracticeNames(id, draft) {
  if (draft.audit) {
    const key = draft.audit.localId;
    rememberNames(
      id,
      localNames(key),
      localConfig(key),
      localPacket(key),
      localLayout(key),
      draft.audit.keepDeviceNames,
      localAuditMap(key),
    );
  } else if (draft.packet) {
    rememberNames(
      id,
      draft.names,
      draft.localConfig,
      draft.packet,
      draft.layout,
      draft.keepDeviceNames,
      draft.auditMap,
    );
  }
}

function EvidenceCounts({ a }) {
  return (
    <div className="auditNumbers">
      {a.counts && (
        <span>
          {a.counts.devices} 台设备 · {a.counts.links} 条链路
        </span>
      )}
      {a.claims > 0 && <span>报告要点 {a.claims} 条</span>}
      {a.documentSignals > 0 && <span>报告专题 {a.documentSignals} 条</span>}
      <span>运行记录 {a.proofs || 0} 组</span>
    </div>
  );
}

export function AuditPreview({ audit, change, reset, busy, onRetain }) {
  const names = useLocalNames(audit.localId);
  return (
    <section className="paper pedit auditPreview">
      <div className="spread">
        <h2>
          <ClipboardCheck /> 已带入{audit.mode}
        </h2>
        <Btn kind="text" disabled={busy} onClick={change}>
          <History /> 更换点评
        </Btn>
      </div>
      <h3>{audit.title}</h3>
      <EvidenceCounts a={audit} />
      {names && (
        <DeviceRetention checked={audit.keepDeviceNames} onChange={onRetain} />
      )}
      <p>将使用本次点评保存的脱敏材料和核验结果，不需要重新上传。</p>
      {audit.areas.length > 0 && (
        <div className="auditTopics">
          <strong>可练习的内容</strong>
          <div className="line">
            {audit.areas.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
        </div>
      )}
      <p className="settingNote">
        {audit.proofs
          ? "运行记录来自提交的命令输出，只反映采集时的状态。"
          : "本次只有静态材料。遇到运行效果类问题，可说明会怎样验证。"}
        练习不会自动运行 Packet Tracer。
      </p>
      <Btn kind="text" disabled={busy} onClick={reset}>
        改用其他材料 <ArrowRight />
      </Btn>
    </section>
  );
}

export function AuditSource({ s, review = false }: any) {
  const a = s.audit_context;
  const names = useLocalNames(s.id);
  const label = (text: string) => labelDevices(text, names);
  if (!a) return null;
  return (
    <details className="auditSource" key={a.id}>
      <summary>
        资料来源 · {a.mode}　{a.title}
      </summary>
      <EvidenceCounts a={{ ...a, counts: s.overview?.counts }} />
      {a.summary && <p>{label(a.summary)}</p>}
      <small>依据点评时保存的脱敏材料。练习不会自动运行 Packet Tracer。</small>
      {a.rows?.length > 0 && (
        <details>
          <summary>报告对照摘录 · {a.rows.length} 条</summary>
          {a.rows.map((r, i) => (
            <section key={i}>
              <strong>
                {r.source} · {label(r.topic)} · {r.status}
              </strong>
              <p>报告　{r.document}</p>
              <p>核对　{label(r.project)}</p>
            </section>
          ))}
        </details>
      )}
      {a.relations?.length > 0 && (
        <details>
          <summary>整网关联 · {a.relations.length} 项</summary>
          {a.relations.map((r, i) => (
            <section key={i}>
              <strong>{label(r.title)}</strong>
              {r.devices?.length > 0 && (
                <p>相关设备　{label(r.devices.join("、"))}</p>
              )}
              <p>{label(r.evidence)}</p>
              {review && <p>复测　{label(r.verify)}</p>}
            </section>
          ))}
        </details>
      )}
      {a.items?.length > 0 && (
        <details>
          <summary>点评依据 · {a.items.length} 项</summary>
          {a.items.map((f) => (
            <section key={f.ref}>
              <strong>
                {f.ref} · {label(f.title)}
              </strong>
              <p>{label(f.evidence)}</p>
              {review && <p>复测　{label(f.verify)}</p>}
            </section>
          ))}
        </details>
      )}
    </details>
  );
}
