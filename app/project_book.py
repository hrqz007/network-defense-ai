"""Bounded, private project journals. Source records remain the authority."""

import json
import re
import secrets
import time
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from . import coach, syllabus

ID = r"^(?:[0-9a-f]{32})?$"
TOPICS = {
    "DHCP": r"DHCP|自动取址|地址池|中继|租约",
    "VLAN": r"VLAN|Trunk|虚拟局域网",
    "链路聚合": r"聚合|LACP|EtherChannel|PAgP",
    "HSRP": r"HSRP|虚拟网关|主备",
    "OSPF": "OSPF",
    "NAT": r"\bNAT\b|地址转换",
    "路由": r"路由|静态下一跳|RIP",
    "DNS": r"DNS|域名",
    "生成树": r"STP|生成树",
    "访问控制": r"ACL|访问控制",
    "子网划分": r"子网|地址规划|掩码",
    "网络分层": r"分层|接入层|核心层|汇聚",
    "无线网络": r"无线|SSID",
    "连通性": r"连通|ping|tracert",
}


def tags(text):
    return [
        name
        for name, pattern in TOPICS.items()
        if re.search(pattern, text, re.IGNORECASE)
    ][:5]


def safe(text, size=140):
    text = coach.scrub(str(text or ""))
    text = re.sub(
        r"(?i)(?:\d{1,3}\.){3}\d{1,3}|(?:[a-f0-9]{2}[:-]){5}[a-f0-9]{2}|[a-z0-9_-]{26,}|(?<!\d)\d{8,}(?!\d)",
        "[隐藏]",
        text,
    )
    text = re.sub(
        r"(?i)(?:姓名|学号|电话|密钥|密码|api.?key|password|token|secret|authorization|username|data:image)[^\n。]*",
        "[隐藏]",
        text,
    )
    return " ".join(text.split())[:size]


def now():
    return int(time.time() * 1000)


# Learning history contains only a controlled topic, progress and an opaque
# event id. Neither raw dialogue nor student identifiers belong in this ledger.
Skill = Literal[
    "IP 地址",
    "子网掩码",
    "默认网关",
    "VLAN",
    "Trunk",
    "DHCP",
    "DNS",
    "静态路由",
    "默认路由",
    "OSPF",
    "RIP",
    "NAT",
    "ACL",
    "HSRP",
    "链路聚合",
    "生成树",
    "无线网络",
    "交换机",
    "路由器",
    "网络分层",
    "备用线路",
    "网站访问",
    "连通性测试",
    "服务器",
    "VPN",
]


class LessonChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic: Skill | None = None
    result: Literal[
        "help",
        "new",
        "guided",
        "independent",
        "seen",
        "clear",
        "level",
        "reset",
        "understand",
        "practice",
    ]
    level: Literal["入门", "基础应用", "提高"] | None = None
    token: str = Field(default="", pattern=r"^[a-f0-9]{0,16}$")


def learn(p, x):
    if not x:
        raise HTTPException(422, "请指定学习记录。")
    if x.result == "reset":
        p.pop("learning", None)
        p["studyEpoch"] = p.get("studyEpoch", 0) + 1
        return
    data = p.setdefault("learning", {"level": "入门", "entries": {}, "recent": []})
    if x.result == "level":
        if not x.level:
            raise HTTPException(422, "请选择学习难度。")
        data["level"] = x.level
        return
    if not x.topic:
        raise HTTPException(422, "请选择一个知识点。")
    token = x.token
    if token and token in data["recent"]:
        return
    if token:
        data["recent"] = [*data["recent"][-79:], token]
    rows = data["entries"]
    if x.result == "clear":
        rows.pop(x.topic, None)
        return
    row = rows.get(x.topic, {"status": "seen", "helps": 0, "wins": 0})
    if x.result == "seen" and x.topic in rows:
        return
    if x.result in ("practice", "understand"):
        row = {"status": x.result, "helps": 0, "wins": 0}
    elif x.result in ("help", "new"):
        row["helps"] = min(99, row["helps"] + 1)
        row["wins"] = 0
        row["status"] = "new" if x.result == "new" else "help"
    elif x.result == "independent":
        row["wins"] = min(99, row["wins"] + 1)
        row["helps"] = 0
        row["status"] = "independent"
    elif x.result == "guided":
        row.update(status="guided", wins=0)
    row["at"] = now()
    rows[x.topic] = row


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    op: Literal[
        "create", "edit", "select", "note", "remove", "forget", "reset", "learn"
    ]
    learning: LessonChange | None = None
    revision: int = Field(ge=0)
    id: str = Field(default="", pattern=ID)
    title: str = Field(default="", max_length=60)
    goal: str = Field(default="", max_length=380)
    text: str = Field(default="", max_length=200)
    event: str = Field(default="", max_length=36)


