"""Run 55 authenticated journeys concurrently against a real loopback HTTP server, demo mode only."""

import asyncio
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
N = 55


async def check(base):
    async def post(c, route, **kwargs):
        r = await c.post(route, **kwargs)
        if r.status_code != 200:
            raise AssertionError((route, r.status_code, r.text[:200]))
        return r.json()

    def client():
        return httpx.AsyncClient(
            base_url=base, headers={"x-nda": "1"}, trust_env=False, timeout=180
        )

    async with client() as c:
        for trial in range(80):
            try:
                if (await c.get("status")).json()["demo"]:
                    break
            except httpx.HTTPError:
                pass
            await asyncio.sleep(0.3)
        await post(c, "login", json=dict(login="teacher", password="NetworkDemo!"))
        h = (await c.get("home")).json()
        course = h["courses"][0]
        g = await post(
            c, "courses/" + course["id"] + "/groups", json={"name": "仅并发测试"}
        )
        roster = "学号,姓名,初始密码\n" + "\n".join(
            f"load{i},虚构{i},TestOnly-999" for i in range(N)
        )
        await post(
            c,
            "groups/" + g["id"] + "/roster",
            files={"file": ("class.csv", roster.encode())},
        )
        case = h["cases"][3]["id"]
        t = await post(
            c,
            "tasks",
            json=dict(
                name="并发测试",
                group_id=g["id"],
                cases=[case],
                config=h["defaults"],
                policy=h["policy"],
            ),
        )
        gate = asyncio.Barrier(N)
        times = []

        async def run(i):
            async with client() as st:
                await post(
                    st, "login", json=dict(login=f"load{i}", password="TestOnly-999")
                )
                p = await post(
                    st,
                    "tasks/" + t["id"] + "/plans",
                    data={"scenario": case},
                    files={
                        "files": ("plan.md", (ROOT / "demo/机房方案.md").read_bytes())
                    },
                )
                url = "plans/" + p["id"]
                x = (await st.get(url)).json()
                await post(st, url + "/confirm", json={"fields": x["fields"]})
                await asyncio.wait_for(gate.wait(), timeout=120)
                d = await post(st, url + "/start", json={"approved": True})
                for n in range(1, 11):
                    at = time.monotonic()
                    result = await post(
                        st,
                        "defenses/" + d["id"] + "/answer",
                        json=dict(
                            n=n,
                            text=f"我负责方案和同伴交接，因为网关占用地址，所以测试前先检查分配表，验证条件 {i}。",
                        ),
                    )
                    times.append(time.monotonic() - at)
                assert result["state"] == "已完成"
                await post(st, "defenses/" + d["id"] + "/evaluate")
                return d["id"]

        before = time.monotonic()
        runs = await asyncio.gather(*(run(i) for i in range(N)), return_exceptions=True)
        errors = [str(k) for k in runs if isinstance(k, Exception)]
        a = (await c.get("tasks/" + t["id"] + "/analysis")).json()
        await post(c, "login", json=dict(login="admin", password="NetworkDemo!"))
        q = (await c.get("admin")).json()["queue"]
        out = dict(
            students=N,
            seconds=round(time.monotonic() - before, 2),
            answers=len(times),
            queue=q,
            errors=len(errors),
            p95=round(sorted(times)[int(len(times) * 0.95)], 3) if times else None,
            counts=a.get("counts"),
        )
        print(json.dumps(out, ensure_ascii=False, indent=2))
        if errors:
            print(errors[:3])
        assert (
            not errors
            and len(set(runs)) == N
            and a["counts"]["完成次数"] == 55
            and not a["overall"]["有效配对数"]
        )


if __name__ == "__main__":
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix="nda-load-") as d:
        env = dict(
            os.environ,
            NDA_MODE="demo",
            NDA_DEMO_DATABASE_URL=os.environ.get("NDA_TEMPORARY_TEST_URL", ""),
            NDA_DATA=d,
            NDA_PARALLEL="6",
            NDA_MOCK_LATENCY="0.06",
        )
        p = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--log-level",
                "warning",
            ],
            cwd=ROOT,
            env=env,
        )
        try:
            asyncio.run(check(f"http://127.0.0.1:{port}/api/"))
        finally:
            p.terminate()
            p.wait()
