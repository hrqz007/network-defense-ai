import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  Focus,
  Layers,
  Minus,
  Plus,
  Scan,
  SquareDashedMousePointer,
} from "lucide-react";
import { labelDevices } from "./deviceNames";
import type { Packet, Preview } from "./packet";
import {
  adjacent,
  bounds,
  clamp,
  diagram,
  edgeKey,
  fit,
  focusCamera,
  graphIndex,
  inSelection,
  isHost,
  zoomAt,
  type Bounds,
  type Camera,
  type Diagram,
  type DiagramMode,
  type Graph,
  type Point,
} from "./topologyLayout";
import "./topologyCanvas.css";

const colors = {
  问题: "#c73f40",
  风险: "#bc6206",
  待验证: "#a88210",
  通过: "#168657",
};
const symbols = { 问题: "!", 风险: "!", 待验证: "?", 通过: "✓" };
const blue = "#1e67c6",
  teal = "#017b73",
  grey = "#8b9eb0";
type Status = keyof typeof colors;
type Target = { ids: string[]; cable?: number };
type CanvasProps = {
  packet: Packet;
  names?: Record<string, string>;
  layout?: Preview["layout"];
  selected: string[];
  onSelect: (ids: string[], cableIndex?: number) => void;
  onAsk: (ids: string[], cableIndex?: number) => void;
  issues: Record<string, Status>;
  cableIssues?: Record<number, Status>;
  path?: string[];
  cableIndex?: number;
  roles?: Record<string, string>;
  focusKey?: number;
};
type LayersState = {
  names: boolean;
  ports: boolean;
  issues: boolean;
  map: boolean;
};
const modes: DiagramMode[] = ["原始", "分层", "局部"];
const buttons: Record<keyof LayersState, string> = {
  names: "设备原名与代号",
  ports: "接口与 VLAN",
  issues: "检查结果标记",
  map: "缩略图",
};
const emptyPath: string[] = [];
const deviceSymbols = {
  switch: (
    <>
      <path d="M-9 -6H9L12 -2H-12Z" fill="#fff" opacity=".3" stroke="none" />
      <path d="M-8 1H0M-2 -1L0 1L-2 3M8 5H0M2 3L0 5L2 7" />
    </>
  ),
  core: (
    <>
      <path d="M-9 -7H9L12 -3H-12Z" fill="#fff" opacity=".3" stroke="none" />
      <path d="M-8 2H8M-5 -1L-8 2L-5 5 M5 -1L8 2L5 5 M0 -7V8M-3 -4L0 -7L3 -4M-3 5L0 8L3 5" />
    </>
  ),
  router: (
    <path d="M-8 0H8M-5 -3L-8 0L-5 3M5 -3L8 0L5 3M0 -8V8M-3 -5L0 -8L3 -5M-3 5L0 8L3 5" />
  ),
  wireless: (
    <>
      <path d="M-8 -2Q0 -10 8 -2M-5 1Q0 -4 5 1M-2 4Q0 2 2 4" />
      <circle cy="7" r="1.15" fill="white" stroke="none" />
    </>
  ),
  server: (
    <>
      <rect x="-7" y="-9" width="14" height="18" rx="1.5" />
      <path d="M-7 -3H7M-7 3H7 M-4 -6H-3 M-4 0H-3 M-4 6H-3" />
    </>
  ),
  desktop: (
    <>
      <rect x="-9" y="-7" width="18" height="12" rx="1.4" />
      <path d="M-5 8H5M0 5V8" />
    </>
  ),
  laptop: (
    <>
      <rect x="-8" y="-7" width="16" height="11" rx="1.4" />
      <path d="M-8 4L-10 7H10L8 4" />
    </>
  ),
  phone: (
    <>
      <rect x="-5" y="-9" width="10" height="18" rx="2" />
      <path d="M-1 6H1" />
    </>
  ),
  printer: <path d="M-6 -3V-8H6V-3 M-6 5H-9V-3H9V5H6 M-6 2H6V9H-6Z" />,
  firewall: (
    <path d="M-9 -6H9V6H-9ZM-9 -2H9M-9 2H9 M0 -6V-2M-5 -2V2M5 -2V2M0 2V6" />
  ),
  cloud: <path d="M-5 6A4 4 0 0 1 -6 -2A6 6 0 0 1 6 -2A4 4 0 0 1 5 6Z" />,
  other: <path d="M-6 -6H6V6H-6ZM-2 0H2" />,
};
const kinds: Record<string, keyof typeof deviceSymbols> = {
  交换机: "switch",
  三层交换机: "core",
  路由器: "router",
  无线路由器: "wireless",
  无线AP: "wireless",
  服务器: "server",
  终端: "desktop",
  笔记本: "laptop",
  IP电话: "phone",
  打印机: "printer",
  防火墙: "firewall",
  广域网云: "cloud",
};

