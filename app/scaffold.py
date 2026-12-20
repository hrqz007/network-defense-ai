"""Project-first planning shared by both editions. This module never executes model output."""

import re
from typing import Literal, get_args

from . import (
    defense_evidence,
    defense_teaching,
    feedback,
    network_review,
    questioning,
    report,
    syllabus,
    topology,
)

# Shared controls for ordinary Chinese, Packet Tracer labels and protocol names.
VISUAL = re.compile(
    r"左[侧边上下方]|右[侧边上下方]|[上下]方|中间(?!起|有何|发挥|负责|扮演|做什么)|中部|第\s*\d+\s*张|图\s*\d+|"
    r"看(?:到|见|清|得清)|能读|读出|找出|标[签注]|写着|圈出|图标|数一数|"
    r"名字|名[称字]是|叫什|型号|在哪里|在哪[里儿边侧]|什么位置|"
    r"哪(?:个|一)?位置|(?:连线|线条).{0,4}(?:颜色|几条)|几[台根条]|"
    r"(?:图[中上里]|这张图).{0,18}(?:有哪些|是什么|有啥|哪台|连到|哪一条|连接了)|"
    r"(?:连[到接]|接[在到入]).{0,6}(?:什么设备|哪种设备|哪个接口|哪一台)|"
    r"谁[要会能]|有哪些(?:设备|终端|用户)|(?:这|那)(?:是|台是)什么设备|"
    r"列举|列出|抄写|说出一种|辨认|叫什么|读图|请指出|是什么设备",
    re.I,
)
HARD = re.compile(
    r"跨\s*(?:VLAN|区|网段)|业务边界|划分方案|分别|各自|所有|至少.{0,2}[两二三四2-9]|权衡|对照实验|容量规划|故障切换|回程路径|汇总路由|子网划分|并发量|推导|论证|命令序列|完整路径|端到端|优缺点|设计一套|优化方案|如何规划|如何划分|如何配置|如何设计|写出.{0,8}命令|配置步骤|掩码计算|广播风暴|收敛时间",
    re.I,
)
MULTI = re.compile(
    r"[；;。\n]|(?:两|二|三|这|都|各)(?:个|步|项|种)?各(?:起|有|做|是|用|指|要)|各起什么|各有何|各有什么|各做什么|各自|以及|同时还|然后|接着(?=请|再|解释|描述|说|给|判断|回答|指出|列|如何|怎样|做|分析|验证|设计|检查)|并(?:且|说明|解释|给出|写出|验证|指出|说|分析|画|列|规划|考虑|配置|设计|举例|判断|描述)|再(?:说|列|解释|给|验|画|举|谈|分析|写)|及其|[、和与及](?:原因|理由|依据|作用|数量|位置|功能|型号|步骤|特点|用途|配置|区别|方法|结果|地址|端口|路径|类型)"
)
ASK_WORD = re.compile(
    r"为什么|什么|哪|为何|怎么|怎样|如何|多少|几[个台条类种]|是否|能否|吗[？?]"
)
TERMS = re.compile(
    r"(?<![a-z])(?:VLAN|DHCP|DNS|RIP|NAT|OSPF|HSRP|GRE|IPsec|STP|VPN|ACL|Trunk|SVI|CIDR|IPv6|ARP|ICMP|TCP|UDP|FTP|HTTP|SMTP|MAC)(?![a-z])",
    re.I,
)
GENERIC = re.compile(
    r"^(?:请问|请说说|请说明)?(?:什么是.{1,20}|[a-zA-Z0-9\u4e00-\u9fa5]{1,8}(?:的定义|的概念|是什么|的全称|有什么作用|有何作用|是做什么的))？$"
)
STUCK = re.compile(
    r"(?:老师|这道题|这个问题|这题|这个|那我|我|有点|也|还|实在|完全|暂时|真的?|，|、|\s)*"
    r"(?:不会|不太会|不知道|不清楚|不懂|没学过|没看懂|看不懂|太难|不明白|答不上|想不出|不确定|忘了|放弃|跳过)"
    r"(?:怎么|如何|该)?(?:做|回答|答|写|说|用|弄|算|配|配置|划分|选|看|读|设计|这题|原因|答案|来)?"
    r"[了啊吧呀呢了嘛，。！？、,.!?\s]*"
)
EMPTY = re.compile(
    r"^(?:能|可以|能看清|看清了?|有|没有|对|错|嗯+|是的?|不是|好|知道|行|否|没问题|OK|yes|no|可见|看得见|看见了|看到了)[，。！.、!？? ]*$",
    re.I,
)
Difficulty = Literal["入门", "基础应用", "提高"]
DIFFICULTIES = get_args(Difficulty)
GOALS = (
    "从具体用途或一个数据传递动作提问。已解释后可练习一项直观检查或一个简单好处，不出故障推理题。只要一句话说清作用或做法。",
    "针对作品里的一项选择，问为什么这样做或怎样验证它有效。只需一个设计理由或一个可行检查，不问定义，不引入故障。",
    "在作品的一个已知条件上明确说如果、假设或若，只改一个条件。问对原业务的影响或第一项检查，只需一个判断。假设不要写回项目事实。",
)
SCENARIO = re.compile(r"假如|如果|假设|若|一旦|倘若")
EFFECT = re.compile(
    r"影响|变化|后果|怎样|怎么样|发生什么|会怎么|怎么办|处理|检查|判断|排查|验证|确认|原因|怎么做|先查|先看|如何|怎么改|什么问题|什么现象"
)
APPLICATION = re.compile(
    r"为什么|为何|理由|原因|好处|考虑|依据|选择|目的|优点|验证|测试|检验|检查|确认|判断|观察|核对|证明|怎么做|怎样做|如何做|怎么测|怎么查|怎么看|怎么知道|怎样知道|如何知道"
)
LEVELS = (
    ("说说作用", "用一句话解释就好", 45),
    ("说说理由", "只说一个设计理由", 48),
    ("条件变化", "说出一个影响或检查办法", 50),
)
STEP = """一题只做一件事。用项目中真实的业务、对象或所选做法作主语，让学生用一句话解释作用、转发、理由或一个验证办法。首题像耐心的助教，学生不必看图就能答。禁止考名称、型号、标签、方位、读线、数量、背定义或照抄原文。不得只把项目名加在通用题前。不要把假设当作事实，不考多项条件、计算推导或配置命令。按本题 difficulty 和 goal 组织，最多 max_chars 字。引用指定 ref，在问题里自然使用 anchor 或一处具体业务。学生只作部分说明时，沿用同一业务，补一个小动作。改写时保留原意，不要透露答案。若仅见设备类别，用“如果”说明假设，不冒充配置事实。accept 写本题最少技术要点，供判定使用。"""
FEEDBACK = """只评价题目明确要求的要点，accept 仅供参考。允许简短同义表达。quote 逐字摘录学生用语，不把提示、图中文字或自己的讲解当作学生回答。单说“可以”不能解释技术关系。comment 先用一句话说清最关键的正确点或错误，尽量在 60 字内。说反了就直接说明正确条件，不编造值得表扬的观点。答对即止。需补充时只在 gap 提示一个具体动作，不重复 comment，也不提前公布完整答案。reference 用一句初学者能复述的话示范技术原理，注明必要前提。若学生明确纠正你对作品的理解，correction 逐字返回其更正原话，否则留空。"""
# Relation cues help rank evidence when an optional model direction is missing.
# These are vocabulary and learning goals, never stored question sentences.
CUES = (
    ("3-3", r"DNS|域名|解析记录", "名称解析"),
    ("3-4", r"DHCP|自动(?:分配|获取|取址)|地址池|租约", "自动取址"),
    ("5-3", r"VLAN|广播域|业务隔离", "划分网络"),
    ("4-1", r"无线|Wi-?Fi|接入点|AccessPoint|(?<![a-z])AP(?![a-z])", "无线接入"),
    ("2-3", r"交换机|局域网|SW\d|以太网|直连|网络打印", "局域网转发"),
    ("3-1", r"网页|网站|Web|HTTP", "网站访问"),
    ("3-2", r"FTP|文件传输", "文件传输"),
    ("3-5", r"邮件|邮箱|SMTP", "邮件服务"),
    (
        "2-2",
        r"(?<![A-Za-z])IP(?![A-Za-z])|掩码|地址|网段|(?:\d{1,3}\.){3}\d{1,3}/\d{1,2}\b",
        "地址使用",
    ),
    ("6-1", r"路由|网关|下一跳", "网关与转发"),
    ("5-5", r"备用|备份|双链路|冗余", "设备故障的影响"),
    ("L4", r"ping|连通|测试|验证", "检查连接"),
    ("1-4", r"端口|网线|光纤|网卡|接口", "接入方式"),
    (
        "1-1",
        r"终端|访问|用户|服务|共享|打印|电脑|工作站|主机|联网|查阅|互通|查询机|检索",
        "通信需求",
    ),
)
UNCLEAR = re.compile(
    r"看不清|无法识别|图像模糊|看不出|难以辨认|无法辨认|过于模糊|不清晰|无法确认|待核实|未知|尚不明确|不确定|无法确定"
)
STOP = set(
    "一台 一条 多台 一组 需要 接入 使用 接到 接在 连接 可以 这里 通过 提供 配置 可见 方案 设计 学生 项目 设备 网络 图中 终端 图上 实现 访问 确保 进行 设置 已经 一个 分别 如何 什么 本次 要求 实际 说明 条件 情况 信息 是否 之间 相关 服务 计算 网络 项目 下的 模拟 业务 这台 功能 作用 请问 其中".split()
)


