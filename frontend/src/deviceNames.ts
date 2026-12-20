import {resetTrials} from "./repairSession";
import { useMemo, useSyncExternalStore } from "react";
import type { Packet, Preview } from "./packet";

type Names = Preview["names"];
type Layout = Preview["layout"];
type Entry = {
  names: Names;
  layout?: Layout;
  persistent: boolean;
  warning?: string;
  // Memory-only. save() writes just names and layout, including on opt-in.
  packet?: Packet;
  local?: string[];
  auditMap?: Preview["auditMap"];
};

const code = /^(SW|R|FW|AP|PC|SRV|DEV|WAN)[1-9][0-9]{0,2}$/;
const tokens =
  /(?<![A-Za-z0-9_])(?:SW|R|FW|AP|PC|SRV|DEV|WAN)[1-9][0-9]{0,2}(?![A-Za-z0-9_])/gi;

export function deviceIds(text: string, packet?: Packet): string[] {
  if (!packet?.devices || !text) return [];
  const ids = new Set(packet.devices.map((d) => d.id));
  return [
    ...new Set(
      (text.match(tokens) || [])
        .map((s) => s.toUpperCase())
        .filter((id) => ids.has(id)),
    ),
  ];
}

// Render names only in the UI, never write into a question, evidence or prompt.
export function labelDevices(text: string, names?: Names): string {
  if (!names || !text || typeof text !== "string") return text;
  // Headings may already supply the type ("打印机 PC29 …"). Avoid
  // repeating it when the exact original name includes the same type.
  const heading =
    /^(打印机|交换机|路由器|服务器|防火墙)\s+((?:PC|SW|R|SRV|FW|DEV)\d+)(?=\s+的)/.exec(
      text,
    );
  if (heading && names[heading[2]]?.includes(heading[1])) {
    text = text.slice(heading[0].length - heading[2].length);
  }
  return text.replace(tokens, (token) => {
    const id = token.toUpperCase(),
      name = names[id];
    if (!name || name === id) return token;
    // An original name may itself look like another system ID.
    return (
      name + (code.test(name.toUpperCase()) ? "（代号 " : "（") + id + "）"
    );
  });
}

// For a record from another browser or an older release. Do not rely on alias
// or device count alone. Identical anonymized summaries can still come from
// different files, so the UI also asks the student to confirm the original.
export function sameProject(a: Packet, b: Packet) {
  const identity = (p: Packet) =>
    JSON.stringify([
      p.version,
      p.other || 0,
      p.skipped || 0,
      p.devices.map((d) => [d.id, d.kind, d.vlans, d.features]),
      p.cables.map((c) => [c.a, c.pa, c.ma, c.b, c.pb, c.mb, c.media]),
    ]);
  return identity(a) === identity(b);
}

// A re-export can have identical cabling but different IP alias assignments.
// Compare fields shared by the saved review and the full local parser.
export function sameAddressBook(a: Packet, b: Packet) {
  if (!a.signals || !b.signals) return false;
  const identity = (s: NonNullable<Packet["signals"]>) =>
    JSON.stringify([
      (s.ports || []).map((r) => [
        r.device,
        r.port,
        r.address,
        r.net,
        // Saved reviews omit helpers on interfaces without address evidence.
        r.address || r.net ? r.helpers || [] : [],
        r.virtual || [],
      ]),
      (s.hosts || []).map((r) => [r.device, r.address, r.net, r.gateway]),
      (s.pools || []).map((r) => [r.device, r.net, r.gateway, r.dns]),
      (s.routes || []).map((r) => [r.device, r.port, r.net, r.hop]),
    ]);
  return identity(a.signals) === identity(b.signals);
}

const prefix = "nda.device-map.v1:";
let owner = "portable";
const cache = new Map<string, Entry | undefined>();
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function changed() {
  listeners.forEach((fn) => fn());
}
function scope() {
  return prefix + owner + ":";
}
function storage(persistent: boolean) {
  return persistent ? window.localStorage : window.sessionStorage;
}
function remove(id: string, persistent: boolean) {
  try {
    storage(persistent).removeItem(scope() + id);
  } catch {
    /* Privacy mode. */
  }
}

export function setDeviceOwner(user?: string | number) {
  const next =
    user == null ? "portable" : "user-" + encodeURIComponent(String(user));
  if (owner === next) return;
  resetTrials();
  owner = next;
  cache.clear();
  changed();
}

