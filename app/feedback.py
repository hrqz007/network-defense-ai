"""Match the displayed task and bound feedback to the evidence in a student work."""

import re

POLICY = """同一交换机只表明物理接入相近。没有接口 VLAN、主机子网、网关与转发记录，不可断言流量在本地转发、无需经过核心或一定经某设备。双上联仅提供可能的备用路径，不保证自动切换。普通 ping 回显不能证明具体路径或应用可用。报告写明的计划、命令示例、作者声称的结果、实际测试记录要区分。仅在限定测试条件和范围内引用报告的观察，不把成功外推到所有业务。hint、accept、reference、反馈和复盘都要遵守这些界限。"""

LOCAL = "接在同一台交换机上有利于就近接入。能否本地转发还要核对 VLAN、IP 子网和网关，并在模拟模式中观察实际路径。"
BACKUP = (
    "双上联提供了备用路径的可能。能否自动切换，需要在模拟器副本中断开一条上联并复测。"
)
PING = "ping 回显只能说明本次探测得到了响应。要确定路径请看模拟模式的事件列表，要确认应用可用请实际访问服务。"
ISOLATION = "这是对访问隔离的检查。一次访问失败也可能是目标不可用。先用获准的终端访问同一目标，再对比受限终端的结果。"
PATH = (
    "这是按连接推测的可选路径。实际转发经过哪些设备，还要结合配置与模拟器事件列表确认。"
)

# Only replace an unsupported assertion. Preserve other feedback and quotations in
# the source materials. A possible path in the drawing is not a packet trace.
_CLAIMS = [
    (
        ISOLATION,
        r"(?:访问不通|访问失败|无法访问|连不上|访问不了|不能访问|不通|超时|不可达|收不到回复|被拒绝).{0,12}(?:说明|证明|代表|表明|意味着|就是|确定|确认).{0,12}(?:规则|策略|隔离|ACL|访问控制).{0,8}(?:起了作用|起作用|生效|正确|正常|有效|成功|实现|奏效)",
    ),
    (
        PING,
        r"(?i:ping|回显).{0,20}(?:证明|说明|代表|确认|表明|意味着|就能|可知).{0,18}(?:路径|经过|二层|业务正常|(?:应用|服务|网站|网页).{0,6}(?:通|正常|访问|可用))",
    ),
    (
        BACKUP,
        r"没有单点故障|一定能切换|保证.{0,6}业务连续|(?:必定|一定|保证|确保|实现了|可以|能|就会|可|会|已|自动).{0,5}(?:自动切换|切到备用|无缝切换|不中断|不会中断|无单点故障)|(?:双上联|两条上联|冗余链路).{0,16}(?:自动切换|自动接管|不会断|不中断|不会中断)",
    ),
    (
        LOCAL,
        r"不用绕到核心层|不会绕经核心|(?:同一|一台).{0,5}交换机.{0,8}(?:直接通信|直接互通|直接转发|就能互通)|(?:不(?:需要?|用|会|必|走)|无需|无须|免去|避免|绕过|省去).{0,9}(?:核心|上联|网关|三层|汇聚)|(?:本地|就近|交换机内|本机|二层内)(?:直接|完成|就能|即可|进行)?(?:转发|交换|互通|通信)|(?:流量|路径).{0,5}(?:更短|最短|只在|留在|不出)|(?:直接|只在).{0,6}交换机.{0,6}(?:完成|转发)",
    ),
    (
        PATH,
        r"(?:流量|报文|数据包|分组|实际路径|通信路径|业务路径|转发路径).{0,15}(?:经过|经由|走向|先到|将走|必经|必走|依次通过|必然|就是|为[:：]?)|(?:一定|必然|必定|肯定|必须|必经)(?:会|要)?(?:走|经过|通过|经由)(?:[A-Za-z0-9]|这台|该|核心|汇聚)",
    ),
]
_CONDITIONAL = re.compile(
    r"可能|或许|未必|不足以|无法|不代表|不能|尚不|不一定|不等于|仍需|取决于|有机会|有望|可选|推测|核实|核对|是否|能否|待验证|观察|不能确定|不能说明|不保证|难以|暂不|不说明"
)
_IF_LOCAL = re.compile(
    r"(?:若|如果|当|前提).{0,32}(?:同一|相同|同个|同)(?:个)?\s*VLAN.{0,25}(?:同一|相同|同)(?:个)?\s*(?:IP\s*)?(?:子网|网段)",
    re.IGNORECASE,
)


def unsupported(sentence):
    text = re.sub(r"\s+", "", sentence)
    if (text.endswith(("？", "?"))) and not re.search(
        r"无需|不用|一定|必经|必然", text
    ):
        return ""
    for replacement, pattern in _CLAIMS:
        for match in re.finditer(pattern, text):
            context = text[max(0, match.start() - 12) : match.end()]
            if _CONDITIONAL.search(context) or re.search(
                "不能|不足|不等于|不能据此|无法|尚不能", text[: match.end()]
            ):
                continue
            # A stable default gateway setting is different from bypassing a gateway.
            if replacement == LOCAL and re.search(
                r"(?:不(?:需要?|用|会|必)|无需|无须|免去|避免).{0,6}(?:换|改|变更|设置|配置|调整|填写|手动输入|重设).{0,5}网关$",
                match.group(),
            ):
                continue
            if replacement == LOCAL and _IF_LOCAL.search(text):
                continue
            return replacement
    return ""


