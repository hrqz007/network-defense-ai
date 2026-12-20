"""Bind isolated peers to one observed service, list and applied remote policy.

The serialized in-memory protocol traffic never goes on the wire. The OPL
reachability trial and the lab are separate experiments, not a shared socket.
"""

from . import proof
from .radius_lab import run_radius


def _radius(row, r, complete):
    result = run_radius(
        request_path=complete and r.path == "roundtrip" and r.entry != "unused",
        reply_path=r.path == "roundtrip",
        service_ready=r.service == "ready" and r.reject == "deny",
        users=r.users and r.accept == "permit",
    )
    ok = all(result.values())
    lab = {"status": "未完成认证对照", "details": []}
    row["study"]["lab"] = lab
    if (
        not complete
        or r.path != "roundtrip"
        or r.entry == "unused"
        or r.service != "ready"
    ):
        lab["status"] = "缺少完整双向路径或认证入口，未做报文实验"
    elif result["integrity"] and result["reject"] and result["timeout"]:
        lab.update(
            status="临时账号获准，错误凭据被拒绝"
            if ok
            else "未确认可用账户，只验证了拒绝分支",
            details=[
                "独立 RADIUS 报文实验采用临时 CHAP 账号与随机共享密钥。",
                "已核对响应、丢包和报文完整性。未测试原账号或原共享密钥。",
            ],
        )
    else:
        lab["details"].append("本机未完成报文校验，不能据此判断工程失败。")
    row["evidence"] += " 隔离实验：" + lab["status"] + "。"
    return ok


def _remote(v, profile, sample):
    if not sample["assigned"] or sample["quick"] != 3:
        return {"status": "客户端未获地址，未继续建立实验隧道", "details": []}
    targets = sample["targets"]
    ok = sum(t["verified"] for t in targets)
    seen = len(targets)
    line = f"内网抽测 {ok}/{seen} 台双向应答" if seen else "缺少合适的内网目标"
    names = {
        "aes128": "AES-128",
        "aes192": "AES-192",
        "aes256": "AES-256",
        "3des": "3DES",
        "sha1": "SHA-1",
        "sha256": "SHA-256",
    }
    h = names.get(profile.hash, "SHA-1（工程未注明，实验假设）")
    details = [
        f"IKEv1 主模式 6 条，快速模式 3 条。{names[profile.cipher]}，DH 组 {profile.group}，{h}。",
        f"XAUTH 4 条，Mode Config 2 条。使用临时账号和密钥，地址池共 {v.inside.capacity} 个候选，分配第 {v.inside.slot + 1} 个。",
        f"ESP 使用 {names[profile.esp]} 和 HMAC-{names[profile.integrity]}，发出 {sample['esp'][0]} 包，解封回包 {sample['esp'][1]} 个。",
        "浏览器用工程地址测试内网，协议端按同一地址池位置和探测标记，用匿名地址重放收发。拒绝、超时、空池均未放行。",
    ]
    for t in targets:
        check = t.get("patControl")
        if (
            check
            and check["restored"] == "translated"
            and check["exempt"] in ("reply", "limited")
        ):
            text = (
                "回包恢复匹配"
                if check["exempt"] == "reply"
                else "观察到原地址回包，但路径规则不完整"
            )
            details.append(
                f"{t['device']} 仅对这次回包临时跳过 PAT，{text}。恢复后再次被改写。"
            )
    return {
        "status": "模拟隧道已建立，" + line,
        "details": details,
        "counts": sample,
        "tested": seen,
        "passed": ok,
    }


