import asyncio
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.exc import StaleDataError

from . import access, admin, defense, exports, parse, prep, teaching
from .db import DEMO, ROOT
from .init import initialize


@asynccontextmanager
async def lifespan(app):
    initialize()
    app.state.upload_gate = asyncio.Semaphore(1)
    yield


app = FastAPI(
    title="网络问辩 · Network Defense AI",
    version="7.0.0",
    lifespan=lifespan,
    docs_url="/api/docs" if DEMO else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if DEMO else None,
)
for m in (access, teaching, parse, defense, exports, admin, prep):
    app.include_router(m.router)


@app.exception_handler(StaleDataError)
@app.exception_handler(IntegrityError)
async def conflict(req, exc):
    return JSONResponse({"detail": "记录重复或已提交，请刷新后核对"}, 409)


@app.exception_handler(RequestValidationError)
async def invalid(req, exc):
    return JSONResponse(
        {
            "detail": "请检查输入格式或数值范围（"
            + ",".join(str(x["loc"][-1]) for x in exc.errors()[:4])
            + "）"
        },
        422,
    )


@app.middleware("http")
async def protect(req: Request, call_next):
    if req.method not in ("GET", "HEAD", "OPTIONS") and req.headers.get("x-nda") != "1":
        return JSONResponse({"detail": "请求来源未验证"}, 403)
    if int(req.headers.get("content-length", "0") or 0) > 53000000:
        return JSONResponse({"detail": "请求体过大"}, 413)
    # Queue large bodies before multipart parsing or JSON decoding, not after.
    large = req.method == "POST" and (
        "multipart/form-data" in req.headers.get("content-type", "").lower()
        or req.url.path.rstrip("/") in {"/api/prep/runs", "/api/prep/guide"}
    )
    if large:
        async with app.state.upload_gate:
            res = await call_next(req)
    else:
        res = await call_next(req)
    res.headers["X-Content-Type-Options"] = "nosniff"
    res.headers["Referrer-Policy"] = "no-referrer"
    res.headers["X-Frame-Options"] = "DENY"
    if req.url.path.startswith("/api") or req.url.path == "/":
        res.headers.setdefault("Cache-Control", "no-store")
    if not req.url.path.startswith("/api/docs"):
        res.headers["Content-Security-Policy"] = (
            "default-src 'self'; object-src 'none'; frame-ancestors 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'"
        )
    return res


dist = ROOT / "frontend/dist"
app.mount(
    "/assets", StaticFiles(directory=dist / "assets", check_dir=False), name="assets"
)


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(dist / "index.html")


@app.get("/lab", include_in_schema=False)
def lab():
    path = os.getenv(
        "NDA_LAB", r"D:\教程\计算机网络\计算机网络原理实验室.html" if DEMO else ""
    )
    if path and os.path.isfile(path):
        return FileResponse(
            path, media_type="text/html", filename="计算机网络原理实验室.html"
        )
    from fastapi.responses import RedirectResponse

    return RedirectResponse(
        "https://github.com/hrqz007/computer-network-animations/releases/latest"
    )
