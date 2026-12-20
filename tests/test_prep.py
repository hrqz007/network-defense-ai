"""End-to-end permissions, scoped teaching, practice portability and bounded recall."""

import json
import time
from fastapi.testclient import TestClient
from app import providers
from app.db import Session, User, PrivateThread, PersonalRun
from test_flow import req, login
from test_practice import local
from studio_fixtures import fake, module, topology


def client_for(c):
    return TestClient(c.app, headers={"x-nda": "1"})


def assignment(c, kind="manual"):
    h = login(c, "teacher")
    g = next(g for g in h["groups"] if "演示班" in g["name"])
    t = req(
        c,
        "POST",
        "prep/tasks",
        json=dict(
            name="校园网预答辩",
            group_id=g["id"],
            mode=kind,
            scope=["5-3", "5-4"],
            rounds=3,
        ),
    )
    return t["id"]


def test_enrolment_and_inflight_expiry(client):
    c = client_for(client)
    h = login(c, "teacher")
    group = next(g for g in h["groups"] if "演示班" in g["name"])
    path = "groups/" + group["id"]
    f = {"file": ("demo.csv", "用户名,密码\npractice_user_21,ExampleOnly21!".encode())}
    req(c, "POST", path + "/roster", files=f)
    st = client_for(client)

    def sign(status=200):
        return req(
            st,
            "POST",
            "login",
            status,
            json={"login": "practice_user_21", "password": "ExampleOnly21!"},
        )

    first = sign()
    assert abs(first["expires_at"] - time.time() - 150 * 86400) < 10
    person = first["id"]
    assert req(c, "POST", path + "/roster", files=f, data={"days": "1"})["count"] == 0
    assert sign()["expires_at"] == first["expires_at"]
    other = client_for(c)
    login(other, "peer")
    req(other, "PUT", path + "/validity", 403, json=dict(students=[person], days=1))
    with Session() as s:
        x = s.get(User, person)
        assert x.password.startswith("$argon2") and "ExampleOnly" not in x.password
        x.expires_at = int(time.time()) - 1
        s.commit()
    req(st, "GET", "prep/desk", 401)
    sign(401)
    resp = req(c, "PUT", path + "/validity", json=dict(students=[person], days=3))
    assert abs(resp["expires_at"] - time.time() - 3 * 86400) < 10
    req(st, "GET", "home", 401)
    sign()
    req(c, "PUT", path + "/validity", json=dict(students=[person], days=0))
    req(st, "GET", "home", 401)
    sign(401)
    req(c, "PUT", path + "/validity", json=dict(students=[person], days=150))
    sign()


