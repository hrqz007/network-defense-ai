"""Check a complete, unpacked student edition without using a key or any personal files."""

import hashlib
import json
import os
import socket
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = "文件校验.json"


def check_files(root=ROOT):
    manifest = root / MANIFEST
    if not manifest.is_file():
        raise ValueError("缺少文件校验清单。请完整解压到新的短路径。")
    hashes = json.loads(manifest.read_text("utf8"))
    if not hashes or "runtime/python.exe" not in hashes:
        raise ValueError("校验清单不完整。")
    bad = []
    for name, expected in hashes.items():
        path = (root / name).resolve()
        if not path.is_relative_to(root):
            raise ValueError("无效的校验路径。")
        try:
            with path.open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() == expected:
                    continue
        except OSError:
            pass
        bad.append(name)
    if bad:
        raise ValueError(f"有 {len(bad)} 项缺失或损坏，例如 " + "、".join(bad[:3]))
    print(f"通过　{len(hashes)} 个随包文件的 SHA-256 核对")


def available_port():
    for port in range(8795, 8895):
        with socket.socket() as sock:
            try:
                sock.bind(("127.0.0.1", port))
            except OSError:
                continue
        return port
    raise RuntimeError("本机端口不可用，请关闭旧的答辩窗口后重试。")


def check_materials():
    from io import BytesIO

    from docx import Document
    from openpyxl import Workbook
    from PIL import Image
    from pptx import Presentation

    from .materials import extract

    word = Document()
    word.add_paragraph("网络练习")
    slides = Presentation()
    slides.slides.add_slide(slides.slide_layouts[0]).shapes.title.text = "网络练习"
    sheets = Workbook()
    sheets.active["A1"] = "网络练习"
    for doc, ext in [(word, "docx"), (slides, "pptx"), (sheets, "xlsx")]:
        stream = BytesIO()
        doc.save(stream)
        result = extract("probe." + ext, stream.getvalue(), lambda *_: 1)
        if "网络练习" not in str(result):
            raise ValueError(ext + " 文档解析异常")
    sheets.close()
    for ext in ("png", "jpeg", "pdf"):
        stream = BytesIO()
        with Image.new("RGB", (50, 30), "white") as img:
            img.save(stream, format=ext)
        result = extract("probe." + ext, stream.getvalue(), lambda raw, _: len(raw))
        if not result[0].get("img"):
            raise ValueError(ext + " 预览异常")
    print("通过　Word、Excel、PowerPoint、PDF、PNG 和 JPEG 材料读取")


def check():
    print("网络问辩 · 本机自检（不会调用模型或读取练习记录）", flush=True)
    if (
        sys.version_info[:2] != (3, 12)
        or sys.maxsize < 2**32
        or not sys.flags.isolated
        or any(not Path(p).resolve().is_relative_to(ROOT) for p in sys.path)
    ):
        raise ValueError("请用包内的 Windows x64 启动脚本运行。")
    check_files()
    import asyncio
    import ssl
    import tempfile

    import certifi
    import uvicorn

    from . import coach, practice, syllabus
    from .local_store import windows_secret

    ssl.create_default_context(cafile=certifi.where())
    port = available_port()
    print(
        f"通过　随包 Python {sys.version.split()[0]}、HTTPS 证书、Uvicorn {uvicorn.__version__} 与本机端口 {port}"
    )
    check_materials()
    from . import engineering, engineering_review, pt_bridge

    trial = engineering_review.build(
        engineering_review.Submission(
            claims=[
                {
                    "source": "第 1 段",
                    "kind": "service",
                    "token": "NAT",
                    "assertion": "设计",
                }
            ]
        )
    )
    if not trial["library"] or not any(
        x["rule"] == "RUN-NAT-MISSING" for x in trial["findings"]
    ):
        raise ValueError("工程点评知识或课堂检查异常。")
    from . import lessons

    if not lessons.lookup("5-4.2", "DHCP中继") or any(
        k not in lessons.CHECKS for c in lessons.COMMANDS for k in c["keys"]
    ):
        raise ValueError("课件命令索引不完整。")
    print(
        f"通过　{len(lessons.LECTURES)} 讲、{len(lessons.CHECKS)} 个课件考点与 {len(lessons.COMMANDS)} 组命令对应关系"
    )
    from . import radius_lab, remote_lab
    from .access_study import InsidePath, VpnProfile

    probe = VpnProfile(
        ike="v1",
        cipher="aes256",
        hash="sha1",
        auth="psk",
        group=2,
        esp="3des",
        integrity="sha1",
    )
    # Explain the bounded legacy dependency in the student console. Keep
    # provider errors and unrelated warnings visible.
    import warnings

    from cryptography.utils import CryptographyDeprecationWarning

    with warnings.catch_warnings():
        warnings.filterwarnings(
            "ignore",
            message="Diffie-Hellman over finite fields .*",
            category=CryptographyDeprecationWarning,
            module=r"app\.ike_lab",
        )
        import secrets

        marker = secrets.token_hex(16)
        path = InsidePath(
            capacity=2,
            slot=1,
            prefix=24,
            probes=[
                {
                    "target": "SRV1",
                    "kind": "server",
                    "state": "reply",
                    "sent": 1,
                    "arrived": 1,
                    "replies": 1,
                    "replySeq": 1,
                    "nonce": marker,
                    "echo": marker,
                }
            ],
        )
        report = remote_lab.exercise(probe, path)
        if (
            not all(radius_lab.run_radius().values())
            or report["esp"] != [1, 1]
            or report["quick"] != 3
        ):
            raise ValueError("隔离协议实验未通过，请核对加密组件和本机策略。")
    print("通过　RADIUS、XAUTH、地址下发、IKEv1、ESP 模拟收发（仅供隔离教学）")
    pt = pt_bridge.available()
    print(
        f"通过　{len(engineering.CARDS)} 条工程知识与课堂核验。Packet Tracer 为选装组件，检测版本 {pt['version'] or '未识别'}"
    )
    base = (
        Path(os.getenv("LOCALAPPDATA") or Path.home() / ".local" / "share")
        / "NetworkDefenseAI"
        / "practice"
    )
    base.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="check-", dir=base) as dest:
        app = practice.app_for(Path(dest))
        state = practice.start_state(
            practice.New(mode="generate", limit=3, online=False), False
        )
        store = app.state.store

        async def forbid(*args):
            raise RuntimeError("离线自检不允许访问外部服务。")

        for i in range(1, 4):
            asyncio.run(coach.advance(state, store.save, forbid))
            practice.apply_action(
                state, practice.Action(kind="answer", turn=i, text="机房学生")
            )
        asyncio.run(coach.advance(state, store.save, forbid))
        if store.read(state["id"])["node"] != "done" or state["calls"]:
            raise ValueError("练习回读异常")
        print(
            f"通过　{len(syllabus.CARDS)} 个课程知识点、离线三轮问答、SQLite 写入与复盘回读"
        )
    try:
        if windows_secret(windows_secret(b"probe", True), False) != b"probe":
            raise OSError()
        print("通过　Windows 当前用户凭据保护")
    except (OSError, AttributeError):
        print("提醒　系统凭据保护不可用。请在 AI 设置中仅本次使用密钥。")
    print("学生版启动检查通过。请用本机浏览器打开。云端答辩另需联网和个人 API Key。")


if __name__ == "__main__":
    try:
        check()
    except Exception as exc:  # noqa: BLE001 - show the startup failure in the launcher
        print("自检未通过　" + str(exc))
        print("请重新完整解压到本机短路径，检查可写空间与文件拦截情况。")
        sys.exit(1)
