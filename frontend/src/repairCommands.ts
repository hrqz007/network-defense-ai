import type { Packet } from "./packet";
import type { Remedy } from "./riskRemedy";
import type { RepairChoice } from "./repairTypes";
import { type GuideBlock, guideAddresses } from "./guideDisplay";
import { linkedChoices } from "./repairLinked";
import { switchChoices } from "./repairSwitch";
import { routingChoices } from "./repairRouting";

type Addresses = Record<string, string>;
const isIOS = (p: Packet, id: string) =>
  p.devices.some(
    (d) =>
      d.id === id &&
      /^(?:SW|R)[1-9]\d{0,2}$/.test(id) &&
      /^(?:路由器|交换机|三层交换机)$/.test(d.kind),
  );
const iface = String.raw`(?:FastEthernet|GigabitEthernet|TenGigabitEthernet|Ethernet|Serial|Vlan|Port-channel|Fa|Gi|Se)\d{1,4}(?:\/\d{1,4}){0,3}(?:\.\d{1,4})?`;
const ip = String.raw`(?:\d{1,3}\.){3}\d{1,3}`;
const patterns = [
  "no switchport",
  "no ip address",
  "ip address " + ip + " 255\\.255\\.255\\.252",
  "vlan [1-9]\\d{0,3}",
  "switchport trunk encapsulation dot1q",
  "switchport trunk allowed vlan 1,[1-9]\\d{0,3}",
  "interface " + iface,
  "exit",
  "no shutdown",
  "switchport mode trunk",
  "switchport trunk (?:allowed vlan add|native vlan) [1-9]\\d{0,3}",
  "channel-group [1-9]\\d{0,2} mode (?:active|passive|desirable|auto|on)",
  "ip dhcp snooping vlan [1-9]\\d{0,3}",
  "ip route " + ip + " " + ip + " " + ip,
  "no ip route 0\\.0\\.0\\.0 0\\.0\\.0\\.0 " + ip,
  "(?:no )?ip helper-address " + ip,
  "access-list [1-9]\\d? permit " + ip + " " + ip,
  "ip nat (?:inside|outside)",
  "ip nat inside source list [1-9]\\d? interface " + iface + " overload",
].map((rule) => new RegExp("^" + rule + "$", "i"));

// Only locally compiled commands reach this allowlist. Model replies continue
// to use the separate, stricter no-deletion policy in guideDisplay.
function clean(line: string) {
  return (
    typeof line === "string" &&
    line.length < 152 &&
    /^[a-z0-9./, -]+$/i.test(line) &&
    !/[\r\n]/.test(line) &&
    (line.match(/\b(?:\d+\.){3}\d+\b/g) || []).every((value) =>
      value
        .split(".")
        .every((oct) => Number(oct) <= 255 && String(Number(oct)) === oct),
    )
  );
}
function runnable(p: Packet, b: GuideBlock) {
  const lines = b.commands;
  if (
    !isIOS(p, b.device) ||
    lines?.length < 4 ||
    lines[0] !== "enable" ||
    lines[1] !== "configure terminal" ||
    lines.at(-1) !== "end"
  )
    return false;
  for (const [i, line] of lines.entries()) {
    if (!clean(line)) return false;
    if (i < 2 || i === lines.length - 1) continue;
    if (!patterns.some((r) => r.test(line))) return false;
    if (Number(line.match(/vlan (?:add )?(\d+)$/i)?.[1]) > 4094) return false;
    if (
      line.startsWith("no ip route ") &&
      !lines.slice(2, i).some((t) => t.startsWith("ip route "))
    )
      return false;
    if (
      /^(?:vlan |switchport trunk allowed vlan 1,)/.test(line) &&
      Number(line.match(/\d+$/)?.[0]) > 4094
    )
      return false;
    if (line === "no ip address" || line === "no switchport") {
      const selector = lines
        .slice(0, i)
        .reverse()
        .find((t) => t.startsWith("interface ") || t === "exit");
      if (!selector?.startsWith("interface ")) return false;
      let selected = true,
        restored = false;
      for (const next of lines.slice(i + 1)) {
        if (next.startsWith("interface ") || next === "exit")
          selected = next === selector;
        if (selected && next.startsWith("ip address ")) restored = true;
      }
      if (!restored) return false;
    }
    if (line.startsWith("no ip helper-address ")) {
      const group = lines.slice(2, -1);
      const at = i - 2;
      const boundaries = group.map((l, k) =>
        /^interface |^exit$/.test(l) ? k : -1,
      );
      const start = Math.max(-1, ...boundaries.filter((k) => k < at));

      if (
        start < 0 ||
        !group[start].startsWith("interface ") ||
        !group
          .slice(start + 1, at)
          .some((t) => t.startsWith("ip helper-address ") && "no " + t !== line)
      )
        return false;
    }
  }
  return true;
}

