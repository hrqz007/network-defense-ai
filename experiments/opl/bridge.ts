/** Read-only adapter for the PT save format. No connectivity is supplied by the caller.
 * Keep native, mapped and optional logical-link projections in separate Network instances. */
import {
  child,
  kids,
  descendants,
  textAt,
  type XNode,
} from "./upstream/src/interop/xml";
import { Host } from "./upstream/src/engine/devices/host";
import { Router } from "./upstream/src/engine/devices/router";
import { Switch } from "./upstream/src/engine/devices/switch";
import { isValidIp, isValidMask, inNetwork } from "./upstream/src/engine/addr";
import type { Network } from "./upstream/src/engine/network";
import type { DhcpPool } from "./upstream/src/engine/services";

const config = (e: XNode) => {
  const running = kids(child(e, "RUNNINGCONFIG"), "LINE");
  return (
    running.length ? running : kids(child(e, "STARTUPCONFIG"), "LINE")
  ).map((l) => l.text.trim());
};
export function inspect(root: XNode) {
  const pt = child(root, "PACKETTRACER5") ?? root.children[0];
  const network = child(pt, "NETWORK");
  if (!network) throw new Error("invalid-network");
  const ds = kids(child(network, "DEVICES"), "DEVICE"),
    links = kids(child(network, "LINKS"), "LINK");
  if (!ds.length || ds.length > 512 || links.length > 512)
    throw new Error("size-limit");
  const counts: Record<string, number> = {};
  const devices = ds.map((d, i) => {
    const e = child(d, "ENGINE");
    if (!e) throw new Error("invalid-device");
    const kind = textAt(e, "TYPE")
      .replace(/[\s_-]/g, "")
      .toLowerCase();
    const role =
      kind === "router"
        ? "R"
        : kind.includes("switch")
          ? "SW"
          : kind === "server"
            ? "SRV"
            : /pc|printer|laptop/.test(kind)
              ? "PC"
              : "DEV";
    const alias = role + (counts[role] = (counts[role] ?? 0) + 1);
    const lines = config(e);
    if (lines.length > 8000 || lines.some((l) => l.length > 4096))
      throw new Error("size-limit");
    const vlans = kids(child(e, "VLANS"), "VLAN")
      .map((v) => Number(v.attrs.number))
      .filter((v) => Number.isInteger(v) && v >= 1 && v <= 4094);
    return { id: "pt" + i, e, alias, kind, lines, vlans };
  });
  return {
    devices,
    links,
    version: textAt(pt, "VERSION")
      .replace(/[^\d.]/g, "")
      .slice(0, 25),
  };
}
type Saved = ReturnType<typeof inspect>;
type SavedDevice = Saved["devices"][number];
const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const tag = (n: string, s: string) =>
  "<" + n + ">" + escape(s) + "</" + n + ">";
