import React, { useState } from "react";
import { ArrowLeftRight, Focus, MapPin, Upload } from "lucide-react";
import type { Packet, Preview } from "./packet";
import {
  deviceIds,
  labelDevices,
  sameProject,
  sameAddressBook,
  retainedNames,
  keepNames,
  forgetNames,
  rememberNames,
  useLocalDevices,
} from "./deviceNames";
import "./deviceDirectory.css";
import { GuideLaunch, useMapJump } from "./ProjectGuide";

type Props = {
  id: string;
  packet?: Packet;
  focus?: string;
  load: (file: File) => Promise<Preview>;
};

function LogicalMap({
  packet,
  layout,
  target,
  label,
}: {
  packet: Packet;
  layout: Preview["layout"];
  target: string;
  label: (key: string) => string;
}) {
  if (!layout?.[target]) return null;
  const active = layout[target];
  // Separate clusters have different coordinate systems. Never join those dots.
  const ids = packet.devices
    .map((d) => d.id)
    .filter((k) => layout[k]?.cluster === active.cluster);
  const xs = ids.map((k) => layout[k].x),
    ys = ids.map((k) => layout[k].y);
  const x0 = Math.min(...xs),
    y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0,
    h = Math.max(...ys) - y0;
  if (!w && !h) return null;
  const scale = Math.min(342 / (w || 1), 157 / (h || 1));
  const points = new Map(
    ids.map((k) => [
      k,
      {
        x: 185 + (layout[k].x - x0 - w / 2) * scale,
        y: 92 + (layout[k].y - y0 - h / 2) * scale,
      },
    ]),
  );
  const center = points.get(target)!;
  const all = packet.cables.filter((c) => points.has(c.a) && points.has(c.b));
  const links = all.filter((c) => c.a === target || c.b === target);
  const neighbors = new Set(links.flatMap((c) => [c.a, c.b]));
  const overlap = ids.filter(
    (k) => k !== target && layout[k].x === active.x && layout[k].y === active.y,
  ).length;
  return (
    <div className="pktLocatorMap">
      <svg
        role="img"
        aria-label={label(target) + " 在 Packet Tracer 逻辑工作区的位置"}
        viewBox="0 0 370 184"
      >
        {[all, links].map((list, i) => (
          <g
            key={i}
            stroke={i ? "#0a9182" : "#c4d2db"}
            strokeWidth={i ? 1.65 : 1}
          >
            {list.map((c, j) => {
              const a = points.get(c.a)!,
                b = points.get(c.b)!;
              return <line key={j} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
            })}
          </g>
        ))}
        {ids.map((k) => (
          <circle
            key={k}
            cx={points.get(k)!.x}
            cy={points.get(k)!.y}
            r={neighbors.has(k) ? 3.5 : 2.5}
            fill={neighbors.has(k) ? "#007d73" : "#8299ae"}
            stroke="white"
            strokeWidth=".8"
          >
            <title>{label(k)}</title>
          </circle>
        ))}
        <circle
          cx={center.x}
          cy={center.y}
          r={9}
          fill="none"
          stroke="#c24f0d"
          strokeWidth={2}
        >
          <title>{label(target)}</title>
        </circle>
        <circle
          cx={center.x}
          cy={center.y}
          r={5}
          fill="#c24f0d"
          stroke="white"
          strokeWidth={1.6}
        >
          <title>{label(target)}</title>
        </circle>
      </svg>
      <small>
        逻辑工作区{ids.length < packet.devices.length ? "局部" : ""} ·{" "}
        <span>橙圈 {label(target)}</span> · 绿色为直连设备
      </small>
      {!!overlap && <small>与另 {overlap} 台设备坐标重合，请核对端口。</small>}
    </div>
  );
}