def test_manual_cycle_with_private_notes(client, monkeypatch):
    c = client_for(client)
    t = assignment(c)
    st = client_for(c)
    login(st, "student1")
    other = client_for(c)
    login(other, "student2")
    w = req(
        st,
        "POST",
        "prep/tasks/" + t + "/upload",
        files=[
            ("files", ("test.md", "图书馆交换机".encode())),
            ("files", ("test.png", topology())),
        ],
    )
    path = "prep/works/" + w["id"]
    req(other, "GET", path, 403)
    photo = w["material"]["blocks"][-1]["img"]
    assert c.get("/api/" + path + "/files/" + photo).content.startswith(b"\x89PNG")
    req(other, "GET", path + "/files/" + photo, 403)
    w = req(c, "GET", path)
    qs = [
        dict(lesson="5-3", text="如何设置 VLAN？"),
        dict(lesson="5-4", text="哪个接口做中继？"),
    ]
    req(
        c,
        "POST",
        path + "/questions",
        422,
        json=dict(
            revision=w["revision"],
            questions=[dict(text="专题", lesson="X1")],
            send=True,
        ),
    )
    w = req(
        c,
        "POST",
        path + "/questions",
        json=dict(revision=w["revision"], questions=qs, send=False),
    )
    assert req(st, "GET", path)["questions"] == []
    w = req(
        c,
        "POST",
        path + "/questions",
        json=dict(revision=w["revision"], questions=qs, send=True),
    )
    w = req(
        st,
        "POST",
        path + "/answers",
        json=dict(revision=w["revision"], answers=["未提交的内容", ""], submit=False),
    )
    assert "未提交的内容" not in str(req(c, "GET", path))
    captures = []

    async def advice(key, system, user, pics):
        assert "test.png" not in user and "图书馆交换机" not in user
        captures.append((json.loads(user), len(pics)))
        return (
            '{"reply":"请核对端口归属。","takeaway":"需核对成员端口","issue":"缺少对照记录"}',
            {},
        )

    monkeypatch.setattr(providers, "complete", advice)
    for n in range(7):
        m = req(
            st,
            "POST",
            path + "/talk/0",
            json={
                "key": "temporary-mock-key",
                "message": dict(
                    turn=1,
                    text="疑点" + str(n),
                    count=n,
                    picture=photo if not n else "",
                ),
            },
        )
    assert m["count"] == 7 and len(m["recent"]) == 3
    assert [v[1] for v in captures] == [1, 0, 0, 0, 0, 0, 0]
    assert "需核对" in captures[-1][0]["dialogue"]["summary"]
    assert "疑点" not in str(req(c, "GET", path))
    with Session() as s:
        assert "temporary-mock-key" not in str(
            [a.memory for a in s.query(PrivateThread)]
        )
    req(c, "GET", path + "/talk/0", 403)
    req(other, "GET", path + "/talk/0", 403)
    assert req(st, "GET", path + "/talk/1") == {}
    req(st, "DELETE", path + "/talk/0")
    assert req(st, "GET", path + "/talk/0") == {}
    rev = w["revision"]
    w = req(
        st,
        "POST",
        path + "/answers",
        json=dict(revision=rev, answers=["第一答", "第二答"], submit=True),
    )
    req(
        st,
        "POST",
        path + "/answers",
        409,
        json=dict(revision=rev, answers=["覆盖", "草稿"], submit=True),
    )
    for revise in [True, False]:
        w = req(
            c,
            "POST",
            path + "/review",
            json=dict(
                revision=w["revision"],
                comments=["解释清楚", "还需要验证"],
                summary="总体反馈",
                revise=revise,
            ),
        )
        if revise:
            w = req(
                st,
                "POST",
                path + "/answers",
                json=dict(
                    revision=w["revision"], answers=["修订回答", "第二答"], submit=True
                ),
            )
    final = req(st, "GET", path)
    assert (
        final["status"] == "reviewed"
        and final["journal"][0]["answers"][0] == "第一答"
        and final["references"][0]["id"] == "5-3"
    )
    assert len(final["journal"]) == 2
    req(c, "POST", "prep/tasks/" + t + "/active", json=dict(active=False))
    req(
        st,
        "POST",
        path + "/answers",
        409,
        json=dict(revision=w["revision"], answers=["覆盖", "草稿"], submit=True),
    )


def test_free_and_teacher_ranges_and_portability(client, tmp_path, monkeypatch):
    t = client_for(client)
    tid = assignment(t, "scoped")
    c = client_for(t)
    login(c, "student2")
    desktop = local(tmp_path)
    desk = req(c, "GET", "prep/desk")
    assert len(desk["curriculum"]["catalog"]) == 80
    assert desk["curriculum"] == req(desktop, "GET", "studio")["curriculum"]
    args = dict(
        mode="document",
        limit=3,
        text="教学区 VLAN 10，有 28 台终端。",
        scope=["5-3", "5-4"],
        online=False,
    )
    req(c, "POST", "prep/runs", 422, json=args | dict(assignment=tid, scope=["X1"]))
    req(c, "POST", "prep/runs", 422, json=args | dict(assignment=tid, limit=8))
    run = req(c, "POST", "prep/runs", json=args | dict(assignment=tid))
    free = req(c, "POST", "prep/runs", json=args)
    path = "prep/runs/" + run["id"]
    req(t, "GET", path, 403)
    req(t, "GET", "prep/runs/" + free["id"], 403)
    req(c, "POST", "prep/runs/" + free["id"] + "/submit", 422)
    assert not req(t, "GET", "prep/desk")["runs"]
    local_path = "runs/" + req(desktop, "POST", "runs", json=args)["id"]
    for j in range(1, 4):
        pair = []
        for cl, route in [(desktop, local_path), (c, path)]:
            v = req(cl, "POST", route + "/continue", json={})
            q = v["turns"][-1]
            assert q["lesson"] in args["scope"] and "reference" not in q
            pair.append(q)
            req(
                cl,
                "POST",
                route + "/action",
                json=dict(kind="answer", turn=j, text="检查网关与接入口的配置及结果。"),
            )
        assert pair[0] == pair[1]
    done = req(c, "POST", path + "/continue", json={})
    portable = req(desktop, "POST", local_path + "/continue", json={})
    assert (
        done["turns"] == portable["turns"] and done["turns"][0]["reference"]["verify"]
    )
    assert not any(w["assignment"] == tid for w in req(t, "GET", "prep/desk")["works"])
    work = req(c, "POST", path + "/submit")
    assert len(work["answers"]) == 3 and "discussions" not in work
    req(c, "POST", path + "/submit", 409)
    assert req(t, "GET", "prep/works/" + work["id"])["status"] == "submitted"


