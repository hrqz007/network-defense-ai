import os

from alembic import command
from alembic.config import Config

from .catalog import defaults, policy, scenarios
from .db import (
    DEMO,
    MODE,
    ROOT,
    Case,
    Course,
    Group,
    Member,
    Session,
    Setting,
    Task,
    User,
    add,
    ph,
    now,
    require,
)


def create_user(s, login, name, role, password, days=150, sponsor=None):
    require(
        2 <= len(login) <= 60
        and len(name.strip()) in range(1, 61)
        and 10 <= len(password) <= 128,
        "账号 2–60 位，姓名 1–60 位，密码 10–128 位",
    )
    user = add(
        s,
        User,
        login=login,
        name=name,
        role=role,
        password=ph.hash(password),
        expires_at=now() + 86400 * days if role == "student" else None,
        sponsor=sponsor,
    )
    if role == "teacher":
        for item in scenarios():
            add(s, Case, owner=user.id, info=item)
    return user


def initialize():
    command.upgrade(Config(str(ROOT / "alembic.ini")), "head")
    with Session() as s:
        env = s.get(Setting, "environment")
        if env:
            if env.value != MODE:
                raise RuntimeError("环境类型不匹配")
            return
        s.add(Setting(id="environment", value=MODE))
        pw = "NetworkDemo!" if DEMO else os.getenv("NDA_ADMIN_PASSWORD", "")
        if not DEMO and (
            len(pw) < 14 or pw.startswith("NetworkDemo") or pw.startswith("CHANGE")
        ):
            raise RuntimeError(
                "首次正式启动请配置独立的 NDA_ADMIN_PASSWORD，至少 14 位"
            )
        create_user(s, "admin", "系统管理员", "admin", pw)
        if DEMO:
            t = create_user(s, "teacher", "陈老师", "teacher", pw)
            t2 = create_user(s, "peer", "周老师", "teacher", pw)
            c = add(
                s, Course, name="计算机网络", term="模拟学期", owner=t.id, peer=t2.id
            )
            g = add(s, Group, name="网络工程 · 演示班", course=c.id)
            for i, name in enumerate(
                ["林一", "许宁", "方舟", "宋遥", "陈星", "江明"], 1
            ):
                u = create_user(
                    s, "student" + str(i), name, "student", pw, sponsor=t.id
                )
                add(s, Member, group_id=g.id, student=u.id)
            add(
                s,
                Task,
                group_id=g.id,
                name="校园网络规划与模拟验证",
                config=defaults(),
                policy=policy(),
                scenarios={x.id: x.info for x in s.query(Case).filter_by(owner=t.id)},
            )
        s.commit()


if __name__ == "__main__":
    initialize()
