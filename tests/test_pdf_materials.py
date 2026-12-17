"""Exercise the public PDF reader on synthetic inputs and the bundled manual."""

import io
from pathlib import Path

import pytest
from fastapi import HTTPException
from reportlab.pdfgen.canvas import Canvas

from app.materials import extract


def test_chinese_guide_as_student_material():
    manual = (
        Path(__file__).resolve().parents[1] / "docs/手册/00 学生模拟答辩使用指南.pdf"
    )
    pages = extract("guide.pdf", manual.read_bytes(), lambda raw, loc: len(raw))
    assert "第一次打开网络问辩" in pages[0]["text"]
    assert all(page["img"] > 0 for page in pages)


@pytest.mark.parametrize("password,count", [("mock-input", 1), (None, 61)])
def test_locked_and_oversize_pdfs(password, count):
    buf = io.BytesIO()
    doc = Canvas(buf, encrypt=password)
    for _ in range(count):
        doc.drawString(50, 50, "demo")
        doc.showPage()
    doc.save()
    with pytest.raises(HTTPException) as err:
        extract(
            "sample.pdf",
            buf.getvalue(),
            lambda *args: pytest.fail("unexpected preview"),
        )
    assert err.value.status_code == 422
