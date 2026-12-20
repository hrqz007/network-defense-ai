"""Deterministic walkthrough and methodology cards. Never infers image content."""

import re
from .catalog import scenarios
from . import scaffold, syllabus

GUIDES = [
    (
        "教室",
        "按讲台、学生机和移动端列出上课时同时在线的数量。",
        "画出有线与无线访问同一资源的两条路径。",
        "无线关联成功但打不开课程页时，先对照两类终端的网关与域名解析。",
        "另开一间同规模的教室",
        "VLAN 隔离与 Trunk 传输",
    ),
    (
        "宿舍",
        "以住宿区域和晚间峰值核对地址需求。",
        "画出获取租约时经过的广播边界和中继节点。",
        "释放旧租约，比较中继正常、暂停和恢复时新终端的结果。",
        "将地址服务迁入独立区域",
        "DHCP 中继",
    ),
    (
        "办公",
        "按部门列出应互通与应隔离的业务。",
        "画出办公终端到共享服务的访问路径和控制位置。",
        "用允许访问与应当拒绝的两个来源做对照。",
        "增设一个临时访客区",
        "跨 VLAN 通信与三层交换",
    ),
    (
        "机房",
        "统计学生机、教师机、网关和预留地址。",
        "对照最小可用子网与相邻地址段，标明端口余量。",
        "分别让边界终端访问课程页，记录扩容前后地址和可达性。",
        "新增 6 台同时上课的终端",
        "子网划分",
    ),
    (
        "无线",
        "先区分覆盖不足、关联失败、没有地址和业务不可用。",
        "标出移动路线、接入点、网关和应用所在区域。",
        "沿移动路径记录关联、租约和访问结果，说明模拟器不能代测的射频条件。",
        "同时接入的终端翻倍",
        "手机接入 Wi-Fi",
    ),
    (
        "分层",
        "先列出两间实训室各自访问共享资源的限制。",
        "沿请求和回程标注二层转发、网关和跨网段转发。",
        "在两侧分别验证同区和跨区访问，保留对照证据。",
        "再接入一个实验分区",
        "MAC 学习与帧转发",
    ),
    (
        "光纤",
        "清点已有终端类型、分布和可复用线路。",
        "比较介质、接口、供电与维护成本。",
        "把仿真能验证的逻辑连通和现场才能测的链路损耗分开验收。",
        "新增一间没有旧布线的房间",
        "MAC 学习与帧转发",
    ),
    (
        "课程服务",
        "从一台新开机的终端开始写出访问课程网站的步骤。",
        "画出获取地址、解析域名和访问页面的三条路径。",
        "分别使用地址和域名做对照访问，定位失败阶段。",
        "把网站迁到另一个网段",
        "DNS 域名解析",
    ),
    (
        "冗余",
        "明确维护时必须保留的那一项业务。",
        "标出正常路径与备用路径的共同故障点。",
        "改变一条上联的状态，记录中断、恢复和回退过程。",
        "一台汇聚设备进入维护",
        "HSRP 默认网关冗余",
    ),
    (
        "校园",
        "按区域列出每期必须交付的可用业务。",
        "标明地址边界、汇总位置和公共服务的依赖。",
        "按分期逐一验证跨区访问和旧业务的回归结果。",
        "第二期提前开放一个区域",
        "静态路由与往返路径",
    ),
]


def guides():
    return [
        dict(
            title=sc["title"],
            goal=sc["need"],
            sample=sc["parameters"],
            steps=list(row[1:4]),
            change=row[4],
            lab=row[5],
            knowledge=sc["knowledge"],
        )
        for sc, row in zip(scenarios(), GUIDES)
    ]


def guide_for(text):
    matches = [i for i, g in enumerate(guides()) if g["title"] in text]
    if not matches:
        matches = [i for i, r in enumerate(GUIDES) if r[0] in text]
    if not matches:
        if re.search("Wi-Fi|WiFi|AP|漫游", text, re.I):
            matches = [4]
        elif re.search("DHCP|租约", text, re.I):
            matches = [1]
        elif re.search("DNS|HTTP|域名", text, re.I):
            matches = [7]
        elif re.search("VLAN|交换", text, re.I):
            matches = [5]
        elif re.search("故障|维护|备份", text):
            matches = [8]
    return guides()[matches[0] if matches else 3]


