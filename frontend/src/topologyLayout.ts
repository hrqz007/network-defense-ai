import type { Packet, PktDevice, Preview } from "./packet";

export type Point = { x: number; y: number };
export type Camera = { x: number; y: number; k: number };
export type DiagramMode = "原始" | "分层" | "局部";
export type Bounds = { x: number; y: number; w: number; h: number };
export type Place = Point & { id: string };
export type Diagram = {
  nodes: Place[];
  bounds: Bounds;
  home: Bounds;
  distant: number;
  groups: (Bounds & { title: string })[];
  mode: DiagramMode;
};
export const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));
export type Graph = ReturnType<typeof graphIndex>;
export function graphIndex(packet: Packet) {
  const devices = new Map(packet.devices.map((d) => [d.id, d]));
  const neighbors = new Map(
    packet.devices.map((d) => [d.id, new Set<string>()]),
  );
  const buckets = new Map<string, number[]>();
  packet.cables.forEach(({ a, b }, i) => {
    neighbors.get(a)?.add(b);
    neighbors.get(b)?.add(a);
    const key = edgeKey(a, b);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(i);
  });
  // Keep the source array offset. Parallel members between the same pair
  // count as one neighbor, but remain separately selectable in the diagram.
  const offsets = packet.cables.map(() => 0);
  for (const rows of buckets.values()) {
    rows.forEach((n, i) => {
      const wire = packet.cables[n];
      offsets[n] = (i - (rows.length - 1) / 2) * (wire.a < wire.b ? 1 : -1);
    });
  }
  return { devices, neighbors, offsets };
}
export const edgeKey = (a: string, b: string) =>
  a < b ? a + "-" + b : b + "-" + a;
export function adjacent(g: Graph, ids: string[]) {
  const result = new Set(ids);
  ids.forEach((id) => g.neighbors.get(id)?.forEach((k) => result.add(k)));
  return result;
}

export function bounds(points: Point[]): Bounds {
  if (!points.length) return { x: 0, y: 0, w: 0, h: 0 };
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// Avoid the single distant host that sometimes reduces an entire campus
// to a few pixels. A separate '整网' action always includes every node.
export function mainArea(nodes: Place[]) {
  if (nodes.length < 8) return nodes;
  const range = (axis: "x" | "y") => {
    const vals = nodes.map((v) => v[axis]).sort((a, b) => a - b);
    const low = vals[Math.floor(vals.length * 0.1)],
      high = vals[Math.ceil(vals.length * 0.9) - 1];
    const margin = Math.max(160, (high - low) * 0.65);
    return (v: number) => v >= low - margin && v <= high + margin;
  };
  const inX = range("x"),
    inY = range("y");
  const core = nodes.filter((n) => inX(n.x) && inY(n.y));
  if (core.length < nodes.length * 0.75) return nodes;
  const a = bounds(nodes),
    b = bounds(core);
  return Math.max(a.w, a.h) > Math.max(b.w, b.h) * 1.6 ? core : nodes;
}

function medianSpacing(group: Place[]) {
  const distances: number[] = [];
  for (const pt of group) {
    let min = Infinity;
    for (const q of group) {
      const dx = pt.x - q.x,
        dy = pt.y - q.y;
      const d = dx * dx + dy * dy;
      if (d > 0 && d < min) min = d;
    }
    if (min < Infinity) distances.push(Math.sqrt(min));
  }
  distances.sort((a, b) => a - b);
  return distances[Math.floor(distances.length / 2)] || 1;
}

function original(g: Graph, layout: Preview["layout"]) {
  const sets = new Map<number, Place[]>(),
    missing: Place[] = [];
  for (const id of g.devices.keys()) {
    const p = layout?.[id];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      missing.push({ id, x: 0, y: 0 });
      continue;
    }
    if (!sets.has(p.cluster)) sets.set(p.cluster, []);
    sets.get(p.cluster)!.push({ id, x: p.x, y: p.y });
  }
  if (!sets.size) return;
  const nodes: Place[] = [],
    groups: Diagram["groups"] = [];
  let x = 0;
  for (const [cluster, group] of [...sets.entries()].sort(
    (a, b) => b[1].length - a[1].length,
  )) {
    // Per-cluster affine scaling, preserving relative placement within the
    // original coordinate system. Never propagate cluster names to the model.
    const box = bounds(group);
    const k = clamp(94 / medianSpacing(group), 0.001, 150);
    if (sets.size > 1)
      groups.push({
        x: x - 42,
        y: (-box.h * k) / 2 - 48,
        w: box.w * k + 84,
        h: box.h * k + 96,
        title: "工作区 " + (cluster + 1),
      });
    for (const p of group)
      nodes.push({
        id: p.id,
        x: x + (p.x - box.x) * k,
        y: (p.y - box.y - box.h / 2) * k,
      });
    x += box.w * k + 200;
  }
  if (missing.length) {
    const cols = Math.ceil(Math.sqrt(missing.length));
    missing.forEach(({ id }, i) =>
      nodes.push({
        id,
        x: x + (i % cols) * 112,
        y: Math.floor(i / cols) * 104,
      }),
    );
    groups.push({
      x: x - 42,
      y: -48,
      w: cols * 112,
      h: Math.ceil(missing.length / cols) * 104,
      title: "无坐标",
    });
  }
  // Slight separation only for identical coordinates; otherwise symbols on
  // top of one another would prevent pointer selection.
  const repeated = new Map<string, Place[]>();
  for (const p of nodes) {
    const k = p.x + ";" + p.y;
    if (!repeated.has(k)) repeated.set(k, []);
    repeated.get(k)!.push(p);
  }
  for (const pts of repeated.values()) {
    if (pts.length === 1) continue;
    const cols = Math.ceil(Math.sqrt(pts.length)),
      rows = Math.ceil(pts.length / cols);
    pts.forEach((p, i) => {
      p.x += 34 * ((i % cols) - (cols - 1) / 2);
      p.y += 36 * (Math.floor(i / cols) - (rows - 1) / 2);
    });
  }
  const core = mainArea(nodes);
  return {
    nodes,
    bounds: bounds(nodes),
    home: bounds(core),
    distant: nodes.length - core.length,
    mode: "原始" as const,
    groups,
  };
}