function Restore({
  id,
  packet,
  load,
  target,
}: Props & { packet: Packet; target: string }) {
  const [busy, setBusy] = useState(false);
  const [candidate, setCandidate] = useState<Preview>();
  const [error, setError] = useState("");
  async function match(file: File) {
    setBusy(true);
    setError("");
    setCandidate(undefined);
    try {
      const preview = await load(file);
      if (!sameProject(packet, preview.packet)) {
        setError("版本、设备、配置摘要或接线不一致。请选择当时导入的原工程。");
        return;
      }
      if (packet.signals && !sameAddressBook(packet, preview.packet)) {
        setError("地址、网段或中继记录不一致。请重选当时导入的原工程。");
        return;
      }
      setCandidate(preview);
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取失败，请重新选择原工程。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="pktLocatorRestore">
      <small>
        重选原 .pkt 可核对设备名和地址。地址只在当前页面使用，文件不会上传。
      </small>
      <label>
        <Upload /> {busy ? "核对中…" : "重选原工程"}
        <input
          aria-label="重选原工程"
          type="file"
          accept=".pkt"
          disabled={busy}
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (f) void match(f);
          }}
        />
      </label>
      {error && <small role="alert">{error}</small>}
      {candidate && (
        <div>
          工程摘要相符，{target} 对应「{candidate.names[target] || "未命名"}
          」。相同拓扑可能使用不同地址，请确认是原文件。
          <button
            type="button"
            onClick={() =>
              rememberNames(
                id,
                candidate.names,
                candidate.local,
                candidate.packet,
                candidate.layout,
                retainedNames(id),
                packet.signals ? candidate.auditMap : undefined,
              )
            }
          >
            确认并恢复设备名
          </button>
        </div>
      )}
    </div>
  );
}

function DeviceDetails({
  id,
  packet,
  load,
  ids,
}: Props & { packet: Packet; ids: string[] }) {
  const state = useLocalDevices(id);
  const names = state?.names;
  const label = (key: string) => labelDevices(key, names);
  const initial = ids[0] || packet.devices[0].id;
  const [selected, setSelected] = useState(initial);
  const [query, search] = useState("");
  const q = query.trim().toLowerCase();
  const all = packet.devices;
  const matches = !q
    ? all
    : all.filter((d) =>
        [d.id, names?.[d.id], d.kind].join(" ").toLowerCase().includes(q),
      );
  const target =
    matches.find((d) => d.id === selected) ||
    matches.find((d) => d.id.toLowerCase() === q) ||
    matches[0];
  const wires = packet.cables.filter(
    (c) => c.a === target?.id || c.b === target?.id,
  );
  const ambiguous =
    target &&
    names?.[target.id] &&
    all.some((d) => d.id !== target.id && names[d.id] === names[target.id]);
  function jump(to: string) {
    search("");
    setSelected(to);
  }
  return (
    <div className="pktLocatorBody">
      {(!names || (packet.signals && !state?.auditMap)) && (
        <Restore {...{ id, packet, load }} target={target?.id || initial} />
      )}
      <div className="pktLocatorSearch">
        <input
          type="search"
          placeholder="输入原名、代号或类型"
          aria-label="搜索设备原名、代号或类型"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            setSelected(e.target.value.trim().toUpperCase());
          }}
        />
        <select
          aria-label="定位设备"
          value={target?.id || ""}
          disabled={!target}
          onChange={(e) => setSelected(e.target.value)}
        >
          {!target && <option value="">没有匹配设备</option>}
          {matches.map((d) => (
            <option key={d.id} value={d.id}>
              {label(d.id)} · {d.kind}
            </option>
          ))}
        </select>
      </div>
      {ids.length > 0 && (
        <div className="pktLocatorShortcuts">
          <Focus />
          {ids.slice(0, 6).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={target?.id === k}
              title={label(k)}
              onClick={() => jump(k)}
            >
              {label(k)}
            </button>
          ))}
          {ids.length > 6 && <small>等 {ids.length} 台</small>}
        </div>
      )}
      {target ? (
        <>
          <div className="pktLocatorTitle">
            <strong>{label(target.id)}</strong>
            <small>
              {target.kind} · {wires.length} 条有线连接
            </small>
            <GuideLaunch record={id} device={target.id} />
          </div>
          {ambiguous && (
            <small>原工程有重名设备，请按代号和两端端口区分。</small>
          )}
          {names?.[target.id] === target.id && (
            <small>这台设备的原名和代号相同。</small>
          )}
          {names && !names[target.id] && (
            <small>原工程未提供这台设备的名称，已保留代号。</small>
          )}
          <div className="pktLocatorGrid">
            <LogicalMap
              packet={packet}
              layout={state?.layout}
              target={target.id}
              label={label}
            />
            {wires.length ? (
              <div
                className="pktLocatorLinks"
                key={target.id}
                tabIndex={0}
                aria-label="直连设备及两端端口"
              >
                {wires.map((wire, i) => {
                  const forward = wire.a === target.id;
                  const peer = forward ? wire.b : wire.a;
                  const src = forward ? wire.pa : wire.pb;
                  const dst = forward ? wire.pb : wire.pa;
                  const a = forward ? wire.ma : wire.mb;
                  const b = forward ? wire.mb : wire.ma;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => jump(peer)}
                      title={"查看 " + label(peer)}
                    >
                      <span>
                        <small>本端{a && " · " + a}</small>
                        {src || "端口未识别"}
                      </span>
                      <span>
                        <ArrowLeftRight />
                        <small>{wire.media}</small>
                      </span>
                      <span>
                        <b>{label(peer)}</b>
                        <span>
                          {dst || "端口未识别"}
                          {b && " · " + b}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <small>
                没有识别到有线直连记录。无线关联请在工程中另行确认。
              </small>
            )}
          </div>
        </>
      ) : (
        <small role="status">未找到设备，请换一个名称或代号。</small>
      )}
      {names && <Retention id={id} />}
    </div>
  );
}