def example(op, p, s):
    """Rule-based examples only. Real student practice uses the external workflow."""
    guide = guide_for(s["topic"] + "\n" + s["text"])
    g = guide["steps"]
    if s["mode"] == "image" and s.get("project"):
        g = s["project"]["steps"]
    if op == "generate":
        title = s["topic"][:75] or guide["title"]
        goal = guide["goal"]
        scope = s.get("scope")
        if scope and not any(
            syllabus.match(syllabus.CARDS[k], guide["sample"] + goal) for k in scope
        ):
            card = syllabus.CARDS[scope[0]]
            tag = next(
                (
                    tag
                    for tag in card["tags"]
                    if not scaffold.too_hard(tag, 0)
                    and not syllabus.contains_unselected_topic(scope, tag)
                ),
                card["name"],
            )
            goal = (
                "机房终端需要通过 DHCP 自动获取地址。"
                if tag == "DHCP" and "机房" in title
                else f"终端需要通过 {tag} 完成一次通信测试。"
            )
        return dict(
            title=title,
            brief="教学示例 · " + goal,
            facts=[
                dict(location="模拟条件", detail=guide["sample"]),
                dict(location="验收目标", detail=goal),
            ],
            unknown=["说明自己的设计边界和假设。"],
            steps=g,
        )
    if op == "image":
        return dict(
            title=s["topic"][:75] or "看图自练",
            brief="图片供你自己观察。练习只使用你写的说明，没有调用 AI 识图。",
            facts=[
                dict(location=f"看图笔记 {i + 1}", detail=line[:280])
                for i, line in enumerate(
                    [line for line in s["text"].splitlines() if line.strip()][:12]
                )
            ],
            unknown=["请自行对照原图核对设备名称、连线和配置。"],
            steps=[
                "说清希望实现的一项业务。",
                "说明接入设备在通信中的作用。",
                "说一个可以在模拟器中验证的操作。",
            ],
        )
    if op == "document":
        lines = [v for v in s["text"].splitlines() if v.strip()]
        return dict(
            title=(s["topic"] or lines[0])[:80],
            brief="文字练习 · 请围绕你写下的内容陈述设计。",
            facts=[
                dict(location=f"材料 {n + 1}", detail=v[:280])
                for n, v in enumerate(lines[:12])
            ],
            unknown=["材料未做 AI 语义审阅，请自行核对。"],
            steps=g,
        )
    if op == "diagnose":
        return dict(
            verdict=s["overview"]["design"] + "。" + s["overview"]["rationale"]
            if s.get("overview")
            else "工程自练按文件内的直连关系出题。可在工程明细里核对端口，连通性需要另做仿真。"
            if s.get("packet")
            else "看图自练不判断拓扑是否合理。你可以放大图片，逐条核对自己写的连线。"
            if s["mode"] == "image"
            else "示例练习仅按材料关键词组织问题，设计合理性请结合实测核对。",
            strengths=[],
            risks=[] if s["mode"] == "image" else [g[0]],
            tests=[c["verify"] for c in p.get("lab_checks", [])]
            or (s["project"]["steps"][-1:] if s["mode"] == "image" else [g[2]]),
            topics=[guide["goal"], g[1], guide["knowledge"], "分析单一条件变化", g[2]],
            tools=[],
        )
    if op in ("evaluate", "resolve"):
        t = s["turns"][-1]
        need = scaffold.stuck(t)
        return dict(
            status="需补充" if need else "待验证",
            comment="已记录。展开参考回答，看看你有没有说到这个要点。",
            gap=t["hint"] if need else "",
            action="追问" if need else "推进",
            tools=[],
        )
    return dict(
        summary="示例练习已完成。请结合自己的回答和真实模拟器记录逐项核对，未进行 AI 技术评价。",
        todo=g,
        checks=[
            dict(turn=0, advice=x)
            for x in [
                "检查拓扑与地址表是否一致。",
                g[2],
                g[1],
                "说明自己完成的部分及同伴如何复核。",
                "试着用一分钟讲清一个选择和一项验证。",
            ]
        ],
        retry=s["turns"][-1]["question"],
        resources=[guide["lab"]],
    )
