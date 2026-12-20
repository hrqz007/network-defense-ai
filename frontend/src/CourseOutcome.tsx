import React, { useState } from "react";
import { Bot, MapPin, Check, Copy } from "lucide-react";
import { Btn } from "./core";
import { labelDevices } from "./packetView";
import { useGuideQuestion, useMapJump } from "./ProjectGuide";

export type RouteGoal = { device: string; token: string; net: string };
const name = (t: string) =>
  t === "中继" ? "DHCP 中继" : t === "ACL" ? "ACL 过滤" : t;
export function ObjectivePicker({
  catalog,
  preview,
  targets,
  setTargets,
  routeGoal,
  setRouteGoal,
}: any) {
  if (!catalog?.targets) return null;
  const packet = preview?.packet;
  const nodes =
    packet?.devices.filter((d) => ["路由器", "三层交换机"].includes(d.kind)) ||
    [];
  const sig = packet?.signals;
  const networkIds = Array.from(
    new Set<string>(
      [...(sig?.ports || []), ...(sig?.routes || []), ...(sig?.hosts || [])]
        .map((f) => f.net)
        .filter((n) => n && n !== "default"),
    ),
  );
  const actual = new Map(
    Object.entries(preview?.auditMap?.nets || {}).map(([k, v]) => [v, k]),
  );
  const protocols = targets.filter((t) => ["RIP", "OSPF", "EIGRP"].includes(t));
  function toggle(t: string) {
    const next = targets.includes(t)
      ? targets.filter((v) => v !== t)
      : [...targets, t];
    if (routeGoal && !next.includes(routeGoal.token)) setRouteGoal(undefined);
    setTargets(next);
  }
  return (
    <section className="engTargets">
      <div className="line">
        <strong>我想验证</strong>
        <select
          aria-label="添加要验证的技术"
          value=""
          onChange={(e) => toggle(e.target.value)}
        >
          <option value="" disabled>
            选择技术（可多选）
          </option>
          {catalog.targets.map((t) => (
            <option key={t} value={t} disabled={targets.includes(t)}>
              {name(t)}
            </option>
          ))}
        </select>
        {targets.map((t) => (
          <button
            key={t}
            type="button"
            aria-label={"移除目标 " + t}
            onClick={() => toggle(t)}
          >
            {name(t)} ×
          </button>
        ))}
      </div>
      <small>
        {targets.length
          ? "按所选技术检查是否有生效依据。下方课堂重点可单独限制复习范围。"
          : "不选也会检查工程。若想练习特定技术，例如 LACP，可在这里指定。"}
      </small>
      {!!protocols.length && !!nodes.length && (
        <>
          <label className="line">
            <input
              type="checkbox"
              checked={!!routeGoal}
              onChange={(e) =>
                setRouteGoal(
                  e.target.checked
                    ? {
                        device: nodes[0].id,
                        token: protocols[0],
                        net: "default",
                      }
                    : undefined,
                )
              }
            />
            核对一条路由的来源
          </label>
          {routeGoal && (
            <div className="goalRoute">
              <label>
                接收设备
                <select
                  aria-label="接收路由的设备"
                  value={routeGoal.device}
                  onChange={(e) =>
                    setRouteGoal({ ...routeGoal, device: e.target.value })
                  }
                >
                  {nodes.map((d) => (
                    <option key={d.id} value={d.id}>
                      {labelDevices(d.id, preview.names)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                希望通过
                <select
                  aria-label="期望的路由协议"
                  value={routeGoal.token}
                  onChange={(e) =>
                    setRouteGoal({ ...routeGoal, token: e.target.value })
                  }
                >
                  {protocols.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                学到哪条路由
                <select
                  aria-label="目标路由"
                  value={routeGoal.net}
                  onChange={(e) =>
                    setRouteGoal({ ...routeGoal, net: e.target.value })
                  }
                >
                  <option value="default">默认路由</option>
                  {networkIds.map((n) => (
                    <option key={n} value={n}>
                      {actual.get(n) || n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function OutcomePanel({
  v,
  label,
  checks,
  visibleCheck: f,
  focusOn,
}: any) {
  const o = f.outcome;
  const [copied, set] = useState("");
  const locate = useMapJump(v.id),
    ask = useGuideQuestion(v.id);
  const ids = f.devices.filter((id) =>
    v.packet?.devices.some((d) => d.id === id),
  );
  const warning = ["有疑点", "待核对", "需补配置依据"].includes(o.state);
  const reason = o.reason || (!ids.length ? f.evidence : "");
  const issueCount = checks.filter((c) => c.outcome?.state === "有疑点").length;
  return (
    <section className="engOutcome">
      <div className="outcomePicker">
        <strong>
          课件对照　{checks.length} 项
          {issueCount > 0 ? " · " + issueCount + " 项有疑点" : ""}
        </strong>
        <select
          aria-label="切换课件考点"
          value={f.ref}
          onChange={(e) => {
            focusOn(e.target.value);
            set("");
          }}
        >
          {checks.map((c) => (
            <option key={c.ref} value={c.ref}>
              {c.outcome.state}　{c.lesson} · {c.title}
              {c.outcome.target ? " · " + c.outcome.target : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="line">
        <span className="outcomeState" data-warn={warning}>
          {o.state}
        </span>
        <small>
          {o.objective}　·　{f.area} / {f.section}
        </small>
      </div>
      <h3>{o.goal}</h3>
      {reason && <p>{label(reason)}</p>}
      <dl>
        <dt>工程配置</dt>
        <dd>{label(o.config)}</dd>
        <dt>运行证据</dt>
        <dd>{label(o.observed)}</dd>
      </dl>
      <div className="outcomeAction">
        <strong>下一步</strong>
        <p>{label(o.next)}</p>
        {o.command && (
          <div className="line">
            <small>
              {label(o.where)}
              {o.command.startsWith("show ") ? " · 特权模式" : ""}
            </small>
            <code>{o.command}</code>
            <Btn
              kind="text"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(o.command);
                  set("已复制");
                } catch {
                  set("请选中命令复制");
                }
              }}
            >
              {copied === "已复制" ? <Check /> : <Copy />}
              {copied || "复制命令"}
            </Btn>
          </div>
        )}
      </div>
      <div className="line">
        {locate && !!ids.length && (
          <Btn kind="text" onClick={() => locate(ids)}>
            <MapPin />
            定位设备
          </Btn>
        )}
        {ask && !!ids.length && (
          <Btn
            kind="text"
            onClick={() =>
              ask(
                ids[0],
                "我想核验" +
                  (o.target || f.title) +
                  "。" +
                  (o.reason || o.config) +
                  " 请只给我一项能确认是否生效的检查和预期结果。",
              )
            }
          >
            <Bot />问 AI
          </Btn>
        )}
        <small>仿真只覆盖抽样业务。缺少记录时请补证。</small>
      </div>
      <details className="engSource">
        <summary>为什么还要检查 · {o.mistake}</summary>
        <p>{o.acceptance}</p>
        {o.refs.map((ref) => {
          const r = v.findings.find((row) => row.ref === ref);
          return (
            r && (
              <p key={ref}>
                {ref}　{label(r.title)}　{label(r.evidence)}
              </p>
            )
          );
        })}
      </details>
    </section>
  );
}
