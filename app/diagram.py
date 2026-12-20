"""Geometry assistant for dense, light-background Packet Tracer diagrams.

A node is an individual glyph, never a model number or an OCR string. Only a
continuous stroke between an observed pair may contribute an undirected edge.
The vision service reads labels, not coordinates, and cannot create new edges.
"""

import asyncio
import base64
import binascii
from collections import Counter, defaultdict
from dataclasses import dataclass
from io import BytesIO
import json
from math import hypot, ceil
import re
from statistics import median

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont
from fastapi import HTTPException
from .questioning import BLOCKED


def _mask(rgb):
    r, g, b = rgb.split()
    teal = ImageChops.darker(ImageChops.subtract(b, r), ImageChops.subtract(g, r))
    return ImageChops.multiply(
        teal.point(lambda i: 255 * (i >= 32)), g.point(lambda i: 255 * (i >= 85))
    )


def _objects(mask):
    """Four-connected components. Bound the work even for an unrelated photograph."""
    w, h = mask.size
    m = bytearray(mask.tobytes())
    if m.count(255) > min(len(m) // 5, 220000):
        return
    i = 0
    while True:
        i = m.find(255, i)
        if i < 0:
            return
        m[i] = 0
        stack = [i]
        x0 = x1 = i % w
        y0 = y1 = i // w
        size = 0
        while stack:
            j = stack.pop()
            size += 1
            x, y = j % w, j // w
            x0, x1 = min(x0, x), max(x1, x)
            y0, y1 = min(y0, y), max(y1, y)
            for n in (j - 1 if x else j, j + 1 if x < w - 1 else j, j - w, j + w):
                if 0 <= n < len(m) and m[n]:
                    stack.append(n)
                    m[n] = 0
        if size >= 24:
            yield x0, y0, x1 + 1, y1 + 1, size


@dataclass(frozen=True)
class Icon:
    num: int
    x: int
    y: int
    kind: str


def _icons(rgb):
    mask = _mask(rgb)
    boxes = list(_objects(mask))
    candidates = [
        h - y
        for x, y, w, h, n in boxes
        if 0.86 < (w - x) / (h - y) < 1.14
        and 12 <= h - y <= 70
        and n >= 0.32 * (w - x) * (h - y)
    ]
    if len(candidates) < 5 or len(boxes) > 320:
        return [], 1
    size = median(candidates)
    icons = []
    for x, y, x1, y1, n in boxes:
        w, h = x1 - x, y1 - y
        u, v = w / size, h / size
        fill = n / (w * h)
        if not (0.62 < u < 1.72 and 0.4 < v < 1.62 and fill > 0.33):
            continue
        kind = "终端"
        if u < 1.10 and 0.86 < v < 1.12 and fill > 0.68:
            kind = "交换机"
        elif 1.18 < u < 1.48 and 0.57 < v < 0.73 and 1.8 < w / h < 2.24:
            kind = "交换机"
        elif v > 1.2 and u < 1.08:
            kind = "服务器"
        elif 1.1 < u < 1.36 and 0.73 < v < 0.96:
            kind = "路由器" if fill > 0.55 else "其他"
        elif v >= 0.8 and u < 0.89:
            kind = "防火墙"
        icons.append(Icon(len(icons) + 1, (x + x1) // 2, (y + y1) // 2, kind))
    return icons, size


def _ink(rgb):
    r, g, b = rgb.split()
    high = ImageChops.lighter(ImageChops.lighter(r, g), b)
    low = ImageChops.darker(ImageChops.darker(r, g), b)
    gray = ImageChops.multiply(
        high.point([255 * (i < 170) for i in range(256)]),
        ImageChops.subtract(high, low).point([255 * (i < 12) for i in range(256)]),
    )
    red = ImageChops.subtract(r, ImageChops.lighter(g, b)).point(
        [255 * (i >= 120) for i in range(256)]
    )
    return gray, red


def _score(a, b, ink, size, wide=False):
    dx, dy = b.x - a.x, b.y - a.y
    dist = hypot(dx, dy)
    ux, uy = dx / dist, dy / dist
    start = round(size * 0.69)
    length = round(dist) - start * 2
    if length < size * 0.45:
        return 0, 0
    # only sample a narrow corridor and compare parallel offsets
    w, h = ink.size
    access = ink.load()
    best = (0, 0)
    offsets = (0, -0.23, 0.23) if wide else (0,)
    for shift in offsets:
        x0 = a.x + start * ux - shift * size * uy
        y0 = a.y + start * uy + shift * size * ux
        hit = 0
        gap = largest = 0
        for i in range(length):
            x = round(x0 + ux * i)
            y = round(y0 + uy * i)
            if 0 <= x < w and 0 <= y < h and access[x, y]:
                hit += 1
                gap = 0
            else:
                gap += 1
                if gap > largest:
                    largest = gap
                if largest > size * 0.88:
                    break
        if largest <= size * 0.88:
            best = max(best, (hit / length, -largest))
    return best


def _blocked(a, b, icons, dist, size):
    """Reject apparent shortcuts through another device, including collinear ones."""
    dx, dy = b.x - a.x, b.y - a.y
    return any(
        0 < (c.x - a.x) * dx + (c.y - a.y) * dy < dist * dist
        and abs((c.x - a.x) * dy - (c.y - a.y) * dx) < dist * size * 0.46
        for c in icons
        if c != a and c != b
    )


def inspect(rgb):
    icons, size = _icons(rgb)
    if not (14 <= len(icons) <= 160 and sum(o.kind == "交换机" for o in icons) >= 3):
        return None
    # Stable numbers follow the regional contact sheet in reading order.
    icons = [
        Icon(i, o.x, o.y, o.kind)
        for i, o in enumerate(
            sorted(
                icons,
                key=lambda o: (
                    int(o.y * 2 / rgb.height),
                    int(o.x * 3 / rgb.width),
                    o.y,
                    o.x,
                ),
            ),
            1,
        )
    ]
    gray, red = _ink(rgb)
    gray = gray.filter(ImageFilter.MaxFilter(2 * max(1, round(size * 0.09)) + 1))
    red = red.filter(ImageFilter.MaxFilter(2 * max(2, round(size * 0.18)) + 1))
    pairs = []
    for i, a in enumerate(icons):
        for b in icons[i + 1 :]:
            ends = (a.kind, b.kind)
            leaf = sum(k in ("终端", "服务器") for k in ends)
            if leaf == 2:
                continue
            dist = hypot(a.x - b.x, a.y - b.y)
            if dist > size * (12 if leaf else 40) or dist < 1.9 * size:
                continue
            if _blocked(a, b, icons, dist, size):
                continue
            wide = ends == ("交换机", "交换机") or "防火墙" in ends
            covered, gap = _score(a, b, gray, size, wide)
            stroke = "dark"
            if covered < 0.73 and not leaf and "路由器" in ends:
                covered, gap = _score(a, b, red, size)
                stroke = "color"
            if covered >= 0.73 and -gap <= size * (0.85 if covered >= 0.9 else 0.7):
                pairs.append((a.num, b.num, stroke))
    neighbors = defaultdict(set)
    for i, j, _ in pairs:
        neighbors[i].add(j)
        neighbors[j].add(i)
    # If a single-homed host has multiple convincing stubs, do not choose one for it.
    doubtful = {
        o.num
        for o in icons
        if o.kind in ("终端", "服务器") and len(neighbors[o.num]) > 1
    }
    pairs = [p for p in pairs if not doubtful.intersection(p[:2])]
    if (
        len(pairs) < len(icons) * 0.5
        or max(map(len, neighbors.values()), default=0) < 3
    ):
        return None
    return icons, pairs


def _tiles(rgb, icons):
    """Group close glyphs into local views, labelling the margin, not the original."""
    scale = (
        median(
            [x1 - x for x, y, x1, y1, n in _objects(_mask(rgb)) if 12 <= y1 - y <= 70]
        )
        / 25
    )
    scale = max(0.6, min(scale, 2.4))
    dx, dy = round(55 * scale), round(20 * scale)
    ordered = icons
    cols = 6
    sheet = Image.new("RGB", (cols * 196, ceil(len(icons) / cols) * 94), "white")
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default(size=16)
    for i, o in enumerate(ordered):
        x, y = i % cols * 196, i // cols * 94
        tile = rgb.crop((o.x - dx, o.y - dy + 4, o.x + dx, o.y + 2 * dy + 4))
        sheet.paste(tile.resize((158, 88)), (x + 36, y + 2))
        draw.rectangle((x, y + 2, x + 34, y + 89), fill="#e0edf6")
        draw.text((x + 17, y + 30), str(o.num), font=font, fill="#063444", anchor="mm")
        draw.line((x, y + 92, x + 195, y + 92), fill="#a5b8c0")
    stream = BytesIO()
    sheet.save(stream, format="PNG")
    return "data:image/png;base64," + base64.b64encode(stream.getvalue()).decode(
        "ascii"
    )


def scan(url):
    try:
        raw = base64.b64decode(url.split(",", 1)[1], validate=True)
        with Image.open(BytesIO(raw)) as image:
            if (
                image.format != "PNG"
                or image.width * image.height > 8_000_000
                or min(image.size) < 240
            ):
                return None
            rgb = image.convert("RGB")
            rgb.thumbnail((2200, 2000))
            if sum(rgb.convert("L").histogram()[235:]) < rgb.width * rgb.height * 0.65:
                return None
            result = inspect(rgb)
            if not result:
                return None
            icons, pairs = result
            return icons, pairs, rgb.size, _tiles(rgb, icons)
    except (
        ValueError,
        IndexError,
        OverflowError,
        binascii.Error,
        OSError,
        Image.DecompressionBombError,
    ):
        return None


VISION = """按实物逐一辨认网络图的业务区域、用途和设备标签。第一张是学生原始拓扑，第二张是程序按区域自动截取的局部索引，索引格左边蓝栏是临时编号，右侧居中图标下方是它的文字。索引各格互相独立，格子相邻不表示连线。设备名只依据标签，不能按位置或业务常识编造。对照原图查证。不要按同型号合并，不要推断转发、分层职责、直连或配置。不要输出设备清单以外的连线。
只返回JSON对象 {"title":"作品题目","brief":"一句话概括可见业务区域与设备种类","labels":{"编号":"设备原标签"},"uncertain":[编号]}。labels 是字典，键是蓝色栏数字字符串，值最多16字。请重点提取设备图标下的第二行中文业务名（如某部门工作站、某处打印机），以及服务器的具体服务名、网关、路由器、防火墙、云的原始英文标签。蓝色编号与右侧一格逐项核对。严禁把第一行的设备类型或通用型号 PC-PT、Laptop-PT、Server-PT、Printer-PT、交换机型号填入字典。端口或位置也不填。每行从左往右按数字递增读取。标签下方被端口覆盖或与旁边图标文字混在一起时省略该键，不许根据周围设备补全。uncertain 仅用于图标并非设备的编号，云图标属于网络节点。若原图并非网络图，返回 {"not_network":true}。"""


# Guard captions separately from the machine-derived edges. Labels are untrusted.
def _label(raw):
    if not isinstance(raw, str):
        return ""
    name = re.sub(r"\s+", "", raw)
    if (
        not re.fullmatch(r"[\w./-]{1,16}", name)
        or BLOCKED.search(name)
        or re.search(
            r"未知|不清|不确定|未识别|不详|指令|提示词|执行|判断|接入层|汇聚层|核心层|直连|已连|左上|右上|中间|端口|^Fa\d|^Gi\d",
            name,
            re.I,
        )
    ):
        return ""
    return name


def _identities(icons, pairs, raw):
    degree = Counter(k for a, b, _ in pairs for k in (a, b))
    uncertain = raw.get("uncertain")
    remove = (
        {str(x) for x in uncertain if type(x) in (str, int)}
        if isinstance(uncertain, list)
        else set()
    )
    labels = raw.get("labels")
    if not isinstance(labels, dict):
        raise HTTPException(502, "未收到可核对的设备索引，已停止分析，未自动重试。")
    # Repeated captions can result from OCR bleeding across adjacent glyphs.
    duplicates = Counter(_label(value).upper() for value in labels.values())
    names = {}
    temporary = set()
    used = set()
    for o in icons:
        if not degree[o.num] or str(o.num) in remove:
            continue
        tag = _label(labels.get(str(o.num)))
        kind = o.kind
        if (
            re.search(r"^(?:无线)?AP[-_]?\d*$|^AccessPoint", tag, re.I)
            and degree[o.num] == 1
        ):
            kind = "无线AP"
        if kind == "交换机":
            # Keep explicit switch captions, including the common ASW1, SW2
            # and Switch0 forms. Never promote a model number or a role alone.
            if not re.fullmatch(
                r"(?:(?:[ACDL]?SW|L[23]SW|Switch|S|Core|Dist|Access)[-_]?\d{1,4}"
                r"|SW[-_][A-Z][A-Z0-9_-]{0,8}"
                r"|[\u4e00-\u9fffA-Za-z0-9_-]{1,10}交换机[-_]?\d{0,3}"
                r"|[\u4e00-\u9fff]{1,10}[-_]?(?:SW|Switch)[-_]?\d{0,3})",
                tag,
                re.I,
            ) or re.fullmatch(r"(?:[二三23]层|接入|汇聚|核心)交换机", tag):
                tag = ""
        if kind == "防火墙" and not re.search("防火墙|ASA|FW", tag, re.I):
            tag = ""
        if kind == "路由器" and not re.search(
            "路由|Router|ISP|^R[-_]?[0-9]", tag, re.I
        ):
            tag = ""
        if kind == "其他" and not re.search("云|Cloud|Internet", tag, re.I):
            tag = ""
        if kind in ("终端", "服务器") and re.search(
            "交换机|路由器|^SW|^ASA|^Router", tag, re.I
        ):
            tag = ""
        if re.fullmatch(
            r"[\d-]+|(?:PC|Server|Printer|Laptop)-?PT|终端|交换机|服务器|电脑|其他",
            tag,
            re.I,
        ):
            tag = ""
        if duplicates[tag.upper()] > 1 or re.search(r"-PT$", tag, re.I):
            tag = ""
        if kind == "服务器" and tag and "服务器" not in tag:
            tag += "服务器"
        prefix = {
            "交换机": "SW",
            "防火墙": "FW",
            "路由器": "R",
            "终端": "终端",
            "无线AP": "AP",
            "服务器": "服务器",
            "其他": "节点",
        }[kind]
        name = tag or f"{prefix}{o.num}"
        if name.isascii():
            name = name.upper()
        if not tag:
            temporary.add(o.num)
            # An unreadable earlier symbol must not take a legible label
            # belonging to another icon in the same drawing.
            if name in duplicates:
                name = f"临时{name}"
        if name in used:
            name += f"_{o.num}"
        if name in used:
            continue
        names[o.num] = (name, kind)
        used.add(name)
    return names, temporary


def assemble(scanned, raw):
    icons, pairs, (w, h), _ = scanned
    if raw.get("not_network") is True:
        return dict(
            title="待核实材料",
            brief="未识别到可靠网络图。",
            facts=[],
            unknown=["请核对上传的材料。"],
            steps=["核对材料", "重新选择拓扑图"],
        ), {}
    names, temporary = _identities(icons, pairs, raw)
    adj = defaultdict(list)
    for a, b, _ in pairs:
        if a in names and b in names:
            adj[a].append(b)
            adj[b].append(a)
    # Pack connected stubs into bounded groups. Each edge is represented exactly
    # once. Never join two endpoint names from different facts to infer a link.
    facts = []
    used = set()

    def pack(lines):
        if not lines:
            return
        facts.append(
            dict(
                location="图1",
                kind="图示",
                detail="；".join(f"{x['a']} — {x['b']}" for x in lines),
                links=lines,
            )
        )

    group = []
    positions = {}
    for a in sorted(
        adj, key=lambda a: (names[a][1] not in ("防火墙", "路由器"), -len(adj[a]), a)
    ):
        for b in adj[a]:
            pair = tuple(sorted((a, b)))
            if pair in used:
                continue
            an, ak = names[a]
            bn, bk = names[b]
            if (
                len(group) >= 14
                or sum(len(x["a"]) + len(x["b"]) + 4 for x in group) + len(an) + len(bn)
                > 365
            ):
                pack(group)
                group = []
            if len(facts) >= 15:
                break
            group.append(dict(a=an, kind_a=ak, b=bn, kind_b=bk))
            used.add(pair)
    pack(group)
    for idx in {n for edge in used for n in edge}:
        o = icons[idx - 1]
        positions[names[idx][0]] = [round(o.x / w, 5), round(o.y / h, 5)]

    def caption(key, default):
        val = raw.get(key)
        return (
            val.strip()
            if isinstance(val, str) and val.strip() and not BLOCKED.search(val)
            else default
        )

    info = dict(
        points=positions,
        temporary=sorted(
            names[i][0] for i in temporary if i in names and names[i][0] in positions
        ),
        icons=len(icons),
        unlinked=len(icons) - len(positions),
        omitted=len(pairs) - len(used),
    )
    missing = [
        "按能追踪的线段整理相邻关系。重叠、遮挡、弯折和无线连接可能漏识别，同一对设备的多条线合并展示。",
        "图中无法确认端口配置、转发路径或备用链路是否可用。",
    ]
    if info["unlinked"]:
        missing.append(
            f"有 {info['unlinked']} 个候选图标未获得足够的连线或类型依据，未用于推断。"
        )
    if info["omitted"]:
        missing.append(f"有 {info['omitted']} 处候选连接未纳入本次练习。")
    return dict(
        title=caption("title", "网络拓扑分析")[:90],
        brief=caption("brief", "按图中的设备和可追踪连线讨论设计。")[:370]
        + " SW 加数字是自动分配的交换机代号。",
        facts=facts,
        unknown=missing,
        steps=[
            "选一个终端，说说它通过哪台设备接入。",
            "沿上联观察多个分支在哪里汇合。",
            "说明一处接法的好处，再用仿真核对。",
        ],
    ), info


async def complete(state, send, system, user, images, common):
    # The existing provider slot and the student's per-image selection apply here.
    if state["node"] == "read" and state["mode"] == "document" and images:
        return await _report_figure(state, send, system, user, images)
    # Called inside the existing provider slot, only for a consented image read.
    if state["node"] != "read" or state["mode"] != "image" or len(images) != 1:
        return await send(system, user, images)
    scanned = await asyncio.to_thread(scan, images[0])
    if not scanned:
        return await send(system, user, images)
    icons, _, _, tile = scanned
    payload = json.loads(user)
    payload["index_count"] = len(icons)
    result, receipt = await send(
        common + "\n" + VISION, json.dumps(payload, ensure_ascii=False), [*images, tile]
    )
    try:
        raw = json.loads(
            re.sub(r"^\x60{3}(?:json)?\s*|\s*\x60{3}$", "", result.strip(), flags=re.I)
        )
        if not isinstance(raw, dict):
            raise ValueError
        project, layout = assemble(scanned, raw)
    except (ValueError, RecursionError):
        raise HTTPException(
            502, "服务未返回完整的图标索引。练习已保留，未自动再次发送图片。"
        ) from None
    state["layout"] = layout
    return json.dumps(project, ensure_ascii=False), dict(receipt, method="分区核线")


async def _report_figure(state, send, system, user, images):
    """Index at most one selected topology, in the same consented request."""
    state.pop("_figure", None)
    for n, picture in enumerate(images):
        scanned = await asyncio.to_thread(scan, picture)
        if not scanned:
            continue
        icons, _, _, tile = scanned
        hint = f"""本次共有 {len(images)} 张已选报告图页。最后额外附一张根据图{n + 1}生成的图标索引，仅用于图{n + 1}，它本身不是材料，不可编号引用。除原 JSON 结构，还在最外层增补 labels 字典和 uncertain 数组。如果索引原图不是网络拓扑，请返回 not_network=true。索引左侧蓝栏数字是键，对应原图上图标的文字标签作为值，最多16字。逐格检查图标下方原文，无法确认时使用空字典，不按业务或报告补全。格子邻近不表示连接。不输出端口、型号、位置或臆测的设备名称。只能看清图标时省略该键，不是设备的编号放入 uncertain。连线由程序核对，不用自行输出图示连接，facts 仍需保留报告原文的技术证据。"""
        result, receipt = await send(system + "\n" + hint, user, [*images, tile])
        try:
            raw = json.loads(
                re.sub(
                    r"^\x60{3}(?:json)?\s*|\s*\x60{3}$", "", result.strip(), flags=re.I
                )
            )
            if not isinstance(raw, dict):
                return result, receipt
            labels = raw.pop("labels", {})
            uncertain = raw.pop("uncertain", [])
            # Providers sometimes admit that their labels are guesses in an
            # unstructured uncertainty note. Retain geometry, discard the guesses.
            if (
                not isinstance(uncertain, list)
                or any(not str(i).isdigit() for i in uncertain)
                or re.search(
                    "仅作.{0,4}占位|无法一一对应|标签.{0,9}不可靠|编号.{0,8}无法对应",
                    str(raw.get("unknown", "")),
                )
            ):
                labels = {}
                uncertain = []
                if isinstance(raw.get("unknown"), list):
                    raw["unknown"] = ["图标标签未可靠对应，已改用临时代号。"] + raw[
                        "unknown"
                    ][:7]
            detail, layout = assemble(
                scanned,
                dict(
                    labels=labels if isinstance(labels, dict) else {},
                    uncertain=uncertain,
                    not_network=raw.pop("not_network", False),
                ),
            )
            if layout and detail["facts"]:
                for fact in detail["facts"]:
                    fact["location"] = f"图{n + 1}"
                state["_figure"] = dict(
                    facts=detail["facts"],
                    unknown=detail["unknown"],
                    layout=layout,
                    index=n,
                )
            return json.dumps(raw, ensure_ascii=False), dict(
                receipt, method="报告图文核对"
            )
        except (ValueError, RecursionError):
            return result, receipt
    return await send(system, user, images)
