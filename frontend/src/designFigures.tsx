/** Corroborate local PNG geometry against local PKT geometry. Only
 * figureFacts may leave this view. No OCR, external images, or learned model. */
import { useRef } from "react";
import type { Preview } from "./packet";

type Icon = { x: number; y: number; w: number; h: number };
export type DesignFigure = {
  where: string;
  ref: string;
  caption: string;
  context: string;
  url: string;
  icons: Icon[];
  edges: [number, number, number][];
};
type Pair = [string, string];
export type FigureFact = {
  ref: string;
  kind: "direct" | "core" | "layout";
  devices: string[];
  edges: Pair[];
};
export type AlignedFigure = DesignFigure & {
  reason: string;
  fact?: FigureFact;
};
const key = (a: string, b: string) => [a, b].sort().join("-");
const canonical = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
const normalize = (p: Preview) => {
  const kinds = new Map(p.packet.devices.map((d) => [d.id, d.kind]));
  const names = new Map<string, string>();
  for (const [id, label] of Object.entries(p.names || {})) {
    const n = canonical(label);
    if (n.length >= 2 && n.length <= 50 && !/^\d+[.\d]*$/.test(n))
      names.set(n, names.has(n) ? "" : id);
  }
  const wires = new Map<string, number>();
  const neighbors = new Map<string, Set<string>>();
  for (const { a, b } of p.packet.cables) {
    wires.set(key(a, b), (wires.get(key(a, b)) || 0) + 1);
    for (const [d, n] of [
      [a, b],
      [b, a],
    ]) {
      if (!neighbors.has(d)) neighbors.set(d, new Set());
      neighbors.get(d)!.add(n);
    }
  }
  return { kinds, names, wires, neighbors };
};
type Graph = ReturnType<typeof normalize>;
const reference = /^图\d{1,3}(?:-\d{1,3})?$/;
function plausible(icon: Icon, kind?: string) {
  const aspect = icon.w / icon.h;
  switch (kind) {
    case "三层交换机":
      return aspect >= 0.74 && aspect <= 1.24;
    case "交换机":
      return aspect > 1.55 && aspect < 2.4;
    case "打印机":
      return aspect >= 2.3;
    case "服务器":
      return aspect < 0.84;
    case "终端":
    case "笔记本":
      return aspect >= 0.88 && aspect <= 1.59;
    default:
      return false;
  }
}

// A scaled / redrawn core inset may not use the same device coordinates.
// Require an actual triangle of paired strokes AND exactly one such triangle
// of parallel physical links among multilayer switches. No port inference.
function core(f: DesignFigure, g: Graph): AlignedFigure | undefined {
  if (
    !/核心|骨干|core/i.test(f.caption) ||
    f.icons.length !== 3 ||
    f.edges.length !== 3 ||
    !f.edges.every(([, , n]) => n === 2) ||
    ![
      [0, 1],
      [1, 2],
      [0, 2],
    ].every(([a, b]) => f.edges.some(([i, j]) => a === i && b === j)) ||
    !f.icons.every((i) => plausible(i, "三层交换机"))
  )
    return;
  const triangles = new Map<string, string[]>();
  const paired = (a: string, b: string) => g.wires.get(key(a, b)) === 2;
  for (const [a, ns] of g.neighbors) {
    if (g.kinds.get(a) !== "三层交换机") continue;
    const nodes = [...ns].filter(
      (b) => paired(a, b) && g.kinds.get(b) === "三层交换机",
    );
    for (const b of nodes)
      for (const c of nodes) {
        if (b >= c || !paired(b, c)) continue;
        const ids = [a, b, c].sort();
        triangles.set(ids.join(","), ids);
      }
  }
  if (triangles.size !== 1) return;
  const [a, b, c] = [...triangles.values()][0];
  return {
    ...f,
    reason:
      "图注指向核心。图中三个图标两两有平行线，工程里只有这一组三层交换机符合该接法。图示不能证明链路聚合或故障切换已生效。",
    fact: {
      ref: f.ref,
      kind: "core",
      devices: [a, b, c],
      edges: [
        [a, b],
        [a, c],
        [b, c],
      ],
    },
  };
}

