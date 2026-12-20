import { useMemo, useSyncExternalStore } from "react";
import type { Packet, Preview } from "./packet";
import { useGuideProject, useLocalDevices } from "./deviceNames";
import { optionsFor, trustedAddresses } from "./repairCommands";
import type { Remedy } from "./riskRemedy";
import { needFile, repairJob, type Job } from "./repairSession";
export type RepairSource = {
  id?: string;
  packet?: Packet;
  localAddresses?: Record<string, string>;
  names?: Record<string, string>;
  auditMap?: Preview["auditMap"];
};
export function useTrialProject(project: RepairSource) {
  const saved = useLocalDevices(project.id);
  const local = useGuideProject(project);
  const packet = saved?.packet || project.packet;
  const book = local?.localAddresses || project.localAddresses;
  const names = saved?.names || project.names;
  return useMemo(
    () => ({ packet, ledger: trustedAddresses(book), names }),
    [packet, book, names],
  );
}
export function trialKit(
  source: ReturnType<typeof useTrialProject>,
  plan: Remedy,
  selection = "",
) {
  const { packet, ledger, names } = source;
  if (!packet || !plan.context) return;
  const choices = optionsFor(packet, plan, ledger, names);
  const choose =
    choices.length > 1 && !choices.every((c) => c.probe?.kind === "backup");
  const picked = choose
    ? choices.filter((c) => c.label === selection)
    : choices;
  const job = repairJob(packet, plan, picked);
  return { choices, choose, job, missing: picked.length > 0 && !job };
}
const noop = () => () => {};
export function useTrialState(job?: Job, missing?: boolean) {
  const subscribe = useMemo(
    () =>
      job
        ? (fn: () => void) => {
            const off = job.subscribe(fn);
            job.start();
            return off;
          }
        : noop,
    [job],
  );
  const snapshot = () => job?.status || (missing ? needFile : undefined);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
