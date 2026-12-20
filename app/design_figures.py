"""Local, bounded figure analysis. No OCR, model, files or network operations.

Reuse materials.extract blocks and the PNG previews *before* report.previews
sorts them. Numbers come from the report, never from the picture ordinal.
The browser still has to corroborate image geometry against the actual PKT.
"""

import base64
import binascii
import io
import re
import unicodedata
from itertools import combinations
from math import hypot
from statistics import median

from PIL import Image, ImageChops, ImageFilter

from . import diagram, report

_FIG = re.compile(
    r"^(?:图|Fig(?:ure)?[.]?)\s*(\d{1,3})(?:\s*[-.‐‑–—]\s*(\d{1,3}))?(?!\d|[.-]\d)",
    re.IGNORECASE,
)
_TOPO = re.compile(
    r"拓扑|网络(?:架构|结构|布局)|组网|分层图|骨干网|topolog", re.IGNORECASE
)
_SCOPE = re.compile(r"^(幻灯片 \d+|第 \d+ 页)")
_PREFIX = "data:image/png;base64,"


def _lines(s):
    for line in s.splitlines():
        text = " ".join(unicodedata.normalize("NFKC", line).split())
        if text and not report.PRIVATE.search(text) and not report.SECRET.search(text):
            yield text


def _nearby(blocks, i):
    """Do not borrow a caption across pages, slides or another image."""
    current = blocks[i]
    page = _SCOPE.match(current["loc"])
    if page:
        group = [b for b in blocks if b["loc"].split(" · ")[0] == page[1]]
        texts = [s for b in group for s in _lines(b["text"])]
        multiple = sum(bool(b.get("img")) for b in group) > 1
    else:
        texts = list(_lines(current["text"]))
        multiple = False
        for step in (1, -1):
            for j in (i + step, i + 2 * step):
                if not 0 <= j < len(blocks) or blocks[j].get("img"):
                    break
                b = blocks[j]
                if b["loc"].startswith("表 "):
                    break
                lines = list(_lines(b["text"]))
                caption_line = any(_FIG.match(s) for s in lines)
                # The next paragraph after a caption often starts another section.
                if step == 1 and (j != i + 1 or not caption_line):
                    break
                # In a DOCX sequence image, caption, image, caption, never
                # let the earlier image's trailing caption label the next one.
                if step < 0 and caption_line and j and blocks[j - 1].get("img"):
                    break
                texts.extend(lines)
                if caption_line:
                    break
    labels = [(m, s) for s in texts if len(s) <= 105 and (m := _FIG.match(s))]
    if not page and len(labels) > 1:
        # Explicit cross-reference in the paragraph just above resolves ties.
        referenced = [
            x
            for x in labels
            if any(
                x[0][0].replace(" ", "") in s.replace(" ", "")
                for s in texts
                if not _FIG.match(s)
            )
        ]
        if len(referenced) == 1:
            labels = referenced
    ref, caption = "", ""
    if len(labels) == 1 and not multiple:
        m, caption = labels[0]
        ref = "图" + m[1] + ("-" + m[2] if m[2] else "")
    if not _TOPO.search(caption or " ".join(texts)):
        return
    context = " ".join(s for s in texts if not _FIG.match(s) and report.TECH.search(s))[
        :400
    ]
    return {"ref": ref, "caption": caption, "context": context}


def _icons(rgb):
    # The Packet Tracer icon colour can be very pale in pasted JPEGs.
    r, g, b = rgb.split()
    blue = ImageChops.darker(ImageChops.subtract(b, r), ImageChops.subtract(g, r))
    mask = ImageChops.multiply(
        blue.point(lambda n: 255 * (n >= 10)), g.point(lambda n: 255 * (n >= 85))
    )
    boxes = []
    for x, y, right, bottom, area in diagram._objects(mask):
        w, h = right - x, bottom - y
        if (
            9 <= min(w, h) <= max(w, h) <= 115
            and 0.48 < w / h < 3.1
            and area >= max(80, w * h * 0.38)
        ):
            boxes.append((area, (x + right) / 2, (y + bottom) / 2, w, h))
        if len(boxes) > 200:
            return []
    # Suppress text fragments, without assuming all devices have identical sizes.
    top = sorted((a for a, *_ in boxes), reverse=True)[:4]
    return [
        {"x": x, "y": y, "w": w, "h": h}
        for area, x, y, w, h in boxes
        if area >= median(top) * 0.26
    ]


