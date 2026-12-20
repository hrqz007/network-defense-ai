"""Trace a saved host configuration to its access VLAN, gateway and DHCP candidates.

The input is entirely pseudonymized. A path here is compatible with saved
configuration, not evidence of an active link, STP forwarding or a DHCP lease.
"""

import heapq
import re
from collections import defaultdict
from functools import lru_cache


@lru_cache(maxsize=1024)
def allows(spec, vlan):
    if spec in ("", "all"):
        return True
    if spec == "none":
        return False
    for part in spec.split(","):
        a, _, b = part.partition("-")
        if int(a) <= vlan <= int(b or a):
            return True
    return False


def access_vl(mode):
    return int(mode[5:]) if mode.startswith("VLAN ") else None


class Fabric:
    """Prefer explicit VLAN-compatible paths over shortcuts with missing settings."""

    def __init__(self, net):
        sig = net.signals
        self.ports = {(p.device, p.port.lower()): p for p in sig.ports}
        self.settings = {(p.device, p.port.lower()): p for p in sig.switchports}
        self.edges = defaultdict(list)
        self.ends = defaultdict(list)
        self.hosts = defaultdict(list)
        self.gateways = defaultdict(list)
        self.owners = defaultdict(set)
        self.pools = defaultdict(list)
        self.cache = {}
        self.kinds = {d.id: d.kind for d in net.devices}
        for h in sig.hosts:
            self.hosts[h.device].append(h)
        for p in sig.ports:
            if p.isolated or p.shutdown or not p.address:
                continue
            self.owners[p.device].add(p.address)
            vid = re.fullmatch(r"Vlan(\d+)", p.port, re.IGNORECASE)
            if (
                vid
                and p.net
                and p.device.startswith("SW")
                and not p.badMask
                and not p.boundary
            ):
                self.gateways[int(vid[1])].append(p)
        for pool in sig.pools:
            if pool.net and pool.enabled is not False:
                self.pools[pool.net].append(pool)
        for c in net.cables:
            for a, pa, ma, b, pb, mb in (
                (c.a, c.pa, c.ma, c.b, c.pb, c.mb),
                (c.b, c.pb, c.mb, c.a, c.pa, c.ma),
            ):
                if a.startswith(("PC", "SRV", "AP")):
                    self.ends[a].append((b, pb, mb))
                if a.startswith("SW") and b.startswith("SW"):
                    self.edges[a].append(
                        (b, pa, pb, self.policy(a, pa, ma), self.policy(b, pb, mb))
                    )

    def policy(self, d, port, mode):
        key = (d, port.lower())
        p = self.ports.get(key)
        keys = [key]
        if p and p.group:
            keys.append((d, "port-channel" + str(p.group)))
        ports = [self.ports[k] for k in keys if k in self.ports]
        rules = [self.settings[k] for k in keys if k in self.settings]
        inactive = any(
            q.shutdown or q.setting == "三层口" or q.address or q.isolated
            for q in ports
        ) or any(q.shutdown for q in rules)
        modes = {q.setting for q in ports if q.setting}
        if mode:
            modes.add(mode)
        if any(q.trunk for q in rules):
            modes.add("Trunk")
        trunk = "Trunk" in modes
        vids = {access_vl(m) for m in modes if access_vl(m)}
        if len(vids) > 1 or trunk and (vids or "Access" in modes):
            inactive = True
        return (
            inactive,
            trunk,
            next(iter(vids), None),
            tuple(q.allowed for q in rules),
            {q.native for q in rules if q.native},
        )

    def attachment(self, device):
        if len(self.ends[device]) != 1 or len(self.hosts[device]) > 1:
            return "", "", None
        sw, port, mode = self.ends[device][0]
        if not sw.startswith("SW"):
            return "", "", None
        down, trunk, vid, _, _ = self.policy(sw, port, mode)
        return sw, port, None if down or trunk else vid

    def tree(self, sw, vid):
        if (sw, vid) in self.cache:
            return self.cache[sw, vid]
        best = {sw: (0, 0)}
        prev = {}
        pending = [(0, 0, sw)]
        while pending:
            unknown, length, node = heapq.heappop(pending)
            if best[node] != (unknown, length):
                continue
            for dest, pa, pb, left, right in self.edges[node]:
                if any(
                    down
                    or (access and access != vid)
                    or (trunk and any(not allows(spec, vid) for spec in specs))
                    for down, trunk, access, specs, _ in (left, right)
                ):
                    continue
                trunks = left[1] and right[1]
                native = left[4] | right[4]
                if trunks and len(native) > 1 and vid in native:
                    continue
                explicit = trunks or left[2] == right[2] == vid
                if trunks and vid in native and left[4] != right[4]:
                    explicit = False
                cost = (unknown + int(not explicit), length + 1)
                if dest in best and best[dest] <= cost:
                    continue
                best[dest] = cost
                mode = (
                    (
                        (
                            "Trunk，放行待查"
                            if not left[3]
                            or not right[3]
                            or not all(left[3] + right[3])
                            else "Trunk，已读列表允许"
                        )
                        if trunks
                        else "同 VLAN 接入口"
                    )
                    if explicit
                    else "端口模式或放行待核"
                )
                prev[dest] = (node, f"{node} {pa} ↔ {dest} {pb}（{mode}）")
                heapq.heappush(pending, (*cost, dest))
        self.cache[sw, vid] = (best, prev)
        return best, prev

    def branch(self, device, dest, vid):
        sw, _, access = self.attachment(device)
        if not sw or access != vid:
            return [], [], False
        best, prev = self.tree(sw, vid)
        if dest not in best:
            return [], [], False
        route = [dest]
        links = []
        while route[-1] in prev:
            node, link = prev[route[-1]]
            links.append(link)
            route.append(node)
        return [device, *reversed(route)], links[::-1], not best[dest][0]

    def pool_sources(self, vid, gateways):
        # Same subnet alone is insufficient. Require local IOS service, a
        # relay to the provider's address, or a Server on this access VLAN.
        sources = {}
        for g in gateways:
            for pool in self.pools[g.net]:
                if pool.type == "IOS" and pool.device == g.device:
                    sources[pool.device] = "本机"
                elif self.owners[pool.device].intersection(g.helpers):
                    sources[pool.device] = "中继指向"
                elif (
                    pool.type == "Server" and self.branch(pool.device, g.device, vid)[2]
                ):
                    sources[pool.device] = "同 VLAN 服务器"
        return sources


