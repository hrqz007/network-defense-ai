"""Loopback-only student workbench. No accounts, classroom database or grade sync."""

import asyncio
import base64
import json
import os
import re
import secrets
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, SecretStr

from . import (
    coach,
    design_plan,
    diagram,
    network_review,
    packet,
    project_guide,
    providers,
    pt_bridge,
    questioning,
    report,
    syllabus,
    tutor,
)
from . import engineering_review as er
from . import project_book as pb
from .catalog import RUBRIC
from .local_store import PracticeStore
from .materials import extract
from .packet import Network as PacketNetwork
from .rehearsal import guides
from .scaffold import Difficulty

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "frontend" / "dist-student"
parser_lock = threading.Lock()


def require(ok, message, status=422):
    if not ok:
        raise HTTPException(status, message)


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Launch(Input):
    sha256: str = Field(pattern="^[a-f0-9]{64}$")
    version: str = Field(pattern=r"^(?:[0-9]{1,4}(?:\.[0-9]{1,5}){1,4})?$")


class Config(Input):
    provider: str
    workspace: str = ""
    key: SecretStr = SecretStr("")
    remember: bool = False


class New(Input):
    project_id: str = Field(default="", pattern=pb.ID)
    audit_id: str = Field(default="", pattern=r"^(?:[a-f0-9]{32})?$")
    packet: PacketNetwork | None = None
    scope: list[str] = Field(default_factory=list, max_length=len(syllabus.CARDS))
    mode: Literal["generate", "document", "image"]
    topic: str = Field(default="", max_length=180)
    text: str = Field(default="", max_length=report.LIMIT)
    images: list[str] = Field(default_factory=list, max_length=3)
    figure_locations: list[str] = Field(default_factory=list, max_length=3)
    level: Literal["引导练习", "教室模拟"] = "引导练习"
    difficulty: Difficulty = "入门"
    need_topics: list[pb.Skill] = Field(default_factory=list, max_length=6)
    limit: Literal[3, 5, 8, 10] = 5
    online: bool
    consent: bool = False
    provider: str = ""


class Action(Input):
    turn: int = Field(ge=0, le=10)
    kind: Literal[
        "answer",
        "hint",
        "finish",
        "skip",
        "draft",
        "correct",
        "simplify",
        "reveal",
        "retry_question",
        "upgrade",
        "difficulty",
    ]
    difficulty: Difficulty | None = None
    text: str = Field(default="", max_length=2600)
    finish: bool = False
    ref: int = Field(default=0, ge=0, le=36)
    revision: int | None = Field(default=None, ge=0)


def read_material(file, mode, design=False):
    ext = (file.filename or "").split(".")[-1].lower()
    is_image = mode == "image"
    require(
        ext
        in (
            {"png", "jpg", "jpeg", "webp"}
            if is_image
            else {"pdf", "docx", "pptx", "xlsx", "txt", "md", "markdown"}
        ),
        "请选择对应格式。请在拓扑图答辩中直接选择普通 .pkt 工程。",
    )
    previews = []
    preview_bytes = 0

    def save(raw, where):
        require(len(raw) < 8_000_000, "图片太大，请先裁切关键区域。")
        nonlocal preview_bytes
        preview_bytes += len(raw)
        require(preview_bytes <= 96_000_000, "文档图页合计过大，请压缩图片或分拆报告。")
        if len(previews) < 60:
            previews.append(
                {
                    "where": where,
                    "url": "data:image/png;base64," + base64.b64encode(raw).decode(),
                }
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
        "\n".join(
            f"【{v['loc']}】{line.strip()}"
            for v in blocks
            for line in v["text"].splitlines()
            if line.strip()
        )
    )
    figures = []
    if not is_image:
        if design:
            from .design_figures import extract_figures

            try:
                figures = extract_figures(blocks, previews)
            except (
                ValueError,
                IndexError,
                KeyError,
                TypeError,
                OSError,
                ArithmeticError,
            ):
                # Continue with text when an embedded diagram cannot be decoded.
                figures = []
        body = report.clean(body)
        previews = report.previews(blocks, previews)
    return {
        "text": body[: report.LIMIT],
        "cut": len(body) > report.LIMIT,
        "previews": previews,
        **({"figures": figures} if design else {}),
        "count": sum("img" in b for b in blocks),
    }


