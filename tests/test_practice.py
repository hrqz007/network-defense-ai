import json
import os
import httpx
import pytest
from types import SimpleNamespace
from fastapi import HTTPException
from fastapi.testclient import TestClient
from app.practice import app_for
from app import providers
from studio_fixtures import fake, module, topology


def local(root):
    return TestClient(
        app_for(root),
        base_url="http://127.0.0.1:8795",
        client=("127.0.0.1", 11000),
        headers={"x-nda": "1"},
    )


def request(c, route, data=None, method="POST", code=200):
    r = c.request(method, "/api/" + route, json=data)
    assert r.status_code == code, (r.status_code, r.text[:140])
    return r.json()


def set_key(c, remember=False):
    return request(
        c,
        "profile",
        dict(provider="deepseek", key="test-student-secret", remember=remember),
        "PUT",
    )


def create(c, mode="generate", online=True, **extra):
    return request(
        c,
        "runs",
        dict(mode=mode, limit=5, online=online, provider="deepseek", consent=True)
        | extra,
    )["id"]


def pic(c):
    return c.post(
        "/api/material", files={"file": ("图.png", topology())}, data={"mode": "image"}
    ).json()["previews"][0]["url"]


def test_student_api_and_data_protection(tmp_path, monkeypatch):
    c = local(tmp_path)
    assert c.get("/api/studio", headers={"host": "foreign.invalid"}).status_code == 403
    assert (
        c.get("/api/studio", headers={"origin": "https://foreign.invalid"}).status_code
        == 403
    )
    assert c.get("/api/home").status_code == 404
    request(c, "profile", dict(provider="bogus", key="example-only"), "PUT", 422)
    request(c, "runs", dict(mode="image", online=True, consent=False), code=422)
    set_key(c)
    assert "test-student-secret" not in c.get("/api/studio").text
    assert not local(tmp_path).get("/api/studio").json()["config"]["configured"]
    if os.name == "nt":
        set_key(c, True)
        assert (
            b"test-student-secret" not in (tmp_path / "practice.sqlite3").read_bytes()
        )
        c2 = local(tmp_path)
        assert c2.app.state.store.profile["key"] == "test-student-secret"
        request(c2, "profile", method="DELETE")
        assert local(tmp_path).app.state.store.profile is None
    request(c, "runs", dict(mode="image", online=False, images=[pic(c)]), code=422)
    request(
        c,
        "runs",
        dict(mode="image", online=True, provider="deepseek", consent=True),
        code=422,
    )
    assert not c.get("/api/studio").json()["history"]


def test_read_picture_recovery_and_review(tmp_path, monkeypatch):
    calls = []

    async def interrupt(profile, system, user, images=()):
        op = module(system)
        calls.append((op, len(images)))
        if len(calls) == 2:
            raise HTTPException(502, "模拟服务超时")
        return await fake(profile, system, user, images)

    monkeypatch.setattr(providers, "complete", interrupt)
    c = local(tmp_path)
    set_key(c)
    path = "runs/" + create(
        c, "image", images=[pic(c)], text="姓名：测试同学\n虚构区域"
    )
    request(c, path + "/continue", code=502)
    assert request(c, path, method="GET")["node"] == "diagnose"
    c = local(tmp_path)
    set_key(c)
    s = request(c, path + "/continue")
    assert "测试同学" not in str(s)
    assert "SW1" in s["turns"][0]["question"] and s["node"] == "ready"
    request(
        c,
        path + "/action",
        dict(turn=1, kind="correct", ref=1, text="SW1 的上联是实验区 R1。"),
    )
    s = request(c, path + "/continue")
    assert s["project"]["facts"][0]["detail"] == "SW1 的上联是实验区 R1。"
    assert len(s["edits"]) == 1 and len(s["turns"]) == 1
    assert sum(a[1] for a in calls) == 1
    request(c, path + "/action", dict(turn=1, kind="draft", text="先看网关"))
    s = request(c, path + "/action", dict(turn=1, kind="hint"))
    assert s["turns"][-1]["hinted"] and s["draft"] == "先看网关"
    request(c, path + "/action", dict(turn=1, kind="answer", text="网关"))
    request(c, path + "/action", dict(turn=1, kind="answer", text="网关"), code=409)
    s = request(c, path + "/continue")
    assert s["turns"][-1]["follow"]
    request(
        c,
        path + "/action",
        dict(
            turn=2, kind="answer", text="在 192.0.2.0/27 内核对 28 个接口", finish=True
        ),
    )
    s = request(c, path + "/continue")
    assert s["node"] == "done" and s["tools"][-1]["result"]["余量"] == 2
    assert ("resolve", 0) in calls
    assert len(s["report"]["checks"]) == 5 and s["report"]["checks"][3]["turn"] == 0
    assert s["diagnosis"]["risks"]
    request(c, path, method="DELETE")
    assert not request(c, "studio", method="GET")["history"]


