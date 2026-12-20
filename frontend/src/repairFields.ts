import type { Packet } from "./packet";
import type { Remedy } from "./riskRemedy";

type Fields = {
  server: string;
  mode: "Add" | "Save";
  values: [string, string][];
  note: string;
};
const decimal = (ip: string) =>
  ip.split(".").reduce((a, b) => a * 256 + Number(b), 0);
const literal = (n: number) =>
  [24, 16, 8, 0].map((bit) => (n >>> bit) & 255).join(".");

// Values are computed only from the active local address ledger. No host
// enumeration, no persisted addresses, and no attempt to configure Server-PT via IOS.
export function serverFields(
  p: Packet,
  plan: Remedy,
  addresses: Record<string, string>,
): Fields | undefined {
  const { topic, net, gateway: vip, target } = plan.context || {};
  if (!net || !(topic === "pool" || topic === "helper")) return;
  const servers = plan.devices.filter((id) =>
    p.devices.some(
      (d) => d.id === id && d.kind === "服务器" && /^SRV\d+$/.test(id),
    ),
  );
  if (servers.length !== 1) return;
  const server = servers[0],
    signals = p.signals;
  const existing = (signals?.pools || []).filter(
    (row) => row.device === server && row.type === "Server" && row.net === net,
  );
  if (!signals || existing.length > 1 || (topic === "pool" && !existing.length))
    return;
  const mode = existing.length ? "Save" : "Add";
  const note = "重新导入原工程后，可在本机计算建议值。";
  const values: [string, string][] = [];
  const cidr = addresses[net];
  if (!cidr) return { server, mode, values, note };
  const [network, bits] = cidr.split("/");
  const prefix = Number(bits),
    base = decimal(network),
    size = 2 ** (32 - prefix);
  if (
    prefix < 1 ||
    prefix > 30 ||
    !base ||
    base % size ||
    base >= 224 * 2 ** 24 ||
    Math.floor(base / 2 ** 24) === 127
  )
    return;
  const usable = (n: number) => n > base && n < base + size - 1;
  values.push(["Subnet Mask", literal(2 ** 32 - size)]);
  const gateway = addresses[(topic === "pool" ? target : vip) || ""];
  if (gateway && usable(decimal(gateway)))
    values.push(["Default Gateway", gateway]);
  const found = existing[0];
  if (
    found &&
    !found.collision &&
    found.rangeOK === true &&
    (!found.capacity || found.capacity <= size - 2)
  ) {
    return {
      server,
      mode,
      values,
      note:
        found.enabled === false
          ? "确认由该服务器供址后，开启 DHCP 服务。保留现有范围。"
          : "保留当前可用的分配范围。",
    };
  }
  const incomplete = (): Fields => {
    return {
      server,
      mode,
      values,
      note: "地址占用或其他池的范围不完整。请按小组地址表确认连续空闲段，不能直接照搬整个网段。",
    };
  };
  if (
    signals.omitted ||
    p.skipped ||
    p.other ||
    !signals.hosts ||
    !signals.ports ||
    !signals.pools ||
    !gateway ||
    !usable(decimal(gateway))
  )
    return incomplete();
  // Keep every known interface, client, virtual address and non-target
  // active pool out of the proposed range, even if recorded under another mask.
  const blocked: [number, number][] = [];
  for (const [key, ip] of Object.entries(addresses)) {
    if (!/^IP\d+$/.test(key)) continue;
    if (key === found?.start || key === found?.end) continue;
    const n = decimal(ip);
    if (usable(n)) blocked.push([n, n]);
  }
  const occupied = [
    ...signals.ports.flatMap((v) => [
      v.address,
      ...(v.virtual || []),
      ...(v.helpers || []),
    ]),
    ...signals.hosts.flatMap((v) => [v.address, v.gateway]),
    ...signals.pools.flatMap((v) => [v.dns, v.gateway]),
  ];
  for (const alias of occupied) {
    if (!alias) continue;
    if (!addresses[alias]) return incomplete();
    const n = decimal(addresses[alias]);
    if (usable(n)) blocked.push([n, n]);
  }
  blocked.push([decimal(gateway), decimal(gateway)]);
  for (const row of signals.pools) {
    if (row === found || row.enabled === false) continue;
    const other = addresses[row.net]?.split("/");
    if (!other) return incomplete();
    const n = decimal(other[0]),
      end = n + 2 ** (32 - Number(other[1])) - 1;
    if (end < base || n >= base + size) continue;
    if (!addresses[row.start] || !addresses[row.end] || row.rangeOK !== true)
      return incomplete();
    blocked.push([decimal(addresses[row.start]), decimal(addresses[row.end])]);
  }
  let first = base + 1,
    best = 0,
    count = 0;
  blocked.push([base + size - 1, base + size - 1]);
  for (const [a, b] of blocked.sort((a, b) => a[0] - b[0])) {
    if (a - first > count) {
      best = first;
      count = a - first;
    }
    first = Math.max(first, b + 1);
  }
  if (count < 1) return incomplete();
  const limit = Math.min(count, found?.capacity || 254, 254);
  if (!Number.isSafeInteger(limit) || limit < 1) return incomplete();
  values.push(
    ["Start IP Address", literal(best)],
    ["Maximum Number of Users", String(limit)],
  );
  return {
    server,
    mode,
    values,
    note:
      "候选范围 " +
      literal(best) +
      " 至 " +
      literal(best + limit - 1) +
      "。已避开工程记录中的占用地址，使用前确认小组没有其他预留地址。",
  };
}