def blank():
    return {"projects": [], "active": "", "revision": 0}


def project(book, pid, required=True):
    p = next((p for p in book["projects"] if p["id"] == pid), None)
    if required and not p:
        raise HTTPException(404, "项目不存在。请刷新后选择自己的项目。")
    return p


def log(p, event):
    if not p:
        return
    stamp = now()
    event["at"] = stamp
    event.setdefault("key", secrets.token_hex(12))
    prev = [e for e in p["events"] if e["key"] != event["key"]]
    # Bound the sliding window independently, so long help chats cannot evict
    # the latest audit, engineering evidence or practice results.
    same = [e for e in prev if e["kind"] == event["kind"]]
    limit = {"guide": 24, "audit": 12, "run": 12, "note": 12}[event["kind"]]
    if len(same) >= limit:
        prev.remove(same[0])
        if event["kind"] == "guide":
            p["earlier"] = list(dict.fromkeys(same[0]["tags"] + p["earlier"]))[:10]
    p["events"] = [*prev, event]
    p["updated"] = stamp


def change(book, x):
    if x.revision != book["revision"]:
        raise HTTPException(409, "项目记录有更新，请刷新后再修改。")
    if x.op == "learn":
        if x.id != book["active"]:
            raise HTTPException(409, "项目已切换。")
        learn(project(book, x.id), x.learning)
        return
    if x.op == "select" and not x.id:
        book["active"] = ""
        return
    if x.op in ("create", "edit") and not safe(x.title):
        raise HTTPException(422, "请给项目起一个名称。")
    if x.op == "create":
        if len(book["projects"]) >= 20:
            raise HTTPException(409, "最多同时保存 20 个项目，请先整理旧档案。")
        p = {"id": secrets.token_hex(16), "events": [], "earlier": []}
        book["projects"].append(p)
        book["active"] = p["id"]
    else:
        p = project(book, x.id)
    if x.op in ("create", "edit"):
        p.update(title=safe(x.title, 60), goal=safe(x.goal, 380), updated=now())
    elif x.op == "select":
        book["active"] = p["id"]
    elif x.op == "remove":
        book["projects"].remove(p)
        if book["active"] == p["id"]:
            book["active"] = ""
    elif x.op == "note":
        text = safe(x.text, 200)
        if not text:
            raise HTTPException(422, "请填写已完成工作或下一步计划。")
        log(p, {"kind": "note", "summary": text, "tags": tags(text)})
    elif x.op == "reset":
        p.pop("learning", None)
        p.update(events=[], earlier=[], updated=now(), epoch=p.get("epoch", 0) + 1)
    elif x.op == "forget":
        p["events"] = [e for e in p["events"] if e["key"] != x.event]
        p["epoch"] = p.get("epoch", 0) + 1
        p["updated"] = now()


def discard(book, source):
    for p in book["projects"]:
        p["events"] = [
            e
            for e in p["events"]
            if e.get("source") != source
            and e.get("record") != source
            and not (e["kind"] == "guide" and e.get("audit") == source)
        ]


def last(p, kind):
    return next((e for e in reversed(p["events"]) if e["kind"] == kind), None)


def focus(p):
    """Use course topics only, never free-form notes, in defense planning."""
    pending = {}
    other = []
    latest = last(p, "audit")
    for e in p["events"]:
        if e["kind"] == "run":
            for key in e.get("mastered", []):
                pending.pop(key, None)
            for key in e.get("weak", []) + e.get("assisted", []):
                pending.pop(key, None)
                pending[key] = None
    for e in reversed(p["events"]):
        # Run tags can outlive the difficulty they described. Only use
        # outstanding lesson ids, and keep the most recent audit.
        if e["kind"] == "run" or (e["kind"] == "audit" and e is not latest):
            continue
        other.extend(e["tags"])
    return {
        "lessons": list(pending)[-8:],
        "topics": list(dict.fromkeys(other + p["earlier"] + tags(p["goal"])))[:8],
    }


