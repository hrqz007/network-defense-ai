import { bindTrialFile } from "./repairSession";
import { rememberReading } from "./networkLesson";
import React, { useState } from "react";
import { SimulationStatus } from "./SimulationPanel";
import { Network } from "lucide-react";
import type { Packet, Preview, PktCable } from "./packet";
import { DeviceLocator } from "./DeviceDirectory";
import { labelDevices } from "./deviceNames";
export {
  deviceIds,
  labelDevices,
  localConfig,
  localAuditMap,
  useGuideProject,
  localNames,
  localLayout,
  rememberNames,
  retainedNames,
  forgetNames,
  setDeviceOwner,
  useLocalNames,
} from "./deviceNames";

export function DeviceRetention({
  checked = false,
  onChange,
}: {
  checked?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="pktKeepLocal">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        在个人电脑上保留设备名和布局，方便下次复盘
        <small>
          仅保存在此浏览器。共用电脑请勿勾选，可在「查找原设备名与接线」中清除。
        </small>
      </span>
    </label>
  );
}

export function DeviceDirectory(props: {
  id: string;
  packet?: Packet;
  focus?: string;
}) {
  return <DeviceLocator {...props} load={(file) => openPacket(file, true)} />;
}
export function LocalConfig({ rows }: { rows?: string[] }) {
  return rows?.length ? (
    <details className="nwLocal">
      <summary>本机核对地址与 DHCP 配置</summary>
      <p>
        只在本次导入的标签页显示。池名已替换，可对照工程中的网段、接口和排除范围。
      </p>
      <pre>{rows.join("\n\n")}</pre>
    </details>
  ) : (
    <p>要对照实际地址，请在当前标签页重新选择原工程。</p>
  );
}
export function openPacket(file: File, previewOnly = false): Promise<Preview> {
  return new Promise((resolve, reject) => {
    if (file.size > 8 * 1024 * 1024) throw Error("工程请控制在 8 MB 以内。");
    const worker = new Worker(new URL("./packetWorker.ts", import.meta.url), {
      type: "module",
    });
    let preview: Preview | undefined;
    let timer = window.setTimeout(
      () => end("读取超时，请按区域拆分工程后再试。"),
      30000,
    );
    function end(message?: string, result?: Preview) {
      window.clearTimeout(timer);
      worker.terminate();
      if (result) resolve(result);
      else
        reject(
          Error(
            message || "浏览器无法读取此工程，请更新浏览器或重新选择文件。",
          ),
        );
    }
    function finish(simulation) {
      if (!preview) return end();
      preview.packet.simulation = simulation;
      end(undefined, preview);
    }
    worker.onerror = () => finish({ state: "unsupported" });
    worker.onmessage = ({ data }) => {
      if (data.error)
        return preview ? finish({ state: "unsupported" }) : end(data.error);
      if (data.preview) {
        preview = data.preview;
        rememberReading(preview);
        bindTrialFile(data.preview.packet,file);
        if (previewOnly) return end(undefined, preview);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => finish({ state: "timeout" }), 30000);
      } else finish(data.simulation);
    };
    worker.postMessage(file);
  });
}

function Wire({ item, names }: { item: PktCable; names?: Preview["names"] }) {
  const side = (id: string, port: string, setting: string) => (
    <div>
      <b>{labelDevices(id, names)}</b>
      <small>
        {port || "端口名未识别"}
        {setting && " · " + setting}
      </small>
    </div>
  );
  return (
    <div className="pktWire">
      {side(item.a, item.pa, item.ma)}
      <span>{item.media}</span>
      {side(item.b, item.pb, item.mb)}
    </div>
  );
}

function Chunks({ rows }: { rows: React.ReactNode[] }) {
  const [n, more] = useState(12);
  return (
    <>
      {rows.length ? rows.slice(0, n) : <p>没有匹配项，请换个代号或端口。</p>}
      {rows.length > n && (
        <button className="pktMore" type="button" onClick={() => more(n + 24)}>
          继续查看（剩余 {rows.length - n} 条）
        </button>
      )}
    </>
  );
}

