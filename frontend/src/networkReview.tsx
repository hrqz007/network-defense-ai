import React, { useState } from "react";
import { Network, Route, ClipboardCheck } from "lucide-react";
import { SimulationPanel, type SimulationSummary } from "./SimulationPanel";
import {
  DeviceDirectory,
  labelDevices,
  LocalConfig,
  localConfig,
  useLocalNames,
} from "./packetView";
import type { Packet } from "./packet";

type Role = {
  name: string;
  meaning: string;
  nodes: { id: string; basis: string; config: string }[];
};
type Check = {
  kind: string;
  title: string;
  evidence: string;
  why: string;
  check: string;
  commands: string[];
  risk: boolean;
};
type Review = {
  simulation?: SimulationSummary;
  design: string;
  verdict: string;
  rationale: string;
  warnings: number;
  counts: { devices: number; links: number; neighbors: number };
  components: number;
  unwired: number;
  roles: Role[];
  paths: { label: string; path: string[]; count?: number; targets?: number }[];
  cards: Check[];
};
export function NetworkReview({
  review: v,
  id,
  packet,
}: {
  review: Review;
  id: string;
  packet?: Packet;
}) {
  const names = useLocalNames(id);
  const label = (text: string) => labelDevices(text, names);
  const [tab, select] = useState("全网概览");
  const kinds = [
    "全网概览",
    ...["结构核对", "DHCP", "链路聚合"].filter((k) =>
      v.cards.some((c) => c.kind === k),
    ),
  ];
  const cards = v.cards.filter((c) => c.kind === tab);
  return (
    <div className="networkReview">
      <div className="nwHead">
        <div>
          <Network size={19} />
          <strong>{label(v.verdict)}</strong>
        </div>
        <p>
          {v.counts.devices} 台设备 · {v.counts.links} 条线缆 · {v.components}{" "}
          个有线连通区域{v.warnings > 0 && " · " + v.warnings + " 项建议核对"}
        </p>
      </div>
      {packet && <DeviceDirectory id={id} packet={packet} />}
      <div className="pktTabs" aria-label="整网分析内容">
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={tab === k}
            onClick={() => select(k)}
          >
            {k}
          </button>
        ))}
      </div>
      {tab === "全网概览" ? (
        <>
          <h3>{label(v.design)}</h3>
          <p>{label(v.rationale)}</p>
          {v.paths.length > 0 && (
            <section className="nwPaths">
              <strong>
                <Route size={17} /> 可能的物理路径
              </strong>
              {v.paths.map((p) => (
                <div key={p.label}>
                  <small>
                    {label(p.label)}
                    {p.count != null &&
                      " · " + p.count + " 台终端或 AP 有路径，以下是一例"}
                  </small>
                  <div>
                    {p.path.map((n, i) => (
                      <React.Fragment key={n}>
                        {i > 0 && <span aria-hidden>→</span>}
                        <b>{label(n)}</b>
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )}
          {v.simulation && (
            <SimulationPanel summary={v.simulation} label={label} compact />
          )}
          <h3>分层判断</h3>
          <p>展开查看设备依据。设备代号与工程明细对应，职责可能重叠。</p>
          {v.roles.map((r) =>
            r.nodes.length ? (
              <details key={r.name} className="nwRole">
                <summary>
                  <strong>
                    {r.name} · {r.nodes.length}
                  </strong>
                  <span>
                    {r.nodes
                      .slice(0, 6)
                      .map((n) => label(n.id))
                      .join("、")}
                    {r.nodes.length > 6 ? " 等" : ""}
                  </span>
                </summary>
                <p>{r.meaning}</p>
                {r.nodes.map((n) => (
                  <div key={n.id}>
                    <b>{label(n.id)}</b>
                    <div>
                      {label(n.basis)}
                      {n.config && <small>{label(n.config)}</small>}
                    </div>
                  </div>
                ))}
              </details>
            ) : (
              <p className="nwMissing" key={r.name}>
                {r.name} · 暂无独立分层依据。{r.meaning}
              </p>
            ),
          )}
        </>
      ) : (
        <div key={tab}>
          {tab === "DHCP" && (
            <>
              <p>
                N 表示网段，IP
                表示地址代号。同一代号对应同一地址。用下方的本机摘录对照原值。
              </p>
              <LocalConfig rows={localConfig(id)} />
            </>
          )}
          {tab === "链路聚合" && (
            <p>
              逐根配对两端成员端口，结合设备分工判断聚合目的。组号只在本端有效。
            </p>
          )}
          {tab === "结构核对" && (
            <p>
              核对接入位置、分支依赖和有线覆盖。移除设备只在分析用的连接图上进行，原工程保持不变。
            </p>
          )}
          {cards.map((c, i) => (
            <details key={i} open={i === 0} className="nwCard">
              <summary>
                {label(c.title)}
                {c.risk && <span>建议核对</span>}
              </summary>
              <p>
                <b>工程依据</b>
                {label(c.evidence)}
              </p>
              {c.commands.length > 0 && (
                <details className="nwLocal">
                  <summary>查看工程中的聚合命令</summary>
                  <pre>{c.commands.join("\n")}</pre>
                </details>
              )}
              <p>
                <b>设计分析</b>
                {label(c.why)}
              </p>
              <p>
                <b>
                  <ClipboardCheck size={15} /> 怎么验证
                </b>
                {label(c.check)}
              </p>
            </details>
          ))}
        </div>
      )}
      <small className="nwLimit">
        依据工程保存时的有线连接和部分配置。路径未经过仿真，不能证明 VLAN
        放行、服务可用或故障切换成功。
      </small>
    </div>
  );
}