const state = () => ({
  inferredDhcp: [] as string[],
  duplicateLsa: 0,
  mdixAssumptions: 0,
  serialDirection: 0,
  poweredPorts: 0,
  disabledPorts: 0,
  omittedInterfaces: 0,
  vlans: 0,
  switchPools: 0,
  omittedPoolDirectives: 0,
  projections: [] as { a: string; b: string; members: number }[],
});
type Audit = ReturnType<typeof state>;
function ios(d: SavedDevice, audit: Audit) {
  const result: string[] = [];
  const ports = descendants(d.e, "PORT");
  let omit = false;
  for (let i = 0; i < d.lines.length; i++) {
    const line = d.lines[i];
    if (
      line.startsWith("!") ||
      /^(?:router |ip route |ip nat (?:inside source|pool )|access-list |line |ip dhcp |interface |end$)/i.test(
        line,
      )
    ) {
      if (omit) result.push("end", "configure terminal");
      omit = false;
    }
    const name = /^interface (.+)$/i.exec(line)?.[1];
    if (name) {
      // Entering an unsupported interface leaves the upstream parser in the previous
      // context. In particular, "no ip address" for Vlan1 can erase a Serial IP.
      const supported =
        d.kind === "router"
          ? /^(?:(?:Fast|Gigabit|TenGigabit)?Ethernet|Serial|Loopback)\d[\d/]*(?:\.\d+)?$/i
          : /^(?:(?:Fast|Gigabit|TenGigabit)?Ethernet|Vlan)\d[\d/]*$/i;
      if (!supported.test(name.replace(/^Vlan\s+/i, "Vlan"))) {
        omit = true;
        audit.omittedInterfaces++;
        continue;
      }
      result.push(line.replace(/^interface Vlan\s+/i, "interface Vlan"));
      if (d.kind === "router" && !name.includes(".")) {
        const body: string[] = [];
        for (
          let k = i + 1;
          k < d.lines.length &&
          !/^(?:!|interface |router |end$)/i.test(d.lines[k]);
          k++
        )
          body.push(d.lines[k]);
        const addr = body
          .map((x) => /^ip address ([\d.]+) ([\d.]+)$/i.exec(x))
          .find(Boolean);
        if (addr && !body.some((x) => /^(?:no )?shutdown$/i.test(x))) {
          const match = ports.filter(
            (p) =>
              textAt(p, "IP") === addr[1] &&
              textAt(p, "SUBNET") === addr[2] &&
              /^Serial/i.test(name) === /serial/i.test(textAt(p, "TYPE")),
          );
          if (match.length === 1 && textAt(match[0], "POWER") === "true") {
            result.push("no shutdown");
            audit.poweredPorts++;
          } else audit.disabledPorts++;
        }
      }
      continue;
    }
    if (!omit) result.push(line);
  }
  return result.map((l) => tag("LINE", l)).join("");
}
export function mapSource(src: Saved) {
  const audit = state();

  const devs = src.devices
    .map((d) => {
      const e = d.e;
      const nics = descendants(e, "PORT")
        .map(
          (p) =>
            "<PORT>" +
            ["IP", "SUBNET", "PORT_DHCP_ENABLE", "PORT_GATEWAY", "PORT_DNS"]
              .map((k) => tag(k, textAt(p, k)))
              .join("") +
            "</PORT>",
        )
        .join("");
      return (
        "<DEVICE><ENGINE>" +
        ["SAVE_REF_ID", "TYPE", "POWER", "GATEWAY"]
          .map((k) => tag(k, textAt(e, k)))
          .join("") +
        tag("NAME", d.alias) +
        "<DNS_CLIENT>" +
        tag("SERVER_IP", textAt(e, "DNS_CLIENT/SERVER_IP")) +
        "</DNS_CLIENT>" +
        nics +
        "<RUNNINGCONFIG>" +
        ios(d, audit) +
        "</RUNNINGCONFIG></ENGINE></DEVICE>"
      );
    })
    .join("");
  const cables = src.links
    .map((l) => {
      const c = child(l, "CABLE"),
        from = textAt(c, "FROM"),
        to = textAt(c, "TO"),
        ends = kids(c, "PORT").map((p) => p.text.trim());
      let type = kids(c, "TYPE").at(-1)?.text.trim() || textAt(l, "TYPE");
      if (type === "eSerial") {
        const clock = textAt(c, "DCEDEV"),
          port = textAt(c, "DCEPORT");
        const pos = clock === from ? 0 : clock === to ? 1 : -1;
        if (clock && pos >= 0 && (!port || port === ends[pos])) {
          type = pos === 0 ? "eSerialDCE" : "eSerialDTE";
          audit.serialDirection++;
        }
      }
      return (
        "<LINK><CABLE>" +
        tag("FROM", from) +
        tag("TO", to) +
        ends.map((x) => tag("PORT", x)).join("") +
        tag("TYPE", type) +
        "</CABLE></LINK>"
      );
    })
    .join("");
  return {
    xml:
      "<PACKETTRACER5>" +
      tag("VERSION", src.version) +
      "<NETWORK><DEVICES>" +
      devs +
      "</DEVICES><LINKS>" +
      cables +
      "</LINKS></NETWORK></PACKETTRACER5>",
    audit,
  };
}
function switchPools(d: SavedDevice, sw: Switch, audit: Audit) {
  let pool: DhcpPool | undefined;
  const ips = (...a: string[]) => a.every((x) => isValidIp(x));
  for (const line of d.lines) {
    const l = line.split(/\s+/);
    if (/^ip dhcp excluded-address /i.test(line) && ips(l[3], l[4] || l[3]))
      sw.dhcpServer.excluded.push({ from: l[3], to: l[4] || l[3] });
    if (/^ip dhcp pool /i.test(line)) {
      pool = { name: "pool" + audit.switchPools, network: "", mask: "" };
      continue;
    }
    if (/^no service dhcp$/i.test(line)) sw.dhcpServer.enabled = false;
    if (!pool) continue;
    if (l[0] === "network" && l[2] && isValidIp(l[1]) && isValidMask(l[2])) {
      pool.network = l[1];
      pool.mask = l[2];
      sw.dhcpServer.pools.push(pool);
      audit.switchPools++;
    } else if (l[0] === "default-router" && isValidIp(l[1]))
      pool.defaultRouter = l[1];
    else if (l[0] === "dns-server" && isValidIp(l[1])) pool.dns = l[1];
    else if (/^(!|interface|exit|ip |router )/.test(line)) pool = undefined;
    else if (line) audit.omittedPoolDirectives++;
  }
}
function groupInfo(d: SavedDevice, n: number) {
  let ifName = "",
    ip = "",
    mask = "",
    routed = false,
    down = false,
    members = 0,
    staticOnly = true;
  for (const line of d.lines) {
    if (/^interface /i.test(line))
      ifName = line.slice(10).replace(/\s/g, "").toLowerCase();
    if (/^!/.test(line)) ifName = "";
    if (ifName === "port-channel" + n) {
      if (line === "shutdown") down = true;
      if (line === "no switchport") routed = true;
      const addr = /^ip address ([\d.]+) ([\d.]+)$/i.exec(line);
      if (addr) {
        ip = addr[1];
        mask = addr[2];
      }
    }
    const g = /^channel-group (\d+) mode (\w+)/i.exec(line);
    if (g && +g[1] === n) {
      members++;
      if (g[2] !== "on") staticOnly = false;
    }
  }
  return routed &&
    !down &&
    staticOnly &&
    members >= 2 &&
    ip &&
    mask &&
    isValidIp(ip) &&
    isValidMask(mask)
    ? { ip, mask, members }
    : null;
}
export function restore(
  net: Network,
  src: Saved,
  audit: Audit,
  approximate = false,
) {
  for (const d of src.devices) {
    const sw = net.devices.get(d.id);
    // Some older saves leave PORT_DHCP_ENABLE false even when a DHCP client
    // entry is saved. A missing address alone is not permission to assume DHCP.
    // Test the competing interpretation only on a separate hypothesis copy.
    if (
      approximate &&
      sw instanceof Host &&
      sw.ipConfig.mode === "static" &&
      !sw.ipConfig.ip &&
      sw.nic.link
    ) {
      const entry = descendants(
        child(d.e, "DHCP_CLIENT") ?? {
          children: [],
          name: "",
          attrs: {},
          text: "",
        },
        "PORT_DATA_ENTRY",
      );
      const wired = descendants(d.e, "PORT").filter((p) =>
        /Copper.*Ethernet/i.test(textAt(p, "TYPE")),
      );
      const wiredName = textAt(entry[0], "PORT");
      if (
        wired.length === 1 &&
        entry.length === 1 &&
        wiredName === sw.nic.name &&
        textAt(wired[0], "POWER") === "true" &&
        !textAt(wired[0], "IP")
      ) {
        audit.inferredDhcp.push(d.id);
        sw.ipConfig = { mode: "dhcp", ip: "", mask: "", gateway: "", dns: "" };
        sw.applyConfig();
      }
    }
    // The pinned engine re-originates an LSA whenever its own advertisement
    // returns with an equal sequence. Discard only an identical stored instance.
    if ((sw instanceof Router || sw instanceof Switch) && sw.cfg.routing.ospf) {
      const receive = sw.stack.hooks.onProtocol;
      if (receive)
        sw.stack.hooks.onProtocol = (iface, pkt) => {
          const p = pkt.payload;
          if (p.kind === "ospf" && p.type === "lsu" && p.lsa) {
            const saved = sw.routing.lsdb.get(p.lsa.routerId);
            if (
              saved &&
              saved.seq === p.lsa.seq &&
              JSON.stringify(saved) === JSON.stringify(p.lsa)
            ) {
              audit.duplicateLsa++;
              return;
            }
          }
          return receive(iface, pkt);
        };
    }
    if (!(sw instanceof Switch)) continue;
    for (const vlan of d.vlans)
      if (!(vlan in sw.cfg.vlans)) {
        sw.cfg.vlans[vlan] = "VLAN" + vlan;
        audit.vlans++;
      }
    if (sw.layer3) switchPools(d, sw, audit);
    sw.applyConfig();
  }
  if (!approximate) return;
  // Model Auto-MDIX only as an explicit sensitivity assumption. Never change
  // the imported cable, insert a missing link, or switch on disabled ports.
  for (const link of net.links.values()) {
    if (
      link.compatible ||
      !["straight", "crossover"].includes(link.cable) ||
      link.a.media !== "copper" ||
      link.b.media !== "copper"
    )
      continue;
    if (link.a.device instanceof Switch && link.b.device instanceof Switch) {
      audit.mdixAssumptions++;
    }
  }
  if (audit.mdixAssumptions) {
    for (const dev of net.devices.values())
      if (dev instanceof Switch)
        Object.defineProperty(dev, "autoMdix", { value: true });
    for (const l of net.links.values()) net.linkChanged(l);
  }
  // An explicitly labelled, optional Layer 3 sensitivity experiment only.
  // Both endpoints must agree; no negotiation, STP failover, VIP or bandwidth
  // assumptions are used to infer an actual Packet Tracer channel state.
  const saved = new Map(src.devices.map((d) => [d.id, d]));
  const done = new Set<string>();
  for (const link of net.links.values()) {
    const { a, b } = link,
      left = a.device,
      right = b.device;
    if (
      !(
        left instanceof Switch &&
        right instanceof Switch &&
        left.layer3 &&
        right.layer3 &&
        link.isUp
      )
    )
      continue;
    const x = left.portCfg(a),
      y = right.portCfg(b);
    const m = x.channelGroup,
      n = y.channelGroup;
    if (
      !m ||
      !n ||
      !x.routed ||
      !y.routed ||
      done.has(left.id + ":" + m) ||
      done.has(right.id + ":" + n)
    )
      continue;
    const first = groupInfo(saved.get(left.id)!, m),
      second = groupInfo(saved.get(right.id)!, n);
    if (
      !first ||
      !second ||
      first.mask !== second.mask ||
      first.ip === second.ip ||
      !inNetwork(first.ip, second.ip, first.mask)
    )
      continue;
    const members = left.ports.filter(
      (p) =>
        p.peer?.device === right &&
        p.isUp &&
        left.portCfg(p).routed &&
        right.portCfg(p.peer!).routed &&
        left.portCfg(p).channelGroup === m &&
        right.portCfg(p.peer!).channelGroup === n,
    );
    if (
      members.length !== first.members ||
      members.length !== second.members ||
      members.some((p) => left.portCfg(p).ip || right.portCfg(p.peer!).ip)
    )
      continue;
    x.ip = first.ip;
    x.mask = first.mask;
    y.ip = second.ip;
    y.mask = second.mask;
    done.add(left.id + ":" + m);
    done.add(right.id + ":" + n);
    audit.projections.push({
      a: left.id,
      b: right.id,
      members: members.length,
    });
    left.applyConfig();
    right.applyConfig();
  }
}