def analyze(net, findings, add):
    fabric = Fabric(net)
    out = []
    examples = set()
    for dev, adapters in list(fabric.hosts.items()):
        h = adapters[0]
        sw, port, vid = fabric.attachment(dev)
        multi = len(adapters) > 1 or len(fabric.ends[dev]) > 1
        path = {
            "device": dev,
            "switch": sw,
            "port": port,
            "vlan": vid,
            "address": "" if multi else h.address,
            "net": "" if multi else h.net,
            "gateway": "" if multi else h.gateway,
            "dhcp": None if multi else h.dhcp,
            "hops": [],
            "links": [],
            "candidates": [],
            "pools": [],
            "evidence": "",
            "status": "待核对",
        }
        out.append(path)
        if multi:
            reason = f"{dev} 有 {len(adapters)} 条接口取址记录、{len(fabric.ends[dev])} 条有线连接。无法唯一对应当前使用的接口、接入 VLAN 与设备级默认网关。"
            path.update(status="多接口", evidence=reason)
            add(
                "PATH-MULTI",
                "待验证",
                "终端与网关",
                f"{dev} 需先确认实际出接口",
                reason,
                "备用网卡或无线接口的保存参数可能与当前业务无关。",
                "按当前接入方式逐个核对网卡，先确认活动接口，再比较其地址和网关。不要按另一网卡的掩码改网关。",
                "在终端网络设置中核对活动网卡、无线关联、取址方式与当前网关，再测试同一业务。",
                [dev],
            )
            continue
        kind = (
            "静态配置"
            if h.dhcp is False
            else "自动取址设置"
            if h.dhcp
            else "取址方式待核"
        )
        details = [
            f"{dev} {kind}，地址 {h.address or '未列出'} {h.net}，网关 {h.gateway or '未列出'}"
        ]
        if sw:
            details.append(
                f"接入 {sw} {port}"
                + (f" · VLAN {vid}" if vid else "，有效接入 VLAN 待核")
            )
        if not vid:
            if not sw:
                details.append("未定位唯一有线交换机接入口")
            path["evidence"] = "。".join(details) + "。"
            continue
        best, _ = fabric.tree(sw, vid)
        candidates = [p for p in fabric.gateways[vid] if p.device in best]

        def compare(p, h=h, best=best):
            return (
                best[p.device][0],
                h.gateway not in [p.address, *p.virtual],
                p.net != h.net,
                best[p.device][1],
            )

        candidates.sort(key=compare)
        if not candidates:
            path.update(
                hops=[dev, sw],
                evidence="。".join(details)
                + "。未沿候选交换路径定位同 VLAN 的三层接口，请核对中间端口、网关位置或子接口。",
            )
            continue
        g = candidates[0]
        route, links, explicit = fabric.branch(dev, g.device, vid)
        path.update(
            hops=route,
            links=links,
            candidates=[
                {
                    "device": p.device,
                    "port": p.port,
                    "net": p.net,
                    "address": p.address,
                    "virtual": p.virtual,
                }
                for p in candidates[:8]
            ],
        )
        if links:
            details.append(
                "候选上联 " + " → ".join(links[:4]) + (" 等" if len(links) > 4 else "")
            )
        details.append(
            f"同 VLAN 候选接口 {g.device} {g.port} 为 {g.address} {g.net}"
            + ("，虚拟地址 " + "、".join(g.virtual) if g.virtual else "")
        )
        if not explicit:
            details.append("沿途端口配置不完整，只能作为待核路径")
        nets = {p.net for p in candidates}
        unique = len(nets) == 1 and explicit
        if len(nets) > 1:
            details.append("候选接口涉及不同网段，暂不指定唯一网关")
        gw_seen = any(h.gateway in [p.address, *p.virtual] for p in candidates)
        if h.gateway and any(h.gateway in p.virtual for p in candidates):
            details.append("终端网关匹配 HSRP 虚拟地址，主备状态仍需验证")
        elif h.gateway and not gw_seen:
            details.append("未匹配相应接口或虚拟地址")
        comparable = unique and h.net and h.net.split("/")[1] == g.net.split("/")[1]
        if comparable and h.net != g.net:
            details.append(f"终端地址不属于 {g.net}")
        if comparable and h.gatewayNet and h.gatewayNet != g.net and not gw_seen:
            details.append(f"网关按该掩码归属 {h.gatewayNet}，不属于 {g.net}")
        sources = fabric.pool_sources(
            vid, [p for p in candidates if p.net == h.net and not best[p.device][0]]
        )
        path["pools"] = list(sources)[:8]
        if sources:
            details.append(
                "同网段 DHCP 候选池："
                + "、".join(f"{d}（{sources[d]}）" for d in path["pools"])
            )
            excluded = [d for d in sources if d in h.excludedBy]
            if excluded:
                details.append(
                    "该静态地址落在 " + "、".join(excluded) + " 已保存的排除范围内"
                )
            details.append(
                "静态设置不能作为 DHCP 租约证据"
                if h.dhcp is False
                else "需另查租约及实际应答来源"
            )
        text = "。".join(details) + "。"
        path["evidence"] = text
        devices = list(dict.fromkeys(route + path["pools"]))
        mismatch = unique and h.net and h.net != g.net
        ip_error = next(
            (f for f in findings if f["rule"] == "IP-03" and f["devices"] == [dev]),
            None,
        )
        if mismatch or ip_error:
            path["status"] = (
                "参数不符" if mismatch or h.gatewayOK is False else "网关待核对"
            )
            advice = f"先确认 {sw} {port} 应属哪个业务 VLAN，再按批准的地址表核对终端 IP、掩码和网关。"
            if unique:
                advice += f"若接入 VLAN {vid} 正确，核对 {g.net} 的可用地址及对应三层网关，使用 HSRP 时优先核对虚拟地址。不要把网关地址复用作终端自身地址。"
            verify = "先在接入交换机检查 show vlan brief 和接入口模式，跨交换机时核对 show interfaces trunk。查看网关的 show ip interface brief，对照终端设置，再测网关和跨网段业务。"
            if ip_error:
                ip_error.update(
                    evidence=ip_error["evidence"] + text,
                    advice=advice,
                    verify=verify,
                    devices=devices[:12],
                )
            else:
                add(
                    "PATH-VLAN",
                    "风险",
                    "终端与网关",
                    f"{dev} 地址段与 VLAN {vid} 的三层接口不同",
                    text,
                    "若该接口应为业务网关，终端的本地范围判断或跨网段访问可能受影响。",
                    advice,
                    verify,
                    devices,
                )
        elif unique and h.net and gw_seen:
            path["status"] = "保存参数对应"
        if sources and h.dhcp is False and unique and h.address and not mismatch:
            for provider in path["pools"]:
                if (provider, g.net) in examples:
                    continue
                examples.add((provider, g.net))
                add(
                    "PATH-STATIC",
                    "待验证",
                    "DHCP",
                    f"{dev} 的静态地址不能验证 {provider} 的 DHCP 池",
                    text,
                    "静态终端可以正常工作，仍不能证明同一 VLAN 的自动取址过程成功。",
                    "保留固定地址用途，核对排除范围。另用需要自动取址的测试终端，不要直接修改现有终端。",
                    "在工程副本中用同 VLAN 的 DHCP 客户端申请地址，核对租约、网关、DNS 与应答设备。IOS 池可用 show ip dhcp binding 检查。",
                    devices,
                )
    return out
