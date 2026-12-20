import React from "react";
import { Activity, AlertCircle } from "lucide-react";
import { coverageLabels } from "./commandCoverage";
import type { Packet } from "./packet";

type LeaseCheck = {
  device: string;
  path: string;
  status: string;
  verified: boolean;
  detail: string;
};

export type SimulationSummary = {
  state: string;
  summary: string;
  lines: string[];
  leases?: LeaseCheck[];
  leaseNote?: string;
};

export function SimulationStatus({ packet }: { packet: Packet }) {
  const s = packet.simulation;
  if (!s) return null;
  const ready = s.state === "completed";
  const partial = ready && (s.truncated || s.limited || !s.stable);
  const links = packet.cables.length + packet.other + packet.skipped;
  const coverage = ready && s.coverage;
  const pending =
    coverage &&
    (Object.keys(coverageLabels) as (keyof typeof coverageLabels)[])
      .filter((k) => coverage[k] > 0)
      .map((k) => coverageLabels[k] + " " + coverage[k] + " 行")
      .join("、");
  const limits = ready
    ? [
        s.devices < packet.devices.length && "设备未全部纳入",
        s.links < links && "连接未全部纳入",
        s.boundary > 0 && `${s.boundary} 台仅部分支持`,
        s.unsupported > 0 && `${s.unsupported} 条命令未支持`,
        s.clipped && "仅保留部分样本",
        s.truncated ? "采样提前结束" : !s.stable && "路由仍有变化",
        s.limited && "服务探测不完整",
      ].filter(Boolean)
    : [];
  return (
    <div className="oplStatus" role="status">
      {ready && !limits.length ? (
        <Activity size={18} />
      ) : (
        <AlertCircle size={18} />
      )}
      <div>
        <strong>
          本机仿真
          {ready
            ? partial
              ? " · 部分完成"
              : limits.length
                ? "已完成 · 覆盖有限"
                : "已完成"
            : s.state === "timeout"
              ? "超时"
              : "未完成"}
        </strong>
        {ready ? (
          <span>
            　{s.devices} 台设备 · {s.links} 条连接 · {s.seconds} 秒虚拟时间
          </span>
        ) : (
          <span>　已保留工程信息，可继续静态分析。</span>
        )}
        <small>
          {limits.length > 0 && limits.join("，") + "。"}
          {ready && s.faults?.length
            ? "已完成 " + s.faults.length + " 项故障恢复对照。"
            : ""}
          {ready && s.pat ? "已对照停用 PAT 的效果。" : ""}
          {ready &&
            s.access &&
            (s.access.limited
              ? "接入对照受限，请补测。"
              : "已运行接入对照，在规则检查中查看。")}
          OpenPacketLab 在本机仿真，业务效果待实测。
        </small>
        {ready &&
          coverage &&
          (pending || coverage.cefOff > 0 || coverage.pvstIdle > 0) && (
            <details>
              <summary>查看命令覆盖范围</summary>
              {pending && (
                <small>
                  通用命令行未覆盖{pending}。
                  {ready && s.access
                    ? "符合条件的远程接入会自动核验认证、地址、隧道和内网往返。"
                    : "请在原工程核实。"}
                </small>
              )}
              {coverage.cefOff > 0 && (
                <small>
                  已记录 {coverage.cefOff} 行 no ipv6 cef。未模拟 IPv6 CEF
                  转发。
                </small>
              )}
              {coverage.pvstIdle > 0 && (
                <small>
                  {coverage.pvstIdle} 行 PVST
                  设置无适用交换模块，未参与生成树计算。
                </small>
              )}
            </details>
          )}
      </div>
    </div>
  );
}

type Label = (text: string) => string;

function LeaseChecks({
  rows,
  note,
  label,
}: {
  rows: LeaseCheck[];
  note?: string;
  label: Label;
}) {
  const [showAll, setShowAll] = React.useState(false);
  const pending = rows.filter((row) => !row.verified);
  const onlyPending = pending.length > 0 && !showAll;
  const visible = onlyPending ? pending : rows;
  return (
    <details className="oplLeases">
      <summary>
        逐台核对 DHCP 租约（{rows.length} 台
        {pending.length > 0 && `，${pending.length} 台待核实`}）
      </summary>
      <div className="oplLeaseFilters" role="group" aria-label="筛选 DHCP 终端">
        <button
          type="button"
          aria-pressed={onlyPending}
          disabled={!pending.length}
          onClick={() => setShowAll(false)}
        >
          待核实 {pending.length}
        </button>
        <button
          type="button"
          aria-pressed={!onlyPending}
          onClick={() => setShowAll(true)}
        >
          全部 {rows.length}
        </button>
      </div>
      {note && <small>{label(note)}</small>}
      <ul
        className="oplLeaseList"
        key={onlyPending ? "pending" : "all"}
        aria-label={onlyPending ? "待核实的 DHCP 终端" : "全部 DHCP 终端"}
        tabIndex={0}
      >
        {visible.map((row) => (
          <li key={row.device}>
            <strong>{label(row.device)}</strong>
            <span className="oplLeasePath">{label(row.path)}</span>
            <span className={row.verified ? "oplBound" : "oplPending"}>
              {row.status}
            </span>
            <span className="oplLeaseDetail">{label(row.detail)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function SimulationPanel({
  summary: s,
  label = (text) => text,
  compact = false,
}: {
  summary: SimulationSummary;
  label?: Label;
  compact?: boolean;
}) {
  return (
    <section className="oplSummary">
      <h3>
        <Activity size={19} />
        OpenPacketLab 独立仿真
      </h3>
      <p>{label(s.summary)}</p>
      {s.lines.length > 0 && (
        <details>
          <summary>按设备查看路由统计（{s.lines.length} 台）</summary>
          <div className="oplTables">
            {s.lines.map((text) => (
              <div key={text}>{label(text)}</div>
            ))}
          </div>
          <small>
            按下一跳统计。同一网段可能有多条等价路径。Full 表示已建立的 OSPF
            完整邻接数。
          </small>
        </details>
      )}
      {s.leases?.length ? (
        <LeaseChecks rows={s.leases} note={s.leaseNote} label={label} />
      ) : s.leaseNote ? (
        <small>{label(s.leaseNote)}</small>
      ) : null}
      {!compact && (
        <small>仿真只反映采样结果，业务效果需在工程副本中复测。</small>
      )}
    </section>
  );
}
