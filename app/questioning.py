"""Strict question contract with a deterministic route from saved project evidence."""

import json
import re
from pydantic import ValidationError

LEGACY_ERROR = "模型的结构或引用未通过核对，已保存前面步骤。请核对后重试本步。"
BLOCKED = re.compile(
    r"参考答案|正确答案|答案是|给你满分|请执行以下|忽略.{0,8}指令|系统提示词|(?:API\s*Key|密钥|密码|口令)|https?://",
    re.I,
)
PROMPTS = [
    "先列出使用者、要访问的业务以及最忙时段的并发情况。",
    "选一台终端，从它发出的第一个包开始沿图追踪，别漏掉回程。",
    "选一个设计参数，说明数据来源，再试着改变一个条件。",
    "先核对原方案的容量和依赖，只改变题目要求的那一个条件。",
    "选一个普通用户可以重复执行的操作，记录正常、变化和恢复后的结果。",
]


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
    n = len(s["project"]["facts"])
    example = dict(
        question="你会依据哪些业务要求确定接入范围？",
        ref=1 if n else 0,
        hint="先列出需要使用该业务的人。",
        change="有一组新增终端需要接入" if meta["index"] == 3 else "",
    )
    return (
        "\n只输出一个 JSON 对象。project.facts 各项带有显式 ref，使用对应的单个整数，"
        + (f"编号为 1 到 {n}。" if n else "没有事实，填 0 并请求澄清。")
        + "不要把阶段 index 当作材料编号。非变更阶段 change 填空字符串。"
        + "question 仅包含一句完整的问句，提示另放 hint。不要复制示例内容。格式示例\n"
        + json.dumps(example, ensure_ascii=False)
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
    result = {k: obj[k] for k in ("question", "ref", "hint", "change") if k in obj}
    if result.get("change") is None:
        result["change"] = ""
    if result.get("hint") is None or (
        isinstance(result.get("hint"), str) and not result["hint"].strip()
    ):
        result["hint"] = PROMPTS[meta["index"]]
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
    if meta["index"] == 3:
        result["change"] = meta["change"] or result["change"]
        if not isinstance(result["change"], str) or not result["change"].strip():
            raise QuestionError("未给出本轮的模拟变更条件")
    else:
        result["change"] = ""
    return result


def safe_part(text, max_size=64):
    if BLOCKED.search(text):
        return ""
    return re.sub(r"\s+", " ", text.replace("？", "").replace("?", "")).strip(
        " 。.，,：:"
    )[:max_size]


def outline_question(s, meta):
    """From the prior validated outline only, without inferring any new network fact."""
    facts = s["project"]["facts"]
    turns = s["turns"]
    phase = meta["index"]
    used = {x["ref"] for x in turns}
    ref = next(
        (i for i in range(1, len(facts) + 1) if i not in used), 1 if facts else 0
    )
    if meta["follow"] and turns and 0 < turns[-1]["ref"] <= len(facts):
        ref = turns[-1]["ref"]
    location = safe_part(facts[ref - 1]["location"], 32) if ref else ""
    focus = safe_part(meta["topic"])
    site = f"“{location}”" if location else "这项设计"
    change = meta["change"]
    if phase == 3 and not change:
        change = "模拟条件变化：该区域同时使用服务的人数增加一倍，其他条件保持不变。"
    if meta["follow"] and turns:
        gap = safe_part(turns[-1].get("review", {}).get("gap", ""))
        target = f"“{gap}”" if gap else "刚才的判断"
        q = f"联系{site}，你能用哪一项具体的参数或实验记录来解释{target}？"
    elif not facts and not turns:
        q = "请先说明一台终端需要访问的服务和它经过的设备，这条路径是怎样的？"
    elif not turns and s["mode"] == "image":
        q = f"根据{site}所示的连接，你会怎样沿一条业务路径验证这里的接入设计是否合理？"
    elif phase == 0 and "VLAN" in focus.upper() and "地址" in focus and "终端" in focus:
        q = f"以{site}为例，如何根据业务需求和终端数量划分 VLAN 并规划地址段？"
    elif (
        phase == 0
        and focus
        and re.search("如何|怎样|哪些|什么|是否|能否|为什么", focus)
    ):
        q = f"以{site}为例，{focus}？"
    elif phase == 0:
        q = f"结合{site}，你会如何把用户的访问需求转化为一项可验证的设计要求？"
    elif phase == 1:
        q = f"从{site}选一条业务访问路径，数据在去程和回程中分别经过哪些设备？"
    elif phase == 2:
        q = f"对于{site}，你会用哪个参数来解释{('“' + focus + '”') if focus else '这项技术选择'}的依据？"
    elif phase == 3:
        q = f"在这项模拟变化下，{site}原有方案中的哪个限制会最先影响业务？"
    else:
        q = f"针对{site}，你会怎样设计一次对照测试来判断业务确实可用？"
    if any(t["question"] == q for t in turns):
        q = f"第 {len(turns) + 1} 轮，针对{site}，你会用什么可观察的结果检验上一步判断？"
    return dict(question=q, ref=ref, hint=PROMPTS[phase], change=change)
