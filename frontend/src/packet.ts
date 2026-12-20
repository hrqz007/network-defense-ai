import {
  emptyConfig,
  readEvidence,
  projectEvidence,
  type Config,
} from "./packetEvidence";
import { SaxesParser } from "saxes";
import { readContainer } from "./pktContainer";
import {
  collectLine,
  rememberReading,
  type LineCollector,
  type Reading,
} from "./packetReading";

export type PktDevice = {
  id: string;
  kind: string;
  features: string[];
  vlans: number[];
};
export type PktCable = {
  a: string;
  b: string;
  pa: string;
  pb: string;
  media: string;
  ma: string;
  mb: string;
};
export type Packet = {
  simulation?: import("./simulation").Simulation;
  version: string;
  devices: PktDevice[];
  cables: PktCable[];
  signals?: ReturnType<typeof projectEvidence>["signals"];
  skipped: number;
  other: number;
};
export type Preview = {
  reading?: Reading;
  auditMap?: { ips: Record<string, string>; nets: Record<string, string> };
  packet: Packet;
  local: string[];
  names: Record<string, string>;
  // Local preview only. Cluster ordinals keep separate logical workspaces apart.
  layout?: Record<string, { x: number; y: number; cluster: number }>;
};

const roles: Record<string, [string, string]> = {
  switch: ["SW", "交换机"],
  multilayerswitch: ["SW", "三层交换机"],
  router: ["R", "路由器"],
  wirelessrouter: ["R", "无线路由器"],
  asa: ["FW", "防火墙"],
  firewall: ["FW", "防火墙"],
  accesspoint: ["AP", "无线AP"],
  server: ["SRV", "服务器"],
  pc: ["PC", "终端"],
  laptop: ["PC", "笔记本"],
  printer: ["PC", "打印机"],
  pda: ["PC", "终端"],
  ipphone: ["PC", "IP电话"],
  smartphone: ["PC", "终端"],
  tabletpc: ["PC", "终端"],
  cloud: ["WAN", "广域网云"],
};
const media: Record<string, string> = {
  eCopper: "铜缆",
  eFiber: "光纤",
  eSerial: "串口",
};
const tooLarge = "工程超过 512 台设备或 512 条线缆，请按区域拆分后练习。";

