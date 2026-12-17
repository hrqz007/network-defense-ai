"""Course pre-defense. Private sessions never appear in the teacher's task queries."""

from typing import Literal
import base64
import os
from sqlalchemy.orm.attributes import flag_modified

from fastapi import APIRouter, Form, HTTPException, Request, Response, UploadFile
from sqlalchemy import func, select
from fastapi.responses import FileResponse
from pydantic import Field, SecretStr
from sqlalchemy.orm import defer

from . import coach, practice, providers, syllabus, tutor
from .access import AUTH, DB, Input, check_account, exclusive, group, role
from .db import (
    FILES,
    DEMO,
    digest,
    PrivateThread,
    Asset,
    Course,
    Group,
    Member,
    PersonalRun,
    PrepTask,
    PrepWork,
    add,
    audit,
    check,
    data,
    get,
    now,
    require,
)
from .ai import slots
from .catalog import RUBRIC
from .rehearsal import guides
from .parse import index_files, save_file, readfile

router = APIRouter(prefix="/api/prep")


class AssignmentIn(Input):
    name: str = Field(min_length=1, max_length=100)
    group_id: str
    mode: Literal["manual", "scoped"]
    instructions: str = Field(max_length=1500, default="")
    scope: list[str] = Field(min_length=1, max_length=len(syllabus.CARDS))
    rounds: Literal[3, 5, 8, 10] = 5


class Revision(Input):
    revision: int = Field(ge=1)


class Question(Input):
    text: str = Field(min_length=1, max_length=800)
    lesson: str


class Questions(Revision):
    questions: list[Question] = Field(min_length=1, max_length=30)
    send: bool


class Answers(Revision):
    answers: list[str] = Field(max_length=30)
    submit: bool


class Review(Revision):
    comments: list[str] = Field(max_length=30)
    summary: str = Field(min_length=1, max_length=2400)
    revise: bool = False


class Active(Input):
    active: bool


class Provider(Input):
    provider: str = "deepseek"
    key: SecretStr = SecretStr("")
    workspace: str = Field(default="", max_length=62)


def profile(x):
    service = providers.endpoint(x.provider, x.workspace)
    raw = x.key.get_secret_value().strip()
    require(
        6 <= len(raw) <= 350 and raw.isascii() and raw.isprintable(),
        "请在 AI 设置中填写有效的个人 API Key。",
    )
    allowed = os.getenv("NDA_PREP_PROVIDERS", ",".join(providers.PRESETS)).split(",")
    check(
        x.provider in allowed and service["url"].startswith("https://"),
        "当前服务商未开放",
    )
    return dict(provider=x.provider, workspace=x.workspace, key=raw)


def get_task(s, u, id, write=False):
    row = s.get(PrepTask, id, populate_existing=write)
    check(row, "记录不存在", 404)
    group(s, u, row.group_id, write=u.role == "teacher")
    if write:
        check(row.active, "教师已暂停任务，当前仅供查阅。", 409)
    return row


def get_work(s, u, id, write=False, version=None):
    w = get(s, PrepWork, id)
    task = get_task(s, u, w.assignment, write)
    check(u.role == "teacher" or w.student == u.id)
    if version is not None:
        check(w.revision == version, "内容已更新，请刷新后再操作。", 409)
    return w, task


def work_view(w, u):
    teacher = u.role == "teacher"
    v = data(w, "id assignment student status updated material answers journal")
    v["questions"] = w.questions if teacher or w.status != "waiting" else []
    if not teacher:
        v["notes"] = w.notes
    if teacher or w.status != "waiting":
        v["revision"] = w.revision
    if w.status in ("returned", "reviewed"):
        v["references"] = [syllabus.answer(q["lesson"]) for q in w.questions]
    return v


def save(s, u, w, event):
    w.updated = now()
    if event:
        audit(s, u, event, w.id)
    s.commit()
    return work_view(w, u)


