import csv
import io
import re
from typing import Literal

from fastapi import APIRouter, HTTPException, UploadFile, Form
from pydantic import Field

from .access import AUTH, DB, Input, brief, course, group, role, task
from .catalog import ROLES, STAGES, defaults, policy
from .db import (
    DEMO,
    Asset,
    Case,
    Course,
    Defense,
    Group,
    Member,
    Plan,
    Score,
    Task,
    Ticket,
    User,
    add,
    audit,
    check,
    data,
    get,
    now,
    require,
)
from .init import create_user

router = APIRouter(prefix="/api")


def summary(d):
    return data(
        d, "id plan task student state start due published code selected"
    ) | dict(rounds=sum(bool(x.get("answer")) for x in d.turns))


def plan_brief(p):
    return data(p, "id task student version confirmed scenario created")


def assets(s, **kw):
    return [
        data(x, "id name kind location turn sha")
        for x in s.query(Asset).filter_by(**kw)
    ]


@router.get("/home")
def home(u=AUTH, s=DB):
    res = dict(
        user=brief(u),
        demo=DEMO,
        now=now(),
        defaults=defaults(),
        policy=policy(),
        roles=ROLES,
    )
    if u.role == "admin":
        return res
    teacher = u.role == "teacher"
    if teacher:
        cs = (
            s.query(Course).filter((Course.owner == u.id) | (Course.peer == u.id)).all()
        )
        gs = s.query(Group).filter(Group.course.in_([x.id for x in cs])).all()
        res["cases"] = [
            data(c, "id info") | dict(files=assets(s, case_id=c.id))
            for c in s.query(Case).filter_by(owner=u.id, archived=False)
        ]
    else:
        gs = s.query(Group).join(Member).filter(Member.student == u.id).all()
        cs = s.query(Course).filter(Course.id.in_([g.course for g in gs])).all()
    gkeys = [g.id for g in gs]
    ts = (
        s.query(Task)
        .filter(Task.group_id.in_(gkeys))
        .order_by(Task.created.desc(), Task.id)
        .all()
    )
    keys = [x.id for x in ts]
    from sqlalchemy.orm import defer

    ps = (
        s.query(Plan)
        .options(defer(Plan.blocks), defer(Plan.fields), defer(Plan.original))
        .filter(Plan.task.in_(keys))
    )
    ds = (
        s.query(Defense)
        .options(defer(Defense.analysis), defer(Defense.feedback))
        .filter(Defense.task.in_(keys))
    )
    if teacher:
        res["members"] = [
            brief(st) | dict(group_id=m.group_id, manageable=st.sponsor == u.id)
            for st, m in s.query(User, Member)
            .join(Member, User.id == Member.student)
            .filter(Member.group_id.in_(gkeys))
            .order_by(User.login)
        ]
        res["locked"] = [
            k
            for (k,) in s.query(Score.defense).filter(
                Score.author == u.id, Score.kind.in_(["blind", "second"])
            )
        ]
    else:
        ps = ps.filter_by(student=u.id)
        ds = ds.filter_by(student=u.id)
    return res | dict(
        courses=[data(x, "id name term") | dict(owned=x.owner == u.id) for x in cs],
        groups=[data(x, "id name course") for x in gs],
        tasks=[data(x, "id group_id name config policy scenarios") for x in ts],
        plans=[plan_brief(p) for p in ps.order_by(Plan.version.desc())],
        defenses=[summary(d) for d in ds.order_by(Defense.start.desc())],
    )


class Named(Input):
    name: str = Field(min_length=1, max_length=100)


class CourseIn(Named):
    term: str = Field(min_length=1, max_length=60)
    peer: str = ""


@router.post("/courses")
def new_course(x: CourseIn, u=AUTH, s=DB):
    role(u, "teacher")
    peer = (
        s.query(User).filter_by(login=x.peer, role="teacher", enabled=True).first()
        if x.peer
        else None
    )
    require(not x.peer or (peer and peer.id != u.id), "请核对第二位教师的账号")
    row = add(
        s, Course, name=x.name, term=x.term, owner=u.id, peer=peer.id if peer else None
    )
    audit(s, u, "创建课程", row.id)
    s.commit()
    return {"id": row.id}


@router.post("/courses/{i}/groups")
def new_group(i: str, x: Named, u=AUTH, s=DB):
    course(s, u, i, True)
    row = add(s, Group, course=i, name=x.name)
    s.commit()
    return {"id": row.id}


@router.post("/groups/{i}/roster")
def roster(
    i: str, file: UploadFile, days: int = Form(150, ge=1, le=3650), u=AUTH, s=DB
):
    group(s, u, i, True)
    raw = file.file.read(2_000_001)
    require(len(raw) <= 2_000_000, "名单限 2 MB")
    try:
        if file.filename.lower().endswith(".xlsx"):
            from openpyxl import load_workbook

            from .materials import zipcheck

            zipcheck(raw)
            book = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
            ws = book.active
            rows = list(
                ws.iter_rows(
                    max_row=min(ws.max_row or 502, 502), max_col=3, values_only=True
                )
            )
            book.close()
        else:
            rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))
    except Exception:
        raise HTTPException(422, "请用 UTF-8 CSV 或 XLSX 名单")
    require(rows and 1 < len(rows) <= 501, "请提供 1–500 名学生。")
    header = [str(v or "").strip() for v in rows[0]]
    while header and not header[-1]:
        header.pop()
    require(
        header
        in (
            ["学号", "姓名", "初始密码"],
            ["用户名", "姓名", "密码"],
            ["用户名", "密码"],
            ["用户名", "姓名", "初始密码"],
        ),
        "请使用 用户名、密码 或 学号、姓名、初始密码 作为表头。",
    )
    n = 0
    seen = set()
    for j, row in enumerate(rows[1:], 2):
        if not any(row):
            continue
        require(len(row) >= len(header), f"第 {j} 行缺列")
        fields = [str(v if v is not None else "").strip() for v in row[: len(header)]]
        account, pw = fields[0], fields[-1]
        name = fields[1] if len(header) == 3 else account
        require(
            re.fullmatch(r"[\w.-]{2,60}", account)
            and account not in seen
            and name
            and 10 <= len(pw) <= 128,
            f"第 {j} 行用户名、姓名或密码不合要求，或出现重复。",
        )
        seen.add(account)
        st = s.query(User).filter_by(login=account).first()
        if st:
            require(
                st.role == "student"
                and (len(header) == 2 or st.name == name)
                and st.sponsor == u.id,
                f"第 {j} 行与已有账号不符或不归本教师管理。",
            )
        else:
            st = create_user(s, account, name, "student", pw, days=days, sponsor=u.id)
        if not s.query(Member).filter_by(student=st.id, group_id=i).first():
            add(s, Member, student=st.id, group_id=i)
            n += 1
    require(seen, "请提供学生名单")
    audit(s, u, "导入名单", i)
    s.commit()
    return {"count": n, "days": days}