// Only standard interface selectors and a few non-secret configuration facts
// may leave the reader. Raw addresses are only for the local preview. Never export arbitrary CLI.
function portName(raw: string) {
  const value = raw.trim().replace(/\s+/g, " ");
  return /^(?:(?:FastEthernet|GigabitEthernet|TenGigabitEthernet|Serial|Ethernet|Port|Switch|USB|Coaxial|Modem|Fiber) ?\d{1,4}(?:\/\d{1,4}){0,3}|Backbone|Internet|Switch|PC|FastEthernet|Ethernet|GigabitEthernet|Serial)$/i.test(
    value,
  )
    ? value
    : "";
}
type D = {
  excerpt: LineCollector;
  config: Config;
  x?: number;
  y?: number;
  cluster?: string;
  ref: string;
  addr: string;
  name: string;
  type: string;
  features: Set<string>;
  vlans: Set<number>;
  modes: Map<string, string>;
  port: string;
};
type L = {
  a: string;
  b: string;
  media: string;
  ports: string[];
  fromAddr: string;
  toAddr: string;
};
function config(device: D, line: string) {
  collectLine(device.excerpt, line);
  if (line.startsWith("interface ")) {
    device.port = portName(line.slice(10)).toLowerCase();
  } else if (line === "!" || line === "exit") device.port = "";
  else if (line === "ip routing") device.features.add("三层转发");
  else if (/^ip route /.test(line)) device.features.add("静态路由");
  else if (/^ip dhcp pool /.test(line)) device.features.add("DHCP地址池");
  else if (/^router (rip|ospf|eigrp|bgp)\b/.test(line))
    device.features.add(line.split(" ")[1].toUpperCase());
  else if (/^(?:ip access-list |access-list )/.test(line))
    device.features.add("ACL");
  else if (/^channel-group \d+ /.test(line)) device.features.add("链路聚合");
  else if (device.port) {
    const key = device.port;
    if (line === "switchport mode trunk") {
      device.features.add("Trunk");
      device.modes.set(key, "Trunk");
    } else if (line === "switchport mode access" && !device.modes.has(key))
      device.modes.set(key, "Access");
    else if (/^switchport access vlan \d{1,4}$/.test(line)) {
      const id = Number(line.split(" ").pop());
      if (id > 0 && id < 4095 && device.modes.get(key) !== "Trunk") {
        device.vlans.add(id);
        device.modes.set(key, "VLAN " + id);
      }
    }
  }
}
export function readNetwork(xml: string): Preview {
  const network = "PACKETTRACER5/NETWORK/";
  const deviceRoot = network + "DEVICES/DEVICE";
  const logical = deviceRoot + "/WORKSPACE/LOGICAL/";
  const cableRoot = network + "LINKS/LINK";
  const engine = deviceRoot + "/ENGINE/";
  const devices: D[] = [],
    raw: L[] = [];
  let device: D | undefined,
    link: L | undefined,
    version = "",
    text = "",
    depth = 0,
    nodes = 0,
    reject = "";
  const stack: string[] = [];
  const parser = new SaxesParser();
  function fail(reason: string): never {
    reject = reason;
    throw Error(reason);
  }
  parser.on("doctype", () => fail("不读取含外部声明的工程。"));
  parser.on("opentag", ({ name, attributes }) => {
    if (++depth > 100 || ++nodes > 1800000 || name.length > 120)
      fail("工程内容过于复杂，请按区域拆分。");
    if (depth === 1 && name !== "PACKETTRACER5")
      fail("这里只支持普通 .pkt 网络工程，不支持活动文件或压缩包。");
    stack.push(name);
    text = "";
    if (depth > 7) return;
    const path = stack.join("/");
    if (path === deviceRoot) {
      if (devices.length >= 512) fail(tooLarge);
      device = {
        config: emptyConfig(),
        excerpt: { lines: [] },
        ref: "",
        addr: "",
        name: "",
        type: "",
        features: new Set(),
        vlans: new Set(),
        modes: new Map(),
        port: "",
      };
    } else if (path === cableRoot) {
      if (raw.length >= 512) fail(tooLarge);
      link = { a: "", b: "", ports: [], media: "", fromAddr: "", toAddr: "" };
    } else if (device && path === engine + "VLANS/VLAN") {
      const v = Number(attributes.number);
      if (Number.isInteger(v) && v > 1 && v < 4095 && !(v >= 1002 && v <= 1005))
        device.vlans.add(v);
    }
  });
  function capture(value: string) {
    if (depth <= 14 && text.length <= 256) text += value.slice(0, 257);
  }
  parser.on("text", capture);
  parser.on("cdata", capture);
  parser.on("closetag", () => {
    const path = depth <= 14 ? stack.join("/") : "";
    stack.pop();
    depth--;
    const v = text.trim();
    text = "";
    if (
      path === "PACKETTRACER5/VERSION" &&
      /^\d{1,4}(?:\.\d{1,5}){1,4}$/.test(v)
    )
      version = v;
    if (device) {
      if (path.startsWith(engine))
        readEvidence(device.config, path.slice(engine.length), v);
      if (path === engine + "TYPE") device.type = v.toLowerCase();
      else if (path === engine + "NAME")
        device.name = v
          .replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, "")
          .slice(0, 50);
      else if (path === engine + "SAVE_REF_ID") device.ref = v;
      else if (path === logical + "DEV_ADDR") device.addr = v;
      else if (path === logical + "DEVCLUSTERID") device.cluster = v;
      else if (path === logical + "X" || path === logical + "Y") {
        const n = Number(v);
        if (v && Number.isFinite(n) && Math.abs(n) < 1e7)
          device[path === logical + "X" ? "x" : "y"] = n;
      } else if (path === engine + "RUNNINGCONFIG/LINE") config(device, v);
      else if (path === deviceRoot) {
        devices.push(device);
        device = undefined;
      }
    } else if (link) {
      if (path === cableRoot + "/TYPE") link.media = v;
      else if (path === cableRoot + "/CABLE/FROM") link.a = v;
      else if (path === cableRoot + "/CABLE/TO") link.b = v;
      else if (path === cableRoot + "/CABLE/FROM_DEVICE_MEM_ADDR")
        link.fromAddr = v;
      else if (path === cableRoot + "/CABLE/TO_DEVICE_MEM_ADDR")
        link.toAddr = v;
      else if (path === cableRoot + "/CABLE/PORT" && link.ports.length < 2)
        link.ports.push(portName(v));
      else if (path === cableRoot) {
        raw.push(link);
        link = undefined;
      }
    }
  });
  try {
    parser.write(xml.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")).close();
  } catch {
    throw Error(
      reject || "工程结构无法完整读取。请用 Packet Tracer 重新保存后再试。",
    );
  }
  if (!devices.length) throw Error("未找到设备，请先在逻辑工作区放置设备。");
  const packet: Packet = {
    version,
    devices: [],
    cables: [],
    skipped: 0,
    other: 0,
  };
  const indices = new Map<string, number>(),
    refs = new Map<string, number>(),
    clusters = new Map<string, number>(),
    layout: NonNullable<Preview["layout"]> = {},
    names: Record<string, string> = {};
  // Modern save references are opaque strings (often larger than 2^53).
  devices.forEach((d, i) => {
    const ref = d.ref || String(i);
    refs.set(ref, refs.has(ref) ? -1 : i);
    const [prefix, kind] = Object.hasOwn(roles, d.type)
      ? roles[d.type]
      : ["DEV", "其他"];
    const n = (indices.get(prefix) || 0) + 1;
    indices.set(prefix, n);
    const id = prefix + n;
    names[id] = d.name;
    if (d.x !== undefined && d.y !== undefined) {
      const key = d.cluster || "";
      if (!clusters.has(key)) clusters.set(key, clusters.size);
      layout[id] = { x: d.x, y: d.y, cluster: clusters.get(key)! };
    }
    if (d.vlans.size > 128)
      throw Error("单台设备的 VLAN 数量超过 128，请按区域拆分练习。");
    packet.devices.push({
      id,
      kind,
      features: [...d.features],
      vlans: [...d.vlans].sort((a, b) => a - b),
    });
  });
  for (const l of raw) {
    if (!Object.hasOwn(media, l.media)) {
      packet.other++;
      continue;
    }
    const a = refs.get(l.a),
      b = refs.get(l.b);
    if (
      a === undefined ||
      b === undefined ||
      a < 0 ||
      b < 0 ||
      a === b ||
      (l.fromAddr && devices[a].addr && l.fromAddr !== devices[a].addr) ||
      (l.toAddr && devices[b].addr && l.toAddr !== devices[b].addr)
    ) {
      packet.skipped++;
      continue;
    }
    const [pa = "", pb = ""] = l.ports;
    packet.cables.push({
      a: packet.devices[a].id,
      b: packet.devices[b].id,
      pa,
      pb,
      media: media[l.media],
      ma: devices[a].modes.get(pa.toLowerCase()) || "",
      mb: devices[b].modes.get(pb.toLowerCase()) || "",
    });
  }
  const { signals, local, auditMap } = projectEvidence(
    devices,
    packet.devices.map((d) => d.id),
    packet.cables,
  );
  packet.signals = signals;
  const reading: Reading = {};
  devices.forEach((d, i) => {
    if (d.excerpt.lines.length) reading[packet.devices[i].id] = d.excerpt.lines;
  });
  const preview = { packet, names, local, layout, auditMap, reading };
  rememberReading(preview);
  return preview;
}
export async function readPacket(file: Uint8Array) {
  return readNetwork(await readContainer(file));
}