@router.get("/desk")
def desk(u=AUTH, s=DB):
    check(u.role in ("teacher", "student"))
    teacher = u.role == "teacher"
    query = s.query(PrepTask).join(Group, PrepTask.group_id == Group.id)
    if teacher:
        query = query.join(Course, Group.course == Course.id).filter(
            Course.owner == u.id
        )
    else:
        query = query.join(Member, Member.group_id == Group.id).filter(
            Member.student == u.id
        )
    tasks = query.order_by(PrepTask.created.desc(), PrepTask.id).all()
    rows = s.query(
        PrepWork.id,
        PrepWork.assignment,
        PrepWork.student,
        PrepWork.status,
        PrepWork.updated,
    ).filter(PrepWork.assignment.in_([a.id for a in tasks]))
    runs = []
    if not teacher:
        rows = rows.filter(PrepWork.student == u.id)
        runs = [
            data(r, "id assignment title_text stage progress updated")
            for r in s.query(PersonalRun)
            .options(defer(PersonalRun.content), defer(PersonalRun.pictures))
            .filter_by(student=u.id)
            .order_by(PersonalRun.updated.desc(), PersonalRun.id.desc())
        ]
    return dict(
        tasks=[
            data(
                a,
                "id group_id name mode instructions scope curriculum rounds active created",
            )
            for a in tasks
        ],
        works=[dict(r._mapping) for r in rows],
        runs=runs,
        curriculum=syllabus.public(),
        presets=providers.PRESETS,
        rubric=RUBRIC,
        nodes=coach.NODES,
        guides=guides(),
        modes=coach.MODE,
    )


@router.post("/tasks")
def publish(x: AssignmentIn, u=AUTH, s=DB):
    role(u, "teacher")
    group(s, u, x.group_id, True)
    syllabus.scope(x.scope, True)
    row = add(s, PrepTask, **x.model_dump(), curriculum=syllabus.VERSION)
    audit(s, u, "发布预答辩", row.id)
    s.commit()
    return {"id": row.id}


@router.post("/tasks/{i}/active")
def active(i: str, x: Active, u=AUTH, s=DB):
    role(u, "teacher")
    t = get_task(s, u, i)
    t.active = x.active
    audit(s, u, "开放预答辩" if x.active else "暂停预答辩", i)
    s.commit()
    return {"active": t.active}


@router.post("/tasks/{i}/upload")
def upload(
    i: str, files: list[UploadFile], note: str = Form("", max_length=3000), u=AUTH, s=DB
):
    role(u, "student")
    t = get_task(s, u, i, True)
    require(
        t.mode == "manual" and 1 <= len(files) <= 6,
        "请在人工预答辩任务内提交 1 至 6 份作品。",
    )
    require(sum(f.size or 0 for f in files) <= 50_000_000, "附件合计不能超过 50 MB")
    with exclusive(i + u.id):
        check(
            not s.query(PrepWork).filter_by(assignment=i, student=u.id).first(),
            "作品已提交。",
            409,
        )
        visible = [
            f
            for f in files
            if not (f.filename or "").lower().endswith((".pkt", ".pkz"))
        ]
        blocks = index_files(s, u, visible) if visible else []
        ids = list(dict.fromkeys(b["source"] for b in blocks))
        if not blocks:
            require(note.strip(), "仅交工程时请补充设计说明，或另附拓扑截图。")
        for f in files:
            if f not in visible:
                name, raw = readfile(f)
                ids.append(save_file(s, u, name, raw, "工程附件（未解析）").id)
        originals = [data(get(s, Asset, a), "id name kind") for a in ids]
        w = add(
            s,
            PrepWork,
            assignment=i,
            student=u.id,
            status="waiting",
            material=dict(note=note.strip(), files=originals, blocks=blocks),
        )
        return save(s, u, w, "提交预答辩作品")


@router.get("/works/{i}")
def detail(i: str, u=AUTH, s=DB):
    w, _ = get_work(s, u, i)
    return work_view(w, u)


def file_for(s, w, k, preview=False):
    files = w.material.get("files", [])
    ids = [b.get("img") for b in w.material.get("blocks", []) if b.get("img")]
    check(k in ids or (not preview and any(a["id"] == k for a in files)))
    a = get(s, Asset, k)
    check(a.owner == w.student and (FILES / a.id).is_file(), "未找到该附件。", 404)
    return a


@router.get("/works/{i}/files/{k}")
def download(i: str, k: str, u=AUTH, s=DB):
    w, _ = get_work(s, u, i)
    a = file_for(s, w, k)
    png = a.kind == "预览"
    return FileResponse(
        FILES / a.id,
        media_type="image/png" if png else "application/octet-stream",
        filename=a.name,
        content_disposition_type="inline" if png else "attachment",
    )