def stuck(t):
    return bool(t.get("skip") or STUCK.fullmatch(t.get("answer", "")))


def assisted(t):
    return any(
        t.get(k) for k in ("hinted", "assisted", "simplified", "follow", "seen_example")
    )


def tier(turns):
    passed = 0
    for t in reversed(turns[-4:]):
        if (
            not t.get("answer")
            or assisted(t)
            or stuck(t)
            or t.get("review", {}).get("status") != "已说明"
        ):
            break
        passed += 1
    return passed // 2


def too_hard(q, level):
    # In a single verification task, embedded 是否 is not a second question.
    # Keep other clauses, standalone yes/no questions and multiple checks gated.
    checks = re.sub(
        r"((?:怎样|怎么|如何|看什么|看哪一项|用什么|查什么|凭什么|哪项|哪个|哪种)[^，,。？?；;、]{0,7}?(?:判断|检查|确认|核实|核对|验证|观察|看出|知道|确定|查|看)[^，,。？?；;、]{0,24})是否",
        r"\1",
        q,
        count=1,
    )
    return bool(
        len(q) > LEVELS[level][2]
        or HARD.search(q)
        or MULTI.search(q)
        or len(ASK_WORD.findall(checks)) > 1
        or len(set(TERMS.findall(q.upper()))) > (1 if not level else 2)
    )


