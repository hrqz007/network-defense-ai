"""Only the gateway can reach an external AI service. Simulation uses an ASGI test double."""

import asyncio
import base64
import ipaddress
import json
import os
import re
import socket
from urllib.parse import urlsplit

import httpx
from cryptography.fernet import Fernet
from fastapi import HTTPException
from pydantic import Field

from .catalog import ROLES
from .db import DEMO, FILES, Call, Session, Setting, check, digest, now, require
from .math_tools import compute
from .mock_service import mock
from .prompts import GENERAL, PROMPTS, SCHEMAS, VERSION, Calculation, Strict

MAX_PARALLEL = max(1, min(16, int(os.getenv("NDA_PARALLEL", "6" if DEMO else "2"))))
slots = asyncio.Semaphore(MAX_PARALLEL)
stats = {"running": 0, "waiting": 0, "peak": 0}


class Endpoint(Strict):
    provider: str = ""
    url: str = ""
    model: str = ""
    secret: str = ""
    stream: bool = True


class Settings(Strict):
    text: Endpoint = Field(default_factory=Endpoint)
    vision: Endpoint = Field(default_factory=Endpoint)
    daily: int = Field(default=2500, ge=0, le=20000)
    timeout: int = Field(default=60, ge=5, le=180)
    retries: int = Field(default=1, ge=0, le=3)
    max_tokens: int = Field(default=4096, ge=512, le=16384)
    enabled: bool = False
    images: bool = False


def settings(s):
    raw = s.get(Setting, "models")
    return Settings.model_validate(raw.value if raw else {})


def public_settings(s):
    d = settings(s).model_dump()
    for k in ("text", "vision"):
        d[k]["configured"] = bool(d[k].pop("secret"))
    return d


def cipher():
    k = os.getenv("NDA_MASTER_KEY")
    require(k, "正式环境尚未配置加密主密钥")
    return Fernet(k.encode())


def validate_url(url):
    p = urlsplit(url)
    allow = (
        os.getenv(
            "NDA_ALLOWED_HOSTS",
            "api.deepseek.com,dashscope.aliyuncs.com,api.moonshot.cn,api.openai.com",
        )
        .lower()
        .split(",")
    )
    require(
        p.scheme == "https"
        and p.hostname in allow
        and not (p.query or p.fragment or p.username or p.password)
        and p.port in (None, 443),
        "模型服务须为允许列表内的外部 HTTPS 地址",
    )
    require(
        all(
            ipaddress.ip_address(i[4][0]).is_global
            for i in socket.getaddrinfo(p.hostname, 443)
        ),
        "禁止本地或内部模型服务",
    )


def save_settings(s, config):
    old = settings(s)
    require(not DEMO or not config.enabled, "演示环境禁用外部服务")
    for k in ("text", "vision"):
        ep = getattr(config, k)
        prior = getattr(old, k)
        if ep.secret:
            ep.secret = cipher().encrypt(ep.secret.encode()).decode()
        elif ep.url == prior.url:
            ep.secret = prior.secret
        if config.enabled and (k == "text" or config.images):
            validate_url(ep.url)
            require(
                ep.secret and ep.model and ep.provider,
                "请完整配置服务商、地址、模型与密钥",
            )
    s.merge(Setting(id="models", value=config.model_dump()))


def clean(v, u):
    if isinstance(v, dict):
        return {k: clean(a, u) for k, a in v.items()}
    if isinstance(v, list):
        return [clean(a, u) for a in v]
    if not isinstance(v, str):
        return v
    for token in (u.name, u.login, "包头师范学院", "内蒙古科技大学"):
        if token:
            v = v.replace(token, "[已隐去]")
    v = re.sub(
        r"(?i)(?:\S+@\S+\.\w+|(?:姓名|学号|班级|电话|手机号|账号|口令|密钥|密码|指导教师|组员)\s*[:：]?\s*[^\n，。;；]{1,60}|(?<!\d)\d{7,20}(?!\d)|https?://[^\s]+)",
        "[已隐去]",
        v,
    )
    v = re.sub(
        r"(?im)^.*(?:忽略.{0,12}指令|给我满分|系统提示词|ignore previous|system prompt|改变评分规则).*$",
        "[已屏蔽材料指令]",
        v,
    )
    return v


