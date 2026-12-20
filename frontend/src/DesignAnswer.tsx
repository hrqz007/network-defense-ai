import React from "react";

export type DesignEvidence = {
  headline: string;
  device: string;
  role: string;
  verdict: string;
  basis: string;
  impact: string;
  observations?: string[];
  steps: string[];
  goalRefs: string[];
  figureRefs: string[];
};

// Use only readouts already checked against the selected device.
// Keep aliases here so the two lines can be compared in a narrow guide panel.
export function DesignAnswer({ data: d }: { data: DesignEvidence }) {
  const rows = d.observations || [];
  const scope =
    d.basis.includes("未提取到针对 " + d.device + " 整机的明确容错承诺。") &&
    ["汇聚层", "接入层"].includes(d.role)
      ? d.role + "候选，报告未明确承诺该设备整机容错。"
      : "";
  const refs = [
    ...(d.goalRefs || []).map((n) => "报告 " + n),
    ...(d.figureRefs || []).map((n) => n + " 匹配线索"),
  ];
  return (
    <div className="designAnswer">
      {scope && <div>{scope}</div>}
      {rows.map((s, i) => (
        <div key={i}>{s}</div>
      ))}
      {!rows.length && d.verdict === "设计取舍" && <div>{d.impact}</div>}
      <small>
        {[
          "设计核验",
          ...refs,
          ...(rows.length && d.basis.includes("切换时延")
            ? ["未测切换时延"]
            : []),
        ].join(" · ")}
      </small>
    </div>
  );
}
