"""Small generated diagrams, no student data, models or provider requests."""

import base64
import io
import json
import math
import shutil
import subprocess
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from app import design_figures, materials


def diagram(*, core=False, printer=True, double=True):
    image = Image.new("RGB", (620, 420), "white")
    draw = ImageDraw.Draw(image)
    if core:
        points = [(310, 65), (76, 355), (544, 355)]
        sizes = [(42, 42)] * 3
        edges = [(0, 1), (1, 2), (0, 2)]
    else:
        points = [(390, 90), (195, 60), (197, 245), (456, 315), (53, 130), (62, 362)]
        sizes = [(42, 42), (52, 25), (52, 25), (63, 24), (49, 40), (50, 42)]
        edges = [(0, 1), (0, 2), (1, 4), (2, 5)]
        if printer:
            edges.append((0, 3))
    for i, j in edges:
        x, y = points[i]
        xx, yy = points[j]
        for s in (-10, 10) if core and double else (0,):
            offset = s / math.hypot(xx - x, yy - y)
            dx, dy = (yy - y) * offset, (x - xx) * offset
            draw.line((x + dx, y + dy, xx + dx, yy + dy), fill="black", width=3)
    for (x, y), (w, h) in zip(points, sizes, strict=True):
        draw.rectangle(
            (x - w // 2, y - h // 2, x + w // 2, y + h // 2), fill=(75, 153, 177)
        )
    buf = io.BytesIO()
    image.save(buf, "PNG")
    return buf.getvalue()


def figures(name, raw):
    pictures = []

    def save(blob, where):
        url = "data:image/png;base64," + base64.b64encode(blob).decode()
        pictures.append({"url": url, "where": where})
        return len(pictures)

    blocks = materials.extract(name, raw, save)
    return design_figures.extract_figures(blocks, pictures)


def office_document(*, printer=True, double=True):
    from docx import Document

    doc = Document()
    doc.add_paragraph("姓名 负责人 拓扑图")
    doc.add_paragraph("资料室由本区汇聚连接两个接入分支，网络拓扑如图 5-17 所示。")
    doc.add_picture(io.BytesIO(diagram(printer=printer)))
    doc.add_paragraph("图 5- 17 资料室网络拓扑图")
    doc.add_paragraph("三核心架构图如图 8.3 所示。")
    doc.add_picture(io.BytesIO(diagram(core=True, double=double)))
    doc.add_paragraph("图 8. 3 核心层拓扑图")
    doc.add_picture(io.BytesIO(diagram()))
    doc.add_paragraph("图 9-1 路由表结果")
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_extraction_uses_actual_captions_context_and_detected_strokes():
    first, second = figures("sample.docx", office_document())
    assert [first["ref"], second["ref"]] == ["图5-17", "图8-3"]
    assert "本区汇聚" in first["context"] and "姓名" not in first["context"]
    assert first["url"].startswith("data:image/png;base64,")
    assert len(first["icons"]) == 6
    assert len(first["edges"]) == 5
    assert len(second["icons"]) == 3
    assert sorted(n for _, _, n in second["edges"]) == [2, 2, 2]
    assert "第 " in second["where"]


def test_slide_groups_do_not_borrow_a_caption_from_the_next_slide():
    from pptx import Presentation
    from pptx.util import Inches

    deck = Presentation()
    for caption in ["图7 逻辑组网图", "图8 测试记录"]:
        slide = deck.slides.add_slide(deck.slide_layouts[6])
        slide.shapes.add_textbox(0, 0, Inches(6), Inches(1)).text = caption
        slide.shapes.add_picture(io.BytesIO(diagram()), 0, Inches(1))
    buf = io.BytesIO()
    deck.save(buf)
    [row] = figures("test.pptx", buf.getvalue())
    assert row["where"].startswith("幻灯片 1") and row["ref"] == "图7"
    assert len(row["edges"]) == 5


def test_pdf_previews_use_page_text_and_decline_ambiguous_figure_numbers():
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen.canvas import Canvas

    buf = io.BytesIO()
    page = Canvas(buf, pagesize=(650, 550))
    for labels in [
        ["Fig. 3-4 Network topology"],
        ["Fig. 5 topology", "Fig. 6 topology"],
    ]:
        page.drawImage(ImageReader(io.BytesIO(diagram())), 0, 100, 620, 420)
        for i, text in enumerate(labels):
            page.drawString(30, 75 - i * 20, text)
        page.showPage()
    page.save()
    first, second = figures("test.pdf", buf.getvalue())
    assert first["ref"] == "图3-4" and first["where"] == "第 1 页"
    assert len(first["edges"]) >= 4
    assert second["ref"] == ""


def test_browser_matches_geometry_and_projects_only_traceable_aliases():
    frontend = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (frontend / "node_modules/esbuild").is_dir():
        pytest.skip("requires Node and installed frontend dependencies")
    data = [
        figures("sample.docx", office_document()),
        figures("changed.docx", office_document(printer=False, double=False)),
    ]
    script = r"""
const assert=require("node:assert/strict");
const mod={exports:{}};
new Function("module","require",require("esbuild").buildSync({
 entryPoints:["src/designFigures.tsx"],platform:"node",format:"cjs",
 packages:"external",bundle:true,write:false,
}).outputFiles[0].text)(mod,require);
const {figureFacts,alignFigures,DesignFigures}=mod.exports;
const [figs,changed]=DATA;
const p={packet:{devices:[],cables:[]},names:{SW70:"资料室"},layout:{}};
const add=(id,kind,x,y)=>{
  p.packet.devices.push({id,kind});
  if(x!==undefined)p.layout[id]={x:x*2+171,y:y*2+48,cluster:0};
};
add("SW70","三层交换机",390,90);
add("SW71","交换机",195,60);
add("SW72","交换机",197,245);
add("PC47","打印机",456,315);
add("PC48","终端",53,130);
add("PC49","笔记本",62,362);
for(const [a,b] of [["SW70","SW71"],["SW70","SW72"],["SW71","PC48"],["SW72","PC49"],["SW70","PC47"]])
  p.packet.cables.push({a,b,pa:"FastEthernet0/9"});
const mesh=(a,b,c)=>{
  for(const id of [a,b,c])add(id,"三层交换机");
  for(const [x,y] of [[a,b],[b,c],[c,a]]) p.packet.cables.push({a:x,b:y},{a:y,b:x});
};
mesh("SW81","SW82","SW83");
const aligned=alignFigures(figs,p);
const rows=figureFacts(aligned);
assert.deepEqual(rows.map(r=>r.kind),["direct","core"]);
assert.deepEqual(rows[0].devices,["SW70","PC47"]);
assert.deepEqual(rows[0].edges,[["SW70","PC47"]]);
assert.deepEqual(rows[1].devices,["SW81","SW82","SW83"]);
assert.equal(rows[1].edges.length,3);
assert.doesNotMatch(JSON.stringify(rows),/资料室|FastEthernet|base64|url|context|caption/);
const html=require("react-dom/server").renderToStaticMarkup(
  require("react").createElement(DesignFigures,{figures:aligned}));
assert.match(html,/放大原图/);
assert.match(html,/FastEthernet0\/9/);
assert.match(html,/图示不能证明/);
assert.deepEqual(figureFacts(alignFigures(aligned)),[]);
const read=source=>figureFacts(alignFigures(source,p));
assert.ok(!read(changed).some(x=>x.kind==="direct" || x.kind==="core"));
assert.deepEqual(read([figs[0],figs[0]]),[]);
mesh("SW91","SW92","SW93");
assert.deepEqual(read([figs[1]]),[]);
p.packet.cables.splice(4,1);
assert.ok(!read(figs).some(x=>x.kind==="direct"));
delete p.layout;
assert.deepEqual(read(figs),[]);
"""
    subprocess.run(
        ["node", "-"],
        cwd=frontend,
        input=script.replace("DATA", json.dumps(data)),
        encoding="utf-8",
        check=True,
        timeout=25,
    )
