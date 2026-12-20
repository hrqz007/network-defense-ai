"""Course evidence from disposable copies. No credentials or policy names."""

from typing import Literal

from pydantic import Field, model_validator

from .proof import Device, Port, Strict


class RadiusTrial(Strict):
    device: Device
    list: int = Field(ge=1, le=2048)
    server: Device | None = None
    boundary: Device | None = None
    entry: Literal["unused", "line", "vpn", "both"]
    path: Literal["roundtrip", "oneway", "unreached", "unknown", "limited"]
    service: Literal["ready", "off", "port", "client", "unknown"]
    users: bool
    local: bool
    fallback: bool
    accept: Literal["permit", "untested"]
    reject: Literal["deny", "untested"]
    timeout: Literal["local", "empty", "deny", "untested"]

    @model_validator(mode="after")
    def validate_trial(self):
        if (
            self.accept == "permit"
            and not self.users
            or (
                (self.accept == "permit" or self.reject == "deny")
                and (
                    self.path != "roundtrip"
                    or self.service != "ready"
                    or not self.server
                    or self.entry == "unused"
                )
            )
        ):
            raise ValueError("合成认证决策缺少双向路径或入口依据")
        expected = ("local" if self.local else "empty") if self.fallback else "deny"
        if self.timeout not in ("untested", expected):
            raise ValueError("无响应分支与后备配置不一致")
        if self.path == "roundtrip" and not self.server:
            raise ValueError("认证路径缺少对端")
        return self


CipherName = Literal["aes128", "aes192", "aes256", "3des", "des", "unknown"]
HashName = Literal["sha1", "sha256", "sha384", "sha512", "md5", "unknown"]


class VpnProfile(Strict):
    ike: Literal["v1", "unknown"]
    cipher: CipherName
    auth: Literal["psk", "rsa", "unknown"]
    group: int = Field(ge=0, le=65535)
    hash: HashName
    esp: CipherName
    integrity: HashName


class PatControl(Strict):
    exempt: Literal["reply", "limited", "other"]
    restored: Literal["translated", "other"]


class MissingFilter(Strict):
    device: Device
    port: Port
    direction: Literal["in", "out"]


class InsideProbe(Strict):
    missingFilter: MissingFilter | None = None
    patControl: PatControl | None = None
    target: Device
    kind: Literal["server", "host"]
    state: Literal[
        "reply",
        "no-route",
        "via-wan",
        "blocked",
        "return",
        "timeout",
        "translated",
        "limited",
    ]
    sent: int = Field(ge=0, le=2)
    arrived: int = Field(ge=0, le=2)
    replies: int = Field(ge=0, le=1)
    replySeq: int | None = Field(default=None, ge=1, le=2)
    nonce: str = Field(pattern=r"^[0-9a-f]{32}$")
    echo: str | None = Field(default=None, pattern=r"^[0-9a-f]{32}$")

    @model_validator(mode="after")
    def matching_echo(self):
        if self.missingFilter and (
            self.state == "reply"
            or not self.missingFilter.device.startswith(("R", "SW"))
        ):
            raise ValueError("缺失访问控制依据的路径不能标记为已核实")
        if self.patControl and self.state != "translated":
            raise ValueError("缺少回包改写依据")
        if (self.replies and (not self.replySeq or self.replySeq > self.sent)) or (
            not self.replies and self.replySeq is not None
        ):
            raise ValueError("回包序号与探测次数不一致")
        if not self.target.startswith("SRV" if self.kind == "server" else "PC"):
            raise ValueError("内网目标类型不一致")
        if (
            not self.replies <= self.arrived <= self.sent
            or (
                self.replies > 0
                and (self.echo != self.nonce or self.state not in ("reply", "limited"))
            )
            or (not self.replies and (self.echo is not None or self.state == "reply"))
        ):
            raise ValueError("内网回包标记与收发观测不一致")
        if self.state in ("return", "translated") and not self.arrived:
            raise ValueError("未观察到目标收到请求")
        return self


class InsidePath(Strict):
    capacity: int = Field(ge=1, le=65536)
    slot: int = Field(ge=0, le=65535)
    prefix: int = Field(ge=0, le=32)
    probes: list[InsideProbe] = Field(max_length=3)

    @model_validator(mode="after")
    def check_pool(self):
        if self.slot >= self.capacity:
            raise ValueError("分配位置超出可用地址池")
        if len({p.target for p in self.probes}) != len(self.probes) or len(
            {p.nonce for p in self.probes}
        ) != len(self.probes):
            raise ValueError("内网设备或试验标记重复")
        return self