def _present_remote(row, v, lab):
    study = row["study"]
    samples = lab["counts"]["targets"]
    failed = [t for t in samples if not t["verified"]]
    focus = next(
        (t for t in failed if t["state"] == "translated"), failed[0] if failed else None
    )
    reason = {
        "translated": "回包被 PAT 改写",
        "blocked": "流量被过滤规则拦截",
        "return": "请求已到达，未观察到匹配回包",
        "timeout": "未观察到请求到达",
        "no-route": "缺少到内网目标的路由",
        "via-wan": "去往目标的路由指向外网",
        "limited": "路径依据不足",
        "reply": "有匹配回包",
    }
    for t in samples:
        t["label"] = reason[t["state"]]
        if t["state"] == "translated" and not t.get("patControl"):
            t["label"] = "回包地址或标识发生变化"
    headline = f"{v.device} {v.port} · " + lab["status"]
    advice = "再用目标应用做一次业务测试。"
    if not samples:
        advice = "先核对内网主机是否有地址，以及网关能否查到对应的内网路由。"
    elif focus:
        device = focus["device"]
        why = focus["state"]
        advice = {
            "translated": f"检查 {v.device} 的 PAT 选流。让 {device} 回到 VPN 地址池的流量保留原地址，普通上网流量继续转换。",
            "blocked": f"沿 {v.device} 到 {device} 的路径核对 ICMP 的双向放行规则。",
            "return": f"检查 {device} 的默认网关和返回 VPN 地址池的路由。",
            "timeout": f"从 {v.device} 到 {device} 逐跳核对路由和访问控制。",
            "no-route": f"核对 {v.device} 到 {device} 所在网段的路由。",
            "via-wan": f"检查 {v.device} 到 {device} 的路由为何走向外网。",
            "limited": f"先核对 {device} 路径上的路由和访问控制，当前样本不足以下结论。",
        }[why]
        if why == "translated" and not focus.get("patControl"):
            advice = f"核对 {device} 返回 VPN 地址池时的地址和标识是否被转换。"
        if m := focus.get("missingFilter"):
            direction = "入向" if m["direction"] == "in" else "出向"
            advice += f" 请同时核对 {m['device']} {m['port']} 的{direction} ACL，模型未找到对应定义。"
    summary = "，".join(f"{t['device']} {t['label']}" for t in samples)
    study.update(
        headline=headline,
        commands=[],
        question="隧道协商完成后，为什么有些内网主机仍然无法应答？"
        if failed
        else "怎样区别隧道建立和内网可达？",
    )
    row.update(
        evidence=headline + "。" + (summary + "。" if summary else ""),
        impact="只验证本次模拟客户端的 ICMP 收发，未验证学生账号或业务服务。",
        advice=advice,
        verify="调整副本后重新导入，比较同一目标的往返结果。",
        devices=list(
            dict.fromkeys(
                [
                    *row["devices"],
                    *(t["device"] for t in samples),
                    *(
                        t["missingFilter"]["device"]
                        for t in samples
                        if t.get("missingFilter")
                    ),
                ]
            )
        ),
    )
    if any(t["state"] in ("translated", "blocked") for t in failed):
        row["level"] = "风险"