def start_state(x, configured, audit=None):
    context = None
    if x.audit_id:
        require(audit and audit["id"] == x.audit_id, "找不到该点评记录。", 404)
        require(
            audit.get("canPractice") and "_material" in audit,
            "旧版记录缺少工程快照，请重新导入材料并点评。",
            409,
        )
        raw = audit["_material"]["packet"]
        require(
            x.mode == ("image" if raw else "document")
            and not (x.packet or x.images or x.figure_locations or x.topic or x.text),
            "请使用同一版点评中的材料，勿混合其他工程。",
        )
        context = er.whole.handoff(audit, er.teaching_priorities(audit))
        if raw:
            x = x.model_copy(update={"packet": PacketNetwork.model_validate(raw)})
        else:
            x = x.model_copy(update={"text": er.whole.report_text(audit)})
    if x.packet:
        require(
            x.mode == "image"
            and not x.images
            and not x.figure_locations
            and not x.topic,
            "工程与截图请分开练习。",
        )
        require(len(x.text) <= 400, "工程说明请控制在 400 字以内。")
    if x.online:
        require(x.consent, "确认仅发送已脱敏的练习材料后开始。")
        require(
            configured,
            "请先在 AI 设置中填写自己的 API Key。",
        )
    else:
        require(
            (not x.images and x.mode != "image")
            or (x.mode == "image" and (x.text.strip() or x.packet)),
            "看图自练请用一句话写下看到的设备或连线。自动识图需使用云端 AI。",
        )
    require(
        x.mode != "document" or x.text or x.images, "请上传方案或在材料框粘贴文字。"
    )
    require(
        x.mode != "image" or x.images or x.packet,
        "请选择 .pkt 工程或提供一张清晰的拓扑图。",
    )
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
    require(
        not x.figure_locations
        or (
            x.mode == "document"
            and len(x.figure_locations) == len(x.images)
            and all(
                re.fullmatch(
                    r"(?:第 \d+ (?:段|页)|表 \d+|幻灯片 \d+)(?: · (?:图|对象) \d+)*", v
                )
                for v in x.figure_locations
            )
        ),
        "图页位置与所选图片不符。",
    )
    s = {
        "figure_locations": x.figure_locations,
        "id": secrets.token_hex(14),
        "mode": x.mode,
        "scope": syllabus.scope(x.scope),
        "syllabus_version": syllabus.VERSION,
        "topic": coach.scrub(x.topic),
        "text": report.clean(coach.scrub(x.text))
        if x.mode == "document"
        else coach.scrub(x.text),
        "images": x.images,
        "online": x.online,
        "provider": x.provider if x.online else "",
        "limit": x.limit,
        "level": x.level,
        "difficulty": x.difficulty,
        "need_topics": list(dict.fromkeys(x.need_topics)),
        "version": coach.VERSION,
        "turns": [],
        "tools": [],
        "events": [],
        "calls": [],
        "draft": "",
    }
    require(
        x.mode != "document" or s["text"] or x.images,
        "未提取到可用内容，请提供技术段落或勾选已脱敏的图页。",
    )
    if context:
        s["audit_context"] = context
    coach.goto(s, "read")
    if x.packet:
        s["packet"] = x.packet.model_dump()
        s["events"].append({"step": "read", "turn": 0, "source": "pkt"})
        coach.transition(s, "image", packet.project(x.packet, s["text"]))
        require(
            len(s["network"]["links"]) == len({c.pair for c in x.packet.cables}),
            "端点记录未通过核对，未开始练习。",
        )
        network_review.install(s, x.packet)
    return s


