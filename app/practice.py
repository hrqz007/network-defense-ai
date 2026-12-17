"""Loopback-only student workbench. No accounts, classroom database or grade sync."""

import asyncio
import base64
import os
import re
import secrets
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request, UploadFile, Form
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ConfigDict, SecretStr

from . import coach, providers, questioning, syllabus, tutor
from .catalog import RUBRIC
from .local_store import PracticeStore
from .materials import extract
from .rehearsal import guides

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "frontend" / "dist-student"
parser_lock = threading.Lock()


def require(ok, message, status=422):
    if not ok:
        raise HTTPException(status, message)


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Config(Input):
    provider: str
    workspace: str = ""
    key: SecretStr = SecretStr("")
    remember: bool = False


class New(Input):
    scope: list[str] = Field(default_factory=list, max_length=len(syllabus.CARDS))
    mode: Literal["generate", "document", "image"]
    topic: str = Field(default="", max_length=180)
    text: str = Field(default="", max_length=32000)
    images: list[str] = Field(default_factory=list, max_length=3)
    level: Literal["引导练习", "教室模拟"] = "引导练习"
    limit: Literal[3, 5, 8, 10] = 5
    online: bool
    consent: bool = False
    provider: str = ""


class Action(Input):
    turn: int = Field(ge=0, le=10)
    kind: Literal["answer", "hint", "finish", "skip", "draft", "correct"]
    text: str = Field(default="", max_length=2600)
    finish: bool = False
    ref: int = Field(default=0, ge=0, le=20)


def read_material(file, mode):
    ext = (file.filename or "").split(".")[-1].lower()
    is_image = mode == "image"
    require(
        ext
        in (
            {"png", "jpg", "jpeg", "webp"}
            if is_image
            else {"pdf", "docx", "pptx", "xlsx", "txt", "md", "markdown"}
        ),
        "请选择对应格式。Packet Tracer 工程请先截图。",
    )
    previews = []

    def save(raw, where):
        require(len(raw) < 8_000_000, "图片太大，请先裁切关键区域。")
        if len(previews) < 10:
            previews.append(
                dict(
                    where=where,
                    url="data:image/png;base64," + base64.b64encode(raw).decode(),
                )
            )
        return len(previews)

    try:
        with parser_lock:
            b = file.file.read(25_000_001)
            blocks = extract(
                "material." + ("png" if ext == "webp" else ext),
                b,
                save,
                preview_size=(3000, 2600) if is_image else (1600, 2000),
            )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            422, "材料无法读取，请改用清晰截图、可复制文字的 PDF 或直接粘贴文字。"
        ) from e
    body = coach.scrub(
        "\n".join(f"【{v['loc']}】{v['text']}" for v in blocks if v["text"])
    )
    return dict(
        text=body[:32000],
        cut=len(body) > 32000,
        previews=previews,
        count=sum("img" in b for b in blocks),
    )


def start_state(x, configured):
    if x.online:
        require(x.consent, "确认仅发送已脱敏的练习材料后开始。")
        require(
            configured,
            "请先在 AI 设置中填写自己的 API Key。",
        )
    else:
        require(
            not x.images and x.mode != "image",
            "拓扑图需要外部视觉服务，请先设置 API Key。",
        )
    require(
        x.mode != "document" or x.text or x.images, "请上传方案或在材料框粘贴文字。"
    )
    require(x.mode != "image" or x.images, "请粘贴或上传一张清晰的拓扑图。")
    require(x.mode != "generate" or not x.images, "AI 出项目无需图片。")
    for image in x.images:
        require(
            len(image) < 11_000_000 and image.startswith("data:image/png;base64,"),
            "图片必须为有效的预览图。",
        )
        try:
            raw = base64.b64decode(image.split(",", 1)[1], validate=True)
            require(raw.startswith(b"\x89PNG\r\n\x1a\n"), "图片格式无效。")
        except ValueError:
            raise HTTPException(422, "图片已损坏，请重新选择。")
    s = dict(
        id=secrets.token_hex(14),
        mode=x.mode,
        scope=syllabus.scope(x.scope),
        syllabus_version=syllabus.VERSION,
        topic=coach.scrub(x.topic),
        text=coach.scrub(x.text),
        images=x.images,
        online=x.online,
        provider=x.provider if x.online else "",
        limit=x.limit,
        level=x.level,
        version=coach.VERSION,
        turns=[],
        tools=[],
        events=[],
        calls=[],
        draft="",
    )
    coach.goto(s, "read")
    return s