@router.post("/works/{i}/questions")
def questions(i: str, x: Questions, u=AUTH, s=DB):
    role(u, "teacher")
    w, t = get_work(s, u, i, True, x.revision)
    check(t.mode == "manual" and w.status == "waiting", "问题已发出，不能覆盖。", 409)
    require(
        all(q.lesson in t.scope for q in x.questions), "每题须选择任务范围内的知识点。"
    )
    require(
        len({q.text for q in x.questions}) == len(x.questions), "请合并重复的问题。"
    )
    w.questions = [q.model_dump() for q in x.questions]
    if x.send:
        w.status = "answering"
    return save(s, u, w, "下发预答辩问题" if x.send else "保存问题草稿")


@router.post("/works/{i}/answers")
def answers(i: str, x: Answers, u=AUTH, s=DB):
    role(u, "student")
    w, t = get_work(s, u, i, True, x.revision)
    check(w.status in ("answering", "returned"), "当前不在作答阶段。", 409)
    values = [a.strip() for a in x.answers]
    require(
        len(values) == len(w.questions) and all(len(a) <= 4000 for a in values),
        "请逐题填写，每题最多 4000 字。",
    )
    if x.submit:
        require(all(values), "请完成每一个问题后再提交。")
        w.answers = values
        w.notes = []
        w.status = "submitted"
    else:
        w.notes = values
    return save(s, u, w, "提交预答辩回答" if x.submit else "")


@router.post("/works/{i}/review")
def review(i: str, x: Review, u=AUTH, s=DB):
    role(u, "teacher")
    w, t = get_work(s, u, i, True, x.revision)
    check(w.status == "submitted", "学生尚未提交新回答。", 409)
    require(
        len(x.comments) == len(w.questions) and all(len(c) <= 1600 for c in x.comments),
        "请核对逐题点评，每题点评最多 1600 字。",
    )
    w.journal = [
        *w.journal,
        dict(
            comments=x.comments,
            summary=x.summary,
            answers=w.answers,
            revise=x.revise,
            at=now(),
        ),
    ]
    w.status = "returned" if x.revise else "reviewed"
    return save(s, u, w, "退回补充" if x.revise else "发布预答辩点评")


class Talk(Provider):
    message: tutor.Message


def conversation(s, u, i, idx, write):
    role(u, "student")
    w, t = get_work(s, u, i, write)
    check(
        0 <= idx < len(w.questions) and w.status not in ("waiting",),
        "题目尚未下发。",
        409,
    )
    k = digest([u.id, i, idx])[:36]
    row = s.get(PrivateThread, k)
    check(row is None or row.student == u.id)
    return w, t, k, row


@router.delete("/works/{i}/talk/{idx}")
def reset(i: str, idx: int, u=AUTH, s=DB):
    _, _, _, row = conversation(s, u, i, idx, False)
    if row:
        s.delete(row)
        s.commit()
    return {}


@router.get("/works/{i}/talk/{idx}")
def memory(i: str, idx: int, u=AUTH, s=DB):
    *_, row = conversation(s, u, i, idx, False)
    return tutor.view(row.memory) if row else {}


@router.post("/works/{i}/talk/{idx}")
async def discuss(i: str, idx: int, x: Talk, u=AUTH, s=DB):
    w, t, k, row = conversation(s, u, i, idx, True)
    check(x.message.turn == idx + 1)
    q = w.questions[idx]
    keys = t.scope
    picture_path = None
    if x.message.picture:
        a = file_for(s, w, x.message.picture, True)
        require((FILES / a.id).stat().st_size <= 8_000_000, "预览图过大。")
        picture_path = FILES / a.id
    key = profile(x)
    existing = row.memory if row else {}
    version = row.revision if row else 0
    s.commit()
    with exclusive("prep-model-" + u.id):
        async with slots:
            pics = (
                [
                    "data:image/png;base64,"
                    + base64.b64encode(picture_path.read_bytes()).decode()
                ]
                if picture_path
                else []
            )
            updated = await tutor.respond(
                existing,
                x.message,
                q,
                keys,
                lambda a, b, c: providers.complete(key, a, b, c),
                pics,
            )
        s.expire_all()
        check_account(u)
        _, _, _, current = conversation(s, u, i, idx, True)
        check(
            (current.revision if current else 0) == version, "讨论已更新，请刷新。", 409
        )
        if current:
            current.memory = updated
        else:
            add(s, PrivateThread, id=k, student=u.id, memory=updated)
        s.commit()
    return tutor.view(updated)


