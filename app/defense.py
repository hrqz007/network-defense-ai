import asyncio
import json
from contextvars import ContextVar
from typing import Literal

from fastapi import APIRouter, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import Field

from . import ai
from .access import AUTH, DB, Input, available, exclusive, owner, record, role, task
from .catalog import LABS
from .db import (
    DEMO,
    Asset,
    Case,
    Defense,
    Plan,
    Score,
    Task,
    User,
    add,
    audit,
    check,
    data,
    digest,
    get,
    now,
    require,
    uid,
)
from .parse import PATTERNS, extract, readfile, save_file
from .teaching import assets, summary

router = APIRouter(prefix="/api")
progress_bus = ContextVar("progress_bus", default=None)


def progress(text):
    out = progress_bus.get()
    if out is not None:
        out.put_nowait({"status": text})


@router.post("/cases/{i}/analyze")
async def analyze_case(i: str, u=AUTH, s=DB):
    c = get(s, Case, i)
    check(c.owner == u.id and c.info["reviewed"], "请先审核脱敏摘要")
    s.commit()
    return await ai.call(
        "case",
        {k: c.info[k] for k in ("need", "constraints", "acceptance", "scope")},
        u,
        i,
    )


class Vision(Input):
    images: list[str] = Field(default_factory=list, max_length=5)
    approved: bool


@router.post("/plans/{i}/analyze")
async def analyze_plan(i: str, x: Vision, u=AUTH, s=DB):
    with exclusive(i):
        p = record(s, u, i, Plan)
        t = task(s, u, p.task)
        check(not p.confirmed and x.approved, "须在确认前审核脱敏内容")
        available(t)
        if x.images:
            check(DEMO or u.role == "teacher", "图片外发须由教师逐张审核")
            require(
                set(x.images) <= {b.get("img") for b in p.blocks}, "图片不属于该方案"
            )
        s.commit()
        person = get(s, User, p.student)
        s.commit()
        bs = [
            dict(
                id=b["id"],
                text=b["text"],
                image_order=x.images.index(b["img"]) + 1
                if b.get("img") in x.images
                else None,
            )
            for b in p.blocks
        ]
        res = await ai.call(
            "parse",
            dict(names=list(PATTERNS), blocks=bs, initial=p.original),
            person,
            i,
            ai.meta(p, t),
            x.images,
        )
        merged = {a["name"]: a for a in p.original}
        for f in res["fields"]:
            check(
                f["name"] in merged
                and (not f["value"] or f["refs"])
                and all(1 <= n <= len(bs) for n in f["refs"]),
                "模型引用无效",
                502,
            )
            merged[f["name"]] = f
        p.fields = list(merged.values())
        audit(s, u, "审核与解析方案", i)
        s.commit()
        return p.fields


class Start(Input):
    approved: bool


@router.post("/plans/{i}/start")
async def begin(i: str, x: Start, u=AUTH, s=DB):
    role(u, "student")
    check(x.approved, "请确认材料已脱敏")
    p = record(s, u, i, Plan)
    check(p.confirmed, "请先确认方案")
    with exclusive(u.id + p.task):
        t = task(s, u, p.task)
        available(t)
        ds = s.query(Defense).filter_by(task=t.id, student=u.id).all()
        check(
            not any(d.state == "进行中" for d in ds),
            "已有进行中的答辩，请返回继续",
            409,
        )
        check(t.policy["retake"] or not ds, "未开放重新答辩")
        did = uid()
        s.commit()
        q, tools = await ai.ask(p, t, u, did, [], [])
        available(t)
        deadline = now() + t.config["minutes"] * 60
        d = add(
            s,
            Defense,
            id=did,
            student=u.id,
            task=t.id,
            plan=i,
            due=min(t.config["closes"] or deadline, deadline),
            state="进行中",
            turns=[q],
            analysis=[{"tools": tools}],
        )
        audit(s, u, "进入答辩", did)
        s.commit()
        return summary(d)


class Reply(Input):
    n: int = Field(ge=1, le=30)
    text: str = Field(max_length=4000)


def active(s, u, i, n):
    role(u, "student")
    d = record(s, u, i)
    check(d.state == "进行中" and len(d.turns) == n, "本轮已处理，请刷新", 409)
    t = task(s, u, d.task)
    available(t)
    check(d.due >= now(), "已超时，请归档已答内容", 409)
    return d, t