class VpnTrial(Strict):
    inside: InsidePath | None = None
    profile: VpnProfile | None = None
    device: Device
    sequence: int = Field(ge=1, le=65535)
    kind: Literal["remote", "site", "dynamic"]
    applied: bool
    ready: bool
    port: Port | None = None
    peer: Device | None = None
    acl: Literal["ok", "missing", "absent", "unknown"]
    transforms: bool
    aaa: bool
    pool: bool
    state: Literal[
        "draft",
        "down",
        "incomplete",
        "no-peer",
        "no-client",
        "unreachable",
        "indeterminate",
        "matched",
    ]
    path: bool
    loginList: int | None = Field(default=None, ge=1, le=2048)
    trials: list[int] = Field(max_length=3)
    control: list[int] = Field(max_length=3)
    gated: list[int] | None = Field(default=None, min_length=3, max_length=3)

    @model_validator(mode="after")
    def validate_trial(self):
        if self.inside and (
            not self.applied
            or self.kind != "remote"
            or not self.port
            or self.state != "no-client"
            or not self.gated
            or self.gated[0] != 1
            or self.trials != [1, 0, 1]
            or any(self.control)
        ):
            raise ValueError("内网探测缺少已授权的远程入口")
        if self.profile and (not self.applied or self.kind != "remote"):
            raise ValueError("协议样本必须属于在用远程入口")
        if (self.ready or self.path) and not self.applied:
            raise ValueError("未应用的策略不能作为在用出口")
        if (
            self.state == "no-client"
            and self.kind != "remote"
            or self.applied
            and self.state == "draft"
        ):
            raise ValueError("VPN 入口类型不符")
        if self.state == "matched" and (
            not self.peer or self.kind != "site" or not self.trials
        ):
            raise ValueError("双端样本不完整")
        if (self.trials or self.control) and (
            len(self.trials) != 3
            or len(self.control) != 3
            or any(z not in (0, 1) for z in (*self.trials, *self.control))
            or not self.ready
            or not self.path
            or not self.transforms
            or self.state not in ("matched", "no-client", "indeterminate")
            or self.kind == "dynamic"
            or not self.peer
            or self.kind == "remote"
            and not (self.pool and self.aaa)
            or self.kind == "site"
            and self.acl != "ok"
        ):
            raise ValueError("策略对照与配置状态不一致")
        if self.gated is not None and (
            self.kind != "remote" or not self.trials or not self.loginList
        ):
            raise ValueError("缺少关联的远程接入样本")
        return self


class AccessEvidence(Strict):
    limited: bool
    radius: list[RadiusTrial] = Field(max_length=12)
    vpn: list[VpnTrial] = Field(max_length=12)

    @model_validator(mode="after")
    def consistency(self):
        by_list = {(r.device, r.list): r for r in self.radius}
        if len(by_list) != len(self.radius) or not (
            self.radius or self.vpn or self.limited
        ):
            raise ValueError("认证观测重复或对照为空")
        for v in self.vpn:
            if v.gated is None:
                continue
            r = by_list.get((v.device, v.loginList))
            if not r or r.entry not in ("vpn", "both"):
                raise ValueError("不能跨设备关联认证列表")
            expected = [
                v.trials[0] if r.accept == "permit" else -1,
                0 if r.reject == "deny" else -1,
                0 if r.timeout in ("empty", "deny") else -1,
            ]
            if v.gated != expected:
                raise ValueError("认证分支与远程接入对照不一致")
        return self

    def check_ids(self, ids):
        for r in [*self.radius, *self.vpn]:
            if r.device not in ids or not r.device.startswith(("R", "SW")):
                raise ValueError("接入设备不属于工程")
            if (
                isinstance(r, VpnTrial)
                and r.inside
                and any(
                    p.target not in ids
                    or p.target in (r.peer, r.device)
                    or p.missingFilter
                    and p.missingFilter.device not in ids
                    for p in r.inside.probes
                )
            ):
                raise ValueError("内网探测目标不属于本工程")
            for key, prefix in (("server", "SRV"), ("boundary", "FW"), ("peer", "")):
                peer = getattr(r, key, None)
                if peer and (
                    peer not in ids or peer == r.device or not peer.startswith(prefix)
                ):
                    raise ValueError("接入对端不匹配")


def card(
    rule,
    area,
    title,
    devices,
    evidence,
    impact,
    step,
    question,
    commands,
    items,
    status="待补测",
):
    return {
        "rule": rule,
        "area": area,
        "origin": "独立仿真",
        "level": "待验证",
        "title": title,
        "devices": list(dict.fromkeys(d for d in devices if d)),
        "evidence": evidence,
        "impact": impact,
        "advice": step,
        "verify": (
            f"在 {devices[0]} 执行 " + "、".join(commands) + "。" if commands else ""
        )
        + step,
        "study": {
            "status": status,
            "commands": commands,
            "items": items,
            "question": question,
        },
    }