def tokens(text):
    return (
        set(re.findall(r"[a-z][a-z0-9.-]*", text.lower()))
        | set(re.findall(r"(?=([\u4e00-\u9fff]{2}))", text))
    ) - STOP


def certain(text):
    return "，".join(
        p for p in re.split(r"[。；，;,\n]", text) if not UNCLEAR.search(p)
    )


def usable(f):
    if f.get("kind") == "未知" or questioning.BLOCKED.search(f["detail"]):
        return ""
    return certain(f["detail"]).strip()


def relevant_calculation(raw, text):
    """Never let numbers supplied only by a model enter the project's verification log."""
    values = set(re.findall(r"(?<![\d.])\d+(?:\.\d+)?(?![\d.])", text))

    def provided(v):
        return str(v) in values or str(v).removesuffix(".0") in values

    if any(raw.get(k) and raw[k] not in text for k in ("network", "other")):
        return False
    if any(
        raw.get(k) and not provided(raw[k])
        for k in ("required", "reserved", "per_unit", "percent")
    ):
        return False
    if raw.get("units", 1) != 1 and not provided(raw["units"]):
        return False
    return all(
        not v or provided(v) for row in raw.get("items", []) for v in row.values()
    )


def source_excerpt(text, detail):
    """Locate actual sentence in a text submission, never grade a model-only quotation."""
    if not text.strip():
        return ""
    if detail in text:
        return detail
    candidates = [line.strip() for line in re.split(r"[。\n；]", text) if line.strip()]
    terms = tokens(detail)
    best = max(candidates, key=lambda x: len(tokens(x) & terms), default="")
    return (
        best[:400]
        if len(terms & tokens(best)) >= min(3, max(1, len(terms) // 2))
        else ""
    )


def ground(s, out):
    if s["mode"] == "document":
        out = report.attributed(s, out)
    if s["mode"] == "image" and s.get("online") and s.get("text", "").strip():
        out["facts"] = [
            dict(location="学生说明", detail=s["text"][:400], kind="意图")
        ] + out["facts"][:15]
    for f in out["facts"]:
        if s["mode"] == "generate":
            f["kind"] = "题设"
        elif s["mode"] == "image" and not f["location"].startswith("学生"):
            f["location"] = (
                (re.search(r"图\s*\d+", f["location"]) or ["拓扑图"])[0]
                if s["online"]
                else f["location"]
            )
            if s["online"] and f.get("kind") != "未知":
                f["kind"] = "图示"
    return out


def candidates(s):
    """Rank relations inside the allowed scope, from a specific source. No topic-only retrieval."""
    defense_evidence.install(s)
    return defense_evidence.directions(s, _candidates(s))


def _candidates(s):
    allowed = s.get("scope") or syllabus.CORE
    guidance = s.get("diagnosis", {}).get("directions") or []
    rows = {}
    for ref, f in enumerate(s["project"]["facts"], 1):
        if (
            str(ref) in s.get("defense_items", {})
            and s["defense_items"][str(ref)]["detail"] == f["detail"]
        ):
            continue
        text = usable(f)
        if text and f.get("header"):
            text += " " + f["header"]
        if not text or not tokens(text):
            continue
        boost = 50 if f.get("location", "").startswith("学生") else 0

        def add(key, anchor, focus, score, *, ref=ref, boost=boost):
            if not anchor or key not in allowed:
                return
            entry = dict(lesson=key, ref=ref, anchor=anchor, focus=focus)
            old = rows.get((ref, key))
            if not old or score + boost > old[0]:
                rows[(ref, key)] = (score + boost, entry)

        for i, d in enumerate(guidance):
            anchor = d["anchor"].strip()
            if (
                d["ref"] == ref
                and anchor.lower() in text.lower()
                and tokens(anchor)
                and d["lesson"] in allowed
                and not (
                    s["mode"] == "document"
                    and d["lesson"] == "3-1"
                    and not re.search("网页|网站|HTTP|Web", text, re.I)
                )
                and (
                    not s.get("scope")
                    or syllabus.match(syllabus.CARDS[d["lesson"]], text)
                    or any(
                        key == d["lesson"] and re.search(pat, text, re.I)
                        for key, pat, _ in CUES
                    )
                )
                and not VISUAL.search(anchor)
                and not VISUAL.search(d["focus"])
                and not questioning.BLOCKED.search(d["focus"])
                and not syllabus.contains_unselected_topic(allowed, d["focus"])
            ):
                add(d["lesson"], anchor, d["focus"], 90 - i)
        for i, (key, pat, focus) in enumerate(CUES):
            m = re.search(pat, text, re.I)
            if m:
                priority = 30 - i
                if key == "2-3" and re.search("电脑|PC|终端|打印|工作站", text, re.I):
                    priority += 10
                if key == "3-4" and re.search("自动|地址|租约", text):
                    priority += 10
                add(key, m[0], focus, priority)
        for k in allowed:
            c = syllabus.CARDS[k]
            score = syllabus.match(c, text)
            if score:
                anchor = next(
                    (
                        tag
                        for tag in sorted(
                            [c["name"], *c["tags"]], key=len, reverse=True
                        )
                        if tag.lower() in text.lower()
                    ),
                    "",
                )
                add(k, anchor, c["name"], min(25, score * 3))
    ordered = [e for _, e in sorted(rows.values(), key=lambda v: -v[0])]
    # Multiple report cards often describe the same word. Prefer different facts.
    taken = []
    extra = []
    for e in ordered:
        if any(
            v["ref"] == e["ref"] and v["anchor"].lower() == e["anchor"].lower()
            for v in taken
        ):
            extra.append(e)
        else:
            taken.append(e)
    selected = (
        topology.directions(s.get("network", {}), allowed)
        if s["mode"] in ("image", "document")
        else []
    )
    if s["mode"] == "document" and s.get("report_review"):
        return report.interleave(s, selected, taken + extra)
    if s.get("overview"):
        selected = network_review.directions(s, allowed, selected)
        if selected:
            covered = {c["lesson"] for c in selected}
            # Preserve other explicitly assigned course topics.
            return (
                selected
                + [
                    e
                    for e in (taken + extra)
                    if s.get("scope") and e["lesson"] not in covered
                ][:4]
            )
    return selected + (taken + extra)[:4]


def clarification(s):
    keys = s.get("scope") or []
    if keys:
        names = "、".join(syllabus.CARDS[k]["name"] for k in keys[:3])
        return f"这次练习范围包括「{names}」。请补一句作品中与它相关的用途或设计。"
    if s.get("mode") == "image":
        return "请补充一段确定的连接，例如“门诊电脑 — SW1 — SW2”。看不清时可以换一张局部图。"
    return "你希望哪些设备通过网络完成什么事？用一句话说说你的设计。"


def plan(s, role, *, simplify=None):
    turns = s["turns"]
    prev = turns[-1] if turns else {}
    review = prev.get("review", {})
    help_needed = bool(
        prev
        and (
            stuck(prev)
            or review.get("status") in ("需修正", "需补充")
            or review.get("action") in ("追问", "纠错", "求证")
        )
    )
    follow = bool(
        help_needed
        and not prev.get("depth")
        and not prev.get("skip")
        and not simplify
        and not s.get("replanning")
    )
    # The selected level governs the very first question; progress never unlocks
    # a harder level. A follow-up can always be easier than the selected setting.
    target_level = DIFFICULTIES.index(s.get("difficulty", "入门"))
    level = 0 if simplify or help_needed else target_level
    progress = tier(turns)
    choices = s.get("directions") or candidates(s)
    if choices and s.get("review_focus"):
        from .project_book import prioritise
        choices = prioritise(s, choices)
    if not choices:
        # Offline worksheets and pre-2.4 archives only. Online dispatch requires evidence.
        key = (s.get("scope") or ["1-1"])[0]
        name = syllabus.CARDS[key]["name"]
        choices = [
            dict(
                lesson=key,
                ref=1 if s["project"]["facts"] else 0,
                anchor=name,
                focus=name,
            )
        ]
    distributed = bool(s.get("defense_items")) and any(
        defense_evidence.family(c) != defense_evidence.family(prev) for c in choices
    )
    if distributed and not level and not simplify:
        follow = False
    target = simplify or (prev if follow else None)
    selected = None

    def same(c, t):
        return (t.get("ref"), t.get("lesson"), t.get("structure")) == (
            c["ref"],
            c["lesson"],
            c.get("structure"),
        )

    if target:
        selected = next((c for c in choices if same(c, target)), None)

    def rank(c):
        related = [t for t in turns if same(c, t)]
        fresh = int(bool(related))
        if (
            prev
            and same(c, prev)
            and not help_needed
            and len(related) == 1
            and not c.get("structure")
            and not c.get("mechanism")
            and s.get("report_review", {}).get("indexed", 0) <= 1
        ):
            fresh = 0
        return (fresh, len(related) if fresh else 0, choices.index(c))

    selected = selected or (
        defense_evidence.choose(s, choices, turns)
        if distributed
        else min(choices, key=rank)
    )
    phase, topic, _ = LEVELS[level]
    group = [t for t in turns if same(selected, t)]
    index = 1 if not group else (4 if len(group) % 2 else 2)
    if follow:
        index = prev.get("index", 1)
    if follow or simplify:
        phase = "再想一步" if follow else "换个问法"
        topic = "只补充一个要点"
    elif level < 2 and group:
        phase, topic = (
            ("试着验证", "说一个能观察的结果")
            if index == 4
            else ("说说理由", "解释一个设计选择")
        )
    goal = GOALS[level]
    if simplify:
        goal = "把当前题改为更短更直白的说法，只保留原题的一个核心目标和必要条件。"
    elif follow:
        goal = "只针对刚才没说清的一小步追问，沿用上一题的项目依据。"
    elif progress and level == 0 and not group:
        goal += "已经能独立作答，试着问一个能亲手完成的简单检查。"
    if (
        s.get("mode") == "document"
        and not level
        and not selected.get("structure")
        and not simplify
    ):
        source = s["project"]["facts"][selected["ref"] - 1] if selected["ref"] else {}
        if re.search("DHCP|自动取址|自动分配", source.get("detail", ""), re.I):
            goal += " 只问终端自动取址的一个作用、便利或一个可观察结果。不要问地址池选择、中继、报文字段或协议过程。"
        if source.get("category") == "测试记录":
            goal += " 只问本次具体测试能说明一点什么，或下一项简单检查，不要把它推广到整个网络。"
        if source.get("category") == "地址规划":
            goal += " 用部门名定位场景，只问网关或掩码其中一个的用途。不要抄地址、计算或要求回答是否。"
        if source.get("category") == "验证计划":
            goal += " 用原有业务问一次操作，只问一个验证动作。"
    if selected.get("structure"):
        row = selected["structure"]
        if not simplify:
            goal = topology.guide(row, level, follow)
        phase = "设备接入" if row["target"] == "接入位置" else "拓扑分层"
        topic = "从实际连接出发，只说一个要点"
    if selected.get("mechanism"):
        if not (simplify or follow):
            goal = network_review.objective(s, selected, level)
        phase = selected["focus"]
        topic = "结合工程说一个要点"
    if selected.get("practice_case"):
        phase = selected["practice_case"]
        topic = selected["focus"]
        goal += " 按 project_check 的具体材料问" + topic + "。"
        if not level:
            goal += " 主问和 short 都要保留定位设备，只问一个动作，避免是非题，不追问代号、数值或命令。"
            if topic == "自动取址":
                goal += " 只问 DHCP 给终端带来的便利，或怎样观察终端自动取址。主问和 short 的题干禁用“地址池”“中继”“报文”，不假设已经分配成功。"
            elif topic == "路由转发":
                goal += " 只问默认路由的作用或核实转发依据的一个操作，不考下一跳的设备名或地址。"
            elif topic == "备用路径" and phase == "独立仿真":
                goal += " 把仿真断开上联当作情境。只问备用链路的作用或断开后再试哪种通信，不问协议细节，不暗示故障原因或假定已经接管。"
            elif topic == "链路聚合":
                goal += " 并排布线不代表聚合已生效，问一个核实动作或这样设计的用途。"
        if (item := defense_evidence.item(s, selected)) and item["devices"]:
            goal += " 题干用 " + item["devices"][0] + " 定位，不考设备代号。"
        if phase == "报告差异":
            goal += " 说明要对照报告，只问一个核实动作。"
        elif phase == "运行摘录":
            goal += " 只问这次记录能帮忙检查什么或仍需哪项证据。"
    meta = selected | dict(
        difficulty=DIFFICULTIES[level],
        goal=goal,
        max_chars=LEVELS[level][2],
        progress=progress,
        index=index,
        phase=phase,
        topic=topic,
        role=role,
        depth=int(follow),
        follow=follow,
        change="",
        tier=level,
        support=bool(simplify or help_needed),
    )
    return defense_teaching.lesson_plan(s, meta)


# Negative comparison only. No question or example text is returned by the planner.
REFERENCE_EXAMPLES = frozenset(
    v[k]
    for collection in (syllabus.CARDS, syllabus.STARTERS)
    for v in collection.values()
    for k in ("question", "choice", "followup")
    if v.get(k)
)


def question_key(q):
    """Catch minor wording changes to the same task without equating different roles."""
    q = re.sub(r"[\s，,？?。]", "", q).lower()
    q = re.sub(r"^(?:请你|请)?(?:说说|解释一下|讲讲)", "", q)
    q = re.sub(r"(?:在这里|在其中|在这一步)", "", q)
    q = re.sub(
        r"(?:能?起到?|有|发挥|的作用是|负责做|要做|做)(?:什么|哪些|何)(?:样的)?(?:作用|功能)?$",
        "作用",
        q,
    )
    return re.sub("如何|怎样", "怎么", q)


def guard(s, meta, out):
    q = out["question"]
    defense_evidence.validate(s, meta, out)
    if re.search(
        r"(?:是|作为|属于|担任|承担|充当)(?:一台|本项目的)?(?:接入|汇聚|核心)层.{0,28}(?:哪.{0,3}层|什么层|什么职责|什么角色)",
        q,
    ):
        raise questioning.QuestionError(
            "题干泄露了层级结论，请只保留连接事实和一个问题。"
        )
    if (
        s.get("mode") in ("image", "document")
        and feedback.unsupported(q.rstrip("？?"))
        and not re.search("如何核实|怎么验证|如何验证|怎样验证", q)
    ):
        raise questioning.QuestionError(
            "去掉未经验证的转发路径或切换断言，只根据已知设计提问"
        )
    if meta["tier"] == 0 and re.search(
        r"地址池|中继|报文.{0,3}字段|giaddr|按位与|DORA|子网计算|匹配网段|包头|封装过程|中继代理|报文.{0,6}顺序",
        q,
        re.I,
    ):
        raise questioning.QuestionError(
            "入门仅问技术作用或一个实际操作，不问内部字段、地址池选择、中继与计算"
        )
    if too_hard(q, meta["tier"]):
        raise questioning.QuestionError(
            "题干过难或同时要求多项任务，请只问一个简单的技术作用"
        )
    if (
        VISUAL.search(q)
        or GENERIC.fullmatch(q)
        and (q.startswith("什么是") or not re.search("中|时|给|让", q))
        or re.search(r"吗[？?]$|^(?:是否|能否)|^(?:你能|请你)?(?:说出|指出|找)", q)
    ):
        raise questioning.QuestionError(
            "请结合业务问一个原理、理由或验证动作，不能认图、抄名称或只答是非"
        )
    if not meta["follow"] and not s.get("rewrite"):
        level = meta["tier"]
        if level == 2 and not (SCENARIO.search(q) and EFFECT.search(q)):
            raise questioning.QuestionError(
                "提高题请明确假设一个条件变化，只问一个影响或首项检查"
            )
        if (
            level == 1
            and not APPLICATION.search(q)
            and not (
                meta.get("structure")
                and re.search("凭什么|根据什么|看出|判断|看哪些|从何|说明", q)
            )
        ):
            raise questioning.QuestionError("基础应用题请问一个设计理由或一个验证办法")
        if (
            level < 2
            and SCENARIO.search(q)
            and re.search(
                r"故障|失败|失效|掉线|断开|断网|无法|不能|不通|中断|坏了|排查|停机|停止工作",
                q,
            )
        ):
            raise questioning.QuestionError(
                "当前难度先讲正常使用时的作用、选择或验证，暂不引入故障"
            )
    if not out["ref"] or out["ref"] != meta["ref"]:
        raise questioning.QuestionError("请使用指定的材料编号，不要切换到其他项目条件")
    f = s["project"]["facts"][out["ref"] - 1]
    evidence = usable(f)
    if f.get("header") and evidence:
        evidence += " " + f["header"]
    if s.get("mode") == "document":
        if any(
            word in q and word not in evidence
            for word in (
                "打印服务器",
                "网页服务器",
                "网站",
                "网页",
                "无线接入点",
                "防火墙",
                "邮件服务器",
                "数据库服务器",
            )
        ):
            raise questioning.QuestionError(
                "问题中出现了原文没有的设备或业务，请只用指定依据"
            )
        if (
            f.get("category") in ("验证计划", "需求")
            and re.search("已(?:经|实现|验证|成功|配置)|测试通过", q)
            and not re.search("如果|假如|假设|若", q)
        ):
            raise questioning.QuestionError("将计划误写为已完成，请改问一个验证动作")
    structure = meta.get("structure")
    if meta.get("mechanism"):
        card = network_review.get_card(s, meta)
        asked = set(network_review.aliases(q))
        if (
            asked - set(card["devices"])
            or meta["anchor"] not in asked
            or (
                card["kind"] == network_review.BUNDLE
                and any(n not in asked for n in card["devices"][:2])
                and not meta["follow"]
                and not s.get("rewrite")
            )
        ):
            raise questioning.QuestionError("用本工程指定的设备代号定位问题。")
        if card["topic"] in ("partial", "parallel") and re.search(
            "已[经有]?.{0,3}聚合|聚合成功|聚合后|捆绑后", q
        ):
            raise questioning.QuestionError("缺少聚合生效依据，只问如何核对。")
    if structure:
        topology.validate(structure, q, meta)
        evidence = " ".join(
            usable(s["project"]["facts"][ref - 1]) for ref in structure["refs"]
        )
    if not evidence or not (
        structure
        or (tokens(evidence) & tokens(q))
        or (
            meta["anchor"].lower() in q.lower()
            and meta["anchor"].lower() in evidence.lower()
        )
    ):
        raise questioning.QuestionError("题干缺少本条材料中的具体业务或技术对象")
    # Do not silently move printing from a USB host to a direct network link.
    if (
        "usb" in evidence.lower()
        and "网络打印机" not in evidence
        and re.search(
            "网络打印机|打印机的(?:MAC|IP|端口)|交换机.{0,14}(?:送到|发送给|转给)打印机",
            q,
            re.I,
        )
    ):
        raise questioning.QuestionError(
            "请区分主机共享与独立联网打印，沿用学生更正的接入方式"
        )
    # When the material identifies a use case, a generic device definition is insufficient.
    distinctive = re.findall(
        r"打印|门诊|查房|挂号|图书|阅览|病区|病房|借阅|访客|宿舍|摄像|监控|病历|收银|无线终端|手持|网站|网页|教学区|机房|护士|叫号|财务|办公|检索|实验室",
        evidence,
    )
    if (
        distinctive
        and not structure
        and not any(w in q for w in distinctive)
        and not (meta["follow"] and meta["anchor"].lower() in q.lower())
    ):
        raise questioning.QuestionError("请使用本题指定的业务对象或学生选定的技术做法")
    new_objects = (
        "病房",
        "门诊",
        "挂号",
        "查房",
        "教学楼",
        "图书馆",
        "财务",
        "病历",
        "访客",
        "收银",
        "监控",
        "宿舍",
        "借阅",
        "摄像头",
        "手机",
        "护士站",
        "检索",
        "食堂",
        "办公室",
    )
    if ("打印机" in q and not re.search("打印|Printer", evidence, re.I)) or any(
        x in q and x not in evidence for x in new_objects
    ):
        raise questioning.QuestionError("题目加入了这份依据中没有的设备或场景")
    if any(
        v.lower() not in evidence.lower()
        for v in re.findall(
            r"(?:\d{1,3}\.){3}\d{1,3}(?:/\d+)?|(?:VLAN|SW|PC|Fa|Gi|R)\s*\d+(?:/\d+)*|\d+\s*(?:台|个|条|口|人|层|Mbps)",
            q,
            re.I,
        )
    ):
        raise questioning.QuestionError("题目使用了这条材料没有提供的地址、编号或数量")
    if (
        f.get("kind") == "图示"
        and re.search("已(?:经|成功|配置|实现|连通)|无法访问|发生故障|不通|配错", q)
        and not re.search("假如|如果|假设|若", q)
    ):
        raise questioning.QuestionError("图片不能证明配置、运行或故障，请删去这个断言")
    if any(
        x.lower() not in evidence.lower()
        and not syllabus.match(syllabus.CARDS[meta["lesson"]], x)
        for x in TERMS.findall(q)
    ):
        raise questioning.QuestionError("题目增加了未经材料或本课目支持的协议")
    if any(t["question"] == q for t in s["turns"]) or q == s.get("rewrite", {}).get(
        "question"
    ):
        raise questioning.QuestionError("本轮问题与前面的问题重复")
    if not meta["follow"] and any(
        t.get("ref") == meta["ref"]
        and t.get("review", {}).get("status") == "已说明"
        and question_key(t["question"]) == question_key(q)
        for t in s["turns"]
    ):
        raise questioning.QuestionError(
            "这个要点已说清，请改问一个验证动作或不同的技术理由"
        )
    if q in REFERENCE_EXAMPLES:
        raise questioning.QuestionError("请针对当前作品重新组织问题，避免照搬例题")
    h = out["hint"]
    if (
        len(h) > 55
        or VISUAL.search(h)
        or HARD.search(h)
        or (
            meta["tier"] == 0
            and re.search(r"地址池|中继|报文字段|giaddr|按位与|DORA", h, re.I)
        )
        or syllabus.contains_unselected_topic(s.get("scope"), h)
    ):
        out["hint"] = "想想这项设计帮谁解决了什么问题。"
    return defense_teaching.clear_question(s, meta, out)


def local(s, meta, avoid=""):
    """Explicitly labeled no-key worksheet. No automatic AI failover into this path."""
    ref = meta["ref"]
    if meta.get("practice_case"):
        return defense_evidence.worksheet(s, meta, avoid)
    if meta.get("mechanism"):
        out = network_review.worksheet(s, meta, avoid)
        if out:
            return out
    if meta.get("structure"):
        out = topology.worksheet(
            meta | {"engineering": bool(s.get("packet"))},
            {t["question"] for t in s["turns"]} | {avoid},
        )
        if (
            out
            and not too_hard(out["question"], meta["tier"])
            and not syllabus.contains_unselected_topic(s.get("scope"), out["question"])
        ):
            return out
    detail = usable(s["project"]["facts"][ref - 1]) if ref else ""
    anchor = questioning.safe_part(meta["anchor"], 15) or "接入"
    context = re.search(
        r"门诊|查房|挂号|阅览|病区|病房|借阅|访客|宿舍|摄像|监控|收银|打印|教学区|机房|护士|叫号|财务|办公|检索|实验室|图书馆",
        detail,
    ) or re.search("电脑|终端|网站|网页", detail)
    actor = context[0] if context else "项目"
    if actor in anchor:
        actor = "项目"
    if (
        HARD.search(anchor)
        or re.search("与|及其|、|和", anchor)
        or len(set(TERMS.findall(anchor.upper()))) > 1
        or MULTI.search(anchor)
    ):
        anchor = next(
            (
                a
                for a in syllabus.CARDS[meta["lesson"]]["tags"]
                if len(a) < 10 and not too_hard(a, 0)
            ),
            "接入方式",
        )
    subject = f"{actor}中的{anchor}"
    if actor == "检索" and anchor == "终端":
        subject = "提供检索服务的终端"

    # A worksheet uses the components actually present in the selected sentence.
    # Vary the task for later turns about the same piece of evidence.
    prior = [t for t in s["turns"] if t.get("ref") == ref]
    repeated = any(t.get("lesson") == meta["lesson"] for t in prior)
    prefix = (
        actor if actor not in ("项目", "电脑", "终端", "打印", "网站", "网页") else ""
    )
    client = re.search("工作站|手持终端|终端|电脑|主机", detail)
    printer = "网络打印" in detail and not re.search(r"USB", detail, re.I)
    subject_role = subject
    action = subject + "正常工作"
    choice = subject
    if meta["lesson"] == "2-3" and "交换机" in detail and client:
        start = prefix + client[0]
        activity = "发送打印任务" if printer else "传送数据"
        subject_role = f"{start}{activity}时，交换机"
        action = (
            f"{start}能用网络打印机打印"
            if printer
            else f"{start}接入交换机后能正常通信"
        )
        choice = f"{start}通过交换机共享打印机" if printer else f"{start}接入交换机"
    elif meta["lesson"] in ("3-4", "R8b", "L8") and "dhcp" in detail.lower() and client:
        subject_role = f"{prefix}{client[0]}接入网络时，DHCP"
        action = f"{prefix}{client[0]}通过 DHCP 获得了地址"
        choice = f"{prefix}{client[0]}使用 DHCP"
    elif meta["lesson"] == "3-3" and "域名" in detail:
        goal = prefix + "网站" if "网站" in detail else "服务"
        subject_role = f"用域名访问{goal}时，名称解析"
        action = f"{goal}的域名能正确解析"
        choice = f"用域名访问{goal}"
    elif meta["lesson"] == "1-1" and printer and client:
        choice = f"{prefix}{client[0]}使用网络打印机"
        action = choice + "能成功打印"
        subject_role = choice

    role = (f"{subject_role}有什么作用", "想想数据要从哪里送到哪里。")
    verify = (f"怎样验证{action}", "试着做一次实际操作，想想成功时会看到什么。")
    reason = (f"{choice}有什么好处", "从使用者省去的一个步骤想起。")
    if meta.get("follow"):
        order = [(f"{subject_role}对传送数据有什么帮助", "从发送数据的设备开始想。")]
    elif meta["tier"] == 2:
        point = subject
        if meta["lesson"] == "2-3" and "交换机" in detail and client:
            point = f"{prefix}交换机"
        if "dhcp" in subject_role.lower():
            point = f"{prefix}的 DHCP 服务" if prefix else "DHCP 服务"
        activity = "打印" if printer and meta["lesson"] == "2-3" else "使用网络"
        order = [
            (
                f"如果{point}停止工作，{activity}会受到什么影响",
                "只想一下原来能做的哪件事会受影响。",
            ),
            (f"如果{point}不能正常工作，你会先检查什么", "从用户能做的一个检查开始。"),
            (f"如果{point}恢复正常，怎样验证{activity}已经恢复", "做一次实际操作。"),
        ]
    elif meta["tier"] == 1:
        order = [verify, reason] if repeated else [reason, verify]
    elif repeated:
        order = [verify, reason]
    elif prior:
        order = [reason, role]
    else:
        order = [role]
    intents = [
        "失效会影响哪项业务",
        "需要什么条件才能工作",
        "选择时要考虑什么需要",
        "出了问题可以先检查什么",
        "对用户访问有什么影响",
        "正常工作时会观察到什么",
        "与终端通信有什么联系",
        "能用什么现象说明它起了作用",
        "对数据传递有什么帮助",
        "解决了什么通信需求",
        "有什么简单的验证方法",
        "可以怎样改善使用体验",
    ]
    if meta["tier"] == 2:
        order.extend(
            (f"假设{subject}出现异常，{end}", "考虑一个可以直接观察的变化。")
            for end in (
                "先看什么现象",
                "你会如何确认",
                "怎么判断影响范围",
                "最先影响什么操作",
                "你会怎么处理",
                "你会怎样验证自己的判断",
                "用什么检查来缩小范围",
                "用户会有什么变化",
                "怎样判断问题已经解决",
            )
        )
    elif meta["tier"] == 1:
        order.extend(
            (f"{subject}{end}", "从一次操作或一个设计理由出发。")
            for end in (
                "为什么适合这里",
                "有什么可观察的效果",
                "怎样检查是否可用",
                "如何验证它的作用",
                "有什么简单的测试办法",
                "选择时要考虑什么",
                "能用什么结果证明有用",
                "怎么确认它符合需求",
                "有什么值得保留的优点",
                "可以怎么测试",
            )
        )
    order.extend([role, verify, reason])
    order.extend(
        (subject + intent, "想想用户实际操作时能观察到什么。") for intent in intents
    )
    used = {t["question"] for t in s["turns"]} | {avoid}
    for stem, hint in order:
        q = stem + "？"
        if q in used or too_hard(q, meta["tier"]):
            continue
        try:
            return syllabus.check_question(
                s, meta, dict(question=q, hint=hint, change="", ref=ref)
            )
        except questioning.QuestionError:
            continue
    raise questioning.QuestionError("此方向已练完")
