import type { Preview } from "./packet";
import { runTeachingFaults } from "./opl.js";

export type FaultScope =
  "none" | "sampled" | "limited" | "baseline" | "unsupported";
type Stages<T> = [T, T, T];
export type FaultStudy = {
  kind: "uplink" | "hsrp" | "channel";
  action: "link" | "power";
  device: string;
  port: string;
  peer: string;
  remote: string;
  alternate?: string;
  altPort?: string;
  altRemote?: string;
  sources: string[];
  gateway: string;
  vlan?: number;
  replies: Stages<number>;
  control?: Stages<number>;
  group?: number;
  joined?: Stages<number>;
  active?: Stages<string>;
};
export type FaultSummary = { faultScope: FaultScope; faults: FaultStudy[] };

function bounded(n: number, max: number, min = 0) {
  if (!Number.isInteger(n) || n < min || n > max) throw Error("range");
  return n;
}
function stages<T>(v: unknown, read: (item: any) => T): Stages<T> {
  if (!Array.isArray(v) || v.length !== 3) throw Error("stages");
  return [read(v[0]), read(v[1]), read(v[2])];
}
// Match both ends to a real, unambiguous cable in the preview. An engine's
// internal interface allocation may differ from a Packet Tracer chassis.
function projectTrial(
  row: any,
  p: Preview,
  id: (s: string) => string,
  port: (s: string) => string,
): FaultStudy {
  const node = (v: string) => {
    const key = id(v);
    if (!/^(?:SW|R)\d+$/.test(key)) throw Error("infrastructure");
    return key;
  };
  const device = node(row.device),
    gateway = node(row.gateway);
  const wire = (a: string, b: string, pa: string, pb: string) => {
    if (
      !pa ||
      !pb ||
      a === b ||
      p.packet.cables.filter(
        (c) =>
          (c.a === a && c.b === b && c.pa === pa && c.pb === pb) ||
          (c.a === b && c.b === a && c.pa === pb && c.pb === pa),
      ).length !== 1
    )
      throw Error("cable");
  };
  const peer = node(row.peer),
    alternate = node(row.alternate);
  const local = port(row.port),
    remote = port(row.remote),
    altPort = port(row.altPort),
    altRemote = port(row.altRemote);
  wire(device, peer, local, remote);
  wire(device, alternate, altPort, altRemote);
  if (local === altPort || gateway === device || !/^SW\d+$/.test(device))
    throw Error("loop");
  if (
    !Array.isArray(row.sources) ||
    row.sources.length < 1 ||
    row.sources.length > 5
  )
    throw Error("sources");
  const sources: string[] = row.sources.map(id);
  if (
    new Set(sources).size !== sources.length ||
    sources.some(
      (h) =>
        !/^(?:SRV|PC)\d+$/.test(h) ||
        !p.packet.cables.some((c) => {
          const edge = c.a === h ? c.b : c.b === h ? c.a : "";
          return (
            edge === device || (row.kind === "channel" && /^SW\d+$/.test(edge))
          );
        }),
    )
  )
    throw Error("source");
  const max = 4 * sources.length;
  const replies = stages(row.replies, (n) => bounded(n, max));
  const control =
    sources.length > 1 ? stages(row.control, (n) => bounded(n, 4)) : undefined;
  if (replies[0] !== max || (control && control[0] !== 4))
    throw Error("baseline");
  if (row.action !== (row.kind === "hsrp" ? "power" : "link"))
    throw Error("action");
  const study: FaultStudy = {
    kind: "uplink",
    action: row.action,
    device,
    port: local,
    peer,
    remote,
    alternate,
    altPort,
    altRemote,
    gateway,
    vlan: bounded(row.vlan, 4094, 1),
    sources,
    replies,
    control,
  };
  if (row.kind === "hsrp") {
    const active = stages(row.active, (value) =>
      value === "" ? "" : node(value),
    );
    if (active[0] !== gateway || gateway !== peer) throw Error("active");
    return { ...study, kind: "hsrp", group: bounded(row.group, 65535), active };
  }
  if (row.kind === "channel") {
    const joined = stages(row.joined, (n) => bounded(n, 512));
    if (joined[0] < 2 || alternate !== peer) throw Error("bundle");
    return {
      ...study,
      kind: "channel",
      group: bounded(row.group, 65535, 1),
      joined,
    };
  }
  if (row.kind !== "uplink") throw Error("kind");
  return study;
}

export function faultStudy(
  xml: string,
  p: Preview,
  id: (s: string) => string,
  port: (s: string) => string,
): FaultSummary {
  const faults: FaultStudy[] = [];
  try {
    const study = runTeachingFaults(xml);
    const scope = study.faultScope;
    if (
      !["none", "sampled", "limited", "baseline", "unsupported"].includes(
        scope,
      ) ||
      !Array.isArray(study.faults) ||
      study.faults.length > 3 ||
      (study.faults.length
        ? !["sampled", "limited"].includes(scope)
        : scope === "sampled")
    )
      throw Error("study");
    for (const row of study.faults) {
      try {
        faults.push(projectTrial(row, p, id, port));
      } catch {
        /* Never attribute evidence to an unverified port or device. */
      }
    }
    return {
      faults,
      faultScope: faults.length === study.faults.length ? scope : "limited",
    };
  } catch {
    return { faults: [], faultScope: "unsupported" };
  }
}