def radius_finding(r):
    d = r.device
    path = {
        "roundtrip": "仿真请求和应答均到达",
        "oneway": "仿真请求已到，未见回包",
        "unreached": "仿真未观察到请求到达",
        "limited": "路径超出模型范围",
        "unknown": "路径证据不足",
    }[r.path]
    gate = {
        "ready": "服务、端口和来源匹配",
        "off": "服务未开启",
        "port": "端口不一致",
        "client": "未匹配已登记的请求来源",
        "unknown": "服务端证据不足",
    }[r.service]
    fail = {
        "empty": "转本地，未见账户",
        "local": "转本地，账户有效性待核实",
        "deny": "无本地后备",
        "untested": "未完成对照",
    }[r.timeout]
    path_name = " → ".join(i for i in [d, r.boundary, r.server] if i)
    if r.entry == "unused":
        path = "未见入口引用此列表"
    elif r.path == "unreached":
        path_name = "从 " + d + " 到 " + (r.server or "认证服务器")
    step = "先按同一入口核对服务端登记的来源、端口和应答记录。"
    if r.entry == "unused":
        step = "先确认哪个登录入口或 VPN 策略引用了此列表。"
    elif r.service in ("off", "port", "client"):
        step = {
            "off": "先在认证服务器核对 AAA 服务开关。",
            "port": "对照路由器和服务器配置的认证端口。",
            "client": "在服务器核对登记的客户端与请求的实际来源接口。",
        }[r.service]
    elif r.timeout == "empty" and r.path == "roundtrip":
        step = (
            f"在 {d} 的副本核对本地后备账户。当前未见该账户，服务器超时时可能无法登录。"
        )
    elif r.path == "oneway":
        step = "从服务器网关沿原路核对返回路径和中间设备的放行规则。"
    elif r.path == "roundtrip" and not r.users:
        step = "先核对服务端是否有可供该入口使用的实验账户。"
    elif r.path == "roundtrip":
        step = "对照一次授权实验的请求和应答记录，区分拒绝与超时。"
    decision = "明确拒绝时不回退。" if r.reject == "deny" else "允许、拒绝分支待补测。"
    evidence = f"{path_name}，{path}，{gate}。{decision}模拟无响应时{fail}。"
    finding = card(
        "ACCESS-RADIUS",
        "AAA",
        f"{d} · AAA / RADIUS · 列表 {r.list}",
        [d, r.boundary, r.server],
        evidence,
        "真实登录还需核对客户端和认证服务器的记录。",
        step,
        "服务器明确拒绝时，会改用本地账户吗？",
        ["show ip route"]
        if r.path in ("unreached", "oneway") and r.service in ("ready", "unknown")
        else [],
        [
            ["模拟允许", "策略放行" if r.accept == "permit" else "未验证"],
            ["明确拒绝", "拒绝，不回退" if r.reject == "deny" else "未验证"],
            ["无响应", fail],
        ],
        "有仿真样本" if r.accept == "permit" else "待补测",
    )

    finding["study"]["headline"] = f"{path_name}，{path}，{gate}。"
    return finding