export function isHost(d: PktDevice) {
  return /^(PC|SRV)/.test(d.id);
}
function rank(d: PktDevice, g: Graph, roles?: Record<string, string>) {
  const role = roles?.[d.id] || "";
  if (d.kind === "广域网云") return 0;
  if (/出口|边界/.test(role) || d.kind === "防火墙") return 1;
  if (role.includes("核心")) return 2;
  if (role.includes("汇聚")) return 3;
  if (role.includes("接入")) return 4;
  if (d.kind === "路由器") return 1;
  if (d.kind === "三层交换机") return 2;
  if (d.id.startsWith("SW")) {
    const near = [...g.neighbors.get(d.id)!];
    return near.some((n) => /^(?:PC|AP|SRV)/.test(n)) ? 4 : 3;
  }
  return isHost(d) ? 5 : 4;
}

// Layout bands are visual hints only. They do not create links, prove roles
// or participate in grading. Spread large terminal rows over multiple lines.
function structured(g: Graph, focus: string[], roles?: Record<string, string>) {
  const local = focus.length > 0;
  const kept = local ? adjacent(g, focus) : null;
  const bands = new Map<number, string[]>();
  const levels = new Map<string, number>();
  const candidates = [...g.devices.values()].filter(
    (d) => !kept || kept.has(d.id),
  );
  if (local) {
    // Lay out the connected hub before its leaves. A multi-device selection
    // is a highlight, never a reason to align its endpoints as a chain.
    candidates.sort(
      (a, b) => g.neighbors.get(b.id)!.size - g.neighbors.get(a.id)!.size,
    );
  }
  for (const d of candidates) {
    const tier = rank(d, g, roles);
    let level = tier;
    if (local) {
      const used = new Set(
        [...g.neighbors.get(d.id)!].map((id) => levels.get(id)),
      );
      level = tier * (g.devices.size + 1);
      while (used.has(level)) level++;
      levels.set(d.id, level);
    }
    if (!bands.has(level)) bands.set(level, []);
    bands.get(level)!.push(d.id);
  }
  const nodes: Place[] = [],
    groups: Diagram["groups"] = [];
  const xs = new Map<string, number>();
  const keys = [...bands.keys()].sort((a, b) => a - b);
  const limit = Math.max(
    6,
    Math.ceil(1.65 * Math.sqrt(kept?.size || g.devices.size)),
  );
  let y = 0;
  for (const key of keys) {
    const ids = bands.get(key)!;
    const parentX = new Map(
      ids.map((id) => {
        const parents = [...g.neighbors.get(id)!].filter((k) => xs.has(k));
        return [
          id,
          parents.reduce((s, k) => s + xs.get(k)!, 0) /
            Math.max(1, parents.length),
        ];
      }),
    );
    ids.sort((a, b) => parentX.get(a)! - parentX.get(b)!);
    const cols = Math.min(ids.length, limit),
      rows = Math.ceil(ids.length / cols);
    // Place children below their parent groups in column-major order. A
    // balanced distribution avoids a nearly empty final row.
    const byCol = Math.floor(ids.length / cols),
      extra = ids.length % cols;
    let idx = 0;
    const spacing = local ? 165 : 124;
    for (let c = 0; c < cols; c++) {
      const count = byCol + (c < extra ? 1 : 0);
      for (let r = 0; r < count; r++) {
        const id = ids[idx++];
        const x = (c - (cols - 1) / 2) * spacing + (r % 2 ? 16 : 0);
        xs.set(id, x);
        nodes.push({ id, x, y: y + r * 106 });
      }
    }
    if (!local)
      groups.push({
        x: 0,
        y: y - 49,
        w: 0,
        h: rows * 106,
        title: [
          "外部网络",
          "路由与边界",
          "三层与骨干",
          "互联设备",
          "网络接入",
          "终端与服务",
        ][key],
      });
    y += rows * 106 + (local ? 68 : 40);
  }
  const box = bounds(nodes);
  for (const band of groups) {
    band.x = box.x - 84;
    band.w = box.w + 168;
  }
  return {
    nodes,
    bounds: box,
    home: box,
    distant: 0,
    groups,
    mode: local ? ("局部" as const) : ("分层" as const),
  };
}

