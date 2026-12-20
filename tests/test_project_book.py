"""The same private project workflow on the portable and classroom APIs."""

import json

import pytest
from test_flow import login, req
from test_practice import local, set_key
from test_prep import client_for
from test_whole_network import revision

from app import project_book as pb
from app import project_guide, providers


class Book:
    def __init__(self, client, online):
        self.client = client
        self.prefix = "prep/" if online else ""
        self.auth = (
            {"provider": "deepseek", "key": "private-test-only"} if online else {}
        )

    def call(self, method, path, code=200, **body):
        return req(
            self.client,
            method,
            self.prefix + path,
            code,
            json=body if method == "POST" else None,
        )

    def read(self):
        return self.call("GET", "projects")

    def change(self, op, code=200, **props):
        props.setdefault("revision", self.read()["revision"])
        return self.call("POST", "projects", code, op=op, **props)

    def create(self, title="医院改造", goal="门诊终端通过 DHCP 取址"):
        return self.change("create", title=title, goal=goal)["active"]

    def events(self, pid, kind=""):
        rows = pb.project(self.read(), pid)["events"]
        return [e for e in rows if not kind or e["kind"] == kind]

    def ask(self, pid, code=200, **props):
        props.setdefault("question", "交换机如何核查 VLAN？")
        return self.call("POST", "guide", code, project_id=pid, **self.auth, **props)


@pytest.fixture(params=["portable", "online"])
def site(request, client, tmp_path):
    online = request.param == "online"
    c = client_for(client) if online else local(tmp_path)
    if online:
        login(c, "student5")
    else:
        set_key(c)
    return Book(c, online)


def test_revision_conflict_notes_and_reopening(site, tmp_path):
    base = site.read()
    pid = site.create()
    assert len(pid) == 32 and site.read()["revision"] == base["revision"] + 1
    site.change("edit", 409, id=pid, revision=base["revision"], title="过期页面")
    site.change("note", 422, id=pid, text="   ")
    site.change("edit", id=pid, title="门诊楼二版")
    site.change("note", id=pid, text="检查地址池 192.0.2.1。密码 private-value")
    note = site.events(pid, "note")[0]
    assert "地址池" in note["summary"] and "DHCP" in note["tags"]
    assert all(s not in note["summary"] for s in ("192.0.2.1", "private-value"))
    if site.prefix:
        new = client_for(site.client)
        login(new, "student5")
    else:
        new = local(tmp_path)
    again = Book(new, bool(site.prefix))
    snapshot = again.read()
    assert (
        snapshot == site.read() and pb.project(snapshot, pid)["title"] == "门诊楼二版"
    )
    site.change("forget", id=pid, event=note["key"])
    assert not site.events(pid)
    assert site.change("select")["active"] == ""
    assert site.change("select", id=pid)["active"] == pid
    assert site.change("remove", id=pid)["active"] == ""
    site.change("select", 404, id=pid)


def test_private_projects_unavailable_to_other_accounts(client, monkeypatch):
    async def never(*_args):
        pytest.fail("An unauthorized request reached the model.")

    monkeypatch.setattr(providers, "complete", never)
    owner, other, teacher = [Book(client_for(client), True) for _ in range(3)]
    owner.call("GET", "projects", 401)
    login(owner.client, "student5")
    login(other.client, "student1")
    login(teacher.client, "teacher")
    pid = owner.create("仅本账号可见")
    owner.change("note", id=pid, text="项目私有备注")
    audit = owner.call("POST", "audits", project_id=pid, **revision())
    run = owner.call(
        "POST", "runs", project_id=pid, mode="image", online=False, audit_id=audit["id"]
    )
    assert pid not in str(other.read())
    teacher.call("GET", "projects", 403)
    teacher.ask(pid, 403)
    other.change("note", 404, id=pid, text="不应写入")
    other.call("POST", "audits", 404, project_id=pid, **revision())
    other.call("GET", "audits/" + audit["id"], 404)
    other.call("GET", "runs/" + run["id"], 403)
    other.call(
        "POST",
        "runs",
        404,
        project_id=pid,
        mode="document",
        online=False,
        text="学校网络按部门分 VLAN。",
    )
    other.ask(pid, 404)
    assert len(owner.events(pid, "note")) == 1
    owner.call("DELETE", "runs/" + run["id"])
    owner.call("DELETE", "audits/" + audit["id"])
    owner.change("remove", id=pid)