export function PacketSummary({
  packet: p,
  local,
  names,
  showByDefault = false,
  keepDeviceNames,
  onRetain,
}: {
  local?: string[];
  packet: Packet;
  names?: Preview["names"];
  showByDefault?: boolean;
  keepDeviceNames?: boolean;
  onRetain?: (checked: boolean) => void;
}) {
  const [filter, setFilter] = useState("");
  const [inventory, switchTab] = useState(!p.cables.length);
  const [show, showNames] = useState(showByDefault);
  const pairs = new Set(p.cables.map((c) => [c.a, c.b].sort().join("/")));
  const wired = new Set(p.cables.flatMap((c) => [c.a, c.b]));
  const missing = p.cables.filter((c) => !c.pa || !c.pb).length;
  const match = (v: string) =>
    v.toLowerCase().includes(filter.trim().toLowerCase());
  const labels = show ? names : undefined;
  return (
    <section className="pktReview">
      <b>
        <Network size={17} /> Packet Tracer {p.version}
      </b>
      <p className="pktStats">
        {p.devices.length} 台设备 · {p.cables.length} 条数据线缆 · {pairs.size}{" "}
        对相邻设备
      </p>
      <SimulationStatus packet={p} />
      {names && onRetain && (
        <DeviceRetention checked={keepDeviceNames} onChange={onRetain} />
      )}
      {p.cables.length > pairs.size && (
        <p>同一对设备间有多条线缆，已按端口分别保留。是否聚合还要核对配置。</p>
      )}
      {!!(p.skipped || p.other || missing) && (
        <p>
          端点未核实 {p.skipped} 条，其他类型 {p.other}{" "}
          条，均未用于直连判断。另有 {missing} 条端口信息不完整。
        </p>
      )}
      <p>
        仅核对保存时的有线连接和部分配置。
        {p.devices.length > wired.size &&
          "有 " +
            (p.devices.length - wired.size) +
            " 台设备未出现在这些线缆中。"}
        无线关联和实际连通性需仿真验证。
      </p>
      {!!local?.length && <LocalConfig rows={local} />}
      <div className="pktTabs">
        <button
          type="button"
          disabled={!p.cables.length}
          aria-pressed={!inventory}
          onClick={() => switchTab(false)}
        >
          端口连接
        </button>
        <button
          type="button"
          aria-pressed={inventory}
          onClick={() => switchTab(true)}
        >
          设备与配置
        </button>
      </div>
      <input
        aria-label="筛选工程记录"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={
          labels
            ? "按原名、设备代号、端口或配置筛选"
            : "按设备代号、端口或配置筛选"
        }
      />
      {names && (
        <label className="check">
          <input
            type="checkbox"
            checked={show}
            onChange={(e) => showNames(e.target.checked)}
          />{" "}
          对照原设备名（仅在本机显示）
        </label>
      )}
      <div className="pktRecords" tabIndex={0} key={String(inventory) + filter}>
        <Chunks
          rows={
            inventory
              ? p.devices
                  .filter((x) =>
                    match(
                      [
                        x.id,
                        x.kind,
                        labels?.[x.id],
                        ...x.features,
                        ...x.vlans.map((v) => "VLAN " + v),
                      ].join(" "),
                    ),
                  )
                  .map((x) => (
                    <div className="pktDevice" key={x.id}>
                      <b>
                        {labelDevices(x.id, labels)} · {x.kind}
                      </b>
                      <small>
                        {[
                          ...x.features,
                          ...(x.vlans.length
                            ? ["VLAN " + x.vlans.join("、")]
                            : []),
                        ].join(" · ") || "未提取到配置要点"}
                      </small>
                    </div>
                  ))
              : p.cables
                  .filter((x) =>
                    match(
                      [...Object.values(x), labels?.[x.a], labels?.[x.b]].join(
                        " ",
                      ),
                    ),
                  )
                  .map((x, i) => <Wire key={i} item={x} names={labels} />)
          }
        />
      </div>
    </section>
  );
}

export function PacketLinks({
  packet,
  names,
  lines,
  onToggle,
}: {
  packet: Packet;
  names?: Preview["names"];
  lines: string[];
  onToggle: React.ReactEventHandler<HTMLDetailsElement>;
}) {
  // Keep the exact order and orientation of the question, including parallel cables.
  const cables = lines.flatMap((line) => {
    const [a, b] = line.split(" — ");
    return packet.cables
      .filter((c) => (c.a === a && c.b === b) || (c.a === b && c.b === a))
      .map((c) =>
        c.a === a ? c : { ...c, a, b, pa: c.pb, pb: c.pa, ma: c.mb, mb: c.ma },
      );
  });
  if (!cables.length) return null;
  return (
    <details className="pktLookup" onToggle={onToggle}>
      <summary>核对工程端口 · {cables.length} 条线缆</summary>
      <div className="pktRecords" tabIndex={0}>
        {cables.map((c, i) => (
          <Wire key={i} item={c} names={names} />
        ))}
      </div>
    </details>
  );
}
