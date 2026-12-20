import { readContainer } from "./pktContainer";
import { readNetwork } from "./packet";
import { runSimulation } from "./simulation";

self.onmessage = async (ev: MessageEvent<File>) => {
  try {
    const xml = await readContainer(
      new Uint8Array(await ev.data.arrayBuffer()),
    );
    const preview = readNetwork(xml);
    // Static parsing remains usable if the engine reaches its time or event limit.
    self.postMessage({ preview });
    self.postMessage({ simulation: runSimulation(xml, preview) });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : "工程无法读取。",
    });
  }
};