def test_private_picture_and_small_draft(client, monkeypatch):
    import base64
    from sqlalchemy import event
    from app.db import engine

    c, other, teacher = [client_for(client) for _ in range(3)]
    login(c, "student2")
    login(other, "student1")
    task_id = assignment(teacher, "scoped")
    raw = topology()
    img = "data:image/png;base64," + base64.b64encode(raw).decode()
    seen = []

    async def model(key, system, user, pictures):
        seen.append((module(system), pictures))
        return await fake(key, system, user, pictures)

    monkeypatch.setattr(providers, "complete", model)
    run = req(
        c,
        "POST",
        "prep/runs",
        json=dict(
            online=True,
            consent=True,
            provider="deepseek",
            mode="image",
            images=[img],
            text="计划为 PC1 和 PC2 划分 VLAN。",
            assignment=task_id,
            scope=["5-3", "5-4"],
            limit=3,
        ),
    )
    path = "prep/runs/" + run["id"]
    url = "/api/" + path + "/images/0"
    assert run["images"] == [url] and img not in json.dumps(run)
    out = c.get(url)
    assert out.content == raw and out.headers["content-type"] == "image/png"
    assert "private" in out.headers["cache-control"]
    conditional = {"If-None-Match": out.headers["etag"]}
    cached = c.get(url, headers=conditional)
    assert cached.status_code == 304 and not cached.content
    assert other.get(url, headers=conditional).status_code == 404
    assert teacher.get(url, headers=conditional).status_code == 403
    assert client_for(c).get(url, headers=conditional).status_code == 401
    assert c.get(url[:-1] + "1").status_code == 404
    # Old rows have the picture array but no count in the state.
    with Session() as db:
        row = db.get(PersonalRun, run["id"])
        row.content = {k: v for k, v in row.content.items() if k != "image_count"}
        db.commit()
    assert req(c, "GET", path)["images"] == [url]
    r = req(c, "POST", path + "/continue", json={"key": "example-personal"})
    assert r["images"] == [url] and img not in json.dumps(r)
    assert seen[0] == ("image", [img]) and not any(p for _, p in seen[1:])
    queries = []

    def capture(conn, cursor, statement, *args):
        queries.append(statement.lower())

    event.listen(engine, "before_cursor_execute", capture)
    try:
        ack = c.post(
            "/api/" + path + "/action", json=dict(kind="draft", turn=1, text="先看上联")
        )
        assert ack.json() == {"saved": True, "turn": 1} and len(ack.content) < 32
        assert req(c, "GET", path)["draft"] == "先看上联"
        r = req(
            c,
            "POST",
            path + "/action",
            json=dict(kind="answer", turn=1, text="需要验证上联故障时的路径。"),
        )
        assert r["images"] == [url] and img not in json.dumps(r)
        req(c, "POST", path + "/continue", json={"key": "example-personal"})
        assert not any("pictures" in v for v in queries)
    finally:
        event.remove(engine, "before_cursor_execute", capture)
    assert not any(p for _, p in seen[1:])
    req(c, "DELETE", path)
    assert c.get(url, headers=conditional).status_code == 404


