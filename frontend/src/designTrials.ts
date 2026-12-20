import type { Packet } from "./packet";
import type { Goal } from "./designGoals";
import { api } from "./core";

export type FigureFact = {
  ref: string;
  kind: "direct" | "core" | "layout";
  devices: string[];
  edges: [string, string][];
};
export type FaultJob = { device: string; peer?: string; port?: string };
export type Sample = {
  kind: "internal" | "external" | "gateway" | "http" | "pat";
  target?: string;
  total: number;
  down: number;
  restored: number;
  excluded: number;
  lost: string[];
  path: string[];
  extra: string[];
};
export type Trial = FaultJob & {
  state: "tested" | "partial" | "unsupported";
  reason: string;
  removed: number;
  wait: number;
  metrics: Sample[];
};
export type Design = { goals: Goal[]; figures: FigureFact[]; trials: Trial[] };
export type Progress = { done: number; total: number; devices: string[] };
function blocked(job: FaultJob): Trial {
  return {
    ...job,
    state: "unsupported",
    removed: 0,
    wait: 0,
    metrics: [],
    reason: "仿真未能完整运行",
  };
}
function sample(file: File, ids: string[], job: FaultJob, signal: AbortSignal) {
  return new Promise<Trial>((resolve) => {
    let worker: Worker | undefined,
      timer = 0,
      closed = false;
    const stop = () => finish();
    function finish(output?: Trial) {
      if (closed) return;
      closed = true;
      signal.removeEventListener("abort", stop);
      window.clearTimeout(timer);
      worker?.terminate();
      if (
        !output ||
        output.device !== job.device ||
        (output.peer || "") !== (job.peer || "") ||
        !Array.isArray(output.metrics)
      )
        return resolve(blocked(job));
      resolve({ ...output, ...job });
    }
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    try {
      worker = new Worker(new URL("./designWorker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = ({ data }) => finish(data);
      worker.onerror = worker.onmessageerror = stop;
      timer = window.setTimeout(stop, 30000);
      worker.postMessage({ file, ids, job });
    } catch {
      stop();
    }
  });
}
export async function testDesign(
  base: string,
  packet: Packet,
  file: File,
  goals: Goal[],
  figures: FigureFact[],
  signal: AbortSignal,
  update: (p: Progress) => void,
): Promise<Design> {
  const has = (scope: string) => goals.some((g) => g.scope === scope);
  const { jobs }: { jobs: FaultJob[] } = await api(base + "/plan", {
    packet,
    core: has("core"),
    link: has("link"),
    aggregation: has("aggregation"),
    access: has("access"),
    service: has("service"),
    focus: Array.from(
      new Set(
        figures.filter((f) => f.kind === "core").flatMap((f) => f.devices),
      ),
    ).slice(0, 40),
  });
  const trials: Trial[] = [],
    ids = packet.devices.map((d) => d.id);
  const active = new Map<number, string>();
  let next = 0,
    done = 0;
  const announce = () =>
    update({ done, total: jobs.length, devices: Array.from(active.values()) });
  const run = async () => {
    while (next < jobs.length && !signal.aborted) {
      const idx = next++,
        job = jobs[idx];
      active.set(
        idx,
        job.peer ? job.device + " ↔ " + job.peer : job.device + " 整机",
      );
      announce();
      trials[idx] = await sample(file, ids, job, signal);
      done++;
      active.delete(idx);
      if (!signal.aborted) announce();
    }
  };
  // Always use fresh copies. Retain plan order when two jobs finish out of order.
  const memory = (navigator as any).deviceMemory;
  const count =
    navigator.hardwareConcurrency >= 6 && (!memory || memory >= 6) ? 2 : 1;
  await Promise.all(Array.from({ length: Math.min(count, jobs.length) }, run));
  if (signal.aborted)
    throw new DOMException("已停止复测，材料保留在本页。", "AbortError");
  return { goals, figures, trials };
}