@router.put("/defenses/{i}/draft")
def draft(i: str, x: Reply, u=AUTH, s=DB):
    with exclusive(i):
        d, _ = active(s, u, i, x.n)
        d.draft = x.text
        s.commit()
        return {"time": now()}


@router.post("/defenses/{i}/evidence")
def attach(i: str, file: UploadFile, n: int = Form(), u=AUTH, s=DB):
    with exclusive(i):
        d, _ = active(s, u, i, n)
        require(
            file and s.query(Asset).filter_by(defense=i, turn=n).count() < 5,
            "每轮最多 5 份附件",
        )
        name, raw = readfile(file)
        ext = name.lower().split(".")[-1]
        require(ext in ("jpg", "jpeg", "png", "pkz", "pkt"), "仅支持截图或工程附件")
        if ext in ("jpg", "jpeg", "png"):
            try:
                extract(
                    name,
                    raw,
                    lambda b, loc: (
                        save_file(
                            s,
                            u,
                            name,
                            b,
                            "预览",
                            defense=i,
                            turn=n,
                            location=f"第 {n} 轮",
                        ).id
                    ),
                )
            except Exception:
                raise HTTPException(422, "请检查截图格式")
            save_file(s, u, name, raw, "验证原图", defense=i, turn=n)
        else:
            save_file(s, u, name, raw, "工程附件（未解析）", defense=i, turn=n)
        s.commit()
        return assets(s, defense=i)


def seal(s, d, p, t, state):
    d.draft = ""
    d.state = state
    d.fingerprint = digest(
        dict(
            task=t.id,
            case=t.scenarios[p.scenario],
            rubric=t.config["rubric"],
            plan=p.id,
            version=p.version,
            fields=p.fields,
            blocks=p.blocks,
            turns=d.turns,
            files=sorted(
                (a.id, a.sha)
                for a in s.query(Asset).filter(
                    (Asset.plan == p.id) | (Asset.defense == d.id)
                )
            ),
        )
    )


@router.post("/defenses/{i}/close")
def close(i: str, u=AUTH, s=DB):
    with exclusive(i):
        d = record(s, u, i)
        t = task(s, u, d.task)
        check(
            d.state == "进行中"
            and (d.due <= now() or u.role == "teacher" and owner(s, t) == u.id),
            "尚未到时或已经归档",
        )
        seal(s, d, get(s, Plan, d.plan), t, "已中止")
        audit(s, u, "中止归档", i)
        s.commit()
        return summary(d)


@router.post("/defenses/{i}/answer")
async def answer(i: str, x: Reply, u=AUTH, s=DB):
    require(x.text, "请先填写回答")
    with exclusive(i):
        d, t = active(s, u, i, x.n)
        p = get(s, Plan, d.plan)
        d.draft = x.text
        s.commit()
        turn = d.turns[-1] | dict(answer=x.text, answered=now())
        turns = d.turns[:-1] + [turn]
        progress("正在核对回答与引用材料")
        review = await ai.call(
            "answer",
            dict(
                turn=turn,
                history=turns[:-1],
                calculations=d.analysis[-1]["tools"],
                evidence=next(
                    (b for b in ai.evidence(p) if b["id"] == turn["ref"]), {}
                ),
            ),
            u,
            i,
            ai.meta(p, t),
        )
        analysis = d.analysis[:-1] + [d.analysis[-1] | dict(review=review)]
        if x.n < t.config["rounds"]:
            progress("正在准备下一轮问题")
            q, tools = await ai.ask(p, t, u, i, turns, [a["review"] for a in analysis])
            turns.append(q)
            analysis.append(dict(tools=tools))
            d.due += max(0, now() - turn["answered"])
            if t.config["closes"]:
                d.due = min(t.config["closes"], d.due)
        d.draft = ""
        d.turns = turns
        d.analysis = analysis
        if x.n == t.config["rounds"]:
            seal(s, d, p, t, "已完成")
        audit(s, u, "提交回答", i)
        s.commit()
        return summary(d)


