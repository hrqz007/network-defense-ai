import type { Packet } from "./packet";
import type { RepairChoice, RepairProbe, RepairResult } from "./repairTypes";
import type { Remedy } from "./riskRemedy";
import { validChoice } from "./repairCommands";

type Candidate = {
  probe: RepairProbe;
  blocks: { device: string; commands: string[] }[];
};
export type RunInput = Candidate & { ids: string[] };
export type TrialState = {
  state: "running" | "passed" | "blocked";
  result?: RepairResult;
  choice?: RepairChoice;
};
export type Job = {
  key: string;
  status: TrialState;
  start: () => void;
  subscribe: (fn: () => void) => () => void;
};
type Session = {
  file: File;
  jobs: Map<string, Job>;
  closed: boolean;
  stop?: () => void;
};
// No file or result is attached to a serializable packet, history or cloud request.
// A new file, even with the same aliases and cables, gets a distinct cache.
let sessions = new WeakMap<Packet, Session>();
let active: Session | undefined;
let queue = Promise.resolve();
export function bindTrialFile(packet: Packet, file: File) {
  sessions.set(packet, { file, jobs: new Map(), closed: false });
}
export function resetTrials() {
  if (active) {
    active.closed = true;
    active.stop?.();
  }
  sessions = new WeakMap();
}
const blocked = (reason: string): RepairResult => ({
  passed: false,
  reason,
  metrics: [],
});
const missing = "请在本页重新导入原工程，才能验证修改。";
export const needFile: TrialState = {
  state: "blocked",
  result: blocked(missing),
};

function input(choice: RepairChoice, plan: Remedy): Candidate {
  const context = plan.context!;
  const blocks = choice.blocks.map(({ device, commands }) => ({
    device,
    commands,
  }));
  const probe: RepairProbe = choice.probe || {
    kind: "service",
    topic: context.topic,
    devices: plan.devices,
    ports: context.ports || [],
    vlan: context.vlan,
  };
  return { blocks, probe };
}
// A result is publishable only with a measured improvement and no failed control.
export function confirmed(r: RepairResult) {
  const rows = r?.metrics;
  if (r?.passed !== true || !Array.isArray(rows) || !rows.length) return false;
  return (
    Array.from(rows).every(
      (x) =>
        typeof x?.label === "string" &&
        x.label.trim().length > 0 &&
        (x.lower === undefined || typeof x.lower === "boolean") &&
        x.total > 0 &&
        [x.total, x.before, x.after].every(
          (n) => Number.isSafeInteger(n) && n >= 0 && n <= x.total,
        ) &&
        (x.lower ? x.after === 0 : x.after === x.total),
    ) && rows.some((x) => (x.lower ? x.before > x.after : x.after > x.before))
  );
}
function execute(session: Session, trial: RunInput) {
  return new Promise<RepairResult>((resolve) => {
    let worker: Worker | undefined,
      timer = 0;
    function done(result: RepairResult) {
      window.clearTimeout(timer);
      worker?.terminate();
      session.stop = undefined;
      resolve(result);
    }
    try {
      worker = new Worker(new URL("./repairWorker.ts", import.meta.url), {
        type: "module",
      });
      timer = window.setTimeout(
        () =>
          done(blocked("仿真超时，暂不提供修改命令。请缩小工程范围后复测。")),
        25000,
      );
      session.stop = () => done(blocked(missing));
      worker.onmessage = ({ data }) => done(data);
      worker.onerror = worker.onmessageerror = () =>
        done(
          blocked(
            "本机仿真未完成。请重新导入工程后重试，或先用下方的只读检查。",
          ),
        );
      worker.postMessage({ file: session.file, trial });
    } catch {
      done(blocked("本机无法启动验证，请使用支持后台任务的浏览器。"));
    }
  });
}
export function repairJob(
  p: Packet,
  plan: Remedy,
  choices: RepairChoice[],
): Job | undefined {
  const session = sessions.get(p);
  if (!session || !choices.length || !plan.context) return;
  const frozen = structuredClone(choices.slice(0, 4));
  const list = structuredClone(
    frozen.filter((c) => validChoice(p, c)).map((c) => input(c, plan)),
  );
  if (!list.length || list.length !== Math.min(choices.length, 4)) return;
  const key = JSON.stringify(list);
  const cached = session.jobs.get(key);
  if (cached) return cached;
  const listeners = new Set<() => void>();
  let requested = false;
  const job: Job = {
    key,
    status: { state: "running" },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    start() {
      if (requested) return;
      requested = true;
      const finish = (result: RepairResult, choice?: RepairChoice) => {
        job.status = choice
          ? { state: "passed", result, choice }
          : { state: "blocked", result };
        listeners.forEach((fn) => fn());
      };
      // Serialize experiments on the student's computer. Each attempt has its own worker,
      // clean baseline and disposable copy. Never retry an arbitrary model response.
      queue = queue
        .then(async () => {
          if (sessions.get(p) !== session || session.closed)
            return finish(blocked(missing));
          if (!listeners.size) {
            requested = false;
            return;
          }
          active = session;
          let last = blocked("暂时无法核实这项修改。");
          for (const [i, candidate] of list.entries()) {
            if (session.closed || sessions.get(p) !== session)
              return finish(blocked(missing));
            const r = await execute(session, {
              ...candidate,
              ids: p.devices.map((d) => d.id),
            });
            if (session.closed || sessions.get(p) !== session)
              return finish(blocked(missing));
            if (confirmed(r)) return finish(r, frozen[i]);
            if (r?.passed === false && r.reason) last = r;
          }
          finish(last);
        })
        .catch(() => finish(blocked("验证未完成，未生成可复制的修改命令。")))
        .finally(() => {
          if (active === session) active = undefined;
        });
    },
  };
  if (session.jobs.size >= 32) return;
  session.jobs.set(key, job);
  return job;
}
