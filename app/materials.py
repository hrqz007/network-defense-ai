"""Office and image evidence extraction shared by classroom and standalone practice."""

import io
import math
import threading
import zipfile
from contextlib import closing

from fastapi import HTTPException
from PIL import Image, ImageOps


_pdf_lock = threading.Lock()


def require(ok, message):
    if not ok:
        raise HTTPException(422, message)


TYPES = {
    "docx",
    "pdf",
    "pptx",
    "xlsx",
    "txt",
    "md",
    "markdown",
    "png",
    "jpg",
    "jpeg",
    "pkt",
    "pkz",
}


def zipcheck(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        files = z.infolist()
        require(
            len(files) <= 2500
            and sum(f.file_size for f in files) < 80_000_000
            and not any("vbaproject" in f.filename.lower() for f in files),
            "文档过大或含宏",
        )


def extract(name, raw, save, preview_size=(1600, 2000)):
    ext = name.rsplit(".", 1)[-1].lower()
    require(
        ext in TYPES and 0 < len(raw) <= 25_000_000, "文件为空、超过 25 MB 或类型不支持"
    )
    blocks = []
    chars = 0
    images = 0

    def put(loc, text="", image=None):
        nonlocal chars, images
        text = str(text).strip()
        if not text and not image:
            return
        chars += len(text)
        require(len(blocks) < 1800 and chars <= 180000, "文档内容过长，请分拆提交")
        b = dict(loc=loc, text=text)
        if image:
            images += 1
            require(images <= 60, "每份文件最多 60 张预览图")
            with Image.open(io.BytesIO(image)) as im:
                require(im.width * im.height <= 22000000, "图片尺寸过大")
                im = ImageOps.exif_transpose(im)
                im.thumbnail(preview_size)
                dst = io.BytesIO()
                im.convert("RGB").save(dst, "PNG")
                b["img"] = save(dst.getvalue(), loc)
        blocks.append(b)

    f = io.BytesIO(raw)
    if ext in ("docx", "xlsx", "pptx"):
        zipcheck(raw)
    if ext in ("pkt", "pkz"):
        return []
    if ext in ("txt", "md", "markdown"):
        try:
            t = raw.decode("utf-8-sig")
        except UnicodeError:
            t = raw.decode("gb18030")
        require("\0" not in t, "文本编码错误")
        for i, line in enumerate(t.splitlines(), 1):
            put(f"第 {i} 行", line)
    elif ext in ("jpg", "jpeg", "png"):
        put("图片 1", image=raw)
    elif ext == "pdf":
        import pypdfium2 as pdf

        # PDFium is not thread-safe, even across unrelated documents.
        try:
            with _pdf_lock, pdf.PdfDocument(raw) as book:
                require(
                    pdf.raw.FPDF_GetSecurityHandlerRevision(book) == -1
                    and 0 < len(book) <= 60,
                    "PDF 已加密、没有内容或超过 60 页",
                )
                for index in range(len(book)):
                    with (
                        closing(book[index]) as page,
                        closing(page.get_textpage()) as text_page,
                    ):
                        width, height = page.get_size()
                        require(
                            all(math.isfinite(d) and d > 0 for d in (width, height)),
                            "PDF 页面尺寸无效",
                        )
                        scale = min(1.65, 1500 / max(width, height))
                        text = text_page.get_text_bounded().replace("\r\n", "\n")
                        with closing(page.render(scale=scale)) as bitmap:
                            dst = io.BytesIO()
                            with bitmap.to_pil() as preview:
                                preview.save(dst, "PNG")
                        put(f"第 {index + 1} 页", text, dst.getvalue())
        except pdf.PdfiumError as exc:
            raise HTTPException(
                422, "无法读取 PDF，请检查文档是否损坏或加密。"
            ) from exc
    elif ext == "docx":
        from docx import Document
        from docx.oxml.ns import qn
        from docx.table import Table

        doc = Document(f)
        para = tab = 0
        for part in doc.iter_inner_content():
            if isinstance(part, Table):
                tab += 1
                loc = f"表 {tab}"
                for j, r in enumerate(part.rows, 1):
                    put(
                        f"{loc} · 第 {j} 行",
                        " | ".join(" ".join(c.text.splitlines()) for c in r.cells),
                    )
            else:
                para += 1
                loc = f"第 {para} 段"
                put(loc, part.text)
            for j, node in enumerate(part._element.xpath(".//a:blip"), 1):
                rid = node.get(qn("r:embed"))
                if rid:
                    put(f"{loc} · 图 {j}", image=doc.part.related_parts[rid].blob)
    elif ext == "pptx":
        from pptx import Presentation
        from pptx.enum.shapes import MSO_SHAPE_TYPE as MS

        def shapes(seq, base):
            for j, shape in enumerate(seq, 1):
                loc = f"{base} · 对象 {j}"
                if shape.shape_type == MS.GROUP:
                    shapes(shape.shapes, loc)
                elif shape.shape_type == MS.PICTURE:
                    put(loc, image=shape.image.blob)
                elif shape.has_table:
                    for k, row in enumerate(shape.table.rows, 1):
                        put(f"{loc} · 表行 {k}", " | ".join(c.text for c in row.cells))
                elif shape.has_text_frame:
                    put(loc, shape.text)

        for i, slide in enumerate(Presentation(f).slides, 1):
            shapes(slide.shapes, f"幻灯片 {i}")
    else:
        import openpyxl

        wb = openpyxl.load_workbook(f, keep_links=False, data_only=False)
        for sheet in wb:
            require(sheet.max_row * sheet.max_column < 300000, "工作表范围过大")
            for j, row in enumerate(sheet.values, 1):
                put(
                    f"{sheet.title} · 第 {j} 行",
                    " | ".join("" if v is None else str(v) for v in row).strip(" |"),
                )
            for j, img in enumerate(sheet._images, 1):
                put(f"{sheet.title} · 图 {j}", image=img._data())
        wb.close()
    require(blocks, "没有可预览的材料，请另附文字或截图")
    return blocks