def qualify(text):
    """Never edit a student's submission. Apply only to generated prose."""
    if not text:
        return text
    parts = []
    for sentence in re.findall(r"[^。！？!?\n；;]+[。！？!?\n；;]*", text):
        replacement = unsupported(sentence)
        if replacement:
            if replacement not in parts:
                parts.append(replacement)
        else:
            parts.append(sentence)
    return "".join(parts) or text


def review(out):
    for k in ("brief", "verdict", "comment", "gap", "reference", "summary", "accept"):
        if isinstance(out.get(k), str):
            out[k] = qualify(out[k])
    for k in ("strengths", "risks", "tests", "steps", "todo", "topics"):
        if k in out:
            out[k] = [qualify(line) for line in out[k]]
    for check in out.get("checks", []):
        check["advice"] = qualify(check["advice"])
    return out


def orient(meta, out):
    """Recompute after the model's short form, retry or simplification has won."""
    q = out["question"]
    row = meta.get("structure") or {}
    hint = out.get("hint", "")
    benefit = re.search("好处|优点|优势|便利|益处|帮助|价值", q)
    risk = re.search("风险|注意|隐患|不足|坏处|缺点|不妥", q)
    if re.search(
        "哪种检查|哪类检查|什么检查|在检查什么|验证什么|在验证哪|哪种测试|哪类测试", q
    ):
        topic, clue = (
            "说说这一步在检查什么",
            "想想这两端原本应该允许访问，还是限制访问。",
        )
        if not re.search("访客|限制|隔离|办公区", q):
            clue = "想想这一步操作对应哪项需求。"
    elif re.search("哪.{0,3}(?:访问路径|通信方向|通信双方)|从谁到谁", q):
        topic, clue = "说清从谁到谁", "想想谁发起访问，目标是哪台设备。"
    elif re.search("验证|测试|检查|ping|回显|回复", q, re.IGNORECASE) and re.search(
        "能说明什么|说明了什么|证明什么|说明什么|意味着什么", q
    ):
        topic, clue = "只说这次测试能说明什么", "回到本次操作，想想实际收到了什么结果。"
    elif re.search(
        r"怎么(?:查|测|知道|确认)|怎样(?:查|测|知道|确认)|如何(?:查|测|知道|判断)|验证|检查|测试|检验|排查|观察|核对",
        q,
    ) and not re.search("测试.*(?:作用|好处|目的)", q):
        topic, clue = "说一个检查办法就好", "想想可以观察什么现象来核对。"
    elif meta["tier"] == 2 and re.search("影响|变化|发生|结果|怎样|中断", q):
        topic, clue = "只说一个影响就好", "先看变化直接影响了哪一段通信。"
    elif benefit and risk:
        topic, clue = (
            "好处或注意事项，任选一点",
            "可以从使用方便或设备故障的影响想一想。",
        )
    elif benefit:
        topic, clue = (
            "说一个这样做的好处",
            (
                "想想其中一条上联不可用时，还有什么选择。"
                if row.get("aspect") == "双上联"
                else "想想这种安排给使用者带来什么便利。"
            ),
        )
    elif risk:
        topic, clue = "说一个需要注意的地方", "想想哪些用户或服务可能受到影响。"
    elif re.search("理由|依据|原因|为什么|为何|凭什么|看出", q):
        topic, clue = (
            ("用连接关系说明一个理由" if row else "给出一个理由就好"),
            "想想这个设计要解决什么问题。",
        )
    elif row and re.search("哪.{0,3}层|什么层|层级|更像|属于", q):
        topic = {
            "汇聚判断": "线索　这些相邻交换机各自连接了终端或无线接入点",
            "骨干判断": "线索　这些相邻设备各自汇集了多个接入分支",
        }.get(row["target"], "根据下方连接判断设备层级")
        clue = "它主要连接终端、集中接入设备，还是连接多个区域？"
    elif re.search("用途|作用|负责|目的|用来|干什么", q):
        topic, clue = "说一个用途就好", "想想它在这项业务里做了什么。"
    else:
        topic, clue = "用一句话说清一个要点", "从题中提到的对象入手。"
    meta["topic"] = topic
    if not row and not meta["follow"]:
        meta["phase"] = (
            "试着验证"
            if topic.startswith("说一个检查")
            else "条件变化"
            if meta["tier"] == 2
            else "说说理由"
            if benefit or "理由" in topic
            else "简单应用"
            if meta["tier"]
            else "基础理解"
        )
    if (
        not hint
        or unsupported(hint)
        or topic == "说说这一步在检查什么"
        or (row and re.search("上面|下面|左边|右边|上边|下边", hint))
        or hint
        in ("想想这项设计帮谁解决了什么问题。", "想想这项设计怎样帮助用户使用网络。")
        or topic in ("说清从谁到谁", "只说这次测试能说明什么")
        or (benefit and not risk and re.search("注意|风险|隐患|坏处|缺点", hint))
        or (risk and not benefit and re.search("好处|优点|优势|便利", hint))
        or (row.get("aspect") == "双上联" and benefit and not risk and meta["tier"] < 2)
    ):
        out["hint"] = clue