function shortPort(value: string) {
  return value
    .replace(/^TenGigabitEthernet/i, "Te")
    .replace(/^GigabitEthernet/i, "Gi")
    .replace(/^FastEthernet/i, "Fa")
    .replace(/^Ethernet/i, "Eth")
    .replace(/^Serial/i, "Se")
    .replace(/\s/g, "");
}

function badge(p: Point, status: Status) {
  return (
    <g transform={"translate(" + p.x + "," + p.y + ")"} pointerEvents="all">
      <circle r="8" stroke="#fff" strokeWidth="1.5" fill={colors[status]} />
      <text
        textAnchor="middle"
        y="4"
        fill="white"
        fontSize="12"
        fontWeight="bold"
      >
        {symbols[status]}
      </text>
    </g>
  );
}

function labelWidth(text: string) {
  return (
    Math.ceil(
      [...text].reduce((len, c) => len + (c.charCodeAt(0) > 255 ? 1 : 0.6), 0) *
        12.5,
    ) + 12
  );
}

// Resolve collisions in screen units. Reserve the symbols first, then the
// selection and path labels. The original device IDs remain stable on zoom.
function placeText(
  reserved: Bounds[],
  x: number,
  y: number,
  r: number,
  text: string,
  vertical = false,
) {
  const width = labelWidth(text);
  const options = [
    { x: x - width / 2, y: y + r + 5 },
    { x: x - width / 2, y: y - r - 25 },
    ...(vertical
      ? []
      : [
          { x: x + r + 5, y: y - 10 },
          { x: x - r - 5 - width, y: y - 10 },
        ]),
  ];
  const chosen = options.find(
    (p) =>
      !reserved.some(
        (q) =>
          p.x + width + 1 > q.x &&
          p.x < q.x + q.w + 1 &&
          p.y + 20 > q.y &&
          p.y < q.y + q.h,
      ),
  );
  if (!chosen) return;
  const rect = { ...chosen, w: width, h: 20 };
  reserved.push(rect);
  return rect;
}

function callout(box: Bounds, text: string, ink: string, active: boolean) {
  return (
    <g transform={"translate(" + box.x + "," + box.y + ")"}>
      <rect
        width={box.w}
        height="19"
        rx="5"
        fill={active ? ink : "#fff"}
        opacity={active ? 1 : 0.93}
      />
      <text
        textAnchor="middle"
        fill={active ? "white" : ink}
        fontSize="12"
        fontWeight={active ? 650 : 500}
        x={box.w / 2}
        y="14"
      >
        {text}
      </text>
    </g>
  );
}

type LayerProps = Pick<
  CanvasProps,
  | "packet"
  | "selected"
  | "path"
  | "issues"
  | "cableIssues"
  | "names"
  | "cableIndex"
