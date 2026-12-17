import json
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from . import ai
from .access import AUTH, DB, Input, Login, brief, exclusive, role
from .backup import DEST, backup
from .db import Call, Log, Ticket, User, audit, check, data, get, ph, require
from .init import create_user
from .math_tools import Calculation, compute

router = APIRouter(prefix="/api")


@router.get("/admin")
def overview(u=AUTH, s=DB):
    role(u, "admin")
    return dict(
        users=[brief(a) for a in s.query(User).order_by(User.login)],
        settings=ai.public_settings(s),
        queue=ai.stats,
        logs=[
            data(a, "actor action subject created")
            for a in s.query(Log).order_by(Log.created.desc()).limit(150)
        ],
        calls=[
            data(a, "id module details subject created")
            for a in s.query(Call).order_by(Call.created.desc()).limit(150)
        ],
        backups=sorted([f.name for f in DEST.glob("nda-*.zip")], reverse=True),
    )


@router.get("/admin/calls/{i}")
def detail(i: str, u=AUTH, s=DB):
    role(u, "admin")
    return data(get(s, Call, i), "details raw")


@router.put("/admin/settings")
def config(x: ai.Settings, u=AUTH, s=DB):
    role(u, "admin")
    ai.save_settings(s, x)
    audit(s, u, "更新模型配置")
    s.commit()
    return {"ok": True}


class Account(Login):
    name: str
    role: Literal["student", "teacher", "admin"]


@router.post("/admin/users")
def add_user(x: Account, u=AUTH, s=DB):
    role(u, "admin")
    a = create_user(s, x.login, x.name, x.role, x.password)
    audit(s, u, "创建用户", a.id)
    s.commit()
    return brief(a)


class Update(Input):
    enabled: bool
    password: str = ""


@router.put("/admin/users/{i}")
def update(i: str, x: Update, u=AUTH, s=DB):
    role(u, "admin")
    check(i != u.id, "请通过个人菜单修改本人密码")
    a = get(s, User, i)
    a.enabled = x.enabled
    if x.password:
        require(10 <= len(x.password) <= 128, "密码 10–128 位")
        a.password = ph.hash(x.password)
    s.query(Ticket).filter_by(user=i).delete()
    audit(s, u, "维护账号", i)
    s.commit()
    return brief(a)


@router.post("/admin/backup")
def snap(u=AUTH, s=DB):
    role(u, "admin")
    s.commit()
    with exclusive("backup"):
        name = backup()
    audit(s, u, "生成备份", name)
    s.commit()
    return {"name": name}


@router.get("/admin/backup/{name}")
def download(name: str, u=AUTH, s=DB):
    role(u, "admin")
    check(name in [p.name for p in DEST.glob("nda-*.zip")])
    return FileResponse(DEST / name, filename=name)


@router.post("/calculate")
def calculate(x: Calculation, u=AUTH, s=DB):
    role(u, "teacher")
    try:
        result = compute(x)
    except ValueError:
        raise HTTPException(422, "请核对 IPv4 网段或端口数")
    audit(s, u, "教学核算", json.dumps(result, ensure_ascii=False))
    s.commit()
    return result
