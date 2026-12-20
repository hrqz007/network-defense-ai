"""Small, verifiable course checks keyed to the author's actual lecture headings."""

import hashlib
import json
import re
from pathlib import Path

_DATA = Path(__file__).with_name("lesson_checks.json").read_bytes()
_COMMANDS = Path(__file__).with_name("lesson_commands.json").read_bytes()
COMMANDS = json.loads(_COMMANDS)
VERSION = hashlib.sha256(
    (_DATA + b"\n" + _COMMANDS).replace(b"\r\n", b"\n")
).hexdigest()[:12]
LECTURES = json.loads(_DATA)
CHECKS = {
    f"{code}.{n}": dict(record, lecture=code)
    for code, rows in LECTURES.items()
    for n, record in enumerate(rows, 1)
}
CHAPTERS = {
    "1": "计算机网络基础知识",
    "2": "以太网基础",
    "3": "常用服务",
    "4": "无线局域网",
    "5": "子网划分",
    "6": "路由",
    "X": "拓展专题",
}


def contains(term, text):
    token = term.strip()
    if not token:
        return False
    left = r"(?<![A-Za-z0-9])" if token[0].isascii() and token[0].isalnum() else ""
    right = r"(?![A-Za-z0-9])" if token[-1].isascii() and token[-1].isalnum() else ""
    return bool(re.search(left + re.escape(token) + right, text, re.IGNORECASE))


def score(card, text):
    return sum(
        min(9, len(tag) + 1) for tag in card["tags"] if contains(tag, text)
    ) + 12 * contains(card["topic"], text)


def support(code, topic, project):
    """One project-relevant checkpoint, never the example question or the worked answer."""
    cards = LECTURES.get(code, [])
    if not cards:
        return {}
    values = [(score(r, topic) * 4 + score(r, project), r) for r in cards]
    best, c = max(values, key=lambda pair: pair[0])
    if not best and len(cards) > 1:
        return {}
    key = f"{code}.{cards.index(c) + 1}"
    return {
        "lecture_check": {
            k: c[k]
            for k in (
                "topic",
                "section",
                "pitfall",
                "verify",
                "goal",
                "misconception",
                "acceptance",
            )
        },
        "command_notes": lookup(key, topic + " " + project[:360], limit=1),
    }


def lookup(key, text="", limit=3):
    """Parameter templates illustrate a method. They are never sent to the simulator."""
    candidates = [c for c in COMMANDS if key in c["keys"]]

    def weight(c):
        pattern = " ".join(c["syntax"])
        return sum(
            1
            for t in set(re.findall(r"[a-z][A-Za-z-]{2,}", pattern, re.IGNORECASE))
            if contains(t, text)
        )

    return sorted(candidates, key=weight, reverse=True)[:limit]


def command_context(keys, query, limit=2):
    explicit = bool(
        re.search(
            r"命令|怎么配|如何配|模式|语法|在哪|参数|show |ip |standby |enable|interface |router |switchport |channel-group|network |trunk",
            query,
            re.IGNORECASE,
        )
    )
    if not explicit:
        return []
    candidates = []
    for item in COMMANDS:
        allowed = [k for k in item["keys"] if k.split(".")[0] in keys]
        if not allowed:
            continue
        strength = max(score(CHECKS[k], query) for k in allowed)
        for syntax in item["syntax"]:
            stem = syntax.split("<")[0].strip()
            if len(stem) > 3 and contains(stem, query):
                strength += 20 + len(stem)
        if strength:
            candidates.append((strength, item))
    return [c for _, c in sorted(candidates, key=lambda r: -r[0])[:limit]]


def applicable(f):
    if f.get("key"):
        return lookup(f["key"], f["evidence"])
    if "打印机" in f.get("deviceKinds", {}).values():
        return []
    text = f["area"] + " " + f["title"] + " " + f["evidence"][:160]
    return command_context(LECTURES, "命令 " + text, 1)