> & {
  graph: Graph;
  atlas: Diagram;
  scale: number;
  layers: LayersState;
};
function NetworkLayer({
  packet,
  names,
  graph,
  atlas,
  scale: k,
  layers,
  selected,
  issues,
  cableIssues,
  cableIndex,
  path = emptyPath,
}: LayerProps) {
  const glyph = useId() + "-";
  const chosen = new Set(selected),
    near = adjacent(graph, selected);
  const route = new Set(path),
    steps = new Set(path.slice(1).map((id, i) => edgeKey(path[i], id)));
  const nodes = atlas.nodes
    .map((n) => {
      const d = graph.devices.get(n.id)!;
      const active = chosen.has(n.id),
        highlight = route.has(n.id),
        neighbor = near.has(n.id);
      const status = layers.issues ? issues[n.id] : undefined;
      const kind = kinds[d.kind] || "other";
      const host = isHost(d);
      const color =
        active || highlight
          ? blue
          : neighbor
            ? teal
            : kind === "firewall"
              ? "#985a34"
              : kind === "server"
                ? "#6960a0"
                : kind === "wireless"
                  ? "#007e90"
                  : host
                    ? "#52718a"
                    : "#224968";
      const priority = active
        ? 6
        : highlight
          ? 5
          : status && status !== "通过"
            ? 4
            : neighbor
              ? 3
              : host
                ? 1
                : 2;
      const r = clamp(
        (host ? 15 : 18) * Math.sqrt(k),
        active ? 9 : host ? 3.5 : 5,
        active ? 23 : host ? 17 : 20,
      );
      return {
        ...n,
        x: n.x * k,
        y: n.y * k,
        d,
        active,
        highlight,
        neighbor,
        status,
        kind,
        color,
        priority,
        r,
      };
    })
    .sort((a, b) => b.priority - a.priority);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const counts = new Map<string, number>();
  if (names)
    for (const name of Object.values(names))
      counts.set(name, (counts.get(name) || 0) + 1);
  const reserved: Bounds[] = nodes.map((n) => ({
    x: n.x - n.r - 2,
    y: n.y - n.r - 2,
    w: n.r * 2 + 4,
    h: n.r * 2 + 4,
  }));
  const devices = nodes
    .map(
      ({
        id,
        x,
        y,
        d,
        active,
        highlight,
        neighbor,
        kind,
        color,
        status,
        r,
        priority,
      }) => {
        const title =
          labelDevices(id, names) +
          " · " +
          d.kind +
          (status ? " · " + status : "");
        const raw = names?.[id] || id;
        const full =
          raw === id
            ? id
            : (raw.length > 14 ? raw.slice(0, 6) + "…" + raw.slice(-7) : raw) +
              " · " +
              id;
        let display =
          labelWidth(full) <= clamp(k * 195, 68, 180)
            ? full
            : labelWidth(raw) <= clamp(k * 165, 52, 110) &&
                !graph.devices.has(raw.toUpperCase()) &&
                counts.get(raw) === 1
              ? raw
              : id;
        const show =
          layers.names &&
          (k > 0.63 || priority >= 4 || (priority > 1 && k > 0.26));
        let label = show
          ? placeText(reserved, x, y, r, display, true)
          : undefined;
        if (show && !label) {
          display = id;
          label = placeText(reserved, x, y, r, id);
        }
        const round =
          kind === "router" || kind === "wireless" || kind === "cloud";
        return (
          <g
            key={id}
            role="button"
            aria-label={title}
            aria-pressed={active}
            data-device={id}
            tabIndex={id === selected[0] ? 0 : -1}
            className="tcDevice"
          >
            <title>{title}</title>
            <g transform={"translate(" + x + "," + y + ")"}>
              {active && (
                <circle
                  r={r + 8}
                  fill="#d8eafb"
                  fillOpacity=".66"
                  stroke={blue}
                  strokeWidth="1.5"
                  strokeDasharray={highlight ? "0" : "5 3"}
                />
              )}
              <rect
                className="tcGlyph"
                x={-r}
                y={-r}
                width={r * 2}
                height={r * 2}
                rx={round ? r : r * 0.38}
                fill={color}
                stroke="#fff"
                strokeWidth={active || neighbor ? 2 : 1.2}
              />
              {r >= 6 && (
                <use
                  href={"#" + glyph + kind}
                  transform={"scale(" + r / 14 + ")"}
                  pointerEvents="none"
                />
              )}
              {status &&
                (r >= 10 || priority >= 4) &&
                badge({ x: r * 0.86, y: -r * 0.84 }, status)}
            </g>
            {label &&
              callout(
                label,
                display,
                active
                  ? blue
                  : status && status !== "通过"
                    ? colors[status]
                    : neighbor
                      ? teal
                      : "#233e57",
                active,
              )}
          </g>
        );
      },
    )
    .reverse();
  // Curved parallel members retain their own endpoint selectors, offsets
  // and original cable indices, also when one cable is stored in reverse.
  const cables = packet.cables
    .flatMap((c, i) => {
      const a = byId.get(c.a),
        b = byId.get(c.b);
      if (!a || !b) return [];
      const active = cableIndex === i,
        highlight = cableIndex == null && steps.has(edgeKey(c.a, c.b));
      const status = layers.issues ? cableIssues?.[i] : undefined;
      const strong = active || highlight;
      const near = a.active || b.active;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        len = Math.hypot(dx, dy) || 1;
      const offset = graph.offsets[i] * clamp(len * 0.15, 9, 28);
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const mid = {
        x: middle.x - (dy * offset) / len,
        y: middle.y + (dx * offset) / len,
      };
      const control = { x: mid.x * 2 - middle.x, y: mid.y * 2 - middle.y };
      const line =
        "M" +
        a.x +
        " " +
        a.y +
        "Q" +
        control.x +
        " " +
        control.y +
        " " +
        b.x +
        " " +
        b.y;
      const color = status
        ? colors[status]
        : strong
          ? blue
          : near
            ? teal
            : grey;
      const title = [
        labelDevices(c.a, names),
        c.pa,
        c.ma,
        "↔",
        labelDevices(c.b, names),
        c.pb,
        c.mb,
        c.media,
        status,
      ]
        .filter(Boolean)
        .join(" ");
      return [
        {
          i,
          c,
          title,
          line,
          color,
          mid,
          status,
          active,
          strong,
          near,
          len,
          importance: active
            ? 4
            : highlight
              ? 3
              : status && status !== "通过"
                ? 2
                : near
                  ? 1
                  : 0,
        },
      ];
    })
    .sort((a, b) => b.importance - a.importance);
  const links = cables
    .map(
      ({
        c,
        i,
        title,
        line,
        color,
        mid,
        status,
        active,
        strong,
        near,
        len,
      }) => {
        const port = [
          c.a,
          shortPort(c.pa),
          c.ma,
          "↔",
          c.b,
          shortPort(c.pb),
          c.mb,
        ]
          .filter(Boolean)
          .join(" ");
        const show =
          layers.ports &&
          (c.pa || c.pb || c.ma || c.mb) &&
          (active || len > 145 || (near && k > 0.65));
        const mark =
          !!status && (len > 76 || active || near || status !== "通过");
        const lab = show
          ? placeText(reserved, mid.x, mid.y, mark ? 8 : 0, port, true)
          : undefined;
        return (
          <g
            key={i}
            data-cable={i}
            className="tcCable"
            role="button"
            tabIndex={active ? 0 : -1}
            aria-label={title}
            aria-pressed={active}
          >
            <title>{title}</title>
            <path d={line} fill="none" stroke="transparent" strokeWidth="14" />
            {strong && (
              <path
                d={line}
                stroke={blue}
                fill="none"
                strokeOpacity=".16"
                strokeWidth="10"
              />
            )}
            <path
              className="tcWire"
              d={line}
              stroke={color}
              strokeWidth={strong ? 3.4 : near || status ? 2.3 : 1.35}
              fill="none"
              strokeDasharray={c.media === "串口" ? "6 3" : undefined}
              opacity={strong || near || status ? 1 : 0.72}
            />
            {mark && status && badge(mid, status)}
            {lab && callout(lab, port, color, active)}
          </g>
        );
      },
    )
    .reverse();

  return (
    <>
      <defs>
        {Object.entries(deviceSymbols).map(([id, symbol]) => (
          <g
            key={id}
            id={glyph + id}
            fill="none"
            stroke="white"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {symbol}
          </g>
        ))}
      </defs>
      {atlas.groups.map((b, i) => (
        <g
          key={i}
          pointerEvents="none"
          transform={"translate(" + b.x * k + "," + b.y * k + ")"}
        >
          <rect
            width={b.w * k}
            height={b.h * k}
            fill={i % 2 ? "#e4f3f2" : "#e7eef7"}
            opacity=".55"
            rx="12"
          />
          {b.h * k > 28 && b.w * k > 100 && (
            <text x="9" y="16" fill="#405e74" fontSize="11">
              {b.title}
            </text>
          )}
        </g>
      ))}
      {links}
      {devices}
    </>
  );
}