def test_summary_scope_no_injected_history_echo(site, monkeypatch):
    calls = []
    pid = site.create()
    site.change("note", id=pid, text="终端换过端口")

    async def respond(profile, system, user, images):
        assert pid not in user and profile["key"] not in user
        payload = json.loads(user)
        calls.append(payload)
        return json.dumps(
            {
                "brief": f"检查 VLAN 方案第{len(calls)}轮。",
                "answer": "原始长回复不能写入项目日志。",
                "nextStep": "在交换机查看 VLAN 归属。",
                "memory": "本轮摘要记录。",
            }
        ), {"model": "mock"}

    monkeypatch.setattr(providers, "complete", respond)
    source = "SW1 交换机\n唯一的工程摘录"
    first = site.ask(pid, context=source, guidance_mode="分步教学")
    assert "终端换过端口" in calls[0]["history"] and "学生自述" in calls[0]["history"]
    assert "终端换过端口" not in first["memory"]
    assert calls[0]["guidance_mode"] == "分步教学"
    event = site.events(pid, "guide")[0]
    assert event["mode"] == "分步教学" and "VLAN" in event["tags"]
    for forbidden in (
        "原始长回复",
        "唯一的工程摘录",
        "本轮摘要记录",
        "private-test-only",
        "test-student-secret",
    ):
        assert forbidden not in str(event)
    site.ask(pid, context=source)
    assert "方案第1轮" in calls[-1]["history"] and "未确认执行" in calls[-1]["history"]
    site.ask(pid, context="SW2 交换机")
    assert "方案第" not in calls[-1]["history"]
    second = site.ask(pid, context=source, memory=first["memory"])
    assert calls[-1]["history"].count("项目历史仅供") == 1
    assert (
        second["memory"].count("本轮摘要记录") == 2
        and "项目历史仅供" not in second["memory"]
    )
    audit = site.call("POST", "audits", project_id=pid, **revision())
    site.ask(pid, context=source)
    assert "可能是旧版" in calls[-1]["history"] and "方案第" not in calls[-1]["history"]
    site.ask("", context=source)
    assert calls[-1]["history"] == "" and len(site.events(pid, "guide")) == 5

    async def broken(*_args):
        return "无法提供完整回答", {"model": "mock"}

    monkeypatch.setattr(providers, "complete", broken)
    previous = site.read()
    fallback = site.ask(pid, context=source, memory=second["memory"])
    assert fallback["local"] and fallback["memory"] == second["memory"]
    assert site.read() == previous
    site.change("reset", id=pid)
    assert (
        not site.events(pid)
        and site.call("GET", "audits/" + audit["id"])["id"] == audit["id"]
    )
    site.call("DELETE", "audits/" + audit["id"])
    site.change("remove", id=pid)


def test_recheck_without_measurements_practice_and_record_links(site):
    pid = site.create()
    other = site.create("另一个工程")
    original = site.call("POST", "audits", project_id=pid, **revision())
    repeat = revision() | {"previous": original["id"], "snapshots": []}
    site.call("POST", "audits", 409, project_id=other, **repeat)
    updated = site.call("POST", "audits", project_id=pid, **repeat)
    old, latest = site.events(pid, "audit")
    assert old["proofs"] == 2 and old["source"] == original["id"]
    assert latest["proofs"] == 0 and latest["source"] == updated["id"]
    assert updated["comparison"]["id"] == original["id"]
    assert latest["comparison"]["missing"] == len(updated["comparison"]["missing"]) > 0
    assert all(s not in str(latest) for s in ("已修复", "验证通过", "实测通过"))
    assert updated["project_id"] == pid and not updated["proofs"]
    start = {"mode": "image", "online": False, "audit_id": updated["id"], "limit": 3}
    site.call("POST", "runs", 409, project_id=other, **start)
    run = site.call("POST", "runs", project_id=pid, **start)
    route = "runs/" + run["id"]
    assert run["project_id"] == pid and run["audit_context"]["id"] == updated["id"]
    assert run["audit_context"]["proofs"] == 0
    assert "DHCP" in run["review_focus"]["topics"]
    for i in range(1, 4):
        step = site.call("POST", route + "/continue")
        assert step["node"] == "ready"
        site.call("POST", route + "/action", turn=i, kind="skip")
    done = site.call("POST", route + "/continue")
    assert done["node"] == "done"
    journal = site.events(pid, "run")
    assert (
        len(journal) == 1 and journal[0]["done"] and journal[0]["source"] == run["id"]
    )
    record = site.call("GET", "runs/" + journal[0]["source"])
    assert record["audit_context"]["id"] == latest["source"]
    assert not site.events(other)
    site.call("DELETE", "audits/" + updated["id"])
    assert site.events(pid, "audit") == [old]
    assert site.call("GET", route)["audit_context"] == record["audit_context"]
    site.call("DELETE", route)
    assert not site.events(pid, "run")
    site.call("DELETE", "audits/" + original["id"])
    site.change("remove", id=other)
    site.change("remove", id=pid)