if (typeof window !== "undefined") {
  window.addEventListener("sessionExpired", () => {
    if (owner === "portable") return;
    try {
      const tab = storage(false);
      for (let i = tab.length - 1; i >= 0; --i) {
        const key = tab.key(i);
        if (key?.startsWith(scope())) tab.removeItem(key);
      }
    } catch {
      /* Storage disabled. */
    }
    resetTrials();
    owner = "";
    cache.clear();
    changed();
  });
  window.addEventListener("storage", (event) => {
    if (event.key?.startsWith(scope())) {
      cache.delete(event.key.slice(scope().length));
      changed();
    }
  });
}

function restore(id: string, persistent: boolean): Entry | undefined {
  try {
    const raw = storage(persistent).getItem(scope() + id);
    if (!raw || raw.length > 150000) return;
    const data = JSON.parse(raw);
    const keys = Object.keys(data.names);
    if (!keys.length || keys.length > 512) return;
    const names: Names = {},
      layout: NonNullable<Layout> = {};
    for (const key of keys) {
      const name = data.names[key],
        point = data.layout?.[key];
      if (!code.test(key) || typeof name !== "string" || name.length > 50)
        return;
      names[key] = name;
      if (
        point &&
        Number.isFinite(point.x) &&
        Number.isFinite(point.y) &&
        Math.abs(point.x) < 1e7 &&
        Math.abs(point.y) < 1e7 &&
        Number.isInteger(point.cluster)
      )
        layout[key] = { x: point.x, y: point.y, cluster: point.cluster };
    }
    return { names, layout, persistent };
  } catch {
    return;
  }
}
function entry(id?: string) {
  if (!owner || !id) return;
  if (!cache.has(id)) cache.set(id, restore(id, true) || restore(id, false));
  return cache.get(id);
}
export const localNames = (id?: string) => entry(id)?.names;
export const localLayout = (id?: string) => entry(id)?.layout;
export const localPacket = (id?:string) => entry(id)?.packet;
export const localConfig = (id?: string) => entry(id)?.local;
export const localAuditMap = (id?: string) => entry(id)?.auditMap;
export const retainedNames = (id?: string) => !!entry(id)?.persistent;

export function useLocalDevices(id?: string) {
  return useSyncExternalStore(
    subscribe,
    () => entry(id),
    () => entry(id),
  );
}
export function useLocalNames(id?: string) {
  return useLocalDevices(id)?.names;
}

// A draft carries its own browser-only ledger. For a saved record, consult
// only this account's matching in-memory entry, never the last open preview.
// Do not attach the inverse lookup to Packet: that object is sent to the API.
export function useGuideProject<
  T extends { id?: string; packet?: Packet; auditMap?: Preview["auditMap"] },
>(project?: T) {
  const saved = useLocalDevices(project?.id);
  const ledger = project?.id ? saved?.auditMap : project?.auditMap;
  const localAddresses = useMemo(() => {
    if (!ledger) return;
    const labels: Record<string, string> = {};
    for (const source of [ledger.ips, ledger.nets])
      for (const [address, alias] of Object.entries(source))
        labels[alias] = address;
    return Object.keys(labels).length ? labels : undefined;
  }, [ledger]);
  return project?.packet ? { ...project, localAddresses } : project;
}

export function forgetNames(id: string) {
  if (!id || !owner) return;
  remove(id, true);
  remove(id, false);
  cache.delete(id);
  changed();
}

function save(id: string, item: Entry) {
  // Always remove the old opt-in copy when the user turns persistence off,
  // even if sessionStorage is unavailable.
  if (!item.persistent) remove(id, true);
  let written = false;
  try {
    const { names, layout } = item;
    storage(item.persistent).setItem(
      scope() + id,
      JSON.stringify({ names, layout }),
    );
    written = true;
    if (item.persistent) remove(id, false);
  } catch {
    /* A full or restricted browser still has the current tab's map. */
  }
  if (!written && item.persistent) {
    save(id, {
      ...item,
      persistent: false,
      warning: "无法长期保留，已改为暂存本标签页。",
    });
    return false;
  }
  cache.set(
    id,
    written
      ? item
      : { ...item, warning: "浏览器存储不可用，设备名只能在当前页面显示。" },
  );
  changed();
  return written;
}

export function keepNames(id: string, persistent: boolean) {
  const item = entry(id);
  if (!item) return false;
  return save(id, { ...item, persistent, warning: undefined });
}

export function rememberNames(
  id: string,
  names?: Names,
  local?: string[],
  packet?: Packet,
  layout?: Layout,
  persistent = false,
  auditMap?: Preview["auditMap"],
) {
  if (!id || !owner || !names) return;
  return save(id, { names, local, layout, packet, persistent, auditMap });
}