def apply_action(s, x):
    require(
        s["node"] == "ready" and x.turn == len(s["turns"]),
        "本轮已处理，请重新打开练习。",
        409,
    )
    current = s["turns"][-1]
    if x.kind == "correct":
        require(
            s["online"] and x.turn == 1 and s["mode"] != "generate",
            "仅限文档或读图后的第一轮更正。",
        )
        require(
            1 <= len(x.text) <= 400 and len(s.get("edits", [])) < 3,
            "更正每次 1–400 字，最多 3 次。",
        )
        facts = s["project"]["facts"]
        require(x.ref <= len(facts), "材料位置无效。")
        detail = coach.scrub(x.text)
        prior = facts[x.ref - 1] if x.ref else {}
        s.setdefault("edits", []).append(
            {"ref": x.ref, "original": prior, "detail": detail}
        )
        fix = dict(
            location=("学生更正 · " + prior["location"])[:400] if prior else "学生补充",
            detail=detail,
        )
        if x.ref:
            facts[x.ref - 1] = fix
        else:
            facts.append(fix)
        s["tools"] = []
        s["turns"] = []
        s.pop("discussions", None)
        s["draft"] = ""
        s.pop("diagnosis", None)
        coach.run_tools(s, coach.fact_tools({"facts": facts}, ""))
        coach.goto(s, "diagnose")
    elif x.kind == "hint":
        current["hinted"] = True
    elif x.kind == "draft":
        s["draft"] = x.text
    elif x.kind == "finish":
        require(x.turn > 1, "至少回答一道题后再复盘。")
        s["turns"].pop()
        coach.goto(s, "report")
    else:
        require(x.text or x.kind == "skip", "请先输入回答，或选择暂时不会。")
        current.update(
            answer=coach.scrub(x.text) if x.kind == "answer" else "暂时不会",
            skip=x.kind == "skip",
        )
        s["finish"] = x.finish
        s["draft"] = ""
        coach.goto(s, "evaluate")