export function DeviceLocator({ id, packet, focus = "", load }: Props) {
  const jump = useMapJump(id);
  const state = useLocalDevices(id);
  const p = packet || state?.packet;
  if (!p?.devices.length || !id) return null;
  const ids = deviceIds(focus, p);
  if (jump)
    return (
      <button className="twLink" type="button" onClick={() => jump(ids)}>
        <MapPin />
        在拓扑图中查找原设备名与接线
      </button>
    );
  return (
    <DirectoryPanel
      key={id + "." + ids.join(".")}
      {...{ id, packet: p, ids, load }}
    />
  );
}

function DirectoryPanel(props: Props & { packet: Packet; ids: string[] }) {
  const [shown, show] = useState(false);
  return (
    <details
      className="pktLocator"
      onToggle={(e) => show(e.currentTarget.open)}
    >
      <summary>
        <MapPin aria-hidden /> 查找原设备名与接线
      </summary>
      {shown && <DeviceDetails {...props} />}
    </details>
  );
}

function Retention({ id }: { id: string }) {
  const state = useLocalDevices(id);
  if (!state) return null;
  return (
    <div className="pktLocatorPrivacy">
      <label>
        <input
          type="checkbox"
          checked={state.persistent}
          onChange={(e) => keepNames(id, e.target.checked)}
        />
        在此浏览器保留本次名称和布局，供下次复盘
      </label>
      <button type="button" onClick={() => forgetNames(id)}>
        清除对照
      </button>
      <small>
        {state.warning ||
          (state.persistent
            ? "仅保存在本机浏览器。请勿在公用电脑勾选。"
            : "默认暂存在本标签页，公用电脑请勿勾选。")}
      </small>
    </div>
  );
}
export function DeviceIdentity(
  props: Props & { packet: Packet; target: string },
) {
  const local = useLocalDevices(props.id);
  return (
    <details className="pktLocator">
      <summary>
        {local?.names ? "管理本机设备名和布局" : "恢复原设备名与布局"}
        {props.packet.signals && !local?.auditMap && " · 重选原工程核对地址"}
      </summary>
      {local?.names && <Retention id={props.id} />}
      {(!local?.names || (props.packet.signals && !local.auditMap)) && (
        <Restore {...props} />
      )}
    </details>
  );
}
