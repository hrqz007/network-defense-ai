"""Business records. Immutable snapshots survive edits to a course's case collection."""

import hashlib
import json
import os
import secrets
import time
from pathlib import Path

from argon2 import PasswordHasher
from dotenv import load_dotenv
from fastapi import HTTPException
from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Column,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    create_engine,
    event,
)
from sqlalchemy.orm import declarative_base, sessionmaker

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env", override=False)
MODE = os.getenv("NDA_MODE", "demo")
if MODE not in ("demo", "live"):
    raise RuntimeError("NDA_MODE 必须是 demo 或 live")
DEMO = MODE == "demo"
DATA = Path(os.getenv("NDA_DATA", ROOT / "var")).resolve() / MODE
FILES = DATA / "files"
FILES.mkdir(parents=True, exist_ok=True)
URL = os.getenv("NDA_DATABASE_URL") if not DEMO else os.getenv("NDA_DEMO_DATABASE_URL")
if URL and DEMO and not URL.endswith("_demo"):
    raise RuntimeError("专用演示库名必须以 _demo 结尾")
if URL and not DEMO and URL.endswith("_demo"):
    raise RuntimeError("正式环境禁止接入演示库")
URL = URL or "sqlite:///" + (DATA / "defense.db").as_posix()
SQLITE = URL.startswith("sqlite")
engine = create_engine(
    URL,
    pool_pre_ping=True,
    pool_size=12 if DEMO else 5,
    max_overflow=24 if DEMO else 7,
    pool_timeout=60,
    connect_args={"check_same_thread": False, "timeout": 45} if SQLITE else {},
)
if SQLITE:

    @event.listens_for(engine, "connect")
    def sqlite_setup(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=45000")
        conn.execute("PRAGMA journal_mode=WAL")


Session = sessionmaker(bind=engine, expire_on_commit=False)
Base = declarative_base()
ph = PasswordHasher(time_cost=3, memory_cost=19456, parallelism=1)


def now():
    return int(time.time())


def uid():
    return secrets.token_hex(16)


def digest(value):
    return hashlib.sha256(
        json.dumps(
            value, ensure_ascii=False, sort_keys=True, separators=(",", ":")
        ).encode()
    ).hexdigest()


def check(ok, msg="无权访问该记录", code=403):
    if not ok:
        raise HTTPException(code, msg)


def require(ok, msg):
    check(ok, msg, 422)


def key():
    return Column(String(40), primary_key=True, default=uid)


def fk(t, optional=False):
    return Column(String(40), ForeignKey(t + ".id"), nullable=optional, index=True)


def title():
    return Column(String(150), nullable=False)


def stamp():
    return Column(Integer, default=now, nullable=False)


class User(Base):
    __tablename__ = "users"
    id = key()
    login = Column(String(80), unique=True)
    name = title()
    role = title()
    password = Column(Text)
    enabled = Column(Boolean, default=True)
    expires_at = Column(BigInteger)
    sponsor = Column(String(40))


class Ticket(Base):
    __tablename__ = "tickets"
    id = Column(String(64), primary_key=True)
    user = fk("users")
    expires = Column(Integer)


class Course(Base):
    __tablename__ = "courses"
    id = key()
    name = title()
    term = title()
    owner = fk("users")
    peer = fk("users", True)


class Group(Base):
    __tablename__ = "groups"
    id = key()
    name = title()
    course = fk("courses")


class Member(Base):
    __tablename__ = "members"
    id = key()
    group_id = fk("groups")
    student = fk("users")
    __table_args__ = (UniqueConstraint("student", "group_id"),)


class Case(Base):
    __tablename__ = "cases"
    id = key()
    owner = fk("users")
    info = Column(JSON)
    archived = Column(Boolean, default=False)


class Task(Base):
    __tablename__ = "tasks"
    id = key()
    group_id = fk("groups")
    name = title()
    config = Column(JSON)
    scenarios = Column(JSON)
    policy = Column(JSON)
    created = stamp()


class Plan(Base):
    __tablename__ = "plans"
    id = key()
    task = fk("tasks")
    student = fk("users")
    scenario = title()
    version = Column(Integer)
    blocks = Column(JSON)
    fields = Column(JSON)
    original = Column(JSON)
    confirmed = Column(Boolean, default=False)
    created = stamp()
    __table_args__ = (UniqueConstraint("task", "student", "version"),)


class Defense(Base):
    __tablename__ = "defenses"
    id = key()
    plan = fk("plans")
    student = fk("users")
    task = fk("tasks")
    start = stamp()
    due = Column(Integer)
    state = title()
    draft = Column(Text, default="")
    turns = Column(JSON)
    analysis = Column(JSON)
    fingerprint = Column(String(64))
    feedback = Column(JSON)
    published = Column(Boolean, default=False)
    selected = Column(Boolean, default=False)
    code = Column(
        String(32), default=lambda: "R" + secrets.token_hex(6).upper(), unique=True
    )


class Asset(Base):
    __tablename__ = "assets"
    id = key()
    owner = fk("users")
    plan = fk("plans", True)
    case_id = fk("cases", True)
    defense = fk("defenses", True)
    turn = Column(Integer)
    name = Column(Text)
    kind = title()
    sha = Column(String(64))
    location = Column(Text)


class Score(Base):
    __tablename__ = "scores"
    id = key()
    defense = fk("defenses")
    author = fk("users")
    kind = title()
    seq = Column(Integer)
    parts = Column(JSON)
    total = Column(Float)
    note = Column(Text)
    fingerprint = Column(String(64))
    created = stamp()
    __table_args__ = (UniqueConstraint("defense", "kind", "seq"),)


class Log(Base):
    __tablename__ = "activity"
    id = key()
    actor = Column(String(40))
    action = title()
    subject = Column(Text)
    created = stamp()


class Call(Base):
    __tablename__ = "model_calls"
    id = key()
    created = stamp()
    subject = Column(String(40), index=True)
    module = title()
    details = Column(JSON)
    raw = Column(Text)


class Setting(Base):
    __tablename__ = "settings"
    id = key()
    value = Column(JSON)


@event.listens_for(Session, "after_commit")
def clear_pending(session):
    session.info.pop("pending_files", None)


@event.listens_for(Session, "after_rollback")
def discard_failed_files(session):
    for asset_id in session.info.pop("pending_files", []):
        path = FILES / asset_id
        if len(asset_id) == 32 and path.parent == FILES:
            path.unlink(missing_ok=True)


def getdb():
    with Session() as s:
        try:
            yield s
        finally:
            if s.in_transaction():
                s.rollback()


def add(s, cls, **kw):
    row = cls(**kw)
    s.add(row)
    s.flush()
    return row


def audit(s, u, action, subject=""):
    s.add(Log(actor=u.id, action=action, subject=subject))


def get(s, cls, i):
    row = s.get(cls, i) if i else None
    check(row, "记录不存在", 404)
    return row


def data(row, keys):
    return {k: getattr(row, k) for k in keys.split()}


class PrepTask(Base):
    __tablename__ = "prep_tasks"
    id = key()
    group_id = fk("groups")
    name = title()
    mode = title()
    instructions = Column(Text, nullable=False)
    scope = Column(JSON, nullable=False)
    curriculum = title()
    rounds = Column(Integer, nullable=False)
    active = Column(Boolean, default=True, nullable=False)
    created = stamp()


class PrepWork(Base):
    __tablename__ = "prep_works"
    id = key()
    assignment = fk("prep_tasks")
    student = fk("users")
    status = title()
    revision = Column(Integer, nullable=False, default=1)
    updated = stamp()
    material = Column(JSON, default=dict, nullable=False)
    questions = Column(JSON, default=list, nullable=False)
    notes = Column(JSON, default=list, nullable=False)
    answers = Column(JSON, default=list, nullable=False)
    journal = Column(JSON, default=list, nullable=False)
    __table_args__ = (UniqueConstraint("student", "assignment"),)
    __mapper_args__ = {"version_id_col": revision}


class PersonalRun(Base):
    __tablename__ = "personal_runs"
    id = key()
    student = fk("users")
    assignment = fk("prep_tasks", True)
    title_text = title()
    stage = title()
    progress = Column(Integer, default=0)
    updated = stamp()
    content = Column(JSON, nullable=False)
    pictures = Column(JSON, nullable=False)
    revision = Column(Integer, nullable=False, default=1)
    __mapper_args__ = {"version_id_col": revision}


class ProjectBook(Base):
    __tablename__ = "project_books"
    student = Column(
        String(40), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    content = Column(JSON, nullable=False)
    revision = Column(Integer, nullable=False, default=1)
    __mapper_args__ = {"version_id_col": revision}


class PrivateThread(Base):
    __tablename__ = "prep_dialogues"
    id = key()
    student = fk("users")
    memory = Column(JSON, nullable=False)
    revision = Column(Integer, nullable=False, default=1)
    __mapper_args__ = {"version_id_col": revision}
