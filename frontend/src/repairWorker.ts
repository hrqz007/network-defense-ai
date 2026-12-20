import { runTeachingRepair } from "./opl.js";
import { readContainer } from "./pktContainer";
import type { RunInput } from "./repairSession";

self.onmessage = async ({
  data,
}: MessageEvent<{ file: File; trial: RunInput }>) => {
  try {
    const xml = await readContainer(
      new Uint8Array(await data.file.arrayBuffer()),
    );
    const r = runTeachingRepair(xml, data.trial);
    self.postMessage({
      passed: r.passed,
      reason: r.reason,
      metrics: r.metrics,
      mapped: r.mapped,
      lines: r.lines,
    });
  } catch {
    self.postMessage({
      passed: false,
      reason: "本机无法完整复测，暂不提供修改命令。",
      metrics: [],
    });
  }
};