class Begin(practice.New):
    assignment: str = Field(default="", max_length=40)


@router.post("/material")
def material(file: UploadFile, mode: str = Form(), u=AUTH):
    role(u, "student")
    return practice.read_material(file, mode)


def private_run(s, u, i, write=False):
    role(u, "student")
    row = s.get(PersonalRun, i, options=[defer(PersonalRun.pictures, raiseload=True)])
    check(row, "记录不存在", 404)
    check(row.student == u.id)
    if row.assignment and write:
        get_task(s, u, row.assignment, True)
    return row


def full(s, row):
    # Older sessions did not store a count. Both supported databases can count
    # a JSON array without sending its base64 contents to the web process.
    count = row.content.get("image_count")
    if count is None:
        count = s.scalar(
            select(func.json_array_length(PersonalRun.pictures)).where(
                PersonalRun.id == row.id
            )
        )
    return row.content | dict(image_count=count, images=image_urls(row.id, count))


def image_urls(run, count):
    return [f"/api/prep/runs/{run}/images/{n}" for n in range(count)]


def store_run(s, row, state):
    row.updated = now()
    row.title_text = (
        state.get("project", {}).get("title")
        or state["topic"]
        or coach.MODE[state["mode"]]
    )[:140]
    row.progress = sum(bool(t.get("answer")) for t in state["turns"])
    row.stage = state["node"]
    row.content = {k: v for k, v in state.items() if k != "images"}
    flag_modified(row, "content")
    s.commit()


@router.post("/runs")
def begin(x: Begin, u=AUTH, s=DB):
    role(u, "student")
    task = None
    if x.assignment:
        task = get_task(s, u, x.assignment, True)
        require(task.mode == "scoped", "人工预答辩请先交作品。")
        require(
            x.scope == task.scope and x.limit == task.rounds,
            "请使用教师指定的范围和轮数。",
        )
        check(
            not s.query(PrepWork).filter_by(assignment=task.id, student=u.id).first(),
            "本任务已提交。",
            409,
        )
        active = (
            s.query(PersonalRun.id).filter_by(assignment=task.id, student=u.id).first()
        )
        check(not active, "已有练习，请从记录中继续。", 409)
        if not x.online:
            require(DEMO, "指定范围任务请使用个人 AI 服务。")
    if x.online:
        providers.endpoint(x.provider)
    state = practice.start_state(x, True)
    if task:
        state["assignment"] = task.instructions
        state["assignment_id"] = task.id
    row = PersonalRun(
        id=state["id"],
        student=u.id,
        assignment=x.assignment or None,
        pictures=state["images"],
    )
    s.add(row)
    state["image_count"] = len(state["images"])
    state["images"] = image_urls(row.id, state["image_count"])
    store_run(s, row, state)
    return tutor.window(state)


@router.get("/runs/{i}/images/{index}")
def preview(i: str, index: int, request: Request, u=AUTH, s=DB):
    role(u, "student")
    check(0 <= index < 3, "图片不存在", 404)
    # Images are immutable. Authorise even a cached preview before a 304.
    count = s.scalar(
        select(
            func.coalesce(
                PersonalRun.content["image_count"].as_integer(),
                func.json_array_length(PersonalRun.pictures),
            )
        ).where(PersonalRun.id == i, PersonalRun.student == u.id)
    )
    check(count is not None and index < count, "图片不存在", 404)
    etag = f'"{i}-{index}"'
    headers = {"Cache-Control": "private, no-cache, must-revalidate", "ETag": etag}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    value = s.scalar(
        select(PersonalRun.pictures[index].as_string()).where(
            PersonalRun.id == i, PersonalRun.student == u.id
        )
    )
    check(value, "图片不存在", 404)
    return Response(
        base64.b64decode(value.partition(",")[2]),
        media_type="image/png",
        headers=headers,
    )


@router.get("/runs/{i}")
def read_run(i: str, u=AUTH, s=DB):
    return tutor.window(full(s, private_run(s, u, i)))


@router.delete("/runs/{i}")
def delete_run(i: str, u=AUTH, s=DB):
    with exclusive("prep-run-" + i):
        row = private_run(s, u, i)
        s.delete(row)
        s.commit()
    return {"ok": True}