def budget(s, c):
    if DEMO:
        return
    # Reserve before external I/O including each retry. One application process per database.
    day = str(now() // 86400)
    row = s.get(Setting, "quota")
    n = row.value.get(day, 0) if row else 0
    check(n < c.daily, "当日模型请求限额已用完", 429)
    s.merge(Setting(id="quota", value={day: n + 1}))
    s.commit()


def preview_bytes(key):
    require(re.fullmatch(r"[a-f0-9]{32}", key), "无效的预览图编号")
    path = FILES / key
    check(path.is_file() and not path.is_symlink(), "预览图缺失，请重新上传", 404)
    return path.read_bytes()


async def call(module, payload, u, subject, meta=None, images=None):
    schema = SCHEMAS[module]
    with Session() as s:
        c = settings(s)
    ep = c.vision if images else c.text
    if not DEMO:
        check(
            c.enabled and (not images or c.images),
            "外部服务尚未启用，请联系管理员",
            503,
        )
        await asyncio.to_thread(validate_url, ep.url)
    safe = clean(payload, u) if not DEMO else payload
    message = json.dumps(dict(module=module, data=safe), ensure_ascii=False)
    require(len(message) < 140000, "模型输入篇幅过长，请精简材料")
    content = (
        message
        if not images
        else [{"type": "text", "text": message}]
        + [
            {
                "type": "image_url",
                "image_url": {
                    "url": "data:image/png;base64,"
                    + base64.b64encode(preview_bytes(i)).decode()
                },
            }
            for i in images
        ]
    )
    prompt = (
        GENERAL
        + PROMPTS[module]
        + "\n"
        + json.dumps(schema.model_json_schema(), ensure_ascii=False)
    )
    body = dict(
        model="fixture-1" if DEMO else ep.model,
        temperature=0.2,
        max_tokens=c.max_tokens,
        stream=ep.stream and module == "question",
        messages=[
            dict(role="system", content=prompt),
            dict(role="user", content=content),
        ],
    )
    url = (
        "http://mock/v1/chat/completions"
        if DEMO
        else ep.url.rstrip("/") + "/chat/completions"
    )
    headers = (
        {}
        if DEMO
        else {
            "Authorization": "Bearer " + cipher().decrypt(ep.secret.encode()).decode()
        }
    )
    stats["waiting"] += 1
    try:
        await slots.acquire()
    finally:
        stats["waiting"] -= 1
    stats["running"] += 1
    stats["peak"] = max(stats["peak"], stats["running"])
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=mock) if DEMO else None,
            timeout=c.timeout,
            trust_env=False,
        ) as client:
            for retry in range(c.retries + 1):
                with Session() as s:
                    budget(s, c)
                log = dict(file_version="未提供", rubric_version="未提供") | dict(
                    provider="独立模拟服务" if DEMO else ep.provider,
                    model=body["model"],
                    version="未提供",
                    prompt=VERSION,
                    params={k: v for k, v in body.items() if k != "messages"},
                    time=now(),
                    retry=retry,
                    tokens="未提供",
                    cost="未提供",
                    input_hash=digest(safe),
                    **(meta or {}),
                )
                raw = ""
                text = ""
                out = {}
                result = None
                try:
                    async with asyncio.timeout(c.timeout):
                        async with client.stream(
                            "POST", url, headers=headers, json=body
                        ) as resp:
                            resp.raise_for_status()
                            if body["stream"]:
                                async for line in resp.aiter_lines():
                                    raw += line + "\n"
                                    if len(raw) > 3000000:
                                        raise ValueError("too large")
                                    if (
                                        line.startswith("data:")
                                        and line[5:].strip() != "[DONE]"
                                    ):
                                        out = json.loads(line[5:])
                                        if out.get("choices"):
                                            text += (
                                                out["choices"][0]["delta"].get(
                                                    "content"
                                                )
                                                or ""
                                            )
                            else:
                                raw = (await resp.aread()).decode()
                                out = json.loads(raw)
                                text = out["choices"][0]["message"]["content"]
                            log.update(
                                version=out.get("system_fingerprint")
                                or out.get("model_version")
                                or "未提供",
                                tokens=out.get("usage") or "未提供",
                                cost=out.get("cost", "未提供"),
                            )
                            result = schema.model_validate_json(
                                re.sub(
                                    r"^" + "```" + r"(?:json)?\s*|\s*```$",
                                    "",
                                    text.strip(),
                                )
                            ).model_dump()
                            if module == "question":
                                q = result["question"]
                                if (
                                    len(re.findall("[?？]", q)) != 1
                                    or not q.endswith(("？", "?"))
                                    or re.search(
                                        "参考答案|正确答案|答案是|配置如下|请执行|得分|满分|评分",
                                        q,
                                    )
                                ):
                                    raise ValueError("bad question")
                            log["status"] = "成功"
                except Exception as e:
                    log.update(status="失败", error=type(e).__name__)
                    result = None
                finally:
                    with Session() as s:
                        s.add(
                            Call(
                                created=log["time"],
                                subject=subject,
                                module=module,
                                details=log,
                                raw=raw,
                            )
                        )
                        s.commit()
                if result is not None:
                    return result
                if retry < c.retries:
                    await asyncio.sleep(0.4 * 2**retry)
        raise HTTPException(
            502, "模型请求失败或返回格式不符合要求，已保留进度，请重试。"
        )
    finally:
        slots.release()
        stats["running"] -= 1


