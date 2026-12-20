"""Strict question contract with a deterministic route from saved project evidence."""

import json
import re
from pydantic import ValidationError

LEGACY_ERROR = "模型的结构或引用未通过核对，已保存前面步骤。请核对后重试本步。"
BLOCKED = re.compile(
    r"参考答案|正确答案|答案是|给你满分|请执行以下|忽略.{0,8}指令|系统提示词|(?:API\s*Key|密钥|密码|口令)|https?://",
    re.I,
)
SMALL_HINT = "想想这项设计怎样帮助用户使用网络。"


class QuestionError(ValueError):
    """Only these authored labels, never model or exercise text, are retained."""


def can_recover(s):
    return bool(
        s.get("online")
        and s.get("version") == "practice-2.0"
        and s.get("node") == "ask"
        and (s.get("error") == LEGACY_ERROR or s.get("repair"))
        and s.get("calls")
        and s["calls"][-1].get("step") == "ask"
        and len(s.get("diagnosis", {}).get("topics", [])) == 5
        and isinstance(s.get("project", {}).get("facts"), list)
        and len(s["turns"]) < s["limit"]
    )


def failure_reason(error):
    if isinstance(error, QuestionError):
        return str(error)
    if isinstance(error, ValidationError):
        detail = error.errors(
            include_input=False, include_context=False, include_url=False
        )[0]
        if detail["type"] == "json_invalid":
            return "返回内容不是完整的 JSON 对象"
        if detail["type"] == "extra_forbidden":
            return "返回内容带有未约定的字段"
        # Field paths are only trusted after validation against the static schema.
        path = ".".join(
            str(p)
            for p in detail["loc"]
            if str(p)
            in (
                "question",
                "directions",
                "lesson",
                "anchor",
                "focus",
                "hint",
                "ref",
                "change",
                "title",
                "brief",
                "facts",
                "steps",
                "unknown",
                "verdict",
                "strengths",
                "risks",
                "tests",
                "topics",
                "tools",
                "status",
                "comment",
                "gap",
                "next_focus",
                "action",
                "summary",
                "todo",
                "checks",
                "retry",
                "resources",
            )
        )
        what = {
            "missing": "缺少必填字段",
            "too_short": "条目不足",
            "too_long": "条目过多",
            "string_too_long": "文字过长",
            "literal_error": "取值超出范围",
        }.get(detail["type"], "字段的格式不符合要求")
        return " · ".join(filter(None, [path, what]))
    return "返回内容与当前材料不匹配"


def contract(s, meta):
    return (
        f"\n只输出一个 JSON 对象。只有一条获准的依据。ref 固定填整数 {meta['ref']}。change 留空。"
        "question 只有一句完整问句。hint 是不直接给出结论的简短思路。"
    )


def normalize(raw, s, meta):
    """Repair only unambiguous presentation differences. Never guess a citation."""
    if not raw.strip():
        raise QuestionError("模型返回了空问题")
    try:
        obj = json.loads(raw)
    except (ValueError, RecursionError):
        raise QuestionError("提问结果不是完整的 JSON 对象") from None
    if not isinstance(obj, dict):
        raise QuestionError("提问结果不是单个对象")
    # Provider sometimes attaches the role/phase or an explanation; those are not
    # trusted. Only the coordinator's version of such fields may reach the screen.
    result = {
        k: obj[k] for k in ("question", "ref", "hint", "change", "accept") if k in obj
    }
    if result.get("change") is None:
        result["change"] = ""
    if result.get("hint") is None or (
        isinstance(result.get("hint"), str) and not result["hint"].strip()
    ):
        result["hint"] = SMALL_HINT
    q = result.get("question")
    if not isinstance(q, str) or not q.strip():
        raise QuestionError("没有取得有效的题干")
    q = q.strip()
    if q.startswith("“") and q.endswith("”"):
        q = q[1:-1].strip()
    q = re.sub(r"[?？]+$", "？", q)
    if not re.search("[?？]", q) and re.search(
        "如何|怎样|什么|哪|请说明|请解释|能否|是否|为什么|请描述|吗$|呢$", q
    ):
        q = q.rstrip("。.!！") + "？"
    if q.count("？") + q.count("?") != 1 or not q.endswith("？"):
        raise QuestionError("题干没有形成一个独立的问题")
    if any(t["question"].rstrip("？?") == q[:-1] for t in s["turns"]):
        raise QuestionError("本轮问题与前面的问题重复")
    if any(
        BLOCKED.search(v)
        for v in (q, result["hint"], result["change"])
        if isinstance(v, str)
    ):
        raise QuestionError("返回内容包含不应展示的答案或指令")
    result["question"] = q
    facts = s["project"]["facts"]
    ref = result.get("ref")
    if isinstance(ref, list) and len(ref) == 1:
        ref = ref[0]
    if isinstance(ref, str):
        m = re.fullmatch(r"(?:材料|证据|事实|#)?\s*(\d{1,3})", ref.strip())
        if m:
            ref = int(m.group(1))
    if ref is None:
        ref = 0
    if type(ref) is not int or not 0 <= ref <= len(facts):
        raise QuestionError("引用的材料编号超出本次项目范围")
    if not ref and facts and not s["turns"]:
        found = [
            i
            for i, f in enumerate(facts, 1)
            if len(f["location"]) >= 2 and f["location"] in q
        ]
        if len(found) != 1:
            raise QuestionError("首题没有指向可核实的材料")
        ref = found[0]
    result["ref"] = ref
    result["change"] = ""
    return result


def safe_part(text, max_size=64):
    if BLOCKED.search(text):
        return ""
    return re.sub(r"\s+", " ", text.replace("？", "").replace("?", "")).strip(
        " 。.，,：:"
    )[:max_size]
