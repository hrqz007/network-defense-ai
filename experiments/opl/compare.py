"""Compare normalized, locally transcribed PT observations to a local worker record."""

from __future__ import annotations
from collections import Counter
import ipaddress
import re


def route_rows(text):
    """Each line must include source code, prefix and its own explicit next hop if applicable."""
    rows = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("Gateway of last resort"):
            continue
        row = re.fullmatch(
            r"([CSRODL])(\*)?\s*(E[12]|IA)?\s+([\d.]+/\d{1,2})\s+(.+)", line
        )
        if not row:
            raise ValueError("请展开简写的前缀和等价路由，每条记录一行。")
        code, _, subtype, dst, tail = row.groups()
        via = re.search(r"\bvia ([\d.]+)", tail)
        if not via and "directly connected" not in tail:
            raise ValueError("没有可核对的下一跳")
        if code == "L":
            continue
        rows.append(
            (
                code,
                str(ipaddress.IPv4Network(dst)),
                str(ipaddress.IPv4Address(via[1])) if via else "",
                subtype or "",
            )
        )
    if not rows:
        raise ValueError("没有可核对的路由")
    return rows


def compare_routes(observation: dict, sha256: str, device: str, pt_text: str) -> dict:
    if observation.get("sha256") != sha256 or not re.fullmatch("[a-f0-9]{64}", sha256):
        raise ValueError("工程哈希不一致")
    original = route_rows(pt_text)
    records = [t for t in observation["routes"] if t["device"] == device]
    if len(records) != 1:
        raise ValueError("设备缺失或无法唯一匹配")
    actual = [
        (r["code"], r["destination"], r["via"], r.get("subtype", ""))
        for r in records[0]["routes"]
        if r["code"] != "L"
    ]

    def compare(a, b):
        def n(items):
            return sum(items.values()) if isinstance(items, Counter) else len(items)

        return {
            "pt": n(a),
            "simulation": n(b),
            "matched": n(a & b),
            "missing": n(a - b),
            "additional": n(b - a),
        }

    return {
        "stable": observation["clock"]["stable"],
        "profile": observation["profile"],
        "prefixAndFamily": compare(
            set(r[:2] for r in original), set(r[:2] for r in actual)
        ),
        "prefixFamilyNextHop": compare(
            Counter(r[:3] for r in original), Counter(r[:3] for r in actual)
        ),
        "includingSubtype": compare(Counter(original), Counter(actual)),
        "rip": compare(
            set(r[:3] for r in original if r[0] == "R"),
            set(r[:3] for r in actual if r[0] == "R"),
        ),
        "ecmp": [
            {
                "pt": sum(r[:2] == k for r in original),
                "simulation": sum(r[:2] == k for r in actual),
            }
            for k, n in Counter(r[:2] for r in original).items()
            if n > 1
        ],
    }


def compare_leases(observation, sha256, server, ips):
    if (
        not sha256
        or sha256 != observation.get("sha256")
        or not any(t["device"] == server for t in observation["routes"])
    ):
        raise ValueError("工程或服务器不匹配")
    base = {str(ipaddress.IPv4Address(x)) for x in ips}
    if not base:
        raise ValueError("未提供有效的租约地址")
    observed = {r["ip"] for r in observation["bindings"] if r["server"] == server}
    return {
        "pt": len(base),
        "simulation": len(observed),
        "matched": len(base & observed),
        "missing": len(base - observed),
        "additional": len(observed - base),
        "scope": "server and address only",
    }