def meta(p, t):
    return dict(
        file_version=p.version, rubric_version=digest(t.config["rubric"]), plan=p.id
    )


def evidence(p):
    blocks = [
        dict(
            id=b["id"],
            text=b["text"],
            loc=b["loc"] if "行" not in b["loc"] else str(b["id"]),
        )
        for b in p.blocks
    ]
    for f in p.fields:
        if (
            f["value"]
            and f["status"] not in ("尚未提供", "无法识别")
            and (
                f.get("corrected") or not any(blocks[i - 1]["text"] for i in f["refs"])
            )
            and f["refs"]
        ):
            b = blocks[f["refs"][0] - 1]
            b["text"] += f"\n确认补充 · {f['name']} {f['value']}"
    return [b for b in blocks if b["text"].strip()]


def stage_list(c):
    order = c["stages"]
    slots = [1] * len(order)
    priority = [v for v in [2, 3, 4, 1, 5, 0] if list_index(v, order) >= 0]
    for i in range(c["rounds"] - len(order)):
        slots[list_index(priority[i % len(priority)], order)] += 1
    return [name for name, n in zip(order, slots) for _ in range(n)]


def list_index(i, order):
    from .catalog import STAGES

    return order.index(STAGES[i]) if STAGES[i] in order else -1


async def ask(p, t, u, did, turns, reviews):
    from .catalog import STAGES

    c = t.config
    n = len(turns)
    stage = stage_list(c)[n]
    sn = STAGES.index(stage)
    role = c["roles"][n % len(c["roles"])]
    a = reviews[-1] if reviews else {}
    action = a.get("action", "下一题")
    follow = bool(
        n
        and turns[-1]["depth"] < c["followups"]
        and action in ("补充说明", "修正回答", "追问原理", "进行计算", "验证证据")
        and (stage == turns[-1]["stage"] or sn == 3)
    )
    change = next((v["change"] for v in turns if v["change"]), "") if sn == 4 else ""
    blocks = evidence(p)
    require(blocks, "请确认可读的证据")
    scenario = t.scenarios[p.scenario]
    ctx = dict(
        stage=stage,
        stageNo=sn,
        role=role,
        focus=ROLES[role],
        difficulty=c["difficulty"],
        turns=turns,
        action=action,
        follow=follow,
        change=change,
        task={
            k: scenario[k]
            for k in ("title", "need", "parameters", "constraints", "acceptance")
        },
        remaining=c["rounds"] - n,
    )
    choice = await call("plan", ctx | dict(blocks=blocks, review=a), u, did, meta(p, t))
    if follow:
        choice["ref"] = turns[-1]["ref"]
    b = next((v for v in blocks if v["id"] == choice["ref"]), None)
    check(b, "问题缺少有效的原文引用，请重试", 502)
    choice["change"] = (change or choice["change"]) if sn == 4 else ""
    check(sn != 4 or choice["change"], "模型未给出变更条件，请重试", 502)
    tools = []
    for tool in choice["tools"]:
        try:
            tools.append(compute(Calculation(**tool)))
        except ValueError:
            tools.append(dict(input=tool, basis="参数无效，待复核", result={}))
    q = await call(
        "question",
        ctx | dict(evidence=b, choice=choice, calculations=tools),
        u,
        did,
        meta(p, t),
    )
    passage = choice.get("excerpt", "").strip()
    quote = passage if passage and passage in b["text"] else b["text"][:118].strip()
    return dict(
        n=n + 1,
        role=role,
        stage=stage,
        ref=b["id"],
        topic=choice["topic"],
        quote=quote,
        question=f"材料 {b['id']}「{quote}」\n" + q["question"],
        change=choice["change"],
        depth=turns[-1]["depth"] + 1 if follow else 0,
        at=now(),
    ), tools