def _tunnel(v, radius, complete):
    def skip(message):
        return {"status": message, "details": []}

    if (
        not complete
        or v.state != "no-client"
        or not v.ready
        or not v.port
        or not v.path
        or not v.peer
    ):
        return skip("出口或路径依据不完整，未做隧道实验")
    if v.trials != [1, 0, 1] or v.control != [0, 0, 0]:
        return skip("策略对照不足，未做隧道实验")
    if not v.loginList or not radius or not v.gated or v.gated[0] != 1:
        return skip("关联的 RADIUS 许可未验证，未放行实验流量")
    p = v.profile
    try:
        from cryptography.exceptions import UnsupportedAlgorithm

        from . import ike_lab
    except ImportError:
        return skip("本机缺少协议实验组件，请检查运行环境")
    try:
        if not ike_lab.supported(p):
            return skip("协商参数缺失或超出实验范围，未替换算法")

        if v.inside is not None:
            from . import remote_lab

            return _remote(v, p, remote_lab.exercise(p, v.inside))

        # Backwards compatibility for old saved cases without a pool/path trial.
        # Re-authenticate in this exchange. A previously verified transport alone
        # must not admit an ESP packet if this session has no acceptance.
        def authorize():
            return radius and v.gated[0] == 1 and all(run_radius().values())

        sample = ike_lab.run_tunnel(p, authorize)
    except (ImportError, ValueError, OSError, RuntimeError, AttributeError):
        return skip("本机未完成协议实验，无法据此判断原工程")
    except UnsupportedAlgorithm:
        return skip("本机不支持该实验组合，未替换算法")
    if sample != {
        "main": 6,
        "quick": 3,
        "esp": [1, 1],
        "integrity": True,
        "replay": True,
    }:
        return skip("未取得完整的双向实验结果")
    names = {
        "aes128": "AES-128",
        "aes192": "AES-192",
        "aes256": "AES-256",
        "3des": "3DES",
        "sha1": "SHA-1",
        "sha256": "SHA-256",
    }
    h = names.get(p.hash, "SHA-1（工程未注明，实验假设）")
    return {
        "status": "模拟客户端完成 IKE 协商，ESP 往返各 1 包",
        "counts": sample,
        "details": [
            f"IKEv1 主模式 6 条，快速模式 3 条。{names[p.cipher]}，DH 组 {p.group}，{h}。",
            f"ESP 使用 {names[p.esp]} 和 HMAC-{names[p.integrity]}。双向解密一致，损坏包和重复包均被丢弃。",
            "仅用临时密钥和测试流量。实验以 RADIUS 结果控制放行，未复现原客户端的 XAUTH 和地址下发。",
        ],
    }


def attach(s, rows, net, snapshots):
    """No cross-device/list reuse, no student assertion derived from a lab."""
    complete = s.stable and not s.truncated and not s.access.limited and not s.limited
    permits = {}
    next_steps = {}
    for row, r in zip(rows, s.access.radius):
        permits[r.device, r.list] = _radius(row, r, complete)
        if r.path != "roundtrip" or r.service != "ready":
            next_steps[r.device, r.list] = row["advice"]
    trials = sorted(s.access.vpn, key=lambda v: not v.applied)
    for row, v in zip(rows[len(s.access.radius) :], trials, strict=True):
        if not v.applied:
            continue
        study = row["study"]
        if v.kind == "remote":
            lab = _tunnel(v, permits.get((v.device, v.loginList), False), complete)
            study["lab"] = lab
            row["evidence"] += " 隔离实验：" + lab["status"] + "。"
            if v.trials and (v.device, v.loginList) in next_steps:
                study["headline"] = (
                    f"{v.device} {v.port} 尚未验证认证往返，先检查 RADIUS。"
                )
                row["advice"] = next_steps[v.device, v.loginList]
                row["verify"] = row["advice"]
                study["commands"] = []
            if "tested" in lab:
                _present_remote(row, v, lab)
            elif lab.get("counts"):
                study["headline"] = (
                    f"{v.device} {v.port} 缺少原客户端的收发记录，暂不能确认 VPN 已建立。"
                )
                row["advice"] = "重新导入原工程，核对是否能取得地址池和内网目标样本。"
                row["verify"] = (
                    row["advice"] + " " + "、".join(study["commands"]) + "。"
                )
            if "tested" not in lab and v.trials:
                study["commands"] = []
                row["verify"] = row["advice"]
        runtime = (
            proof.vpn_result(net, snapshots, v.device, v.port)
            if net and snapshots
            else None
        )
        if runtime is None:
            continue
        ok, summary = runtime
        study.update(
            runtime=summary,
            status="双向计数增长" if ok else "记录待复核",
            headline=summary,
        )
        row.update(
            level="风险" if row["level"] == "风险" else ("合理" if ok else "待验证"),
            evidence=summary + " " + row["evidence"],
            impact="只核对所交记录，不能证明真实账号登录或其他业务都已连通。",
            advice="再核对受保护主机是否收到预期响应。"
            if ok
            else "用同一会话重新采集业务前后的两组命令输出。",
        )
        study["commands"] = ["show crypto isakmp sa", "show crypto ipsec sa"]
        row["verify"] = row["advice"] + (
            " " + "、".join(study["commands"]) + "。" if study["commands"] else ""
        )
