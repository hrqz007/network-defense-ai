import csv
import io
import json

from fastapi import APIRouter
from fastapi.responses import Response

from .access import AUTH, DB, record, role, task
from .db import DEMO, MODE, Course, Defense, Group, audit, get, require
from .printouts import HEADINGS, pdf_report, word_report
from .research import analyze, gradebook, learning

router = APIRouter(prefix="/api")
FORMATS = {
    "json": "application/json",
    "csv": "text/csv",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def safe_cell(v):
    if isinstance(v, str) and v.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + v
    return v


def flatten(v, pre=""):
    if isinstance(v, dict):
        for k, x in v.items():
            yield from flatten(
                x, (pre + " / " if pre else "") + HEADINGS.get(k, str(k))
            )
    elif isinstance(v, list):
        for i, x in enumerate(v, 1):
            yield from flatten(x, pre + f" [{i}]")
    else:
        yield [pre, v if v is not None else "待复核或无数据"]


def export(title, obj, fmt, *, grade_context=None):
    require(fmt in FORMATS, "不支持该导出格式")
    body = io.BytesIO()
    if isinstance(obj, list) and obj:
        keys = list(obj[0])
        rows = [keys] + [[r.get(k) for k in keys] for r in obj]
    else:
        rows = (
            [["项目", "内容"]] + list(flatten(obj)) if obj else [["状态"], ["暂无数据"]]
        )
    if fmt == "json":
        body.write(json.dumps(obj, ensure_ascii=False, indent=2).encode())
    if fmt == "csv":
        stream = io.StringIO(newline="")
        csv.writer(stream).writerows([[safe_cell(v) for v in r] for r in rows])
        body.write(stream.getvalue().encode("utf-8-sig"))
    if fmt == "xlsx":
        from openpyxl import Workbook
        from openpyxl.styles import Alignment, Font, PatternFill
        from openpyxl.utils import get_column_letter

        wb = Workbook()
        ws = wb.active
        ws.title = title[:31]
        for row in rows:
            ws.append([safe_cell(v) for v in row])
        for i, c in enumerate(ws[1], 1):
            c.font = Font(name="Microsoft YaHei", color="FFFFFF", bold=True)
            c.fill = PatternFill("solid", fgColor="173455")
            ws.column_dimensions[get_column_letter(i)].width = (
                (45 if i == 1 else 85)
                if len(rows[0]) == 2
                else (46 if "指纹" in str(c.value) else 23)
            )
        for r in ws:
            for c in r:
                c.alignment = Alignment(vertical="center", wrap_text=True)
        ws.freeze_panes = "B2"
        ws.auto_filter.ref = ws.dimensions
        if grade_context is not None:
            from .final_sheet import add_final_sheet

            add_final_sheet(wb, grade_context, obj)
        wb.save(body)
    if fmt == "docx":
        body = word_report(title, obj)
    if fmt == "pdf":
        body = pdf_report(title, obj)
    return Response(
        body.getvalue(),
        media_type=FORMATS[fmt],
        headers={
            "Content-Disposition": f'attachment; filename="nda-{MODE}-report.{fmt}"'
        },
    )


@router.get("/tasks/{i}/analysis")
def analysis(i: str, u=AUTH, s=DB):
    return analyze(s, u, task(s, u, i))


@router.get("/tasks/{i}/export/{kind}.{fmt}")
def dashboard_export(i: str, kind: str, fmt: str, u=AUTH, s=DB):
    t = task(s, u, i)
    role(u, "teacher")
    require(kind in ["research", "grades", "analysis", "records"], "未知数据集")
    grade_context = None
    if kind == "grades":
        obj = gradebook(s, u, t)
        if fmt == "xlsx":
            group = get(s, Group, t.group_id)
            grade_context = (get(s, Course, group.course), group, t)
    elif kind == "records":
        obj = [
            {
                "答辩编号": d.code,
                "轮次": q["n"],
                "阶段": q["stage"],
                "模拟变更": q["change"],
                "问题": q["question"],
                "回答": q.get("answer", ""),
            }
            for d in s.query(Defense).filter_by(task=i)
            for q in d.turns
        ]
    else:
        stats = analyze(s, u, t)
        obj = (
            stats["pairs"]
            if kind == "research"
            else {k: v for k, v in stats.items() if k != "attention"}
        )
    audit(s, u, "导出 " + kind, i)
    s.commit()
    return export(
        ("演示 · " if DEMO else "")
        + {
            "research": "匿名配对数据",
            "grades": "成绩明细",
            "analysis": "教学分析",
            "records": "答辩记录",
        }[kind],
        obj,
        fmt,
        grade_context=grade_context,
    )


@router.get("/defenses/{i}/report.{fmt}")
def report(i: str, fmt: str, u=AUTH, s=DB):
    d = record(s, u, i)
    return export(
        ("演示 · " if DEMO else "") + "网络问辩个人学习报告", learning(s, u, d), fmt
    )
