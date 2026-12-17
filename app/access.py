import os
from collections import defaultdict, deque
from contextlib import contextmanager
from threading import Lock

from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from .db import (
    DEMO,
    Course,
    Defense,
    Group,
    Member,
    Task,
    Ticket,
    User,
    audit,
    check,
    data,
    digest,
    get,
    getdb,
    now,
    ph,
    secrets,
)

router = APIRouter(prefix="/api")
DB = Depends(getdb)
locks = set()
guard = Lock()


@contextmanager
def exclusive(k):
    with guard:
        check(k not in locks, "操作处理中，请稍后刷新", 409)
        locks.add(k)
    try:
        yield
    finally:
        with guard:
            locks.discard(k)


class Input(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, allow_inf_nan=False
    )


def check_account(u):
    check(u.enabled, "账号已停用", 401)
    check(
        u.role != "student" or (u.expires_at and u.expires_at > now()),
        "学生账号已到期，请联系负责教师延长有效期。",
        401,
    )


def user(request: Request, s=DB):
    token = request.cookies.get("nda")
    ticket = s.get(Ticket, digest(token)) if token else None
    check(ticket and ticket.expires > now(), "请重新登录", 401)
    u = get(s, User, ticket.user)
    check_account(u)
    return u


AUTH = Depends(user)


def role(u, k):
    check(u.role == k)


def course(s, u, i, write=False):
    c = get(s, Course, i)
    role(u, "teacher")
    check(c.owner == u.id or (not write and c.peer == u.id))
    return c


def group(s, u, i, write=False):
    g = get(s, Group, i)
    if u.role == "student":
        check(not write and s.query(Member).filter_by(group_id=i, student=u.id).first())
    else:
        course(s, u, g.course, write)
    return g


def task(s, u, i, write=False):
    t = get(s, Task, i)
    group(s, u, t.group_id, write)
    return t


def record(s, u, i, cls=Defense):
    row = get(s, cls, i)
    if u.role == "student":
        check(row.student == u.id)
    task(s, u, row.task)
    return row


def owner(s, t):
    return get(s, Course, get(s, Group, t.group_id).course).owner


def available(t):
    c = t.config
    check(
        t.policy["active"]
        and now() >= c["opens"]
        and (not c["closes"] or now() < c["closes"]),
        "当前不在任务开放期",
        409,
    )


def brief(u):
    return data(u, "id name login role enabled expires_at")


class Login(Input):
    login: str = Field(max_length=60)
    password: str = Field(max_length=128)


failures = defaultdict(deque)


@router.get("/status")
def status(request: Request):
    return {
        "demo": DEMO,
        "time": now(),
        "signed_in": bool(request.cookies.get("nda")),
        "prep_home": not DEMO or os.getenv("NDA_PREP_HOME") == "1",
    }


@router.post("/login")
def login(x: Login, request: Request, response: Response, s=DB):
    key = (request.client.host if request.client else "", x.login)
    q = failures[key]
    while q and q[0] < now() - 300:
        q.popleft()
    check(len(q) < 8, "稍后再试", 429)
    u = s.query(User).filter_by(login=x.login, enabled=True).first()
    try:
        ok = u and ph.verify(u.password, x.password)
    except VerificationError:
        ok = False
    if not ok:
        q.append(now())
        raise HTTPException(401, "账号或密码不正确")
    check_account(u)
    q.clear()
    token = secrets.token_urlsafe(36)
    s.query(Ticket).filter(Ticket.expires < now()).delete()
    s.add(
        Ticket(
            id=digest(token),
            user=u.id,
            expires=min(now() + 36000, u.expires_at or now() + 36000),
        )
    )
    audit(s, u, "登录")
    s.commit()
    response.set_cookie(
        "nda",
        token,
        httponly=True,
        samesite="strict",
        secure=not DEMO and os.getenv("NDA_HTTPS", "1") != "0",
        max_age=36000,
    )
    return brief(u)


@router.post("/logout")
def logout(request: Request, response: Response, s=DB):
    s.query(Ticket).filter_by(id=digest(request.cookies.get("nda"))).delete()
    s.commit()
    response.delete_cookie("nda")
    return {"ok": True}


class Password(Input):
    old: str
    new: str = Field(min_length=10, max_length=128)


@router.post("/password")
def change(x: Password, u=AUTH, s=DB):
    try:
        ph.verify(u.password, x.old)
    except VerificationError:
        raise HTTPException(403, "当前密码错误")
    u.password = ph.hash(x.new)
    s.query(Ticket).filter_by(user=u.id).delete()
    audit(s, u, "修改密码")
    s.commit()
    return {"ok": True}