def scoped(x):
    # Bind device-specific reminders to this packet excerpt. The excerpt itself
    # and its address table must never be written into the project journal.
    import hashlib

    return hashlib.sha256(x.context.encode()).hexdigest()[:16] if x.context else ""


def recall(p, x, provider):
    lines = ["项目历史仅供选择下一步，记录不证明配置已执行，服从本次材料。"]
    if p.get("goal"):
        lines.append("学生目标 " + p["goal"][:220])
    review = last(p, "audit")
    if review:
        lines.append("最近一次检查（可能是旧版） " + review["summary"][:128])
        if review.get("issues") and not x.context:
            lines.append("历史检查线索，须重新核实 " + "、".join(review["issues"][:2]))
    profile = focus(p)
    if profile["lessons"]:
        lines.append(
            "可以独立再练 "
            + "、".join(
                syllabus.CARDS[k]["name"]
                for k in profile["lessons"]
                if k in syllabus.CARDS
            )[:150]
        )
    key = scoped(x)
    relevant = []
    if not x.memory:
        for e in reversed(p["events"]):
            if e["kind"] == "note":
                relevant.append("学生自述，待核实 " + e["summary"])
            elif (
                e["kind"] == "guide" and e["provider"] == provider and e["scope"] == key
            ):
                if e.get("audit") != (review or {}).get("key", ""):
                    continue
                relevant.append(
                    "之前的建议，未确认执行 " + e["summary"] + " " + e["next"]
                )
            if len(relevant) >= 3:
                break
    lines.extend(reversed(relevant))
    return "\n".join(lines)[:1100]


def prepare_guide(p, x, provider):
    if not p:
        return x
    extra = recall(p, x, provider)
    return x.model_copy(
        update={"memory": extra + "\n" + x.memory[-(2399 - len(extra)) :]}
    )


def guide_event(p, x, result, provider, original=None):
    if not p or not result.get("memory") or result.get("local"):
        return
    # A slow response must never restore erased notes or follow a newer PKT.
    if original is not None and (
        original.get("epoch", 0) != p.get("epoch", 0)
        or (last(original, "audit") or {}).get("key")
        != (last(p, "audit") or {}).get("key")
    ):
        return
    brief = safe(result.get("brief") or result.get("answer"), 125)
    todo = safe(result.get("nextStep") or next(iter(result.get("verify", [])), ""), 100)
    # Explanations describe the current project. An impact or example is not homework.
    if result.get("intent") in {"overview", "inventory", "why", "impact", "practice"}:
        todo = ""
    topics = tags(x.question + " " + brief)
    event = {
        "kind": "guide",
        "summary": brief,
        "next": todo,
        "scope": scoped(x),
        "provider": provider,
        "tags": topics,
        "audit": (last(p, "audit") or {}).get("key", ""),
        "mode": x.guidance_mode,
    }
    log(p, event)


def fresh_guide(result, x, request):
    # The persistent reminder is sent once per request. Keep it out of the
    # browser conversation buffer so successive turns cannot multiply it.
    memory = result.get("memory", "")
    if (
        memory == request.memory.strip()
        or not memory
        or not memory.splitlines()[-1].startswith("提问 ")
    ):
        result["memory"] = x.memory
        return False
    rows = [*x.memory.splitlines(), memory.splitlines()[-1]]
    while len("\n".join(rows)) > 2400:
        rows.pop(0)
    result["memory"] = "\n".join(rows)
    return True


def for_run(book, x, source):
    old = (source or {}).get("project_id")
    if old and x.project_id and old != x.project_id:
        raise HTTPException(409, "这份检查属于其他项目，请先切换项目。")
    if x.project_id:
        return project(book, x.project_id)
    return None