def _line(ink, a, b, icons, size):
    """Check actual strokes, including dashed and double links.

    Compare a few parallel tracks with a small allowance for icon-centre
    offsets. Suppress a shortcut drawn through an intervening symbol.
    """
    x, y = a["x"], a["y"]
    dx, dy = b["x"] - x, b["y"] - y
    distance = hypot(dx, dy)
    if distance < size * 1.65:
        return 0
    ux, uy = dx / distance, dy / distance
    for c in icons:
        if c is a or c is b:
            continue
        cx, cy = c["x"] - x, c["y"] - y
        if (
            0 < cx * ux + cy * uy < distance
            and abs(cx * uy - cy * ux) < min(c["w"], c["h"]) * 0.43
        ):
            return 0
    n = 44
    step = (distance - size * 1.44) / (n - 1)
    allowed_gap = max(3, int(size * 0.61 / step))
    w, h = ink.size
    pixels = ink.load()
    tracks = []
    for offset in (0, -0.08, 0.08, -0.17, 0.17, -0.25, 0.25, -0.33, 0.33):
        if tracks and abs(tracks[0] - offset) < 0.3:
            continue
        for slope in (0, -0.12, 0.12):
            hits = gap = 0
            for j in range(n):
                along = size * 0.72 + step * j
                shift = size * (offset + slope * (j / (n - 1) - 0.5))
                i = round(x + ux * along - uy * shift)
                k = round(y + uy * along + ux * shift)
                if 0 <= i < w and 0 <= k < h and pixels[i, k]:
                    hits += 1
                    gap = 0
                else:
                    gap += 1
                    if gap > allowed_gap:
                        break
            else:
                if hits >= n * 0.58:
                    tracks.append(offset)
                    break
        if len(tracks) == 2:
            break
    return len(tracks)


def _geometry(url):
    raw = base64.b64decode(url[len(_PREFIX) :], validate=True)
    with Image.open(io.BytesIO(raw), formats=["PNG"]) as im:
        if im.width * im.height > 3_200_000:
            return [], []
        im.thumbnail((1320, 1500))
        rgb = im.convert("RGB")
    icons = _icons(rgb)
    if not 3 <= len(icons) <= 40:
        return [], []
    size = median(max(a["w"], a["h"]) for a in icons)
    ink = diagram._ink(rgb)[0].filter(ImageFilter.MaxFilter(3))
    edges = []
    for i, j in combinations(range(len(icons)), 2):
        tracks = _line(ink, icons[i], icons[j], icons, size)
        if tracks:
            edges.append([i, j, tracks])
    return icons, edges


def extract_figures(blocks, previews):
    """Return at most 12 report figures for the current browser tab."""
    found = []
    budget = 16_000_000
    for i, block in enumerate(blocks):
        pos = block.get("img")
        if not isinstance(pos, int) or not 0 < pos <= len(previews):
            continue
        info = _nearby(blocks, i)
        if not info:
            continue
        picture = previews[pos - 1]
        url = picture.get("url", "")
        if (
            picture.get("where") != block["loc"]
            or not url.startswith(_PREFIX)
            or len(url) > budget
        ):
            continue
        try:
            icons, edges = _geometry(url)
        except (binascii.Error, ValueError, OSError, Image.DecompressionBombError):
            continue
        budget -= len(url)
        found.append(
            {**info, "where": block["loc"], "url": url, "icons": icons, "edges": edges}
        )
        if len(found) >= 12:
            break
    return found
