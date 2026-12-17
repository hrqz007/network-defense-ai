"""Publish the review companion from the same cards used by both applications."""

import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from app.syllabus import CARDS, VERSION


def guide():
    lines = [
        "# 计算机网络 · 课程知识点与参考回答",
        "",
        f"网络问辩 2.1.0　｜　课程索引 {VERSION}　｜　{len(CARDS)} 个知识点",
        "",
        "先遮住示范，试着用自己的项目回答。再逐条核对原理、设计依据和复测办法。示范里的参数属于虚构情境，未经实验的结论要注明待验证。",
        "",
        "两版使用同一份索引。自动匹配覆盖常规课程、补充专题、实验和项目答辩。编号以 X 开头的拓展专题需要主动选择。可用知识点编号、名称或关键词搜索。",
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
                "**" + card["question"] + "**",
                "",
                "**示范作答**　" + card["worked"],
                "",
                "**原理**　" + card["principle"],
                "",
                "**如何验证**　" + card["verify"],
                "",
                "课程定位　" + card["source"],
            ]
        )
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    path = root / "docs" / "课程知识点与参考回答.md"
    path.write_text(guide(), encoding="utf8", newline="\n")
    print(path.name, len(CARDS), VERSION)