export function validChoice(p: Packet, c: RepairChoice) {
  // One missing peer invalidates the whole multi-device fix.
  if (c.probe?.kind === "host") {
    const t = c.probe;
    return (
      !c.blocks.length &&
      p.devices.some(
        (d) => d.id === t.device && /^(终端|笔记本|打印机)$/.test(d.kind),
      ) &&
      [t.ip, t.mask, t.gateway].every(
        (x) => clean(x) && new RegExp("^" + ip + "$").test(x),
      ) &&
      t.ip !== t.gateway
    );
  }
  return (
    !!c.blocks.length &&
    c.blocks.length <= 8 &&
    c.blocks.every(
      (b) =>
        b.commands.length <= 48 &&
        runnable(p, b) &&
        b.commands.every(
          (s) =>
            !/^(?:(?:no )?ip address|no switchport)/.test(s) ||
            c.probe?.kind === "network",
        ),
    )
  );
}
export function optionsFor(
  p: Packet,
  plan: Remedy,
  addresses: Addresses,
  names?: Record<string, string>,
) {
  if (!p?.signals || !plan.context) return [];
  return [
    ...linkedChoices(p, plan, addresses, names),
    ...switchChoices(p, plan),
    ...routingChoices(p, plan, addresses),
  ].filter((c) => validChoice(p, c));
}
export function trustedAddresses(local?: Addresses) {
  return guideAddresses(Object.keys(local || {}), local);
}

export function verification(
  p: Packet,
  plan: Remedy,
  choice?: RepairChoice,
): GuideBlock[] {
  const { topic, ports, vlan } = plan.context || {};
  const candidates = choice?.verify?.length
    ? choice.verify
    : (() => {
        const checks = plan.commands || [];
        const ids = plan.devices.filter((d) => isIOS(p, d));
        if (topic === "helper" && vlan)
          return ids.slice(0, 2).map((device) => ({
            device,
            commands: ["show ip interface Vlan" + vlan, "show ip route"],
          }));
        if (
          topic === "backup" &&
          plan.context?.rule === "GRAPH-cut" &&
          ids[0]?.startsWith("SW")
        )
          return [
            {
              device: ids[0],
              commands: ["show interfaces trunk", "show spanning-tree"],
            },
          ];
        if (topic === "backup") return [];
        if (topic === "ip" && !checks.length)
          return ids.slice(0, 2).map((device) => ({
            device,
            commands: ["show ip interface brief"],
          }));
        if (!checks.length) return [];
        const count =
          topic &&
          ["network", "channel", "mutual", "trunk", "hsrp", "off"].includes(
            topic,
          )
            ? 2
            : 1;
        const endpoints =
          topic === "trunk" && ports?.length === 2
            ? ports.map((row) => row.device)
            : ids;
        return endpoints
          .slice(0, count)
          .map((device) => ({ device, commands: checks }));
      })();
  return candidates.filter(
    (b) =>
      isIOS(p, b.device) &&
      b.commands.length &&
      b.commands.every(
        (line) =>
          clean(line) &&
          /^show [a-z0-9./ -]+$/i.test(line) &&
          !/\b(?:IP|N)\d+/i.test(line),
      ),
  );
}
