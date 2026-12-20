/** Offline OpenPacketLab worker. Read one file from stdin, emit one machine-readable observation. */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { decodePacketTracer } from "./upstream/src/interop/pktcodec";
import { convertPacketTracerXml } from "./upstream/src/interop/packettracer";
import { parseXml } from "./upstream/src/interop/xml";
import { loadProject } from "./upstream/src/engine/project";
import { Host } from "./upstream/src/engine/devices/host";
import { Router } from "./upstream/src/engine/devices/router";
import { Switch } from "./upstream/src/engine/devices/switch";
import type { Network } from "./upstream/src/engine/network";
import { inspect, mapSource, restore } from "./bridge";
import { redundancy, capabilities } from "./redundancy";
import { runServices } from "./services";

const REV = "38aff47724178091911491c5fc2221f8007c941c";
const profile = process.argv[2] || "mapped";
const seed = Number(process.argv[3] || 17) >>> 0;
let state = seed;
// Only virtual scheduler jitter and initial device identities use this local pseudorandom sequence.
Math.random = () =>
  (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
const hash = (b: Uint8Array | string) =>
  createHash("sha256").update(b).digest("hex");
function routing(net: Network) {
  const data = [];
  for (const d of net.devices.values()) {
    if (!(d instanceof Router || (d instanceof Switch && d.layer3))) continue;
    const routes = d.stack.forwarding
      ? d.stack
          .routingTable()
          .map((r) => ({
            code: r.code,
            destination: r.network + "/" + r.prefix,
            via: r.nextHop || "",
            out: r.iface || "",
            metric: r.metric,
            ad: r.ad,
          }))
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
      : [];
    data.push({
      device: d.id,
      forwarding: d.stack.forwarding,
      powered: d.powered,
      routes,
    });
  }
  return data;
}
const sourceCounts = (lines: string[]) => {
  const count = (r: RegExp) => lines.filter((l) => r.test(l)).length;
  return {
    rip: count(/^router rip$/i),
    ospf: count(/^router ospf /i),
    dhcpPools: count(/^ip dhcp pool /i),
    natRules: count(/^ip nat inside source /i),
    standby: count(/^standby /i),
    members: count(/^channel-group /i),
  };
};
async function run() {
  if (profile === "capabilities") return { revision: REV, ...capabilities() };
  if (!["native", "mapped", "hypothesis"].includes(profile))
    throw new Error("invalid-mode");
  const input = readFileSync(0);
  if (!input.length || input.length > 8388608) throw new Error("size-limit");
  const xml = await decodePacketTracer(new Uint8Array(input));
  if (xml.length > 40 * 1024 * 1024 || /<!DOCTYPE|<!ENTITY/i.test(xml))
    throw new Error("invalid-network");
  const root = parseXml(xml);
  const src = inspect(root);
  const translated = profile === "native" ? null : mapSource(src);
  const { project, report } = convertPacketTracerXml(translated?.xml ?? xml);
  const { net } = loadProject(project);
  if (translated) restore(net, src, translated.audit, profile === "hypothesis");
  const times = [],
    cap = 165000;
  let events = 0;
  let signature = "";
  for (const target of [45000, 120000, 180000, 240000]) {
    events += net.runUntil(target, cap - events);
    const snap = routing(net);
    const key = hash(JSON.stringify(snap));
    times.push({
      ms: Math.floor(net.time),
      unchanged: key === signature,
      routes: snap.reduce((n, x) => n + x.routes.length, 0),
    });
    signature = key;
    if (events >= cap) break;
  }
  const truncated = events >= cap || net.time < 240000;
  const stable = !truncated && times.slice(-2).every((t) => t.unchanged);
  const routes = routing(net);
  const evidence = redundancy(net, root);
  const activeLinks = [...net.links.values()].filter((l) => l.isUp).length;
  const services = truncated ? null : runServices(net);
  const bindings = [...net.devices.values()].flatMap((d) => {
    if (
      !(d instanceof Host || d instanceof Switch || d instanceof Router) ||
      !d.dhcpServer?.enabled
    )
      return [];
    return [...d.dhcpServer.bindings.values()]
      .filter((v) => v.expires > net.time)
      .map((v) => ({ server: d.id, ip: v.ip }));
  });
  return {
    schema: "opl-observation/1",
    revision: REV,
    profile,
    seed,
    sha256: hash(input),
    source: {
      version: src.version,
      devices: src.devices.length,
      links: src.links.length,
      ...sourceCounts(src.devices.flatMap((d) => d.lines)),
    },
    aliases: Object.fromEntries(src.devices.map((d) => [d.id, d.alias])),
    imported: {
      devices: net.devices.size,
      links: net.links.size,
      activeLinks,
      commands: report.configLines,
      rejectedReported: report.unsupportedCommands.length,
      missingIds: src.devices
        .filter((d) => !net.devices.has(d.id))
        .map((d) => d.id),
      rejectedTopics: sourceCounts(
        report.unsupportedCommands.map((c) => c.command),
      ),
      skippedLinks: report.skippedLinks.length,
      notes: report.notes.length,
    },
    mapping: translated?.audit ?? null,
    clock: { events, times, truncated, stable },
    routes,
    services,
    bindings,
    evidence,
    certainty: "independent-simulation",
    unsupported: ["hsrp-state", "etherchannel-state", "lacp", "pagp"],
  };
}
run()
  .then((out) => process.stdout.write(JSON.stringify(out) + "\n"))
  .catch((e) => {
    const message = ["size-limit", "invalid-mode", "invalid-network"].includes(
      e?.message,
    )
      ? e.message
      : "unsupported-or-invalid";
    process.stdout.write(JSON.stringify({ error: message }) + "\n");
    process.exitCode = 2;
  });