def app_for(root=None):
    app = FastAPI(
        title="网络问辩 · 学生模拟答辩",
        version="2.2.0",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    store = PracticeStore(root)
    app.state.store = store
    limit = asyncio.Semaphore(2)

    @app.middleware("http")
    async def local(req: Request, call_next):
        host = req.headers.get("host", "").lower()
        if (
            not re.fullmatch(r"(?:localhost|127\.0\.0\.1)(?::\d{1,5})?", host)
            or not req.client
            or req.client.host not in ("127.0.0.1", "::1")
            or req.headers.get("sec-fetch-site") == "cross-site"
            or req.headers.get("origin") not in (None, "http://" + host)
            or (req.url.path.startswith("/api/") and req.headers.get("x-nda") != "1")
        ):
            return JSONResponse({"detail": "仅限本机学生页面使用。"}, 403)
        size = req.headers.get("content-length", "0")
        if not size.isdecimal() or int(size) > 41000000:
            return JSONResponse({"detail": "本次材料过大，请精简或分开练习。"}, 413)
        r = await call_next(req)
        r.headers.update(
            {
                "Cache-Control": "no-store",
                "Referrer-Policy": "no-referrer",
                "X-Content-Type-Options": "nosniff",
                "X-Frame-Options": "DENY",
                "Content-Security-Policy": "default-src 'self'; object-src 'none'; frame-ancestors 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'",
            }
        )
        return r

    @app.exception_handler(RequestValidationError)
    async def invalid(req, exc):
        return JSONResponse({"detail": "请核对题目、练习设置、字数或图片数量。"}, 422)

    @contextmanager
    def exclusive(uid):
        with store.guard:
            require(uid not in store.busy, "本轮处理中，请稍后继续。", 409)
            store.busy.add(uid)
        try:
            yield
        finally:
            with store.guard:
                store.busy.discard(uid)

    def config_view():
        current = store.profile or {}
        return dict(
            provider=current.get("provider", "deepseek"),
            workspace=current.get("workspace", ""),
            configured=bool(current),
            remember=store.saved,
            canRemember=os.name == "nt",
            problem=store.problem,
        )

    @app.get("/api/studio")
    def studio():
        return dict(
            version=coach.VERSION,
            curriculum=syllabus.public(),
            config=config_view(),
            presets=providers.PRESETS,
            modes=coach.MODE,
            rubric=RUBRIC,
            nodes=coach.NODES,
            guides=guides(),
            history=store.history(),
        )

    def profile(x):
        providers.endpoint(x.provider, x.workspace)
        key = x.key.get_secret_value().strip()
        prior = store.profile or {}
        if (
            not key
            and x.provider == prior.get("provider")
            and x.workspace == prior["workspace"]
        ):
            key = prior["key"]
        require(
            re.fullmatch(r"[!-~]{8,512}", key), "请粘贴正确的 API Key，只填写密钥本身。"
        )
        return dict(provider=x.provider, key=key, workspace=x.workspace)

    @app.put("/api/profile")
    def configure(x: Config):
        try:
            store.set_profile(profile(x), x.remember)
        except (OSError, ValueError):
            raise HTTPException(422, "Windows 无法保护密钥。请取消记住选项后重试。")
        return config_view()

    @app.post("/api/probe")
    async def probe(x: Config):
        async with limit:
            _, meta = await providers.complete(
                profile(x), "只回答 OK。", "连接测试", probe=True
            )
            return meta

    @app.delete("/api/profile")
    def forget():
        store.set_profile(None)
        return config_view()

    @app.post("/api/material")
    def material(file: UploadFile, mode: str = Form()):
        return read_material(file, mode)

    @app.post("/api/runs")
    def new(x: New):
        s = start_state(x, store.profile and store.profile["provider"] == x.provider)
        store.save(s)
        return tutor.window(s)

    @app.get("/api/runs/{uid}")
    def read(uid: str):
        saved = store.read(uid)
        return tutor.window(saved) | dict(
            busy=uid in store.busy, can_recover=questioning.can_recover(saved)
        )

    @app.get("/api/runs/{uid}/status")
    def status(uid: str):
        s = store.read(uid, False)
        return dict(
            busy=uid in store.busy,
            node=s["node"],
            events=s["events"],
            calls=len(s["calls"]),
            error=s["error"],
        )

    @app.delete("/api/runs/{uid}")
    def remove(uid: str):
        with exclusive(uid):
            store.remove(uid)
        return {"ok": True}

    @app.post("/api/runs/{uid}/continue")
    async def resume(uid: str, recover_only: bool = False):
        with exclusive(uid):
            s = store.read(uid)
            if s["node"] in ("ready", "done"):
                return tutor.window(s)
            if questioning.can_recover(s):
                coach.use_outline(s, "旧版提问未通过格式或引用校验")
                store.save(s)
                return tutor.window(s)
            require(not recover_only, "本次进度已经更新，请重新打开练习。", 409)
            key = store.profile
            if s["online"]:
                require(
                    key and key["provider"] == s["provider"],
                    "请在 AI 设置中填写本次练习对应的服务商密钥，再继续。",
                )

            async def invoke(system, user, images):
                require(
                    key is store.profile and key,
                    "API 设置已变动，已暂停后续请求。",
                    409,
                )
                require(
                    len(s["calls"]) < 6 * s["limit"] + 10,
                    "本次练习达到模型调用保护上限，建议查看已有记录。",
                    409,
                )
                async with limit:
                    return await providers.complete(key, system, user, images)

            s["error"] = ""
            try:
                await coach.advance(s, store.save, invoke)
            except HTTPException as e:
                s["error"] = str(e.detail)
                store.save(s)
                raise
            return tutor.window(s)

    @app.post("/api/runs/{uid}/action")
    def action(uid: str, x: Action):
        with exclusive(uid):
            s = store.read(uid, pictures=x.kind != "draft")
            apply_action(s, x)
            store.save(s)
            if x.kind == "draft":
                return {"saved": True, "turn": x.turn}
            return tutor.window(s)

    @app.post("/api/runs/{uid}/talk")
    async def discuss(uid: str, x: tutor.Message):
        with exclusive(uid):
            s = store.read(uid)
            key = store.profile
            if s["online"]:
                require(
                    key and key["provider"] == s["provider"],
                    "请配置练习所用的个人密钥。",
                )

            async def invoke(a, b, c):
                async with limit:
                    return await providers.complete(key, a, b, c)

            result = await tutor.run_talk(s, x, invoke if s["online"] else None)
            store.save(s)
            return result

    @app.delete("/api/runs/{uid}/talk/{turn}")
    def clear(uid: str, turn: int):
        with exclusive(uid):
            s = store.read(uid)
            s.get("discussions", {}).pop(str(turn), None)
            store.save(s)
            return {}

    app.mount(
        "/assets",
        StaticFiles(directory=DIST / "assets", check_dir=False),
        name="assets",
    )

    @app.get("/", include_in_schema=False)
    def index():
        return FileResponse(DIST / "practice.html")

    return app
