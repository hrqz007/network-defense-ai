"""Snapshot database and referenced assets. Restore only to a new, empty location."""

import argparse
import hashlib
import json
import os
import sqlite3
import subprocess
import tempfile
import zipfile
from pathlib import Path

from .db import DATA, FILES, MODE, SQLITE, URL, now, uid

DEST = (
    DATA.parent.parent / "backups" / MODE
    if DATA.parent.name == "var"
    else DATA.parent / "backups" / MODE
)


def pgargs(url):
    from sqlalchemy.engine import make_url

    d = make_url(url)
    return [
        f"--host={d.host}",
        f"--port={d.port or 5432}",
        f"--username={d.username}",
        f"--dbname={d.database}",
    ], dict(os.environ, PGPASSWORD=d.password or "")


def postgres(action, path, url):
    args, env = pgargs(url)
    cmd = (
        ["pg_dump", "-Fc", "-f", str(path), *args]
        if action == "dump"
        else [
            "pg_restore",
            "--exit-on-error",
            "--single-transaction",
            "--no-owner",
            *args,
            str(path),
        ]
    )
    subprocess.run(cmd, env=env, check=True, capture_output=True)


def backup():
    DEST.mkdir(exist_ok=True, parents=True)
    dest = DEST / f"nda-{now()}-{uid()[:6]}.zip"
    with tempfile.TemporaryDirectory() as tmp:
        db = Path(tmp) / ("defense.db" if SQLITE else "pg.dump")
        if SQLITE:
            with (
                sqlite3.connect(DATA / "defense.db") as conn,
                sqlite3.connect(db) as clone,
            ):
                conn.backup(clone)
            conn.close()
            clone.close()
        else:
            postgres("dump", db, URL)
        manifest = {}
        with zipfile.ZipFile(dest, "w", compression=zipfile.ZIP_DEFLATED) as z:
            for f in [db, *FILES.iterdir()]:
                if not f.is_file():
                    continue
                key = db.name if f == db else "files/" + f.name
                z.write(f, key)
                with f.open("rb") as source:
                    manifest[key] = hashlib.file_digest(source, "sha256").hexdigest()
            z.writestr("manifest.json", json.dumps(dict(mode=MODE, hashes=manifest)))
    return dest.name


def restore(path, target):
    import re

    root = Path(target).resolve() / MODE
    if root.exists():
        raise ValueError("只能恢复到全新目录")
    with zipfile.ZipFile(path) as z:
        info = json.loads(z.read("manifest.json"))
        if MODE != info["mode"]:
            raise ValueError("演示和正式环境不匹配")
        for key, sha in info["hashes"].items():
            if not re.fullmatch(r"defense\.db|pg\.dump|files/[0-9a-f]{32}", key):
                raise ValueError("归档校验未通过")
            with z.open(key) as source:
                if hashlib.file_digest(source, "sha256").hexdigest() != sha:
                    raise ValueError("归档校验未通过")
        if not (("defense.db" in info["hashes"]) ^ ("pg.dump" in info["hashes"])):
            raise ValueError("数据库内容不完整")
        root.mkdir(parents=True)
        (root / "files").mkdir()
        for key in info["hashes"]:
            z.extract(key, root)
        if (root / "pg.dump").exists():
            url = os.environ["NDA_RESTORE_URL"]
            if URL == url:
                raise ValueError("禁止向当前数据库恢复")
            postgres("restore", root / "pg.dump", url)
            from sqlalchemy import create_engine, text

            dest = create_engine(url)
            with dest.begin() as connection:
                connection.execute(text("DELETE FROM tickets"))
            dest.dispose()
        else:
            with sqlite3.connect(root / "defense.db") as con:
                if con.execute("pragma integrity_check").fetchone()[0] != "ok":
                    raise ValueError("数据库完整性检查失败")
                con.execute("delete from tickets")
            con.close()
    return root


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--restore")
    parser.add_argument("--target")
    x = parser.parse_args()
    print(restore(x.restore, x.target) if x.restore and x.target else backup())