@pytest.mark.parametrize("mode", ["generate", "document"])
def test_online_student_modes(mode, tmp_path, monkeypatch):
    c = local(tmp_path)
    set_key(c)
    monkeypatch.setattr(providers, "complete", fake)
    path = "runs/" + create(
        c,
        mode,
        topic="多栋楼校园网",
        text="192.0.2.0/27 VLAN 20" if mode == "document" else "",
    )
    for i in range(1, 6):
        s = request(c, path + "/continue")
        assert len(s["turns"]) == i
        request(
            c,
            path + "/action",
            dict(
                turn=i,
                kind="answer",
                text="我会先标注各区域网关，再用两个终端对照验证。",
            ),
        )
    s = request(c, path + "/continue")
    assert not any(t["change"] for t in s["turns"]) and s["node"] == "done"
    assert len(set(t["question"] for t in s["turns"])) == 5
    assert s["tools"][0]["result"]["可用"] == 30
    assert c.get("/api/studio").json()["history"][0]["progress"] == "5 / 5"


@pytest.mark.parametrize("limit", [3, 5, 8, 10])
def test_offline_no_calls(tmp_path, monkeypatch, limit):
    c = local(tmp_path)
    monkeypatch.setattr(providers, "complete", None)
    s = "runs/" + create(
        c, "document", False, limit=limit, text="本机房采用 192.0.2.0/27，26 个终端。"
    )
    for i in range(1, limit + 1):
        r = request(c, s + "/continue")
        assert len(r["turns"]) == i and r["turns"][-1]["depth"] <= 2
        request(c, s + "/action", dict(kind="skip", turn=i))
    r = request(c, s + "/continue")
    assert r["node"] == "done" and not r["calls"]


def test_presets_use_real_protocol_without_network(monkeypatch, tmp_path):
    import asyncio

    seen = []

    def handle(req):
        body = json.loads(req.content)
        if req.url.host == "api.deepseek.com":
            assert body["response_format"] == {"type": "json_object"}
        assert req.url.scheme == "https" and req.url.path.endswith("/chat/completions")
        assert req.headers["authorization"] == "Bearer test-local-example"
        assert body["messages"][1]["content"][1]["image_url"]["url"].startswith(
            "data:image/png;base64,"
        )
        seen.append(body["model"])
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": "OK"}}],
                "usage": {"total_tokens": 9},
            },
        )

    def mock_client(**kwargs):
        return httpx.AsyncClient(transport=httpx.MockTransport(handle), **kwargs)

    monkeypatch.setattr(providers, "public_host", lambda u: None)
    monkeypatch.setattr(
        providers,
        "httpx",
        SimpleNamespace(
            AsyncClient=mock_client,
            Timeout=httpx.Timeout,
            HTTPError=httpx.HTTPError,
            TimeoutException=httpx.TimeoutException,
        ),
    )
    c = local(tmp_path)
    image = pic(c)
    for p in providers.PRESETS:
        result, meta = asyncio.run(
            providers.complete(
                dict(provider=p, key="test-local-example"), "抽取", "材料", [image]
            )
        )
        assert result == "OK" and meta["tokens"] == 9
    assert "deepseek-flash" in seen and len(seen) == 5