@router.post("/defenses/{i}/stream")
async def stream(i: str, x: Reply, u=AUTH, s=DB):
    """Stream progress, then validated question chunks. The server never streams unvalidated model JSON."""
    active(s, u, i, x.n)
    s.commit()
    queue = asyncio.Queue()

    async def work():
        token = progress_bus.set(queue)
        try:
            result = await answer(i, x, u, s)
            if result["state"] == "进行中":
                text = get(s, Defense, i).turns[-1]["question"].split("」\n")[-1]
                for j in range(0, len(text), 8):
                    queue.put_nowait({"delta": text[j : j + 8]})
            queue.put_nowait({"result": result})
        except HTTPException as err:
            queue.put_nowait({"error": err.detail})
        except Exception:
            queue.put_nowait({"error": "处理失败，请刷新并检查暂存记录"})
        finally:
            progress_bus.reset(token)

    async def events():
        job = asyncio.create_task(work())
        try:
            while True:
                try:
                    evt = await asyncio.wait_for(queue.get(), 10)
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
                    continue
                yield "data: " + json.dumps(evt, ensure_ascii=False) + "\n\n"
                if "result" in evt or "error" in evt:
                    break
                if "delta" in evt:
                    await asyncio.sleep(0.035)
        finally:
            if not job.done():
                job.cancel()
            await asyncio.gather(job, return_exceptions=True)

    return StreamingResponse(
        events(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )


def blind_kind(s, u, t):
    return "blind" if owner(s, t) == u.id else "second"


def locked(s, u, d, t):
    return (
        s.query(Score)
        .filter_by(defense=d.id, author=u.id, kind=blind_kind(s, u, t))
        .first()
        is not None
    )


def scores(s, i):
    return [
        data(a, "id kind seq parts total note fingerprint created")
        for a in s.query(Score).filter_by(defense=i).order_by(Score.created, Score.seq)
    ]


@router.get("/defenses/{i}")
def view(i: str, u=AUTH, s=DB):
    d = record(s, u, i)
    t = task(s, u, d.task)
    val = (
        summary(d)
        | data(d, "turns fingerprint")
        | dict(files=assets(s, defense=i), now=now())
    )
    if u.role == "student":
        if d.published:
            final = (
                s.query(Score)
                .filter_by(defense=i, kind="final")
                .order_by(Score.seq.desc())
                .first()
            )
            val.update(
                feedback=d.feedback,
                final=data(final, "parts total note") if final else None,
            )
        val.update(draft=d.draft)
    else:
        val["locked"] = locked(s, u, d, t)
    return val


@router.get("/defenses/{i}/review")
def review(i: str, u=AUTH, s=DB):
    role(u, "teacher")
    d = record(s, u, i)
    t = get(s, Task, d.task)
    check(locked(s, u, d, t), "完成并锁定本人的独立评分后才可查看")
    return dict(scores=scores(s, i), analysis=d.analysis, feedback=d.feedback)


def frozen(s, d, p, t):
    return dict(
        case={
            k: t.scenarios[p.scenario][k]
            for k in ("title", "need", "parameters", "acceptance")
        },
        rubric=t.config["rubric"],
        blocks=ai.evidence(p),
        fields=p.fields,
        turns=d.turns,
        evidence=[
            dict(turn=a.turn, kind=a.kind)
            for a in s.query(Asset).filter_by(defense=d.id).filter(Asset.kind != "预览")
        ],
    )


async def machine(s, d, t, u, repeat=False):
    p = get(s, Plan, d.plan)
    student = get(s, User, d.student)
    material = frozen(s, d, p, t)
    s.commit()
    result = await ai.call(
        "score",
        material,
        student,
        d.id,
        ai.meta(p, t) | dict(fingerprint=d.fingerprint),
    )
    parts = result["parts"]
    rub = t.config["rubric"]
    check(
        [v["name"] for v in parts] == [v["name"] for v in rub], "模型评分维度不符", 502
    )
    for f, r in zip(parts, rub):
        n = f["turn"]
        ref = f["ref"]
        if f["points"] is not None:
            check(0 <= f["points"] <= r["max"], "分项超出上限", 502)
            if not (
                n
                and 1 <= n <= len(d.turns)
                and ref
                and 1 <= ref <= len(p.blocks)
                and f["quote"]
                and f["quote"] in ai.clean(d.turns[n - 1]["answer"], student)
            ):
                f.update(points=None, review="引用缺失或不能逐字核对，待复核")
        if f["points"] is None and not f["review"]:
            f["review"] = "证据不足，待复核"
        if f["points"] is not None and f["points"] < r["max"] and not f["deduction"]:
            f["review"] = "未给出明确扣分依据，待复核"
    return store_score(
        s,
        d,
        u,
        "repeat" if repeat else "ai",
        parts,
        "模拟结果，仅测试" if DEMO else "独立模型评分",
    )


def store_score(s, d, u, kind, parts, note):
    seq = s.query(Score).filter_by(defense=d.id, kind=kind).count() + 1
    check(kind not in ["ai", "blind", "second"] or seq == 1, "首次评分已封存", 409)
    total = (
        None
        if any(a["points"] is None for a in parts)
        else round(sum(a["points"] for a in parts), 3)
    )
    score = add(
        s,
        Score,
        defense=d.id,
        author=u.id,
        kind=kind,
        seq=seq,
        parts=parts,
        total=total,
        note=note,
        fingerprint=d.fingerprint,
    )
    audit(s, u, "保存评分 " + kind, d.id)
    s.commit()
    return score


@router.post("/defenses/{i}/evaluate")
async def evaluate(i: str, repeat: bool = False, u=AUTH, s=DB):
    with exclusive(i):
        d = record(s, u, i)
        t = task(s, u, d.task)
        check(d.state == "已完成", "答辩尚未完成")
        first = s.query(Score).filter_by(defense=i, kind="ai").first()
        if repeat:
            check(
                first and u.role == "teacher" and locked(s, u, d, t), "请先完成独立评分"
            )
        if not first or repeat:
            await machine(s, d, t, u, repeat)
        if not d.feedback:
            p = get(s, Plan, d.plan)
            student = get(s, User, d.student)
            s.commit()
            feedback = await ai.call(
                "feedback",
                dict(
                    turns=d.turns, topics=[x["topic"] for x in d.turns], labs=list(LABS)
                ),
                student,
                d.id,
                ai.meta(p, t),
            )
            feedback["resources"] = [v for v in feedback["resources"] if v in LABS]
            d.feedback = feedback
            s.commit()
        return {"ok": True}


class Human(Input):
    kind: Literal["independent", "review", "final"]
    points: list[float | None]
    reasons: list[str]
    note: str = Field(default="", max_length=1500)


@router.post("/defenses/{i}/scores")
def grade(i: str, x: Human, u=AUTH, s=DB):
    role(u, "teacher")
    with exclusive(i):
        d = record(s, u, i)
        t = task(s, u, d.task)
        check(d.state == "已完成", "只能评价完整答辩")
        kind = blind_kind(s, u, t) if x.kind == "independent" else x.kind
        if kind in ("review", "final"):
            check(
                owner(s, t) == u.id and locked(s, u, d, t), "需要负责教师先锁定独立评分"
            )
            if kind == "review":
                check(
                    s.query(Score).filter_by(defense=i, kind="ai").first(),
                    "须有模型建议后才能复核",
                )
        rub = t.config["rubric"]
        require(len(x.points) == len(x.reasons) == len(rub), "请按冻结量规逐项填写")
        parts = []
        for v, r, why in zip(x.points, rub, x.reasons):
            require(
                (v is None and kind != "final" or v is not None and 0 <= v <= r["max"])
                and 0 < len(why.strip()) <= 1000,
                "须提供各项依据，最终成绩不可缺项或越界",
            )
            parts.append(dict(name=r["name"], points=v, reason=why))
        if kind == "final":
            d.published = False
        score = store_score(s, d, u, kind, parts, x.note)
        return {"kind": kind, "total": score.total}


class Toggle(Input):
    value: bool


@router.put("/defenses/{i}/publish")
def publish(i: str, x: Toggle, u=AUTH, s=DB):
    d = record(s, u, i)
    task(s, u, d.task, True)
    check(
        not x.value
        or (d.feedback and s.query(Score).filter_by(defense=i, kind="final").first()),
        "须先生成反馈并确认最终成绩",
    )
    d.published = x.value
    audit(s, u, "设置反馈公开状态", i)
    s.commit()
    return {"ok": True}


@router.put("/defenses/{i}/sample")
def choose(i: str, x: Toggle, u=AUTH, s=DB):
    d = record(s, u, i)
    task(s, u, d.task, True)
    check(d.state == "已完成", "只能选择完整答辩")
    with exclusive(d.task):
        s.query(Defense).filter_by(task=d.task, student=d.student).update(
            {Defense.selected: False}
        )
        d.selected = x.value
        audit(s, u, "选取配对样本", i)
        s.commit()
    return {"ok": True, "demo": DEMO}
