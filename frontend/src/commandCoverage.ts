export const coverageLabels = {
  identity: "账户与认证",
  vpn: "VPN",
  telephony: "IP 电话",
  platform: "平台设置",
  ospfv3: "OSPFv3",
  qos: "QoS",
  other: "其他",
} as const;

function count(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 1800000
  )
    throw new Error("无效的仿真计数");
  return value;
}

export function commandCoverage(c: Record<string, unknown>, total: number) {
  const counts = Object.fromEntries(
    Object.keys(coverageLabels).map((k) => [k, count(c[k])]),
  ) as Record<keyof typeof coverageLabels, number>;
  if (Object.values(counts).reduce((sum, n) => sum + n, 0) !== total)
    throw new Error("未模拟命令分类与总数不符");
  return { ...counts, cefOff: count(c.cefOff), pvstIdle: count(c.pvstIdle) };
}