type Fit = { ids: string[]; edges: Pair[]; score: number };
// Hypothesize a uniform scale and translation from each aligned directed
// segment. A single segment or a name alone never identifies a device.
function localFit(f: DesignFigure, p: Preview, g: Graph) {
  const layout = p.layout;
  if (
    !layout ||
    f.icons.length < 3 ||
    f.edges.length < 2 ||
    f.edges.length > 80
  )
    return;
  const text = canonical(f.caption + " " + f.context);
  const anchors = new Set(
    [...g.names]
      .filter(([n, id]) => id.startsWith("SW") && text.includes(n))
      .map(([, id]) => id),
  );
  if (!anchors.size) return;
  const candidates = f.icons.map((icon) =>
    [...g.kinds]
      .filter(([id, kind]) => layout[id] && plausible(icon, kind))
      .map(([id]) => id),
  );
  const fits = new Map<string, Fit>();
  const size = f.icons.map((i) => Math.max(i.w, i.h)).sort((a, b) => a - b)[
    Math.floor(f.icons.length / 2)
  ];
  const tolerance = size * 0.44;
  function check(i: number, j: number, a: string, b: string) {
    const A = layout![a],
      B = layout![b];
    if (A.cluster !== B.cluster) return;
    const left = f.icons[i],
      right = f.icons[j];
    const x = B.x - A.x,
      y = B.y - A.y;
    const len = x * x + y * y;
    if (!len) return;
    const scale = ((right.x - left.x) * x + (right.y - left.y) * y) / len;
    if (
      scale <= 0 ||
      Math.hypot(right.x - left.x - scale * x, right.y - left.y - scale * y) >
        tolerance
    )
      return;
    const match = f.icons.map((icon, k) => {
      const ids = candidates[k].filter((id) => {
        const v = layout![id];
        return (
          v.cluster === A.cluster &&
          Math.hypot(
            left.x + (v.x - A.x) * scale - icon.x,
            left.y + (v.y - A.y) * scale - icon.y,
          ) <= tolerance
        );
      });
      return ids.length === 1 ? ids[0] : "";
    });
    if (match[i] !== a || match[j] !== b) return;
    const seen = match.filter(Boolean);
    if (
      new Set(seen).size !== seen.length ||
      seen.length < Math.max(3, f.icons.length * 0.7)
    )
      return;
    const edges: Pair[] = [];
    for (const [m, n] of f.edges) {
      if (match[m] && match[n] && g.wires.has(key(match[m], match[n])))
        edges.push([match[m], match[n]]);
    }
    if (edges.length < Math.max(2, f.edges.length * 0.6)) return;
    const ids = [...new Set(edges.flat())];
    const known = ids.filter((id) => anchors.has(id)).length;
    if (!known || ids.length < f.icons.length * 0.65) return;
    const score = edges.length * 2 + known * 3 + ids.length;
    fits.set(match.join(","), { ids, edges, score });
  }
  for (const [i, j] of f.edges) {
    for (const [from, to] of [
      [i, j],
      [j, i],
    ]) {
      for (const a of candidates[from]) {
        if (!anchors.has(a)) continue;
        for (const b of g.neighbors.get(a) || [])
          if (candidates[to].includes(b)) check(from, to, a, b);
      }
    }
  }
  const [best, ...rest] = [...fits.values()].sort((a, b) => b.score - a.score);
  if (!best) return;
  // Similar fits with different connections have no safe tie-breaker.
  const links = new Set(best.edges.map(([a, b]) => key(a, b)));
  if (
    rest.some(
      (r) =>
        best.score - r.score <= 3 &&
        r.edges.some(([a, b]) => !links.has(key(a, b))),
    )
  )
    return;
  return best;
}

function align(f: DesignFigure, p: Preview, g: Graph): AlignedFigure {
  const backbone = core(f, g);
  if (backbone) return backbone;
  const fit = localFit(f, p, g);
  if (!fit)
    return {
      ...f,
      reason:
        "图标、线条、区域名称与工程布局未能唯一对应。请对照原图核实，不据此判定配置。",
    };
  const { ids, edges } = fit;
  const reason =
    "附近文字中的区域名称与工程相符，图标相对位置和 " +
    edges.length +
    " 组连线与工程吻合。";
  const targets: Pair[] = [];
  for (const [a, b] of edges) {
    for (const [sw, device] of [
      [a, b],
      [b, a],
    ]) {
      if (
        g.kinds.get(sw) !== "三层交换机" ||
        !["打印机", "终端", "笔记本"].includes(g.kinds.get(device) || "")
      )
        continue;
      if (
        edges.filter(
          ([x, y]) =>
            (x === sw && y.startsWith("SW")) ||
            (y === sw && x.startsWith("SW")),
        ).length >= 2 &&
        g.neighbors.get(device)?.size === 1
      )
        targets.push([sw, device]);
    }
  }
  if (targets.length === 1) {
    const [sw, d] = targets[0];
    const [c] = p.packet.cables.filter((c) => key(c.a, c.b) === key(sw, d));
    const port = c.a === sw ? c.pa : c.pb;
    return {
      ...f,
      reason:
        reason +
        sw +
        " 同时连接多个交换机，工程中通过 " +
        port +
        " 直连" +
        g.kinds.get(d) +
        " " +
        d +
        "。这项直连有设计依据，地址、权限与实际业务仍需另验。",
      fact: { ref: f.ref, kind: "direct", devices: [sw, d], edges: [[sw, d]] },
    };
  }
  return {
    ...f,
    reason: reason + "只列出图和工程共同支持的连接，不代表业务已经可用。",
    fact: {
      ref: f.ref,
      kind: "layout",
      devices: ids,
      edges: edges.slice(0, 32),
    },
  };
}

