import type { Preview } from "./packet";
import { runTeachingPat } from "./opl.js";

export type PatStudy = {
  device: string;
  samples: {
    source: string;
    target: string;
    protocol: "icmp" | "http";
    reply: boolean;
  }[];
};

// Never export the trial lab, packet payloads, raw identifiers or IPs.
export function patStudy(xml: string, p: Preview, s: any): { pat?: PatStudy } {
  const cfg = p.packet.signals;
  const exits = cfg?.egress || [];
  const checks = cfg?.checks.filter((c) => c.nat.length || c.other) || [];
  const c = checks[0];
  if (
    !cfg ||
    cfg.omitted ||
    cfg.publications?.length ||
    checks.length !== 1 ||
    !c.complete ||
    c.other ||
    c.missingACL ||
    !c.inside.length ||
    c.outside.length !== 1 ||
    c.nat.length !== 1 ||
    c.nat[0] !== "pat" ||
    exits.length !== 1 ||
    exits[0].device !== c.device ||
    exits[0].direction !== "match" ||
    !s?.clock?.stable ||
    s.clock.truncated ||
    s.services?.limited
  )
    return {};
  const id = (key: string) => {
    const m = /^pt(0|[1-9]\d{0,2})$/.exec(key);
    return m ? p.packet.devices[+m[1]]?.id : undefined;
  };
  const baseline = (s.services?.nat?.probes || []).filter(
    (r: any) =>
      r.traversed &&
      r.status === "translated_reply" &&
      id(r.device) === c.device,
  );
  if (!baseline.length) return {};
  try {
    const trial = runTeachingPat(xml, s);
    if (
      !trial ||
      id(trial.device) !== c.device ||
      !Array.isArray(trial.samples) ||
      !trial.samples.length ||
      trial.samples.length > 12
    )
      return {};
    const samples: PatStudy["samples"] = [];
    for (const r of trial.samples) {
      const source = id(r.source),
        target = id(r.target);
      if (
        !source ||
        !target ||
        source === target ||
        typeof r.reply !== "boolean" ||
        !["icmp", "http"].includes(r.protocol) ||
        !baseline.some(
          (b: any) =>
            b.device === trial.device &&
            b.source === r.source &&
            b.target === r.target &&
            b.protocol === r.protocol,
        ) ||
        samples.some(
          (b) =>
            b.source === source &&
            b.target === target &&
            b.protocol === r.protocol,
        )
      )
        return {};
      samples.push({ source, target, protocol: r.protocol, reply: r.reply });
    }
    return { pat: { device: c.device, samples } };
  } catch {
    // Unsupported or time-limited trials cannot invalidate the main run.
    return {};
  }
}