type Size = { w: number; h: number };
function MiniMap({
  atlas,
  size,
  view,
  selected,
  move,
}: {
  atlas: Diagram;
  size: Size;
  view?: Camera;
  selected: string[];
  move: (point: Point) => void;
}) {
  const b = atlas.bounds;
  const k = Math.min(132 / Math.max(1, b.w), 76 / Math.max(1, b.h));
  const x = 72 - (b.x + b.w / 2) * k,
    y = 44 - (b.y + b.h / 2) * k;
  const nodes = useMemo(() => {
    const active = new Set(selected);
    return [...atlas.nodes]
      .sort((a, b) => +active.has(a.id) - +active.has(b.id))
      .map((n) => (
        <circle
          key={n.id}
          cx={x + n.x * k}
          cy={y + n.y * k}
          r={active.has(n.id) ? 2.8 : 1.35}
          fill={active.has(n.id) ? blue : grey}
        />
      ));
  }, [atlas, selected, x, y, k]);
  function center(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    move({
      x: (((e.clientX - box.left) * 144) / box.width - x) / k,
      y: (((e.clientY - box.top) * 88) / box.height - y) / k,
    });
  }
  return (
    <div className="tcMinimap">
      <svg
        className="tcMini"
        aria-label="整网缩略图，点按或拖动定位"
        viewBox="0 0 144 88"
        preserveAspectRatio="none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          center(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) center(e);
        }}
      >
        {nodes}
        {view && (
          <rect
            x={x - (view.x / view.k) * k}
            y={y - (view.y / view.k) * k}
            width={(size.w / view.k) * k}
            height={(size.h / view.k) * k}
            fill={blue}
            fillOpacity=".08"
            stroke={blue}
            strokeWidth="1.25"
            rx="1.5"
          />
        )}
      </svg>
    </div>
  );
}

