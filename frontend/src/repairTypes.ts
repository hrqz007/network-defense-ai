import type { GuideBlock } from "./guideDisplay";

// Only the locally rendered plan can resolve an alias to its actual value.
export type RepairProbe =
  | {
      kind: "service";
      topic: string;
      devices: string[];
      ports: { device: string; port: string }[];
      vlan?: number;
    }
  | { kind: "mutual"; router: string; branch: string }
  | {
      kind: "network";
      pairs: {
        a: string;
        pa: string;
        b: string;
        pb: string;
        ipA: string;
        ipB: string;
      }[];
    }
  | { kind: "host"; device: string; ip: string; mask: string; gateway: string }
  | {
      kind: "backup";
      device: string;
      port: string;
      peer: string;
      remote: string;
      gateway: string;
      vlan: number;
      sources: string[];
    };
export type RepairResult = {
  passed: boolean;
  reason: string;
  metrics: {
    label: string;
    before: number;
    after: number;
    total: number;
    lower?: boolean;
  }[];
  mapped?: number;
  lines?: number;
};
export type RepairScope = {
  trial?: Extract<RepairProbe, { kind: "backup" }>;
  topic: string;
  rule?: string;
  ports?: { device: string; port: string }[];
  vlan?: number;
  net?: string;
  target?: string;
  gateway?: string;
  exitPolicy?: string;
};
export type RepairChoice = {
  probe?: RepairProbe;
  label: string;
  condition: string;
  blocks: GuideBlock[];
  verify?: GuideBlock[];
};
