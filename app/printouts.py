"""Readable sections for printable reports, kept separate from machine-readable exports."""

import os
import re
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from threading import Lock
from xml.sax.saxutils import escape

from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate

HEADINGS = {
    "environment": "数据范围",
    "counts": "教学进度",
    "scenarios": "方案场景",
    "weak": "需追问的知识点",
    "missing": "缺项与矛盾",
    "final": "最终分项均值",
    "overall": "首次评分一致性",
    "dimensions": "分项差异",
    "question_types": "题型与维度",
    "distribution": "差值分布",
    "pairs": "匿名配对",
}


def clean(value):
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(value))


def sectioned(obj):
    if isinstance(obj, dict) and "答辩记录" in obj:
        yield 1, obj["项目"], obj["场景"]
        yield (
            0,
            "答辩信息",
            f"{obj['学生']}    /    V{obj['方案版本']}    /    {obj['答辩编号']}    /    {obj['状态']}",
        )
        if "最终成绩" in obj:
            yield 1, "教师最终评价", f"{obj['最终成绩']:g} / 100"
            for f in obj["分项评价"]:
                yield 0, f"{f['项目']}    {f['得分']:g} / {f['上限']}", f["依据"]
            if obj["教师意见"]:
                yield 0, "综合意见", obj["教师意见"]
        yield 1, "学习反馈", ""
        for name in (
            "反馈",
            "已掌握知识",
            "待改进知识",
            "方案问题",
            "变更应对",
            "验证建议",
            "能力评价",
            "下一步学习",
        ):
            if name in obj:
                yield 0, name, obj[name]
        if obj.get("原理实验室"):
            yield 0, "原理实验室", "、".join(obj["原理实验室"])
        yield 1, "方案要点与证据", ""
        missing = []
        for f in obj["方案摘要"]:
            if f["项目"] == "尚未说明的内容" and f["状态"] == "根据材料推断":
                continue
            if not f["证据编号"]:
                missing.append(f["项目"])
                continue
            ids = "、".join(str(k) for k in f["证据编号"][:6])
            yield 0, f"{f['项目']}  ·  {f['状态']}  ·  材料 {ids}", f["说明"]
        if missing:
            yield 0, "尚未定位证据", "、".join(missing)
        yield 1, "完整答辩记录", ""
        for v in obj["答辩记录"]:
            yield 2, f"第 {v['轮次']} 轮    {v['阶段']}", v["角色"]
            if v["模拟变更"]:
                yield 0, "临时模拟变更", v["模拟变更"]
            quote, _, question = v["问题"].partition("」\n")
            yield 3, v["对应位置"], quote + "」"
            yield 0, "甲方提问", question
            yield 0, "本人回答", v["回答"]
        yield 3, "材料指纹", obj["材料指纹"]
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield 1, HEADINGS.get(k, k), ""
            if isinstance(v, (dict, list)):
                yield from sectioned_values(v)
            else:
                yield 0, "", v
    elif obj:
        yield from sectioned_values(obj)
    else:
        yield 0, "", "暂无数据"


def sectioned_values(v):
    seq = v.items() if isinstance(v, dict) else enumerate(v, 1)
    if not v:
        yield 0, "", "暂无数据"
    for k, detail in seq:
        if isinstance(detail, dict):
            yield 2, ("记录 " + str(k)) if isinstance(k, int) else str(k), ""
            yield (
                0,
                "",
                "　 · 　".join(
                    str(n) + " " + str(value if value is not None else "—")
                    for n, value in detail.items()
                ),
            )
        else:
            yield 0, str(k), detail if detail is not None else "—"


@lru_cache
def font_name():
    for path in [
        os.getenv("NDA_FONT", ""),
        r"C:\Windows\Fonts\msyh.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
    ]:
        if Path(path).is_file():
            pdfmetrics.registerFont(TTFont("ReportZH", path, subfontIndex=0))
            return "ReportZH"
    pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
    return "STSong-Light"


pdf_lock = Lock()


def pdf_report(title, obj):
    with pdf_lock:
        dest = BytesIO()
        font = font_name()

        def foot(canvas, doc):
            canvas.saveState()
            canvas.setFont(font, 8.5)
            canvas.setFillColorRGB(0.34, 0.42, 0.52)
            canvas.drawString(46, 25, "网络问辩     /     Network Defense AI")
            canvas.drawRightString(A4[0] - 46, 25, "第 " + str(doc.page) + " 页")
            canvas.restoreState()

        def style(size, leading, color, before=0, keep=False):
            return ParagraphStyle(
                "text",
                fontName=font,
                fontSize=size,
                leading=leading,
                textColor=color,
                spaceBefore=before,
                spaceAfter=6,
                wordWrap="CJK",
                keepWithNext=keep,
            )

        styles = [
            style(10, 17, "#203B50"),
            style(14, 21, "#075F5A", 9, True),
            style(11, 18, "#184F78", 8, True),
            style(9, 15, "#546778"),
        ]
        flow = [Paragraph(escape(title), style(19, 30, "#112D49", 0, True))]
        for kind, name, text in sectioned(obj):
            value = escape(clean(text)).replace("\n", "<br/>")
            flow.append(
                Paragraph(
                    '<font color="#125577">'
                    + escape(clean(name))
                    + "</font>　"
                    + value,
                    styles[kind],
                )
            )
        SimpleDocTemplate(
            dest,
            pagesize=A4,
            title=title,
            author="Network Defense AI",
            leftMargin=40,
            rightMargin=40,
            topMargin=36,
            bottomMargin=44,
        ).build(flow, onFirstPage=foot, onLaterPages=foot)
        return dest


def word_report(title, obj):
    from docx import Document
    from docx.oxml.ns import qn
    from docx.shared import Pt

    doc = Document()
    for key in ("Normal", "Title", "Heading 1", "Heading 2"):
        style = doc.styles[key]
        style.font.name = "Calibri"
        style.element.rPr.rFonts.set(qn("w:eastAsia"), "微软雅黑")
    doc.styles["Normal"].font.size = Pt(10.5)
    doc.add_heading(title, 0)
    for level, label, text in sectioned(obj):
        if level in (1, 2):
            doc.add_heading(clean((label + "　" + str(text)).strip()), level)
        else:
            p = doc.add_paragraph()
            if label:
                p.add_run(clean(label) + "　").bold = True
            p.add_run(clean(text))
    dest = BytesIO()
    doc.save(dest)
    return dest