function hit(target: EventTarget | null, packet: Packet): Target | undefined {
  if (!(target instanceof Element)) return;
  const item = target.closest("[data-device],[data-cable]");
  const id = item?.getAttribute("data-device");
  if (id) return { ids: [id] };
  const index = item?.getAttribute("data-cable");
  if (index != null) {
    const wire = packet.cables[+index];
    if (wire) return { ids: [wire.a, wire.b], cable: +index };
  }
}

type Gesture = {
  start: Point;
  base: Camera;
  box: boolean;
  add: boolean;
  target?: Target;
  dragged: boolean;
};
const delta = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (a: Point, b: Point) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});
function relative(e: PointerEvent<SVGSVGElement>): Point {
  const box = e.currentTarget.getBoundingClientRect();
  return { x: e.clientX - box.left, y: e.clientY - box.top };
}
function boundedZoom(
  view: Camera,
  center: Point,
  nextK: number,
  atlas: Diagram,
  size: Size,
) {
  const min = Math.min(0.18, fit(atlas.bounds, size.w, size.h).k * 0.8);
  return zoomAt(view, center, clamp(nextK, min, 6));
}

export function TopologyCanvas({
  packet,
  layout,
  names,
  roles,
  issues,
  cableIssues,
  selected,
  cableIndex,
  path = emptyPath,
  focusKey,
  onSelect,
  onAsk,
}: CanvasProps) {
  const graph = useMemo(() => graphIndex(packet), [packet]);
  const original = !!layout && packet.devices.some((d) => layout[d.id]);
  const main: DiagramMode = original ? "原始" : "分层";
  const [mode, setMode] = useState<DiagramMode>(() =>
    !original && graph.devices.size > 24 && selected.length ? "局部" : "原始",
  );
  const activeMode =
    (mode === "局部" && !selected.length) || (mode === "原始" && !original)
      ? main
      : mode;
  const [size, setSize] = useState<Size>({ w: 800, h: 540 });
  const [view, setView] = useState<Camera>({ k: 1, x: 0, y: 0 });
  const [menu, setMenu] = useState(false);
  const [multiple, setMultiple] = useState(false);
  const [box, setBox] = useState<Bounds>();
  const [layers, setLayers] = useState<LayersState>({
    map: true,
    names: true,
    ports: false,
    issues: true,
  });
  const surface = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const drag = useRef<Gesture | undefined>(undefined);
  const clicked = useRef<{ time: number; point: Point } | undefined>(undefined);
  const skipFrame = useRef<string | undefined>(undefined);
  const whole = useRef<"fit" | Point | undefined>(undefined);
  const targets = [...new Set([...selected, ...path])]
    .filter((id) => graph.devices.has(id))
    .join(",");
  const focused = useMemo(() => (targets ? targets.split(",") : []), [targets]);
  const local = activeMode === "局部" ? focused : emptyPath;
  const atlas = useMemo(
    () => diagram(graph, activeMode, layout, local, roles),
    [graph, activeMode, layout, local, roles],
  );
  const overviewAtlas = useMemo(
    () =>
      activeMode === "局部" ? diagram(graph, main, layout, [], roles) : atlas,
    [activeMode, graph, main, layout, roles, atlas],
  );
  const { w, h } = size;
  useLayoutEffect(() => {
    const el = surface.current;
    if (!el) return;
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (w > 0 && h > 0)
        setSize((v) => (v.w === w && v.h === h ? v : { w, h }));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A search, issue, or question change reframes the graph. A click in the
  // diagram keeps the camera stable so a second selection is predictable.
  const lastSelection = useRef<string | undefined>(undefined);
  const selectionKey = selected.join(",");
  useLayoutEffect(() => {
    const internal =
      skipFrame.current === selectionKey &&
      lastSelection.current !== selectionKey;
    lastSelection.current = selectionKey;
    skipFrame.current = undefined;
    const target = whole.current;
    if (target) {
      if (target === "fit") setView(fit(atlas.bounds, w, h));
      else
        setView((v) => ({
          ...v,
          x: w / 2 - target.x * v.k,
          y: h / 2 - target.y * v.k,
        }));
      whole.current = undefined;
    } else if (!internal || activeMode === "局部")
      setView(focusCamera(atlas, graph, focused, w, h));
  }, [graph, atlas, activeMode, w, h, focused, focusKey, selectionKey]);

  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    function wheel(e: WheelEvent) {
      e.preventDefault();
      const b = el!.getBoundingClientRect();
      const amount = clamp(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -250, 250);
      const p = { x: e.clientX - b.left, y: e.clientY - b.top };
      setView((old) =>
        boundedZoom(old, p, old.k * Math.exp(-amount * 0.0019), atlas, size),
      );
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [atlas, size]);

  function overview() {
    if (activeMode === "局部") {
      whole.current = "fit";
      setMode(main);
    } else setView(fit(atlas.bounds, w, h));
  }
  function zoom(factor: number) {
    setView((old) =>
      boundedZoom(old, { x: w / 2, y: h / 2 }, old.k * factor, atlas, size),
    );
  }
  function choose(t: Target, add = false) {
    let ids = t.ids;
    if (add) {
      const group = new Set(selected);
      const remove = t.ids.every((id) => group.has(id));
      t.ids.forEach((id) => (remove ? group.delete(id) : group.add(id)));
      ids = [...group];
    }
    skipFrame.current = ids.join(",");
    if (!ids.length && activeMode === "局部") setMode(main);
    onSelect(ids, add ? undefined : t.cable);
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    setMenu(false);
    if (e.button !== 0) return;
    const p = relative(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size !== 1) {
      drag.current = undefined;
      setBox(undefined);
      return;
    }
    const add = e.ctrlKey || e.metaKey || e.shiftKey || multiple;
    const target = hit(e.target, packet);
    drag.current = {
      start: p,
      base: view,
      box: add && !target,
      add,
      target,
      dragged: false,
    };
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const points = pointers.current;
    if (!points.has(e.pointerId)) return;
    const p = relative(e);
    const old = [...points.values()];
    points.set(e.pointerId, p);
    if (points.size === 2) {
      const [a, b] = [...points.values()];
      const u = middle(old[0], old[1]),
        v = middle(a, b);
      setView((prev) => {
        const z = boundedZoom(
          prev,
          u,
          (prev.k * delta(a, b)) / Math.max(1, delta(old[0], old[1])),
          atlas,
          size,
        );
        return { ...z, x: z.x + v.x - u.x, y: z.y + v.y - u.y };
      });
      return;
    }
    const g = drag.current;
    if (!g || (!g.dragged && delta(g.start, p) < 4)) return;
    g.dragged = true;
    if (g.box) setBox(bounds([g.start, p]));
    else
      setView({
        ...g.base,
        x: g.base.x + p.x - g.start.x,
        y: g.base.y + p.y - g.start.y,
      });
  }

  function release(e: PointerEvent<SVGSVGElement>) {
    const g = drag.current;
    pointers.current.delete(e.pointerId);
    setBox(undefined);
    drag.current = undefined;
    if (e.type !== "pointerup" || !g) return;
    const p = relative(e);
    if (g.dragged) {
      if (g.box) {
        const ids = inSelection(atlas.nodes, view, g.start, p);
        if (ids.length) {
          const keep = e.ctrlKey || e.metaKey || e.shiftKey;
          choose({ ids: keep ? [...new Set([...selected, ...ids])] : ids });
        }
      }
      clicked.current = undefined;
      return;
    }
    const last = clicked.current;
    clicked.current = { time: e.timeStamp, point: p };
    if (
      last &&
      !g.add &&
      e.timeStamp - last.time < 375 &&
      delta(last.point, p) < 8
    ) {
      clicked.current = undefined;
      if (!g.target) {
        overview();
        return;
      }
      const one =
        g.target.ids.length === 1 &&
        atlas.nodes.find((n) => n.id === g.target!.ids[0]);
      if (one) {
        const k = clamp(view.k * 1.4, 1.35, 6);
        setView({ x: w / 2 - one.x * k, y: h / 2 - one.y * k, k });
      } else setView(focusCamera(atlas, graph, g.target.ids, w, h, true));
      return;
    }
    if (g.target) choose(g.target, g.add);
  }

  const layer = useMemo(
    () => (
      <NetworkLayer
        {...{
          packet,
          names,
          graph,
          atlas,
          layers,
          selected,
          issues,
          cableIssues,
          cableIndex,
          path,
        }}
        scale={view.k}
      />
    ),
    [
      packet,
      names,
      graph,
      atlas,
      layers,
      selected,
      issues,
      cableIssues,
      cableIndex,
      path,
      view.k,
    ],
  );
  const title =
    activeMode === "分层"
      ? "按设备与连接分组，仅供参考"
      : activeMode === "局部"
        ? "所选与直连邻居 · " +
          atlas.nodes.length +
          " / " +
          graph.devices.size +
          " 台"
        : "按工程坐标排列";
  return (
    <div className="tcCanvas">
      <div className="tcSurface">
        <svg
          className="tcMain"
          ref={surface}
          role="group"
          tabIndex={0}
          aria-label="可交互网络拓扑，方向键平移，加减键缩放"
          style={{
            width: "100%",
            height: "100%",
            cursor: multiple ? "crosshair" : undefined,
          }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
          onContextMenu={(e) => {
            e.preventDefault();
            const t = hit(e.target, packet) || drag.current?.target;
            drag.current = undefined;
            setBox(undefined);
            if (t) onAsk(t.ids, t.cable);
          }}
          onKeyDown={(e) => {
            const t = hit(e.target, packet);
            if (e.key === "Escape" && (menu || multiple)) {
              setMenu(false);
              setMultiple(false);
              e.stopPropagation();
              return;
            }
            if (t && (e.key === "Enter" || e.key === " "))
              choose(t, e.ctrlKey || e.metaKey || e.shiftKey);
            else if (t && e.key === "ContextMenu") onAsk(t.ids, t.cable);
            else if (e.key === "+" || e.key === "=") zoom(1.3);
            else if (e.key === "-") zoom(1 / 1.3);
            else if (e.key === "Home") overview();
            else if (e.key.startsWith("Arrow")) {
              const dx =
                e.key === "ArrowLeft" ? 45 : e.key === "ArrowRight" ? -45 : 0;
              const dy =
                e.key === "ArrowUp" ? 45 : e.key === "ArrowDown" ? -45 : 0;
              setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
            } else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <g transform={"translate(" + view.x + "," + view.y + ")"}>{layer}</g>
          {box && (
            <rect
              x={box.x}
              y={box.y}
              width={box.w}
              height={box.h}
              fill={blue}
              fillOpacity=".09"
              stroke={blue}
              strokeDasharray="5 2"
            />
          )}
        </svg>
        {layers.map && (
          <MiniMap
            atlas={overviewAtlas}
            size={size}
            view={activeMode === "局部" ? undefined : view}
            selected={selected}
            move={(p) => {
              if (activeMode === "局部") {
                whole.current = p;
                setMode(main);
                return;
              }
              setView((v) => ({
                ...v,
                x: w / 2 - p.x * v.k,
                y: h / 2 - p.y * v.k,
              }));
            }}
          />
        )}
      </div>
      <div className="tcStrip tcModes" role="group" aria-label="布局">
        {modes.map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={activeMode === value}
            disabled={
              (value === "原始" && !original) ||
              (value === "局部" && !selected.length)
            }
            title={
              value === "原始"
                ? original
                  ? "按工程坐标排列"
                  : "此工程缺少原始坐标"
                : value === "局部"
                  ? "选择设备后查看直连邻居"
                  : "按设备与连接分组，仅供参考"
            }
            onClick={() => {
              setMode(value);
              setMenu(false);
              if (value === activeMode)
                setView(focusCamera(atlas, graph, focused, w, h));
            }}
          >
            {value}
          </button>
        ))}
      </div>
      <div className="tcStrip tcTools">
        <button
          type="button"
          aria-label="框选"
          aria-pressed={multiple}
          title="拖框或点选多台设备，也可以按住 Ctrl 多选"
          onClick={() => {
            setMultiple(!multiple);
            setMenu(false);
          }}
        >
          <SquareDashedMousePointer />
          <span>框选</span>
        </button>
        <button
          type="button"
          aria-label="图层"
          aria-expanded={menu}
          title="图层"
          onClick={() => setMenu(!menu)}
        >
          <Layers />
          <span>图层</span>
        </button>
        {menu && (
          <div className="tcLayers">
            {(Object.keys(buttons) as (keyof LayersState)[]).map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={layers[key]}
                  onChange={() => setLayers({ ...layers, [key]: !layers[key] })}
                />
                {buttons[key]}
              </label>
            ))}
            <small>
              滚轮或双指缩放
              <br />
              拖动平移，双击设备居中
              <br />
              按住 Ctrl 可多选
            </small>
          </div>
        )}
      </div>
      <div className="tcStrip tcZoom">
        <button
          type="button"
          aria-label="缩小"
          title="缩小"
          onClick={() => zoom(1 / 1.35)}
        >
          <Minus />
        </button>
        <button
          type="button"
          className="tcScale"
          title="恢复 100%"
          onClick={() => zoom(1 / view.k)}
        >
          {Math.max(0.1, Math.round(view.k * 100))}%
        </button>
        <button
          type="button"
          aria-label="放大"
          title="放大"
          onClick={() => zoom(1.35)}
        >
          <Plus />
        </button>
        <button
          type="button"
          aria-label="整网"
          title="查看整网，包含远端设备"
          onClick={overview}
        >
          <Scan />
          <span>整网</span>
        </button>
        <button
          type="button"
          aria-label="聚焦所选"
          title="聚焦所选"
          disabled={!selected.length}
          onClick={() =>
            setView(focusCamera(atlas, graph, focused, w, h, true))
          }
        >
          <Focus />
          <span>聚焦</span>
        </button>
      </div>
      <div className="tcHint">
        {multiple
          ? "点选多台或拖框选择，再点框选退出"
          : atlas.distant
            ? atlas.distant + " 台偏远设备 · 点整网查看"
            : title}
      </div>
    </div>
  );
}
