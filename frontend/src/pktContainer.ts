// Read-only Packet Tracer network container. Public format and test evidence:
// https://github.com/aacanadaa/packet-tracer-pkt-format/blob/main/docs/FORMAT_SPECIFICATION.md
import { encrypt, makeSession } from "twofish-ts";

const limit = 64 * 1024 * 1024;
export const packetLimit = 8 * 1024 * 1024;
const session = makeSession(new Uint8Array(16).fill(0x89));

function block(input: Uint8Array) {
  const output = new Uint8Array(16);
  encrypt(input, 0, output, 0, session);
  return output;
}

function doubleBlock(input: Uint8Array) {
  const output = new Uint8Array(16);
  let high = 0;
  for (let i = 15; i >= 0; i--) {
    output[i] = (input[i] << 1) | high;
    high = input[i] >>> 7;
  }
  if (high) output[15] ^= 0x87;
  return output;
}
const k1 = doubleBlock(block(new Uint8Array(16)));
const k2 = doubleBlock(k1);

// EAX uses a separate CMAC domain for nonce, associated data and payload.
function mac(domain: number, data: Uint8Array) {
  const state = new Uint8Array(16);
  state[15] = domain;
  for (let offset = 0; offset < data.length; offset += 16) {
    encrypt(state, 0, state, 0, session);
    for (let i = 0; i < 16 && offset + i < data.length; i++)
      state[i] ^= data[offset + i];
  }
  const n = data.length % 16;
  if (n) state[n] ^= 0x80;
  for (let i = 0; i < 16; i++) state[i] ^= (n ? k2 : k1)[i];
  return block(state);
}

export async function readContainer(file: Uint8Array) {
  const n = file.byteLength;
  if (n < 26 || n > packetLimit)
    throw Error("请选择完整的 .pkt 文件，大小不超过 8 MB。");
  const bytes = new Uint8Array(n);
  for (let i = 0; i < n; i++) bytes[i] = file[n - 1 - i] ^ (n * (1 - i));
  const data = bytes.subarray(0, n - 16);
  const nonce = mac(0, new Uint8Array(16).fill(16));
  const aad = mac(1, new Uint8Array(0));
  const sum = mac(2, data);
  let mismatch = 0;
  for (let i = 0; i < 16; i++)
    mismatch |= nonce[i] ^ aad[i] ^ sum[i] ^ bytes[data.length + i];
  if (mismatch) {
    // PT 5.2 and early 5.3 sample networks use a different, compressed-only
    // envelope. Accept only that header, exact inflated size and old version.
    const old = file.map((value, i) => value ^ (n - i));
    if (
      old[4] === 0x78 &&
      ((old[4] << 8) + old[5]) % 31 === 0 &&
      new DataView(old.buffer).getUint32(0) <= limit
    ) {
      const xml = await inflate(old);
      if (
        /^\s*<PACKETTRACER5>\s*<VERSION>5\.(?:2\.\d+|3\.[012])\.\d+<\/VERSION>/.test(
          xml,
        )
      )
        return xml;
    }
    throw Error(
      "工程校验失败，文件可能损坏或版本不兼容。请用 Packet Tracer 打开后另存为普通 .pkt 工程。",
    );
  }
  const pad = new Uint8Array(16);
  for (let i = 0; i < data.length; i++) {
    if (i % 16 === 0) {
      encrypt(nonce, 0, pad, 0, session);
      for (let k = 15; k >= 0; k--) {
        nonce[k]++;
        if (nonce[k]) break;
      }
    }
    data[i] ^= pad[i % 16] ^ (data.length - i);
  }
  return inflate(data);
}

async function inflate(data: Uint8Array<ArrayBuffer>) {
  const length = new DataView(data.buffer).getUint32(0);
  if (!length || length > limit)
    throw Error("工程展开后过大，请将项目按区域拆分后再选择。");
  if (typeof DecompressionStream === "undefined")
    throw Error("当前浏览器不支持工程解压，请使用新版 Edge 或 Chrome。");
  const reader = new Blob([data.subarray(4)])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  const xml = new Uint8Array(length);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > length) throw Error();
      xml.set(value, offset);
      offset += value.length;
    }
    if (offset !== length) throw Error();
    return new TextDecoder("utf-8", { fatal: true }).decode(xml);
  } catch {
    throw Error("无法展开工程，请重新保存完整的 .pkt 文件。");
  } finally {
    await reader.cancel().catch(() => {});
  }
}