def test_scope_guard_and_memory_bound(client, monkeypatch):
    c = client_for(client)
    login(c, "student2")
    payloads = []

    async def stub(key, system, user, pictures):
        if "课程助教" in system:
            payloads.append(user)
            m = json.loads(user)
            return json.dumps(
                dict(reply="怎样验证？", takeaway=m["message"][:90], issue="端口归属")
            ), {}
        if module(system) == "ask" and "请修正上次" not in system:
            return json.dumps(
                dict(question="你准备如何配置 OSPF？", ref=1, hint="请解释")
            ), {"tokens": 1, "model": "mock"}
        return await fake(key, system, user, pictures)

    monkeypatch.setattr(providers, "complete", stub)
    s = req(
        c,
        "POST",
        "prep/runs",
        json=dict(
            mode="generate",
            provider="deepseek",
            scope=["5-3"],
            limit=3,
            online=True,
            consent=True,
        ),
    )
    path = "prep/runs/" + s["id"]
    secret = dict(key="private-example")
    r = req(c, "POST", path + "/continue", json=secret)
    assert (
        "VLAN" in r["turns"][0]["question"] and "OSPF" not in r["turns"][0]["question"]
    )
    for i in range(24):
        msg = (
            "最初的划分 VLAN 11"
            if i == 0
            else ("再次问最初的划分" if i == 23 else "接入端口" + str(i) + "。" * 800)
        )
        v = req(
            c,
            "POST",
            path + "/talk",
            json=secret | dict(message=dict(turn=1, text=msg, count=i)),
        )
    assert "VLAN 11" in payloads[-1] and max(len(p) for p in payloads) < 6500
    assert len(v["recent"]) == 3 and v["count"] == 24
    corrected = req(
        c,
        "POST",
        path + "/talk",
        json=secret | dict(message=dict(turn=1, text="更正，实际是 VLAN 56", count=24)),
    )
    assert "VLAN 11" not in str(corrected) and "VLAN 56" in str(corrected)
    assert len(corrected["recent"]) == 1
    with Session() as db:
        assert "private-example" not in str(db.get(PersonalRun, s["id"]).content)
    req(c, "DELETE", path + "/talk/1")
    assert not req(c, "GET", path)["discussions"]


def test_illustrations_only_in_reference():
    from app import syllabus

    for key, card in syllabus.CARDS.items():
        original = syllabus.context_card(key)
        assert "worked" not in original and original["source"]
        answer = syllabus.answer(key)
        assert (
            "question" not in original
            and "followup" not in original
            and answer["question"] == card["question"]
        )
        assert len(answer["worked"]) >= 40


def test_report_cards_stay_in_scope_and_keep_example_out_of_prompts():
    from app import coach, practice, syllabus
    from scripts.export_course import guide
    from pathlib import Path

    assert Path("docs/课程知识点与参考回答.md").read_text(encoding="utf8") == guide()
    assert len(syllabus.REPORTS) == 27
    for num in range(1, 10):
        assert sum(k.startswith(f"R{num}") for k in syllabus.REPORTS) == 3
    for k in syllabus.REPORTS:
        c = syllabus.CARDS[k]
        assert c["worked"] not in str(syllabus.context_card(k))
        assert all(
            not syllabus.contains_unselected_topic([k], c[f])
            for f in (
                "question",
                "followup",
                "verify",
                "principle",
                "pitfall",
                "worked",
            )
        )
        assert all(syllabus.match(c, c[f]) for f in ("question", "followup"))
        assert syllabus.contains_unselected_topic([k], "OSPF")
        state = practice.start_state(
            practice.New(mode="document", online=False, text=c["name"], scope=[k]), True
        )
        coach.transition(
            state,
            "document",
            dict(
                title=c["name"],
                brief="仿真",
                facts=[dict(location="图中", detail=c["name"])],
            ),
        )
        op, payload = coach.prepare(state)
        assert op == "diagnose" and payload["lab_checks"] == [syllabus.context_card(k)]
        state["diagnosis"] = dict(topics=["实验验证"] * 5)
        state["node"] = "ask"
        op, payload = coach.prepare(state)
        assert (
            payload["lesson"] == k and payload["course_card"]["pitfall"] == c["pitfall"]
        )
        asked = syllabus.local_question(state, payload)
        assert (
            syllabus.STARTERS[k]["question"]
            != syllabus.check_question(state, payload, asked)["question"]
        )
        coach.transition(state, "ask", asked)
        practice.apply_action(
            state, practice.Action(turn=1, kind="answer", text="还需要验证。")
        )
        op, check = coach.prepare(state)
        assert op == "evaluate" and check["course_card"]["verify"] == c["verify"]
        assert c["worked"] not in str(check)
        coach.transition(
            state,
            "evaluate",
            dict(
                action="求证",
                tools=[],
                status="需补充",
                comment="说明依据。",
                gap="待验证",
            ),
        )
        meta = coach.next_question(state)
        assert (
            meta["follow"]
            and syllabus.STARTERS[k]["choice"]
            != syllabus.local_question(state, meta)["question"]
        )
        assert state["turns"][0]["reference"]["pitfall"] == c["pitfall"]
    project = dict(title="无线", brief="网关冗余 HSRP 主备切换 虚拟网关", facts=[])
    assert syllabus.lab_checks(dict(project=project))[0]["id"] == "R9a"
    assert not syllabus.lab_checks(dict(project=project, scope=["2-1", "R1a"]))


