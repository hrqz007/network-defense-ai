import { useMemo } from "react";
import {
  useProjectBook,
  currentFolder,
  saveLearning,
  setGuestLevel,
  type StudyLevel,
  type StudyRow,
} from "./projectMemory";
export const topics: [string, RegExp][] = [
  ["链路聚合", /链路聚合|端口聚合|EtherChannel|Port.channel|LACP|PAgP/i],
  [
    "备用线路",
    /备用线路|备用链路|备用上联|单线|断线|断开|拔掉|冗余|容错|备份线路|备用路径/,
  ],
  ["Trunk", /trunk|中继链路/i],
  ["DHCP", /DHCP|自动获[取得]|自动分配|地址池|租约/i],
  ["DNS", /DNS|域名解析/i],
  ["HSRP", /HSRP|虚拟网关|热备份/i],
  ["NAT", /\b(?:NAT|PAT)\b|地址转换|端口映射/i],
  ["OSPF", /OSPF/i],
  ["RIP", /\bRIP(?:v?2)?\b/i],
  ["ACL", /\bACL\b|访问控制列表/i],
  ["生成树", /STP|生成树/i],
  ["VPN", /\bVPN\b|IPsec/i],
  ["静态路由", /静态路由/],
  ["默认路由", /缺省路由|默认路由/],
  ["网络分层", /核心层|汇聚层|接入层|网络分层|拓扑分层|哪一?层|三层架构/],
  ["无线网络", /无线|Wi-Fi|SSID/i],
  ["子网掩码", /掩码|子网划分/],
  ["默认网关", /网关/],
  ["VLAN", /vlan|虚拟局域网/i],
  ["IP 地址", /IP\s*(?:地址|规划)|网段|地址规划/i],
  ["网站访问", /网站|网页|HTTP/i],
  ["连通性测试", /\bping\b|连通性|能不能通|连不上|收不到回复/i],
  ["交换机", /交换机/],
  ["路由器", /路由器/],
  ["服务器", /服务器/],
];
export function skillOf(text: string) {
  const scores = topics
    .map(([name, re], idx) => ({ name, idx, start: text.search(re) }))
    .filter((t) => t.start >= 0);
  // Prefer specific technologies to incidental equipment mentioned in a question.
  const generic = (t: {name: string}) => Number(["交换机", "路由器", "服务器"].includes(t.name));
  return scores.sort(
    (a, b) =>
      generic(a) - generic(b) ||
      a.start - b.start ||
      a.idx - b.idx,
  )[0]?.name;
}
type Result = "help" | "new" | "guided" | "independent" | "seen";
export function noteLearning(text: string, result: Result, eventId = "") {
  const topic = skillOf(text || "");
  if (!topic) return;
  // A short idempotency token lets re-opened sessions skip duplicate progress.
  let token = "";
  if (eventId) {
    let n = 0;
    for (const c of eventId + "." + result)
      n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0;
    token = n.toString(16);
  }
  return saveLearning({ topic, result, token });
}
export function useStudentLearning() {
  const book = useProjectBook(),
    folder = currentFolder(book);
  const data = folder?.learning;
  return useMemo(() => {
    const entries = Object.entries(data?.entries || {}).sort(
      (a, b) => b[1].at - a[1].at,
    );
    const withStatus = (status: StudyRow["status"][]) =>
      entries
        .filter(([, v]) => status.includes(v.status))
        .map(([k]) => k)
        .slice(0, 6);
    return {
      level: data?.level || book.guestLevel || "入门",
      entries,
      needs: withStatus(["new", "help", "guided", "practice"]),
      known: withStatus(["independent", "understand"]),
      persistent: !!folder,
    };
  }, [data, folder, book.guestLevel]);
}
export function chooseLevel(level: StudyLevel) {
  if (currentFolder()) return saveLearning({ result: "level", level });
  setGuestLevel(level);
}