@router.post("/runs/{i}/action")
def action(i: str, x: practice.Action, u=AUTH, s=DB):
    with exclusive("prep-run-" + i):
        row = private_run(s, u, i, True)
        state = full(s, row)
        if row.assignment and (x.finish or x.kind == "finish"):
            raise HTTPException(422, "请按老师指定的轮数完成练习。")
        practice.apply_action(state, x)
        store_run(s, row, state)
        if x.kind == "draft":
            return {"saved": True, "turn": x.turn}
        return tutor.window(state)


def binding(state, x):
    if state["online"]:
        require(x.provider == state["provider"], "请配置与本次练习相同的服务商。")
        return profile(x)


@router.post("/runs/{i}/continue")
async def advance(i: str, x: Provider, u=AUTH, s=DB):
    with exclusive("prep-run-" + i), exclusive("prep-model-" + u.id):
        row = private_run(s, u, i, True)
        state = full(s, row)
        if state["node"] in ("done", "ready"):
            return tutor.window(state)
        key = binding(state, x)
        s.commit()

        def recheck():
            # Recheck account and task after a queue wait or a model call. Expiring
            # the entire session would reload the large immutable picture column.
            s.refresh(u)
            check_account(u)
            if row.assignment:
                get_task(s, u, row.assignment, True)

        async def invoke(a, b, c):
            check(
                len(state["calls"]) < state["limit"] * 6 + 10,
                "本次练习已达调用上限。",
                409,
            )
            async with slots:
                recheck()
                if c:
                    # Wait for a model slot before loading the pictures. Never put
                    # base64 in the public state or hold a connection across I/O.
                    c = s.scalar(
                        select(PersonalRun.pictures).where(
                            PersonalRun.id == i, PersonalRun.student == u.id
                        )
                    )
                    check(c, "练习图片已删除", 404)
                s.commit()
                return await providers.complete(key, a, b, c)

        def checkpoint(v):
            recheck()
            store_run(s, row, v)

        state["error"] = ""
        try:
            await coach.advance(state, checkpoint, invoke)
        except HTTPException as err:
            if err.status_code in (502, 504):
                state["error"] = err.detail
                store_run(s, row, state)
            raise
        return tutor.window(state)


@router.post("/runs/{i}/talk")
async def private_chat(i: str, x: Talk, u=AUTH, s=DB):
    with exclusive("prep-run-" + i), exclusive("prep-model-" + u.id):
        row = private_run(s, u, i, True)
        state = full(s, row)
        key = binding(state, x)
        s.commit()
        async with slots:
            result = await tutor.run_talk(
                state,
                x.message,
                (lambda a, b, c: providers.complete(key, a, b, c)) if key else None,
            )
        s.refresh(u)
        check_account(u)
        store_run(s, row, state)
        return result


@router.delete("/runs/{i}/talk/{turn}")
def clear_chat(i: str, turn: int, u=AUTH, s=DB):
    with exclusive("prep-run-" + i):
        row = private_run(s, u, i)
        state = full(s, row)
        state.get("discussions", {}).pop(str(turn), None)
        store_run(s, row, state)
        return {}


@router.post("/runs/{i}/submit")
def submit(i: str, u=AUTH, s=DB):
    with exclusive("prep-run-" + i):
        row = private_run(s, u, i, True)
        r = row.content
        require(
            row.assignment and r["node"] == "done" and len(r["turns"]) == r["limit"],
            "只可提交已完成的教师指定练习。",
        )
        t = get_task(s, u, row.assignment, True)
        require(
            t.mode == "scoped" and all(q["lesson"] in t.scope for q in r["turns"]),
            "请核对任务范围。",
        )
        check(
            not s.query(PrepWork).filter_by(assignment=t.id, student=u.id).first(),
            "已提交过。",
            409,
        )
        w = add(
            s,
            PrepWork,
            assignment=t.id,
            student=u.id,
            status="submitted",
            questions=[
                dict(
                    lesson=q["lesson"],
                    text=(q.get("change", "") + " " + q["question"]).strip(),
                )
                for q in r["turns"]
            ],
            answers=[q["answer"] for q in r["turns"]],
            material=dict(note=row.title_text, files=[], blocks=[]),
        )
        return save(s, u, w, "提交指定范围预答辩")