def test_rolling_memory_retains_topics_and_never_crosses_provider_or_assignment():
    book = pb.blank()
    pb.change(book, pb.Change(op="create", revision=0, title="项目"))
    p = book["projects"][0]
    pb.log(p, {"kind": "audit", "key": "audit", "summary": "旧工程", "tags": []})
    q = project_guide.Question(question="如何验证？")
    for n in range(33):
        pb.guide_event(
            p,
            q,
            {
                "brief": f"第{n}次建议" + ("，检查 OSPF" if n == 0 else ""),
                "memory": "已整理",
            },
            "deepseek",
        )
    assert len(p["events"]) == 25 and pb.last(p, "audit")["key"] == "audit"
    assert "OSPF" in p["earlier"] and "第0次建议" not in str(p)
    msg = pb.recall(p, q, "deepseek")
    assert "第32次建议" in msg and "第29次建议" not in msg
    assert "第32次建议" not in pb.recall(p, q, "qwen")
    long = q.model_copy(update={"memory": "历史" * 1200})
    assert len(pb.prepare_guide(p, long, "deepseek").memory) <= 2400
    pb.run_event(
        p,
        {
            "id": "practice",
            "node": "done",
            "limit": 3,
            "turns": [
                {"lesson": "5-3", "review": {"status": "已说明"}, "hinted": True}
            ],
        },
    )
    practice = pb.last(p, "run")
    assert practice["assisted"] == ["5-3"] and not practice["weak"]
    assert "不看提示再练" in practice["next"]
    state = {}
    pb.attach(p, state)
    picks = [{"lesson": "3-4"}, {"lesson": "5-3"}]
    assert pb.prioritise(state, picks)[0]["lesson"] == "5-3"
    assert pb.prioritise(state | {"assignment_id": "teacher"}, picks) == picks
    pb.run_event(
        p,
        {
            "id": "next",
            "node": "done",
            "limit": 3,
            "turns": [{"lesson": "5-3", "review": {"status": "已说明"}}],
        },
    )
    assert "5-3" not in pb.focus(p)["lessons"]


def test_erased_notes_and_superseded_checks_ignore_late_replies():
    import copy

    book = pb.blank()
    pb.change(book, pb.Change(op="create", revision=0, title="项目"))
    p = book["projects"][0]
    q = project_guide.Question(question="怎么做？")
    result = {"brief": "已过期", "memory": "摘要"}
    old = copy.deepcopy(p)
    pb.change(book, pb.Change(op="reset", revision=0, id=p["id"]))
    pb.guide_event(p, q, result, "deepseek", old)
    assert not p["events"]
    previous = copy.deepcopy(p)
    pb.log(
        p,
        {
            "kind": "audit",
            "key": "a",
            "source": "a",
            "summary": "检查",
            "tags": [],
            "issues": ["路由检查"],
        },
    )
    pb.guide_event(p, q, result, "deepseek", previous)
    assert not pb.last(p, "guide")
    assert "路由检查" in pb.recall(p, q, "deepseek")
    pb.guide_event(p, q, result, "deepseek", copy.deepcopy(p))
    assert pb.last(p, "guide")["audit"] == "a"
    run = {
        "node": "ready",
        "turns": [],
        "limit": 3,
        "id": "r",
        "audit_context": {"id": "a"},
    }
    pb.run_event(p, run)
    pb.log(p, {"kind": "note", "summary": "刚写的进度", "tags": []})
    pb.run_event(p, run)
    assert p["events"][-1]["kind"] == "note"
    pb.discard(book, "a")
    assert [e["kind"] for e in p["events"]] == ["run", "note"]


def test_project_retires_old_practice_tags_after_success():
    p = {"events": [], "goal": "", "earlier": []}
    pb.log(p, {"kind": "run", "weak": ["5-3"], "tags": ["DHCP"]})
    assert pb.focus(p)["lessons"] == ["5-3"]
    for status in ("待验证", "已说明"):
        pb.run_event(
            p,
            {
                "id": status,
                "node": "done",
                "limit": 1,
                "turns": [{"lesson": "5-3", "review": {"status": status}}],
            },
        )
        if status == "待验证":
            record = pb.last(p, "run")
            assert not record["weak"] and not record["assisted"]
            assert "测试结果" in record["next"]
            assert pb.focus(p)["lessons"] == ["5-3"]
    assert pb.focus(p) == {"lessons": [], "topics": []}
