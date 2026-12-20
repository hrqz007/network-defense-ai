"""Private per-OS-user practice history. Keys are never fields of a practice record."""

import json
import os
import sqlite3
import time
from pathlib import Path
from threading import Lock


def windows_secret(data, encrypt):
    """CryptProtectData uses current user's Windows credentials, no machine-wide flag."""
    import ctypes as c
    from ctypes import wintypes as w

    class Blob(c.Structure):
        _fields_ = [("size", w.DWORD), ("ptr", c.POINTER(c.c_ubyte))]

    src = Blob(len(data), (c.c_ubyte * len(data)).from_buffer_copy(data))
    dst = Blob()
    fn = (
        c.windll.crypt32.CryptProtectData
        if encrypt
        else c.windll.crypt32.CryptUnprotectData
    )
    if not fn(c.byref(src), None, None, None, None, 1, c.byref(dst)):
        raise OSError("Windows 凭据保护不可用")
    try:
        return c.string_at(dst.ptr, dst.size)
    finally:
        c.windll.kernel32.LocalFree(c.cast(dst.ptr, c.c_void_p))


class PracticeStore:
    def __init__(self, root=None):

        base = Path(os.getenv("LOCALAPPDATA") or Path.home() / ".local" / "share")
        self.root = Path(root) if root else base / "NetworkDefenseAI" / "practice"
        self.root.mkdir(parents=True, exist_ok=True)
        self.dbfile = self.root / "practice.sqlite3"
        self.lock = Lock()
        self.profile = None
        self.saved = False
        self.problem = False
        self.guard = Lock()
        self.busy = set()
        with self.db() as con:
            con.execute(
                "CREATE TABLE IF NOT EXISTS project_book(id INTEGER PRIMARY KEY,body TEXT NOT NULL)"
            )
            con.execute(
                "CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,updated INTEGER,title TEXT,mode TEXT,progress TEXT,state TEXT,images TEXT)"
            )
            con.execute(
                "CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY,blob BLOB)"
            )
            row = con.execute("SELECT blob FROM config WHERE id=1").fetchone()
            if row:
                try:
                    self.profile = json.loads(windows_secret(row[0], False))
                    self.saved = True
                except (OSError, ValueError, AttributeError):
                    self.problem = True

    def db(self):
        from contextlib import contextmanager

        @contextmanager
        def scope():
            con = sqlite3.connect(self.dbfile, timeout=10)
            try:
                con.execute("PRAGMA secure_delete=ON")
                with con:
                    yield con
            finally:
                con.close()

        return scope()

    def set_profile(self, profile, remember=False):
        with self.lock, self.db() as c:
            if profile and remember:
                if os.name != "nt":
                    raise ValueError()
                blob = windows_secret(json.dumps(profile).encode(), True)
                c.execute("INSERT OR REPLACE INTO config VALUES(1,?)", (blob,))
            else:
                c.execute("DELETE FROM config")
            self.profile = profile
            self.saved = bool(profile and remember)
            self.problem = False

    def save(self, s):
        s["updated"] = time.time_ns() // 1000000
        label = (
            s.get("project", {}).get("title")
            or s.get("topic", "")[:60]
            or "准备中的练习"
        )
        answered = sum(bool(t["answer"]) for t in s["turns"])
        progress = f"{answered} / {s['limit']}"
        body = json.dumps(
            {k: v for k, v in s.items() if k != "images"}, ensure_ascii=False
        )
        fields = (s["updated"], label, s["mode"], progress, body, s["id"])
        with self.db() as c:
            if s.get("project_id") and s["node"] in ("ready", "done"):
                from . import project_book as pb

                pb.local_write(
                    c, lambda b: pb.run_event(pb.project(b, s["project_id"], False), s)
                )
            if not c.execute(
                "UPDATE runs SET updated=?,title=?,mode=?,progress=?,state=? WHERE id=?",
                fields,
            ).rowcount:
                c.execute(
                    "INSERT INTO runs(updated,title,mode,progress,state,id,images) VALUES(?,?,?,?,?,?,?)",
                    (*fields, json.dumps(s["images"])),
                )

    def history(self):
        with self.db() as c:
            return [
                dict(
                    id=i, updated=u, title=t, mode=m, progress=p, node=n, online=bool(o)
                )
                for i, u, t, m, p, n, o in c.execute(
                    """SELECT id,updated,title,mode,progress,json_extract(state,'$.node'),json_extract(state,'$.online') FROM runs ORDER BY updated DESC"""
                )
            ]

    def read(self, uid, pictures=True):
        with self.db() as c:
            row = c.execute(
                "SELECT state,"
                + ("images" if pictures else "NULL")
                + " FROM runs WHERE id=?",
                (uid,),
            ).fetchone()
        if not row:
            from fastapi import HTTPException

            raise HTTPException(404, "练习不存在或已删除。")
        s = json.loads(row[0])
        if pictures:
            s["images"] = json.loads(row[1])
        return s

    def remove(self, uid):
        with self.db() as c:
            from . import project_book as pb

            pb.local_write(c, lambda b: pb.discard(b, uid))
            c.execute("DELETE FROM runs WHERE id=?", (uid,))
