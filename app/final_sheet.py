"""Printable view of authorized final marks. Never add hidden ratings to this workbook."""

from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.page import PageMargins

from .db import DEMO


def add_final_sheet(book, context, grade_rows):
    course, group, task = context
    rub = task.config["rubric"]
    finals = {}
    for record in grade_rows:
        if record["类型"] == "最终成绩":
            key = record["答辩编号"]
            if key not in finals or record["序号"] > finals[key]["序号"]:
                finals[key] = record
    ws = book.create_sheet("最终成绩", 0)
    ws.sheet_view.showGridLines = False
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_margins = PageMargins(
        left=0.35, right=0.35, top=0.45, bottom=0.55, header=0.2, footer=0.24
    )
    ws.oddFooter.left.text = "网络问辩   /   " + (
        "虚构演示，禁止用于正式评价" if DEMO else "课程内部使用"
    )
    ws.oddFooter.right.text = "第 &P 页   /   共 &N 页"
    ws.print_title_rows = "1:3"
    ws.freeze_panes = "D4"
    widths = [7, 19, 14] + [13] * len(rub) + [10, 22]
    count = len(widths)
    last = get_column_letter(count)
    for c, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(c)].width = w

    def cell(
        row,
        col,
        value,
        *,
        size=11,
        bold=False,
        fill="FFFFFF",
        color="193C56",
        align="center",
    ):
        item = ws.cell(row, col)
        item.value = value
        if isinstance(value, str):
            item.data_type = "s"
        item.font = Font(name="Microsoft YaHei", size=size, bold=bold, color=color)
        item.alignment = Alignment(
            horizontal=align,
            vertical="center",
            wrap_text=True,
            indent=1 if align == "left" else 0,
        )
        item.fill = PatternFill("solid", fgColor=fill)
        side = Side(style="thin", color="CAD7E1")
        if row >= 3:
            item.border = Border(bottom=side, left=side, right=side, top=side)

    def line(row, value, fill, color, height, size):
        ws.merge_cells(start_row=row, end_row=row, start_column=1, end_column=count)
        cell(
            row,
            1,
            value,
            fill=fill,
            color=color,
            size=size,
            bold=row == 1,
            align="left",
        )
        ws.row_dimensions[row].height = height

    label = "演示 · " if DEMO else ""
    line(1, f"{label}{course.name}　/　项目最终成绩", "173455", "FFFFFF", 34, 16)
    line(
        2,
        f"{course.term}　　班级　{group.name}　　任务　{task.name}",
        "EFF4F9",
        "254663",
        30,
        11,
    )
    headings = ["序号", "学号", "姓名"]
    for part in rub:
        name = part["name"]
        if len(name) == 4:
            name = name[:2] + "\n" + name[2:]
        headings.append(f"{name}\n{part['max']}%")
    headings.extend(["总分", "答辩编号"])
    for i, name in enumerate(headings, 1):
        cell(
            3,
            i,
            name,
            size=12,
            bold=True,
            fill="DBF3EC" if i == count - 1 else "E6EEF7",
        )
    ws.row_dimensions[3].height = 63
    records = sorted(finals.values(), key=lambda x: (x["学号"], x["答辩编号"]))
    for row, record in enumerate(records, 4):
        values = (
            [row - 3, record["学号"], record["姓名"]]
            + [record[r["name"]] for r in rub]
            + [record["总分"], record["答辩编号"]]
        )
        for col, value in enumerate(values, 1):
            total = col == count - 1
            cell(
                row,
                col,
                value,
                bold=total,
                fill="EAF8F3" if total else ("F5F8FC" if row % 2 else "FFFFFF"),
                size=10 if col == count else 11,
            )
        ws.row_dimensions[row].height = 27
    if not records:
        line(4, "暂无可查看的最终成绩", "FFFFFF", "506A7B", 35, 11)
    end = max(4, 3 + len(records))
    ws.print_area = f"A1:{last}{end}"
    if records:
        ws.auto_filter.ref = f"A3:{last}{end}"
    book.active = ws