def vpn_finding(v):
    remote = v.kind == "remote"
    d = v.device
    title = {"remote": "远程接入", "site": "站点互联", "dynamic": "动态策略"}[v.kind]
    label = f"{d} · {title} · 策略 {v.sequence}"
    outlet = f"{d} {v.port or '出口'}"
    question = "怎样确认业务流量真的经过 VPN？"
    boundary = "策略命中和链路可达都不能证明真实 IPSec 隧道已建立。"
    commands = ["show crypto map"]
    detail = []
    draft = v.state == "draft"
    status = "待补测"
    if draft:
        evidence = f"{d} 的策略 {v.sequence} 未见接口应用。" + (
            "该策略的 ACL 未匹配到定义。" if v.acl == "missing" else ""
        )
        step = "先确认这条策略是否计划使用，再核对它的接口和选流范围。"
        boundary = "未应用的策略不作为在用 VPN 的故障证据。"
        question = "只写了映射策略，接口还需要做什么？"
        status = "未见应用"
    elif v.trials:
        commands = ["show crypto isakmp sa", "show crypto ipsec sa"]
        hits = " → ".join(map(str, v.trials))
        status = "有仿真样本"
        describe = "远程接入地址分配" if remote else "双端选流"
        detail = [
            ["原策略", str(v.trials[0]) + " / 1"],
            ["移除映射", str(v.trials[1]) + " / 1"],
            ["恢复映射", str(v.trials[2]) + " / 1"],
        ]
        evidence = f"{outlet} 的{describe}命中次数为 {hits}。"
        if v.control == [0, 0, 0]:
            evidence += "对照请求均未命中。"
        else:
            evidence += "对照请求也有命中，需复查范围。"
        if remote:
            evidence += "按模拟许可试算，未验证真实客户端。"
        step = "在实验副本发起一次受保护的访问，比较同一会话前后的封装与解封装计数。"
        if v.trials != [1, 0, 1] or any(v.control):
            step = (
                "先核对地址池可用性和客户端组匹配。"
                if remote
                else "核对两端选流范围、路由和映射是否匹配。"
            )
    else:
        status = "需复核"
        msg = {
            "down": "出口未处于工作状态",
            "incomplete": "入口条件不齐",
            "no-peer": "未匹配双端策略",
            "no-client": "缺少客户端对照",
            "unreachable": "底层路径未观察到回包",
            "indeterminate": "证据不足，暂未完成策略对照",
        }.get(v.state, "缺少完整对照")
        gaps = []
        if v.acl == "missing":
            gaps.append("选流 ACL")
        if not v.transforms:
            gaps.append("转换集")
        if remote and not v.aaa:
            gaps.append("认证列表")
        if remote and not v.pool:
            gaps.append("客户端地址池")
        evidence = f"{outlet} 策略 {v.sequence}，{msg}。"
        if v.state == "incomplete" and gaps:
            evidence += "请核对" + "、".join(gaps) + "。"
        step = "先确认出口工作状态，再检查策略、对端及业务范围。"
        if v.state == "down":
            commands = ["show ip interface brief"]
        if v.state == "unreachable":
            commands = ["show ip route"]
    dv = [d, v.peer] if not draft and not remote else [d]
    finding = card(
        "ACCESS-DRAFT" if draft else "ACCESS-IPSEC",
        "VPN",
        label,
        dv,
        evidence,
        boundary,
        step,
        question,
        commands,
        detail,
        status,
    )
    meta = finding["study"]
    if v.gated is not None:
        meta["gate"] = [["未判定", "未分配", "已分配"][n + 1] for n in v.gated]
        finding["evidence"] += (
            "模拟允许、拒绝、超时依次为" + "、".join(meta["gate"]) + "。"
        )
    if v.trials:
        meta["headline"] = (
            f"{outlet} 在模拟许可下能分配地址，实际隧道仍待核实。"
            if remote and v.trials == [1, 0, 1] and not any(v.control)
            else f"{outlet} 的{describe}对照结果"
        )
        meta["control"] = (
            "对照请求均未命中。"
            if not any(v.control)
            else "对照请求也有命中，需复查范围。"
        )
        meta["caption"] = (
            "假定获准后分配地址，每阶段 1 次" if remote else "双端选流，每阶段 1 次"
        )
    return finding


def findings(s, signals, net=None, snapshots=()):
    from . import protocol_lab

    if not getattr(s, "access", None):
        return []
    rows = [radius_finding(r) for r in s.access.radius]
    rows.extend(
        vpn_finding(v) for v in sorted(s.access.vpn, key=lambda z: not z.applied)
    )
    protocol_lab.attach(s, rows, net, snapshots)
    for f in rows:
        if f["rule"] == "ACCESS-DRAFT":
            continue
        code = "X8" if f["rule"] == "ACCESS-RADIUS" else "X10"
        ref = next(
            (
                item.source
                for item in signals
                if item.lesson == code
                and (item.term == "AAA" if code == "X8" else item.term == "IPSec")
            ),
            None,
        )
        if ref:
            f["study"]["report"] = ref
    return rows


def overclaim(text):
    import re

    return bool(
        text
        and re.search(
            r"(?:认证|登录|授权|接入|隧道|VPN|IPSec|RADIUS|后备|IKE|ESP|用户|账号).{0,14}(?:已建立|已经建立|通过|已连|成功|已通|已完成|已协商|已加密|双向正常|已生效|已验证|可用|正常|一定失败|必然失败|已断开|生效了)|"
            r"(?:成功|确认|证明|已完成|验证了).{0,14}(?:登录|认证|隧道|VPN|授权|接入)|"
            r"(?:拒绝|reject).{0,8}(?:自动|可以|应当|应|改用|转到|会).{0,6}(?:本地|后备)|(?:提供|上传|粘贴|发给我).{0,5}(?:密码|口令|密钥)",
            str(text),
            re.IGNORECASE,
        )
    )
