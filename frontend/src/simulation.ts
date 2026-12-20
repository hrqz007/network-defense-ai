import { verifiedAccess } from "./accessStudy";
import { commandCoverage } from "./commandCoverage";
// Only this allow-listed, bounded summary can leave the disposable browser worker.
import { runTeachingLab } from "./opl.js";
import type { Preview } from "./packet";
import { faultStudy, type FaultSummary } from "./faultStudy";
import { patStudy } from "./patStudy";
export type { FaultScope, FaultStudy } from "./faultStudy";

const hs = new Set([
  "unsupported-option",
  "missing-vip",
  "version-group",
  "no-interface-address",
  "vip-equals-local",
  "invalid-vip-subnet",
  "unresolved-track",
  "interface-down",
  "no-live-peer",
  "version-mismatch",
  "vip-mismatch",
  "group-mismatch",
  "timer-mismatch",
  "duplicate-interface-address",
]);
const ch = new Set([
  "no-members",
  "single-member",
  "logical-shutdown",
  "no-active-members",
  "degraded",
  "mode-mismatch",
  "native-vlan-mismatch",
  "trunk-allowed-mismatch",
  "access-vlan-mismatch",
  "protocol-mismatch",
  "trunk-mismatch",
  "speed-mismatch",
  "duplex-mismatch",
  "layer-mismatch",
  "no-partner",
  "link-down",
]);
function result(xml: string, p: Preview) {
  const start = performance.now();
  const s = runTeachingLab(xml, "saved");
  if (
    s.officialRuntime !== false ||
    s.gradeAllowed !== false ||
    s.profile !== "saved" ||
    s.schema !== "opl-teaching/1" ||
    s.source.devices !== p.packet.devices.length ||
    s.source.links !==
      p.packet.cables.length + p.packet.other + p.packet.skipped
  )
    throw Error("inventory");
  const id = (v: string): string => {
    const d = /^pt(0|[1-9]\d*)$/.exec(v);
    if (!d || !p.packet.devices[+d[1]]) throw Error("id");
    return p.packet.devices[+d[1]].id;
  };
  const address = (v: string) => p.auditMap?.ips[v] || "";
  const network = (v: string) =>
    v === "0.0.0.0/0" ? "default" : p.auditMap?.nets[v] || "";
  const port = (v: string) =>
    /^(?:Vlan|Loopback|FastEthernet|GigabitEthernet|TenGigabitEthernet|Ethernet|Serial|Port-channel)\d{1,4}(?:\/\d{1,4}){0,3}(?:\.\d{1,4})?$/i.test(
      v,
    )
      ? v
      : "";
  let clipped = false;
  function cut(rows: any[], n: number) {
    if (rows.length > n) clipped = true;
    return rows.slice(0, n);
  }
  const imported = s.imported;
  const d = s.services?.dhcp;
  const possible: string[] = (imported.inferredDhcp || []).map(id);
  let restore;
  if (possible.length && !s.clock.truncated) {
    try {
      const trial = runTeachingLab(xml, "restore");
      if (
        trial.profile === "restore" &&
        trial.clock.stable &&
        !trial.clock.truncated &&
        trial.services &&
        !trial.services.limited
      ) {
        restore = {
          tried: trial.services.dhcp.inferred,
          verified: trial.services.dhcp.inferredVerified,
        };
      }
    } catch {
      /* never substitute a reconstructed session for saved evidence */
    }
  }
  const routes = cut(s.routes, 128).map((r) => {
    const count = (c: string) => r.routes.filter((x) => x.code === c).length;
    const ospf = s.ospf?.find((x) => x.device === r.device);
    const { area, mask, subnet, timers, duplicateRouterId } =
      ospf?.rejections || {};
    const samples = r.routes
      .filter((x) => x.code !== "C" && network(x.destination))
      .sort(
        (a, b) =>
          Number(b.destination.endsWith("/0")) -
          Number(a.destination.endsWith("/0")),
      )
      .slice(0, 12);
    return {
      device: id(r.device),
      forwarding: r.forwarding,
      powered: r.powered,
      connected: count("C"),
      staticCount: count("S"),
      rip: count("R"),
      ospf: count("O"),
      eigrp: count("D"),
      sample: samples.map((x) => ({
        code: x.code,
        net: network(x.destination),
        hop: address(x.via),
        out: port(x.sourcePort || x.out),
      })),
      adj: ospf
        ? {
            full: ospf.full,
            distinct: ospf.distinctPeers,
            peers: (ospf.rejectedPeers || [])
              .filter((x) => x.reason === "subnet" && x.peerDevice)
              .slice(0, 8)
              .map((x) => ({
                device: id(x.peerDevice),
                local: port(x.sourcePort || x.iface),
                remote: port(x.peerSourcePort || x.peerIface),
              })),
            limit: ospf.limit,
            explicit: ospf.limitSource === "configured",
            area,
            mask,
            subnet,
            timers,
            duplicateRouterId,
            paths: cut(ospf.groups, 8).map((g) => ({
              net: network(g.destination),
              candidates: g.candidates,
              selected: g.selected,
              installed: g.installed,
              metric: g.metric,
            })),
          }
        : undefined,
    };
  });
  const services = s.services;
  const diagnostics = cut(s.standbyIssues, 128).map((x) => ({
    device: id(x.device),
    port: port(x.sourcePort || x.name),
    group: x.group,
    issue: hs.has(x.issue) ? x.issue : "other",
  }));
  // Each optional experiment runs in a fresh lab. Leave headroom below the
  // worker deadline and preserve ordinary service evidence on any failure.
  const study: FaultSummary =
    !s.clock.stable || s.clock.truncated || performance.now() - start > 19000
      ? { faultScope: "limited", faults: [] }
      : faultStudy(xml, p, id, port);
  let pat: ReturnType<typeof patStudy> = {};
  if (performance.now() - start < 20000) {
    try {
      pat = patStudy(xml, p, s);
    } catch {
      /* optional */
    }
  }
  return {
    ...study,
    ...pat,
    state: "completed" as const,
    engine: "opl/0.6" as const,
    access: verifiedAccess(s.access, id, port),
    coverage: commandCoverage(imported.coverage, imported.unsupported),
    devices: imported.devices,
    links: imported.links,
    boundary: imported.boundary.length,
    unsupported: imported.unsupported,
    stable: s.clock.stable,
    truncated: s.clock.truncated,
    limited: !services || services.limited,
    seconds: Math.floor(s.clock.times.at(-1).ms / 1000),
    routes,
    dhcp: d
      ? {
          clients: d.clients,
          bound: d.bound,
          unbound: d.unbound,
          incomplete: d.incomplete,
          boundaryLimited: d.boundaryLimited || 0,
          verified: d.verified,
          ambiguous: imported.clientFlags.length,
          possible: possible.length,
          restore,
          checkpoints: s.clock.times.map((sample) => sample.clientLeases),
          wireless: imported.wireless.map((w) => ({
            device: id(w.device),
            ap: w.ap ? id(w.ap) : undefined,
            state: w.state,
            reason: w.reason,
            savedLease: w.savedLease,
          })),
          firewalls: imported.asaDhcp.map((a) => ({
            device: id(a.device),
            modeled: a.status === "modeled",
            forwarded: a.forwarded,
            denied: a.denied,
          })),
          sample: d.probes.map((x) => ({
            device: id(x.device),
            server: x.server ? id(x.server) : undefined,
            status: x.status,
            conflict: x.conflict,
            gateway: address(x.gateway),
            relay: Boolean(x.relay || x.relayTargets?.length),
            dora: x.exchange.join("/") === "discover/offer/request/ack",
          })),
        }
      : undefined,
    nat: (services?.nat.probes || []).map((x) => ({
      device: id(x.device),
      source: id(x.source),
      target: id(x.target),
      protocol: x.protocol,
      status: x.status,
      attempts: x.echoes.length,
      via: x.traversed,
    })),
    natSkipped: services?.nat.skipped.length || 0,
    standby: cut(s.hsrp, 128).map((x) => ({
      device: id(x.device),
      port: port(x.sourcePort || x.name),
      group: x.group,
      role: x.role,
      peers: x.peers,
      vip: address(x.vip),
    })),
    diagnostics,
    channels: cut(s.channels, 128).map((x) => ({
      device: id(x.device),
      group: x.group,
      up: x.up,
      protocol: x.protocol,
      members: x.members.length,
      reserve: x.members.filter((m) => m.state === "H").length,
      joined: x.members.filter((m) => m.state === "P").length,
      peer: x.members.find((m) => m.peer)?.peer
        ? id(x.members.find((m) => m.peer).peer)
        : undefined,
      issues: [
        ...new Set<string>(
          (x.issues || []).map((i) => (ch.has(i) ? i : "other")),
        ),
      ],
    })),
    clipped,
  };
}
export type Simulation =
  ReturnType<typeof result> | { state: "timeout" | "unsupported" };
export function runSimulation(xml: string, p: Preview): Simulation {
  try {
    return result(xml, p);
  } catch {
    return { state: "unsupported" };
  }
}
