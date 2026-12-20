"""Shared, reference-backed engineering guidance for both review editions.

Retrieve guidance only. Whether a claim is true must be decided separately,
using observations from the uploaded work and the scope of the course.
"""

import hashlib
import json
import re
import unicodedata
from pathlib import Path

_RAW = Path(__file__).with_name("engineering_knowledge.json").read_bytes()
VERSION = hashlib.sha256(_RAW.replace(b"\r\n", b"\n")).hexdigest()[:12]
CARDS = json.loads(_RAW)
if len({c["id"] for c in CARDS}) != len(CARDS):
    raise RuntimeError("工程点评知识编号重复")


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).casefold()
    # Keep protocol boundaries while matching Cisco show commands as phrases.
    text = re.sub(
        r"\bshow\s+(?:ip\s+(?:nat\s+translations|route|rip\s+database|ospf)|standby\s+brief)\b",
        lambda m: re.sub(r"\s+", "", m[0]),
        text,
    )
    text = re.sub(r"(?i)\bip\s+routing\b", "iprouting", text)
    text = text.replace("native vlan", "nativevlan")
    return re.sub(r"(?<=[^a-z])\s+|\s+(?=[^a-z])", "", text)


def _matches(tag: str, text: str) -> bool:
    if tag not in text:
        return False
    if tag.isascii():
        # NAT is not native VLAN; RIP is not a substring of a name.
        return bool(re.search(r"(?<![a-z])" + re.escape(tag) + r"(?![a-z])", text))
    return True


_FALLBACK = {
    "vlan": "ENG-L2-01",
    "交换机": "ENG-ARC-01",
    "网关": "ENG-IP-04",
    "路由": "ENG-RT-02",
    "结构": "ENG-ARC-01",
    "测试": "ENG-TEST-01",
    "设备": "ENG-ARC-02",
    "无线": "ENG-WLAN-01",
}

_INDEX = [
    (_normalize(card["id"]), {_normalize(t) for t in card["tags"]}, card)
    for card in CARDS
]


def select(text: str, limit: int = 4) -> list[dict]:
    """Rank by matching subjects and then by specific technical phrases.

    The first pass covers distinct topics, e.g. NAT, HSRP and RIP in a
    joint review. A specific follow-up may use several cards on one subject.
    Return no advice when nothing matches. Never echo input into a rule.
    """
    if limit <= 0 or not text:
        return []
    query = _normalize(text[:24000])
    ranked = []
    for key, tags, card in _INDEX:
        matches = [t for t in tags if _matches(t, query)]
        if key not in query and not matches:
            continue
        # A repeated phrase cannot displace unrelated evidence.
        score = 100 if key in query else 0
        # A generic area label should not outweigh the title of a specific finding.
        unique = [t for t in matches if not any(t != v and t in v for v in matches)]
        score += sum(
            sorted(
                (
                    1
                    if t in {"ip地址规划", "ip规划", "地址规划", "报告"}
                    else min(len(t), 7)
                    for t in unique
                ),
                reverse=True,
            )[:4]
        )
        if any(
            t in {"hsrp", "nat", "动态路由"} and query.startswith(t) for t in matches
        ):
            score += 4
        ranked.append((score, card))
    if not ranked:
        for topic, key in _FALLBACK.items():
            if _matches(topic, query):
                return [card for card in CARDS if card["id"] == key][:limit]
    ranked.sort(key=lambda pair: -pair[0])
    result, extra, seen = [], [], set()
    for _, card in ranked:
        if card["area"] in seen:
            extra.append(card)
        else:
            result.append(card)
            seen.add(card["area"])
    return (result + extra)[:limit]
