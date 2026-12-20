import { readContainer } from "./pktContainer";
import { runDesignFault } from "./opl.js";

self.onmessage = async ({ data }) => {
  try {
    const xml = await readContainer(
      new Uint8Array(await data.file.arrayBuffer()),
    );
    const result = runDesignFault(xml, { ...data.job, ids: data.ids });
    self.postMessage(result);
  } catch {
    self.postMessage(null);
  }
};
