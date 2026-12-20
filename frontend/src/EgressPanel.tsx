import {
  FindingSolution,
  reviewQuestion,
  type FindingLike,
} from "./RemedyPanel";
import React, { useState } from "react";
import { Bot, MapPin } from "lucide-react";
import { Btn } from "./core";
import { useMapJump, useGuideQuestion } from "./ProjectGuide";

type Probe = {
  source: string;
  target: string;
  protocol: string;
  result: string;
};
type Row = {
  net: string;
  vlan?: number;
  path?: string[];
  terminal: string;
  gateway?: string;
  route?: string;
  back?: string;
  coverage: string;
  total?: number;
  matched?: number;
  notes: string[];
  samples: Probe[];
};
type Exit = {
  device: string;
  peer: string;
  linkIssue?: string;
  headline: string;
  rule: string;
  next: string;
  inside: string;
  outside: string;
  translated?: string;
  summary: string;
  policy: string;
  acl: string;
  gaps: number;
  omitted: number;
  rows: Row[];
  direction: string;
  rules: string[];
  probes: Probe[];
};
function traffic(p: Probe) {
  return p.source + " → " + p.target + " · " + p.protocol + "　" + p.result;
}
function source(r: Row) {
  return (r.vlan ? "VLAN " + r.vlan + " · " : "") + r.net;
}
function coverage(r: Row) {
  if (r.route === "bypass") return "可能走其他出口";
  if (r.coverage === "unknown") return "源匹配待核对";
  return (r.matched || 0) + " / " + r.total + " 台匹配";
}
function route(r: Row) {
  return (
    (r.route === "candidate"
      ? "候选去程"
      : r.route === "bypass"
        ? "去程可能绕行"
        : "去程待核对") +
    " · " +
    (r.back === "candidate"
      ? "有回程路由线索"
      : r.back === "bypass"
        ? "回程可能绕行"
        : "回程待核对")
  );
}
export function exportEgress(exits: Exit[]) {
  const lines = [
    "## 出网检查",
    "源规则匹配按已读终端统计。候选路径和独立仿真仅供复核。",
  ];
  for (const c of exits)
    lines.push(
      "### " + c.headline,
      c.next,
      c.policy,
      c.summary,
      ...c.rows.map(
        (r) =>
          "- " +
          [source(r), coverage(r), route(r), r.path?.join(" → ")]
            .filter(Boolean)
            .join("　"),
      ),
      ...c.probes.map((p) => "- 仿真 " + traffic(p)),
    );
  return lines;
}
export function EgressPanel({
  v,
  label,
}: {
  v: {
    id: string;
    egress: Exit[];
    findings?: FindingLike[];
    exitPolicy: string;
    packet: { devices: { id: string; kind: string }[] };
  };
  label: (s: string) => string;
}) {
  const [selected, select] = useState(0);
  const [copied, setCopied] = useState("");
  const locate = useMapJump(v.id);
  const ask = useGuideQuestion(v.id);
  const c = v.egress[selected];
  if (!c)
    return (
      <div className="egressPanel">
        <h3>未定位到明确的出网边界</h3>
        <p>
          如果项目要求上网，先从内网终端核对网关，再找通往外侧的下一跳和出口设备。仅做内网互联时可跳过这项。
        </p>
      </div>
    );
  const record = v.findings?.find(
    (f) =>
      f.rule === c.rule &&
      f.devices?.[0] === c.device &&
      (!c.peer || f.devices.includes(c.peer)) &&
      (!c.outside || f.evidence?.includes(c.outside)),
  );
  const gap = (r: Row) =>
    ["none", "some"].includes(r.coverage) && r.route !== "bypass";
  const rows = [...c.rows].sort((a, b) => Number(gap(b)) - Number(gap(a)));
  const known = rows.filter((r) => r.coverage !== "unknown");
  const hits = known.reduce((n, r) => n + (r.matched || 0), 0);
  const total = known.reduce((n, r) => n + (r.total || 0), 0);
  const unknown = rows.length - known.length;
  const ios = ["路由器", "三层交换机"].includes(
    v.packet.devices.find((d) => d.id === c.device)?.kind || "",
  );
  const transit = ["routed", "upstream"].includes(v.exitPolicy);
  const command = c.linkIssue
    ? "show ip interface brief"
    : transit || c.rule === "EGRESS-PATH" || c.rule === "EGRESS-RETURN"
      ? "show ip route"
      : c.rule === "EGRESS-ACL"
        ? "show access-lists"
        : ["EGRESS-DIRECTION", "EGRESS-MISSING"].includes(c.rule)
          ? "show ip nat statistics"
          : "show ip nat translations";
  const tested = rows.filter((row) => row.samples.length > 0).length;
  function actions(row?: Row) {
    const ids = [
      ...new Set(
        [c.device, ...(row?.path || []), row?.terminal, c.peer].filter(
          (id): id is string => !!id,
        ),
      ),
    ];
    const prompt = row
      ? "请按 " +
        row.terminal +
        " 从 " +
        source(row) +
        " 出网的情况，核对 " +
        c.device +
        " 的路径和回程。"
      : "请复核「" + c.headline + "」。";
    return (
      <div className="line">
        {locate && (
          <Btn kind="text" onClick={() => locate(ids)}>
            <MapPin />
            {row ? "定位路径" : "定位出口"}
          </Btn>
        )}
        {ask && (
          <Btn
            kind="text"
            onClick={() =>
              ask(
                c.device,
                !row && record
                  ? reviewQuestion(record, [c.device, c.peer].filter(Boolean))
                  : prompt + "请告诉我应在哪里调整，怎样判断已经修好。",
              )
            }
          >
            <Bot />问 AI
          </Btn>
        )}
      </div>
    );
  }
  return (
    <section className="egressPanel">
      {v.egress.length > 1 && (
        <label>
          候选出口　
          <select
            value={selected}
            onChange={(e) => {
              select(+e.target.value);
              setCopied("");
            }}
          >
            {v.egress.map((exit, i) => (
              <option key={i} value={i}>
                {label(
                  [exit.device, exit.outside, exit.peer]
                    .filter(Boolean)
                    .join(" · "),
                )}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="egressLead">
        <div className="spread">
          <h3>{label(c.headline)}</h3>
          {actions()}
        </div>
        <p>{label(c.next)}</p>
        {record && (
          <FindingSolution
            key={selected}
            project={v}
            record={record}
            label={label}
          />
        )}
        {ios && (
          <div className="line">
            <small>{label(c.device)} · 特权模式</small>
            <code>{command}</code>
            <Btn
              kind="text"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(command);
                  setCopied("已复制");
                } catch {
                  setCopied("请选中命令复制");
                }
              }}
            >
              {copied || "复制命令"}
            </Btn>
          </div>
        )}
      </div>
      <div className="egressProof">
        <div>
          <b>出口与方向</b>
          <p>{label(c.policy)}</p>
          <small>
            内侧 {c.inside || "待核对"} ·{" "}
            {c.direction === "match"
              ? "方向相符"
              : c.direction === "reversed"
                ? "方向相反"
                : "方向待核对"}
            {c.translated && c.outside !== c.translated
              ? " · 转换引用 " + c.translated
              : ""}
          </small>
        </div>
        <div>
          <b>{c.acl ? "ACL " + c.acl : "源地址匹配"}</b>
          <p>
            {total
              ? hits + " / " + total + " 台已核对终端匹配"
              : c.rules.length
                ? "暂不能判断覆盖范围"
                : "未见本机转换规则"}
          </p>
          <small>
            已读 {rows.length} 个来源网段
            {unknown ? " · " + unknown + " 个待核对" : ""}
            {c.omitted ? " · 另有 " + c.omitted + " 个未展开" : ""}
            。匹配不代表已通。
          </small>
        </div>
        <div>
          <b>转换和回复{tested ? " · 抽测 " + tested + " 个网段" : ""}</b>
          <p>{c.summary || "暂无探测结果。"}</p>
          {!!c.probes.length && (
            <details>
              <summary>查看仿真样本</summary>
              {c.probes.map((p, i) => (
                <p key={i}>{label(traffic(p))}</p>
              ))}
            </details>
          )}
        </div>
      </div>
      <div key={selected}>
        <h4>按来源网段复查</h4>
        {!rows.length && (
          <p>暂时无法将终端关联到该出口，请核对 IP、网关与下一跳。</p>
        )}
        {rows.map((row, i) => (
          <details className="egressRow" key={i}>
            <summary>
              <span>{label(source(row))}</span>
              <span data-gap={gap(row)}>{coverage(row)}</span>
              <small>
                {row.samples.length
                  ? "仿真 " + row.samples.length + " 次"
                  : "未抽测"}
              </small>
            </summary>
            <p>{route(row)}</p>
            {row.path?.length ? (
              <p>{label(row.path.join(" → "))}</p>
            ) : (
              <p>
                {label(
                  [row.terminal, row.gateway && "网关 " + row.gateway]
                    .filter(Boolean)
                    .join(" · "),
                )}
              </p>
            )}
            {gap(row) && row.terminal && (
              <p>{label(row.terminal)} 未匹配，先确认它是否应该出网。</p>
            )}
            {row.notes.map((note, j) => (
              <p key={j}>{label(note)}</p>
            ))}
            {row.samples.map((p, j) => (
              <p key={j}>本段仿真　{label(traffic(p))}</p>
            ))}
            {actions(row)}
          </details>
        ))}
      </div>
    </section>
  );
}