def audit_event(p, v):
    if not p:
        return
    levels = v["levels"]
    elements = (v.get("_material") or {}).get("packet") or {}
    structure = (
        f"{len(elements.get('devices', []))} 台设备 · {len(elements.get('cables', []))} 条连线"
        if elements
        else "文档"
    )
    count = levels.get("问题", 0)
    risk = levels.get("风险", 0)
    order = {ref: i for i, ref in enumerate(v.get("recommended", []))}
    findings = sorted(
        (f for f in v["findings"] if f["level"] in ("问题", "风险", "待验证")),
        key=lambda f: (
            ["问题", "风险", "待验证"].index(f["level"]),
            order.get(f["ref"], 999),
        ),
    )
    issues = []
    seen = set()
    for f in findings:
        key = (f["rule"], f.get("area"))
        if key in seen:
            continue
        issues.append(safe(f["title"], 60))
        seen.add(key)
        if len(issues) == 3:
            break
    comparison = v.get("comparison")
    summary = (
        f"{structure} · 报告要点 {v['claims']} 条 · 问题 {count} 项 · 风险 {risk} 项"
    )
    todo = "核查 " + issues[0] if issues else "用实际测试结果核对关键业务"
    log(
        p,
        {
            "kind": "audit",
            "key": v["id"],
            "source": v["id"],
            "summary": summary,
            "next": todo,
            "tags": tags(" ".join(issues)),
            "issues": issues,
            "proofs": len(v["proofs"]),
            "canPractice": v.get("canPractice", False),
            "comparison": (
                {k: len(comparison[k]) for k in ("added", "continued", "missing")}
                if comparison
                else None
            ),
        },
    )


def attach(p, state):
    if p:
        state["project_id"] = p["id"]
        state["review_focus"] = focus(p)


def run_event(p, state):
    if not p or state["node"] not in ("ready", "done"):
        return
    done = state["node"] == "done"
    turns = [t for t in state["turns"] if t.get("review")]
    # A prompt-assisted success is useful practice, not an incorrect answer.
    results = {}
    for t in turns:
        key = t.get("lesson")
        status = t["review"].get("status")
        if key not in syllabus.CARDS or status == "待验证":
            continue
        if status == "已说明" and not t.get("skip"):
            results[key] = "assisted" if coach.scaffold.assisted(t) else "mastered"
        else:
            results[key] = "weak"
    groups = {
        result: [k for k, v in results.items() if v == result]
        for result in ("weak", "assisted", "mastered")
    }
    names = [syllabus.CARDS[k]["name"] for k in groups["weak"]]
    summary = (
        "完成模拟答辩" if done else "模拟答辩进行中"
    ) + f" · 已评 {len(turns)}/{state['limit']} 轮"
    if not done:
        next_step = "继续上次答辩"
    elif names:
        next_step = "复习 " + names[0]
    elif groups["assisted"]:
        next_step = "不看提示再练 " + syllabus.CARDS[groups["assisted"][0]]["name"]
    elif any(t["review"].get("status") == "待验证" for t in turns):
        next_step = "补充一次实际测试结果"
    else:
        next_step = "换个角度再练一次"
    event = {
        "kind": "run",
        "key": state["id"],
        "source": state["id"],
        "summary": summary,
        "next": next_step,
        "audit": (state.get("audit_context") or {}).get("id", ""),
        "tags": tags(" ".join(names)),
        **groups,
        "done": done,
        "topics": names[:5],
    }
    previous = next((e for e in p["events"] if e["key"] == event["key"]), None)
    if not previous or any(previous.get(k) != v for k, v in event.items()):
        log(p, event)


def prioritise(state, choices):
    profile = state.get("review_focus")
    if not profile or state.get("assignment_id"):
        return choices

    # The current review takes precedence over older learning interests for
    # the opening only. Later turns can revisit saved interests as usual.
    plan = (
        (state.get("audit_context") or {}).get("reviewPlan", [])
        if not state.get("turns")
        else []
    )
    positions = {ref: index for index, ref in enumerate(plan)}

    def score(c):
        key = c.get("lesson", "")
        text = " ".join(
            (
                str(c.get("focus") or ""),
                str(c.get("mechanism") or ""),
                syllabus.CARDS.get(key, {}).get("name", ""),
            )
        )
        matches = tags(text)
        row = (
            state.get("defense_items", {}).get(str(c.get("ref")), {})
            if c.get("practice_case")
            else {}
        )
        refs = row.get("refs", [])
        return (
            positions.get(refs[0], len(plan)) if len(refs) == 1 else len(plan),
            key not in profile["lessons"],
            next((i for i, t in enumerate(profile["topics"]) if t in matches), 999),
        )

    return sorted(choices, key=score)


def local_read(con):
    row = con.execute("SELECT body FROM project_book WHERE id=1").fetchone()
    return json.loads(row[0]) if row else blank()


def local_write(con, action):
    if not con.in_transaction:
        con.execute("BEGIN IMMEDIATE")
    book = local_read(con)
    action(book)
    book["revision"] += 1
    con.execute(
        "INSERT OR REPLACE INTO project_book(id,body) VALUES(1,?)",
        (json.dumps(book, ensure_ascii=False),),
    )
    return book