class Lifetime(Input):
    students: list[str] = Field(min_length=1, max_length=500)
    days: int = Field(ge=0, le=3650)


@router.put("/groups/{i}/validity")
def validity(i: str, x: Lifetime, u=AUTH, s=DB):
    group(s, u, i, True)
    rows = (
        s.query(User)
        .join(Member, Member.student == User.id)
        .filter(
            Member.group_id == i,
            User.id.in_(x.students),
            User.role == "student",
            User.sponsor == u.id,
        )
        .all()
    )
    check(len(rows) == len(set(x.students)), "只能调整自己班级中由本人管理的学生账号。")
    end = now() + x.days * 86400
    for student in rows:
        if not x.days or not student.expires_at or student.expires_at <= now():
            s.query(Ticket).filter_by(user=student.id).delete()
        student.expires_at = end
    audit(s, u, "调整学生账号有效期", f"{i} / {len(rows)}人 / {x.days}天")
    s.commit()
    return dict(count=len(rows), expires_at=end)


class Scenario(Input):
    title: str = Field(min_length=1, max_length=90)
    fact: str
    source: str
    users: str
    scope: str
    need: str
    parameters: str
    knowledge: str
    acceptance: str
    constraints: str
    deliverables: str
    reviewed: bool


@router.post("/cases")
@router.put("/cases/{i}")
def save_case(x: Scenario, i: str = "", u=AUTH, s=DB):
    role(u, "teacher")
    require(
        all(0 < len(v) <= 2500 for v in x.model_dump().values() if isinstance(v, str)),
        "请填写各项，单项不超过 2500 字",
    )
    c = get(s, Case, i) if i else add(s, Case, owner=u.id)
    check(c.owner == u.id)
    c.info = x.model_dump()
    audit(s, u, "保存案例摘要", c.id)
    s.commit()
    return {"id": c.id}


@router.delete("/cases/{i}")
def remove(i: str, u=AUTH, s=DB):
    c = get(s, Case, i)
    check(c.owner == u.id)
    c.archived = True
    audit(s, u, "归档案例", i)
    s.commit()
    return {"ok": True}


class Criterion(Named):
    max: int = Field(ge=1, le=100)
    criteria: str = Field(min_length=1, max_length=500)


class Config(Input):
    roles: list[str]
    stages: list[str]
    rounds: int = Field(ge=1, le=30)
    minutes: int = Field(ge=1, le=180)
    difficulty: Literal["基础", "标准", "进阶"]
    followups: int = Field(ge=0, le=4)
    opens: int = 0
    closes: int = 0
    rubric: list[Criterion] = Field(min_length=1, max_length=15)


class Policy(Input):
    active: bool
    multiple: bool
    revise: bool
    retake: bool


class Assignment(Named):
    group_id: str
    cases: list[str]
    config: Config
    policy: Policy


@router.post("/tasks")
def assign(x: Assignment, u=AUTH, s=DB):
    group(s, u, x.group_id, True)
    c = x.config
    require(
        0 < len(set(c.stages)) == len(c.stages) <= c.rounds
        and set(c.stages) <= set(STAGES)
        and c.roles
        and set(c.roles) <= set(ROLES),
        "请选择角色，并为每个启用阶段至少安排一轮",
    )
    require(
        sum(d.max for d in c.rubric) == 100
        and len({d.name for d in c.rubric}) == len(c.rubric),
        "量规须合计 100 分，名称不可重复",
    )
    require(
        not c.closes or c.closes > max(now(), c.opens),
        "截止时间须晚于开放时间和当前时间",
    )
    cs = (
        s.query(Case)
        .filter(Case.owner == u.id, Case.archived == False, Case.id.in_(x.cases))
        .all()
    )
    require(
        cs and len(cs) == len(x.cases) and all(r.info["reviewed"] for r in cs),
        "只能发布本人审核脱敏的案例",
    )
    c.stages = [k for k in STAGES if k in c.stages]
    t = add(
        s,
        Task,
        group_id=x.group_id,
        name=x.name,
        config=c.model_dump(),
        scenarios={r.id: r.info for r in cs},
        policy=x.policy.model_dump(),
    )
    audit(s, u, "发布任务", t.id)
    s.commit()
    return {"id": t.id}


@router.put("/tasks/{i}/policy")
def set_policy(i: str, x: Policy, u=AUTH, s=DB):
    t = task(s, u, i, True)
    t.policy = x.model_dump()
    audit(s, u, "修改开放策略", i)
    s.commit()
    return {"ok": True}