export function diagram(
  g: Graph,
  mode: DiagramMode,
  layout?: Preview["layout"],
  focus: string[] = [],
  roles?: Record<string, string>,
): Diagram {
  if (mode === "原始") {
    const atlas = original(g, layout);
    if (atlas) return atlas;
  }
  return structured(g, mode === "局部" ? focus : [], roles);
}
export function fit(box: Bounds, w: number, h: number, max = 2.5): Camera {
  // Leave room for the locator, device labels and controls at the bottom.
  const marginX = Math.min(w * 0.18, clamp(w * 0.12, 58, 90));
  // An upper label may sit above its glyph when a neighbour occupies the
  // lower slot. Keep both clear of the tools in the top corners.
  const top = Math.min(h * 0.31, clamp(h * 0.14, 106, 115));
  const bottom = Math.min(h * 0.35, clamp(h * 0.22, w < 480 ? 112 : 142, 150));
  const k = Math.min(
    max,
    Math.max(w - marginX * 2, 20) / Math.max(1, box.w),
    Math.max(30, h - top - bottom) / Math.max(1, box.h),
  );
  return {
    k,
    x: w / 2 - (box.x + box.w / 2) * k,
    y: (h + top - bottom) / 2 - (box.y + box.h / 2) * k,
  };
}

export function focusCamera(
  atlas: Diagram,
  g: Graph,
  ids: string[],
  w: number,
  h: number,
  explicit = false,
) {
  if (!ids.length) return fit(atlas.home, w, h);
  const wanted = new Set(ids);
  const anchors = atlas.nodes.filter((p) => wanted.has(p.id));
  if (!anchors.length || atlas.mode === "局部") return fit(atlas.home, w, h);
  const group = adjacent(g, ids);
  const near = atlas.nodes.filter((p) => group.has(p.id));
  const selected = fit(bounds(anchors), w, h, 3.25);
  if (explicit && ids.length > 1) return selected;
  const home = fit(atlas.home, w, h);
  if (near.length === 1)
    return {
      k: Math.max(home.k, 1.6),
      x: w / 2 - anchors[0].x * Math.max(home.k, 1.6),
      y: h / 2 - anchors[0].y * Math.max(home.k, 1.6),
    };
  const context = fit(bounds(near), w, h, 2.2);
  // A remote neighbor should not collapse a detailed view. Guarantee every
  // selected device is visible, then include as many neighbors as possible.
  if (context.k < Math.min(selected.k, Math.max(home.k * 1.4, 0.8))) {
    const k = Math.min(selected.k, Math.max(home.k * 1.4, 0.9));
    const b = bounds(anchors);
    return fit(b, w, h, k);
  }
  return context;
}

export function zoomAt(v: Camera, origin: Point, nextK: number): Camera {
  return {
    x: origin.x - ((origin.x - v.x) * nextK) / v.k,
    y: origin.y - ((origin.y - v.y) * nextK) / v.k,
    k: nextK,
  };
}
export function inSelection(
  nodes: Place[],
  camera: Camera,
  a: Point,
  b: Point,
) {
  return nodes
    .filter((p) => {
      const x = camera.x + p.x * camera.k,
        y = camera.y + p.y * camera.k;
      return (
        x >= Math.min(a.x, b.x) &&
        x <= Math.max(a.x, b.x) &&
        y >= Math.min(a.y, b.y) &&
        y <= Math.max(a.y, b.y)
      );
    })
    .map((p) => p.id);
}