def test_report_lesson_matches_both_apps(client, tmp_path):
    from app import syllabus

    student = client_for(client)
    login(student, "student3")
    desktop = local(tmp_path)
    args = dict(
        mode="document",
        text="DHCP 中继从客户端侧 SVI 转发。",
        scope=["R8b"],
        online=False,
        limit=3,
    )
    pairs = []
    for cl, prefix in [(student, "prep/"), (desktop, "")]:
        path = prefix + "runs/" + req(cl, "POST", prefix + "runs", json=args)["id"]
        first = req(cl, "POST", path + "/continue", json={})
        q = first["turns"][0]
        assert "reference" not in q and "pitfall" not in q and "worked" not in q
        assert first["diagnosis"]["tests"] == [syllabus.CARDS["R8b"]["verify"]]
        ack = req(
            cl, "POST", path + "/action", json=dict(turn=1, kind="draft", text="补充")
        )
        assert ack == dict(saved=True, turn=1)
        req(
            cl,
            "POST",
            path + "/action",
            json=dict(turn=1, kind="answer", text="不知道"),
        )
        nxt = req(cl, "POST", path + "/continue", json={})
        assert nxt["turns"][0]["deferred"] and "reference" not in nxt["turns"][0]
        assert nxt["turns"][1]["question"] != syllabus.STARTERS["R8b"]["choice"]
        nxt = req(cl, "POST", path + "/action", json=dict(turn=2, kind="reveal"))
        assert nxt["turns"][1]["seen_example"]
        assert nxt["turns"][0]["reference"]["worked"] == syllabus.CARDS["R8b"]["worked"]
        assert (
            nxt["turns"][0]["reference"]["example"]
            == syllabus.CARDS["R8b"]["principle"]
        )
        pairs.append(nxt["turns"])
    assert pairs[0] == pairs[1]


def test_synthetic_recall_and_correction():
    from scripts.check_agent_memory import experiment

    metrics = experiment()
    assert metrics["recalled_rounds"] == [26]
    assert metrics["samples"][-1]["notes"] == 48


def test_portable_discussion_does_not_exhaust_practice(tmp_path, monkeypatch):
    from test_practice import create, set_key, request

    c = local(tmp_path)
    set_key(c)

    async def stub(key, system, user, pictures):
        if "课程助教" in system:
            return json.dumps(
                dict(reply="检查端口。", takeaway="待确认", issue="")
            ), dict(tokens=10, model="mock")
        return await fake(key, system, user, pictures)

    monkeypatch.setattr(providers, "complete", stub)
    path = "runs/" + create(c, limit=3, scope=["5-3"])
    current = request(c, path + "/continue")
    for i in range(32):
        request(c, path + "/talk", dict(turn=1, text="接入端口怎么验证？", count=i))
    run = request(c, path, method="GET")
    assert run["calls"] == current["calls"]
    assert run["discussion_usage"] == dict(calls=32, tokens=320)
    request(
        c, path + "/action", dict(kind="answer", turn=1, text="核对端口配置和归属。")
    )
    assert len(request(c, path + "/continue")["turns"]) == 2


def test_xlsx_account_import_and_group_extension(client):
    from io import BytesIO
    from openpyxl import Workbook

    c = client_for(client)
    h = login(c, "teacher")
    path = "groups/" + next(g["id"] for g in h["groups"] if "演示班" in g["name"])
    book = Workbook()
    sheet = book.active
    sheet.append(["用户名", "密码"])
    for account in ("00171", "00172"):
        sheet.append([account, "ExampleOnly" + account])
    buf = BytesIO()
    book.save(buf)
    assert (
        req(
            c,
            "POST",
            path + "/roster",
            files={"file": ("students.xlsx", buf.getvalue())},
            data={"days": "100"},
        )["count"]
        == 2
    )
    members = [
        x for x in req(c, "GET", "home")["members"] if x["login"] in ("00171", "00172")
    ]
    assert len(members) == 2 and all(
        abs(x["expires_at"] - time.time() - 100 * 86400) < 10 for x in members
    )
    ids = [x["id"] for x in members]
    req(c, "PUT", path + "/validity", json=dict(students=ids, days=30))
    req(c, "PUT", path + "/validity", 422, json=dict(students=ids, days=-1))
    with Session() as db:
        assert all(
            abs(db.get(User, i).expires_at - time.time() - 30 * 86400) < 10 for i in ids
        )
