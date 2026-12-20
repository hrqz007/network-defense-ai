"""Compare IOS IPv4 packet filtering intent with device-local list references."""

from collections import defaultdict

VERIFY = (
    "用 show ip interface 核对流量经过的接口和方向。"
    "分别测试应允许和应拒绝的访问，"
    "用 show access-lists 对比测试前后的规则命中。"
)
IMPACT = "访问成功可能是没有经过过滤，访问失败也可能是路由或服务异常。"
KIND = {"standard": "标准 ACL", "extended": "扩展 ACL", "unknown": "命名 ACL"}


def _name(row):
    return KIND[row.kind] + (" " + row.number if row.number else "")


def _position(binding):
    return binding.port + (" 入方向" if binding.direction == "in" else " 出方向")


def _locations(row):
    spots = [_position(b) for b in row.bindings]
    return "、".join(spots[:2]) + (f"等 {len(spots)} 处" if len(spots) > 2 else "")


def review(x, existing):
    """One compact item per device and discrepancy, never equate a ping to a hit."""
    net = x.packet
    if not net:
        return []
    explicit = "ACL" in x.targets
    reported = any(
        c.token == "ACL" and c.assertion in ("设计", "声称成功") for c in x.claims
    )
    lists = net.signals.filters
    bound = any(row.bindings for row in lists)
    ready = {p.device for p in net.signals.checks if p.complete and not p.other}
    seen = {(f["rule"], d) for f in existing for d in f.get("devices", [])}
    devices = defaultdict(list)
    for row in lists:
        devices[row.device].append(row)
    items = []

    def add(code, d, title, evidence, advice, risk=False, verify=VERIFY):
        rule = "LEARN-ACL-" + code
        if (rule, d) in seen:
            return
        seen.add((rule, d))
        items.append(
            {
                "rule": rule,
                "area": "访问控制",
                "devices": [d] if d else [],
                "title": (d + " · " if d else "") + title,
                "level": "风险" if risk else "待验证",
                "evidence": evidence,
                "impact": IMPACT,
                "advice": advice,
                "verify": verify,
            }
        )

    for d, rows in devices.items():
        missing = [r for r in rows if r.bindings and not (r.permit or r.deny)]
        loose = [
            r
            for r in rows
            if r.defined
            and not r.bindings
            and not r.nat
            and not r.other
            and (explicit or reported or r.deny)
        ]
        applied = [r for r in rows if r.bindings and (r.permit or r.deny)]
        if missing:
            row = missing[0]
            examples = "、".join(f"{_locations(r)}引用{_name(r)}" for r in missing[:2])
            others = f"，共 {len(missing)} 个列表" if len(missing) > 2 else ""
            note = "未读到本机对应规则。"
            # Never match the same identifier across different devices or
            # silently suggest binding another list just because it exists.
            if loose:
                note += f"本机另有{_name(loose[0])}，需核对引用是否一致。"
            add(
                "MISSING",
                d,
                f"{_name(row)} 引用与本机定义待核对",
                examples + others + "。" + note,
                f"先在 {d} 执行 show ip interface 核对绑定方向，再用 show access-lists 查{_position(row.bindings[0])}引用的编号或名称。",
                d in ready and not row.partial,
            )
        if loose and not missing:
            row = loose[0]
            add(
                "UNBOUND",
                d,
                f"{_name(row)} 未见接口引用",
                f"本机读取到 {_name(row)}，未找到它的接口过滤绑定。",
                "先确认这张表是否用于业务过滤，再查请求经过的接口及进出方向。仅作流量选择的表不必挂到接口。",
                explicit and not bound and d in ready and not row.partial,
            )
        if not applied:
            continue
        row = max(applied, key=lambda r: (r.shadow, r.icmpOnly))
        note = (
            f"{_locations(row)}引用{_name(row)}，"
            f"读到 {row.permit} 条允许、{row.deny} 条拒绝。"
        )
        if row.shadow:
            add(
                "SHADOW",
                d,
                f"{_name(row)} 后续规则可能被遮挡",
                note + "前面已有匹配所有流量的规则，后面才有相反动作。",
                "按顺序找出第一条会匹配该请求的规则，再核对它的命中变化。",
                d in ready,
            )
        elif not missing and not loose:
            if row.icmpOnly:
                note += "读到的显式拒绝仅针对 ICMP，另有允许全部 IP 的规则。"
                advice = "若要限制网页访问，请实际测试目标网页。ping 只核对 ICMP。"
            else:
                advice = (
                    "按请求经过的方向核对接口。入方向指进入该设备，出方向指离开该设备。"
                )
            if row.partial:
                note += "只读取到部分配置。"
            add("CHECK", d, f"{_name(row)} 需核对允许和拒绝两组访问", note, advice)
    if explicit and not bound and not items:
        nat = next((row for row in lists if row.nat), None)
        note = "选择了接口访问控制，未读到可定位的 IPv4 接口过滤配置。"
        if nat:
            note += f"{_name(nat)} 用来选择要做 NAT 的流量，不能据此确认接口过滤。"
        add(
            "TARGET",
            nat.device if nat else "",
            "接口 ACL 需要独立核验",
            note,
            "先说明谁应访问哪个服务、谁应受限，再找这两次请求经过的接口。",
        )
    return items