export function alignFigures(
  figures: DesignFigure[] = [],
  preview?: Preview,
): AlignedFigure[] {
  const graph = preview && normalize(preview);
  return figures.slice(0, 12).map((source) => {
    const f = { ...source, fact: undefined };
    if (
      !reference.test(f.ref) ||
      figures.filter((x) => x.ref === f.ref).length !== 1
    )
      return { ...f, reason: "图号缺失或对应多幅图，请先对照原图。" };
    if (!preview || !graph)
      return { ...f, reason: "导入对应的 PKT 工程后，可对照图示与设备连线。" };
    return align(f, preview, graph);
  });
}
export function figureFacts(rows: AlignedFigure[]): FigureFact[] {
  return rows
    .flatMap((f) => {
      if (!f.fact || !reference.test(f.ref) || f.fact.ref !== f.ref) return [];
      const { ref, kind, devices, edges } = f.fact;
      if (
        devices.length > 40 ||
        edges.length > 32 ||
        !devices.every((id) => /^(?:SW|PC|SRV)[1-9]\d{0,2}$/.test(id)) ||
        !edges.every(
          ([a, b]) => a !== b && devices.includes(a) && devices.includes(b),
        )
      )
        return [];
      return [{ ref, kind, devices, edges }];
    })
    .slice(0, 12);
}

function FigureView({
  row,
  onDevice,
}: {
  row: AlignedFigure;
  onDevice?: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const label = row.caption || row.ref || row.where;
  return (
    <details>
      <summary>
        {label} · {row.fact ? "已匹配" : "需核对"}
      </summary>
      <p>{row.reason}</p>
      {row.fact && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {row.fact.devices.map((id) =>
            onDevice ? (
              <button type="button" key={id} onClick={() => onDevice(id)}>
                {id}
              </button>
            ) : (
              <span key={id}>{id}</span>
            ),
          )}
        </div>
      )}
      {row.fact && row.fact.edges.length > 1 && (
        <details>
          <summary>匹配的设备连线</summary>
          <p>{row.fact.edges.map(([a, b]) => a + " — " + b).join("、")}</p>
        </details>
      )}
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        style={{
          display: "block",
          width: "100%",
          height: "auto",
          margin: "10px 0",
        }}
      >
        <img
          loading="lazy"
          src={row.url}
          alt={label}
          style={{
            display: "block",
            width: "100%",
            maxHeight: 260,
            objectFit: "contain",
          }}
        />
        放大原图
      </button>
      <small>
        {row.where} {row.context}
      </small>
      <dialog
        ref={dialog}
        aria-label={label}
        style={{
          maxWidth: "96vw",
          maxHeight: "95dvh",
          padding: 12,
          overflow: "auto",
        }}
      >
        <button
          type="button"
          style={{ position: "sticky", top: 0, left: 0 }}
          onClick={() => dialog.current?.close()}
        >
          关闭原图
        </button>
        <img
          src={row.url}
          loading="lazy"
          alt={label}
          style={{ display: "block", maxWidth: "none" }}
        />
      </dialog>
    </details>
  );
}
export function DesignFigures({
  figures,
  onDevice,
}: {
  figures: AlignedFigure[];
  onDevice?: (id: string) => void;
}) {
  if (!figures?.length) return null;
  return (
    <details>
      <summary>
        报告拓扑原图 · {figures.length} 幅，匹配 {figureFacts(figures).length}{" "}
        幅
      </summary>
      <small>
        按图注、图形和本页工程交叉核对。设备代号来自工程，图片仅供本页查看。
      </small>
      {figures.map((row, i) => (
        <FigureView key={row.where + i} row={row} onDevice={onDevice} />
      ))}
    </details>
  );
}