def apply_action(s, x):
    require(
        s["node"] == "ready" and x.turn == len(s["turns"]),
        "本轮已处理，请重新打开练习。",
        409,
    )
    require(
        x.revision is None or x.revision == s.get("revision", 0),
        "题目依据已更新，请重新打开练习。",
        409,
    )
    if x.kind == "upgrade":
        require(
            s.get("version") != coach.VERSION
            and s.get("online")
            and s["turns"]
            and not s["turns"][-1].get("answer"),
            "只支持重拟旧版尚未回答的问题。",
            409,
        )
        s["previous_version"] = s.get("version")
        s.update(
            version=coach.VERSION, revision=s.get("revision", 0) + 1, replanning=True
        )
        s["archived_draft"] = {
            "question": s["turns"].pop()["question"],
            "text": s.get("draft", ""),
        }
        s["draft"] = ""
        s.get("discussions", {}).pop(str(x.turn), None)
        s.pop("diagnosis", None)
        s.pop("directions", None)
        s.update(learning_memory=tutor.brief(s["turns"]))
        coach.goto(s, "diagnose")
        return
    if x.kind == "retry_question":
        require(
            s.get("question_failed") and s.get("clarification"),
            "当前没有待重试的题目。",
            409,
        )
        s.pop("clarification", None)
        s.pop("question_failed", None)
        coach.goto(s, "ask")
        return
    if x.kind == "correct":
        require(
            s["online"] and (s.get("clarification") or s["mode"] != "generate"),
            "请在方案或图像练习里更正。",
        )
        require(
            1 <= len(x.text) <= 400 and len(s.get("edits", [])) < 4,
            "补充或更正限 1–400 字，每次练习最多四次。",
        )
        require(x.ref <= len(s["project"]["facts"]), "材料位置无效。")
        require(
            not s.get("packet") or not x.ref,
            "工程连接以文件为准。如需变更，请重新导入工程。",
        )
        coach.amend(s, x.ref, coach.scrub(x.text))
        return
    require(not s.get("clarification") and s["turns"], "请先补充材料。", 409)
    current = s["turns"][-1]
    if x.kind == "difficulty":
        require(x.difficulty is not None, "请选择后续问题的难度。")
        require(
            x.turn < s["limit"] and not current.get("answer"),
            "本轮后没有待提问的题目。",
            409,
        )
        # Leave the current question, its rubric, draft and teacher constraints intact.
        s["difficulty"] = x.difficulty
        return
    if x.kind == "simplify":
        require(
            s["level"] == "引导练习" and not current.get("simplified"),
            "本轮暂不能再次换题。",
            409,
        )
        coach.simplify(s)
        if "text" in x.model_fields_set:
            s["draft"] = x.text
    elif x.kind == "hint":
        require(s["level"] == "引导练习", "模拟结束后可查看。")
        current["hinted"] = True
        if "text" in x.model_fields_set and x.text:
            s["draft"] = x.text
    elif x.kind == "reveal":
        require(
            s["level"] == "引导练习" and current.get("follow") and len(s["turns"]) >= 2,
            "没有待展开的示范。",
        )
        current["seen_example"] = True
        s["draft"] = x.text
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
        version="7.0.0",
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
        return {
            "provider": current.get("provider", "deepseek"),
            "workspace": current.get("workspace", ""),
            "configured": bool(current),
            "remember": store.saved,
            "canRemember": os.name == "nt",
            "problem": store.problem,
        }

    @app.get("/api/studio")
    def studio():
        return {
            "version": coach.VERSION,
            "curriculum": syllabus.public(),
            "config": config_view(),
            "presets": providers.PRESETS,
            "modes": coach.MODE,
            "rubric": RUBRIC,
            "nodes": coach.NODES,
            "guides": guides(),
            "history": store.history(),
        }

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
        return {"provider": x.provider, "key": key, "workspace": x.workspace}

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
    def material(file: UploadFile, mode: str = Form(), design: bool = Form(False)):
        return read_material(file, mode, design)

    @app.post("/api/audits/plan")
    def design_jobs(x: design_plan.PlanRequest):
        return design_plan.plan(x)

    # Dedicated table keeps reports separate from defense sessions and scores.
    with store.db() as con:
        con.execute(
            "CREATE TABLE IF NOT EXISTS engineering_reviews(id TEXT PRIMARY KEY,created INTEGER,header TEXT,body TEXT)"
        )

    @app.get("/api/simulator")
    def simulator():
        return pt_bridge.available()

    @app.post("/api/simulator")
    def launch_simulator(x: Launch):
        return pt_bridge.launch(x.sha256, x.version)

    def load_audit(uid):
        with store.db() as con:
            row = con.execute(
                "SELECT body FROM engineering_reviews WHERE id=?", (uid,)
            ).fetchone()
        require(row, "找不到该点评记录。", 404)
        return json.loads(row[0])

    def save_audit(view, new=False):
        header = coach.as_json(er.head(view))
        with store.db() as con:
            if new:
                if view.get("project_id"):
                    pb.local_write(
                        con,
                        lambda b: pb.audit_event(
                            pb.project(b, view["project_id"]), view
                        ),
                    )
                con.execute(
                    "INSERT INTO engineering_reviews VALUES (?,?,?,?)",
                    (view["id"], view["created"], header, coach.as_json(view)),
                )
            else:
                require(
                    con.execute(
                        "UPDATE engineering_reviews SET body=?,header=? WHERE id=?",
                        (coach.as_json(view), header, view["id"]),
                    ).rowcount,
                    "记录已删除。",
                    404,
                )
        return er.public(view)

    @app.get("/api/lesson-checks")
    def lesson_checks():
        return {**er.lesson_review.catalog(), "commands": er.lessons.COMMANDS}

    @app.get("/api/projects")
    def projects():
        with store.db() as con:
            return pb.local_read(con)

    @app.post("/api/projects")
    def project_update(x: pb.Change):
        with store.db() as con:
            return pb.local_write(con, lambda b: pb.change(b, x))

    def private_project(pid, required=True):
        return pb.project(projects(), pid, required) if pid else None

    @app.post("/api/guide")
    async def guide(x: project_guide.Question):
        key = store.profile
        require(key, "请先在 AI 设置中填写自己的 API Key。")

        def current():
            require(key is store.profile, "AI 设置已变更，请重试。", 409)

        with exclusive("project-guide"):
            p = private_project(x.project_id)
            request = pb.prepare_guide(p, x, key["provider"])
            if x.audit_id:
                request._audit = load_audit(x.audit_id)
            async with limit:
                result = await project_guide.ask(request, key, current)
            if p and pb.fresh_guide(result, x, request):
                with store.db() as con:
                    pb.local_write(
                        con,
                        lambda b: pb.guide_event(
                            pb.project(b, x.project_id, False),
                            x,
                            result,
                            key["provider"],
                            p,
                        ),
                    )
            return result

    @app.get("/api/audits")
    def list_audits():
        with store.db() as con:
            return [
                json.loads(r[0])
                for r in con.execute(
                    "SELECT header FROM engineering_reviews ORDER BY created DESC,rowid DESC"
                )
            ]

    @app.post("/api/audits")
    def create_audit(x: er.Submission):
        prior = load_audit(x.previous) if x.previous else None
        if (
            prior
            and prior.get("project_id")
            and x.project_id
            and prior["project_id"] != x.project_id
        ):
            raise HTTPException(409, "请在原项目下复查，或新建一次独立检查。")
        v = er.build(x, prior)
        return save_audit(v, True)

    @app.get("/api/audits/{uid}")
    def get_audit(uid: str):
        return er.public(load_audit(uid))

    @app.delete("/api/audits/{uid}")
    def delete_audit(uid: str):
        with exclusive(uid), store.db() as con:
            con.execute("DELETE FROM engineering_reviews WHERE id=?", (uid,))
            pb.local_write(con, lambda b: pb.discard(b, uid))
        return {"ok": True}

    @app.post("/api/audits/{uid}/ai")
    async def ai_review(uid: str, x: er.RequestAI):
        with exclusive(uid):
            profile = store.profile
            require(profile, "请在 AI 设置中填写密钥，工程检查仍可使用。")
            view = load_audit(uid)

            async def invoke(system, user):
                async with limit:
                    require(profile is store.profile, "设置已变更，请重试。", 409)
                    return await providers.complete(profile, system, user)

            return save_audit(await er.explain(view, x, invoke))

    @app.post("/api/runs")
    def new(x: New):
        source = load_audit(x.audit_id) if x.audit_id else None
        s = start_state(
            x,
            store.profile and store.profile["provider"] == x.provider,
            source,
        )
        pb.attach(pb.for_run(projects(), x, source), s)
        store.save(s)
        return tutor.window(s)

    @app.get("/api/runs/{uid}")
    def read(uid: str):
        saved = store.read(uid)
        return tutor.window(saved) | {
            "busy": uid in store.busy,
            "can_recover": questioning.can_recover(saved),
        }

    @app.get("/api/runs/{uid}/status")
    def status(uid: str):
        s = store.read(uid, False)
        return {
            "busy": uid in store.busy,
            "node": s["node"],
            "events": s["events"],
            "calls": len(s["calls"]),
            "error": s["error"],
        }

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
                    len(s["calls"]) < coach.call_limit(s),
                    "本次练习达到模型调用保护上限，建议查看已有记录。",
                    409,
                )
                async with limit:
                    return await diagram.complete(
                        s,
                        lambda a, b, c: providers.complete(key, a, b, c),
                        system,
                        user,
                        images,
                        coach.COMMON,
                    )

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
