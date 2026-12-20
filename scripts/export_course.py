"""Publish the review companion from the same cards used by both applications."""

import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from app.syllabus import CARDS, STARTERS, VERSION


def guide():
    lines = [
        "# 计算机网络 · 课程知识点与参考回答",
        "",
        f"网络问辩 7.0.0　｜　课程索引 {VERSION}　｜　{len(CARDS)} 个知识点",
        "",
        "此处的示例仅供课后阅读，动态提问不读取示例题干或示范作答。先遮住示范，试着用自己的项目回答。再逐条核对原理、设计依据和复测办法。示范里的参数属于虚构情境，未经实验的结论要注明待验证。",
        "",
        "两版使用同一份索引。自动匹配覆盖常规课程、补充专题、实验和项目答辩。编号以 X 开头的拓展专题需要主动选择。可用知识点编号、名称或关键词搜索。",
        "",
        "实验报告专题按实验 1 至 9 分组。每组有三道根据典型实验任务重新编写的情境题，含常见误区与延伸追问。排查时先取得证据，再判断误区是否存在。拓扑图看不出的配置或结果要向答辩人确认。",
        "",
        "| 章节 | 题目数 | 考察范围 |",
        "|---|---:|---|",
    ]
    groups = list(dict.fromkeys(c["group"] for c in CARDS.values()))
    for group in groups:
        names = [c["name"] for c in CARDS.values() if c["group"] == group]
        lines.append(f"| {group} | {len(names)} | {'、'.join(names)} |")
    prev = None
    for key, card in CARDS.items():
        if prev != card["group"]:
            prev = card["group"]
            lines.extend(["", "## " + prev])
        lines.extend(
            [
                "",
                f"### {key}　{card['name']}",
                "",
                "**入门题**　"
                + STARTERS[key]["question"]
                + "　"
                + STARTERS[key]["answer"],
                "",
                "**提示**　" + STARTERS[key]["hint"],
                "",
                "**再试一步**　"
                + STARTERS[key]["choice"]
                + "　"
                + STARTERS[key]["choice_answer"],
                "",
                "**延伸例题**　" + card["question"],
                "",
                "**示范作答**　" + card["worked"],
                "",
                "**原理**　" + card["principle"],
                "",
                "**如何验证**　" + card["verify"],
                "",
                *(
                    [
                        "**常见误区**　" + card["pitfall"],
                        "",
                        "**延伸追问**　" + card["followup"],
                        "",
                    ]
                    if "followup" in card
                    else []
                ),
                "课程定位　" + card["source"],
            ]
        )
    lines.extend(
        [
            "",
            "## 实验专题核对资料",
            "",
            "R2b 的下一跳地址解析可查 [RFC 826](https://www.rfc-editor.org/rfc/rfc826.html)。R4b 的控制连接与数据连接可查 [RFC 959](https://www.rfc-editor.org/rfc/rfc959.html)。",
            "",
            "R5a 和 R8b 的租约与中继行为可查 [RFC 2131](https://www.rfc-editor.org/rfc/rfc2131.html)。R9a 的虚拟网关与主备角色可查 [RFC 2281](https://www.rfc-editor.org/rfc/rfc2281.html)。设备命令与可用功能以实际实验平台为准。",
        ]
    )
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    path = root / "docs" / "课程知识点与参考回答.md"
    path.write_text(guide(), encoding="utf8", newline="\n")
    print(path.name, len(CARDS), VERSION)
