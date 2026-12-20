"""Question-stage regressions. All runs live in temporary SQLite databases."""

import json

import pytest
from fastapi import HTTPException
from app import coach, providers, questioning, scaffold
from studio_fixtures import fake, module
from test_practice import local, request, set_key, create, pic


def valid_state():
    return dict(
        project={
            "facts": [
                {"location": "借阅区", "detail": "馆员查阅借书记录"},
                {"location": "阅览区", "detail": "访客使用公共终端"},
            ]
        },
        turns=[],
        diagnosis={
            "topics": [
                "终端数量与 VLAN 地址规划",
                "访问路径",
                "地址容量",
                "扩容",
                "可用性",
            ]
        },
        mode="generate",
        limit=5,
    )


@pytest.mark.parametrize("ref", [2, "2", "材料 2", [2], None, 0])
def test_presentation_fixes_do_not_change_the_evidence(ref):
    s = valid_state()
    s["directions"] = [dict(ref=2, lesson="1-1", anchor="访客", focus="终端接入")]
    raw = json.dumps(
        dict(
            ref=ref,
            question="为阅览区访客提供终端接入有什么用。",
            hint=None,
            change=None,
            role="untrusted",
        )
    )
    q = coach.validate_answer("ask", "\x60\x60\x60json\n" + raw + "\n\x60\x60\x60", s)
    assert q["ref"] == 2 and q["question"] == "为阅览区访客提供终端接入有什么用？"
    assert q["hint"] and q["change"] == "" and "role" not in q


@pytest.mark.parametrize("ref", [True, -1, 3, "图2", 0, None, [1, 2], "1,2"])
def test_cannot_guess_an_unidentified_or_invalid_citation(ref):
    with pytest.raises(questioning.QuestionError):
        coach.validate_answer(
            "ask", json.dumps(dict(ref=ref, question="哪种规划更合适？")), valid_state()
        )


@pytest.mark.parametrize(
    "raw,why",
    [
        ("   ", "空问题"),
        ("{BROKEN_PRIVATE", "JSON"),
        ('{"question":"为什么？怎么做？","ref":1}', "独立"),
        ('{"question":"参考答案是什么？","ref":1}', "答案"),
        ('{"question":"业务范围是什么？","ref":91}', "编号"),
        ('{"question":"业务范围是什么？","ref":0}', "首题"),
        ('{"ref":1}', "题干"),
    ],
)
def test_unusable_question_one_repair_then_valid_grounded_response(
    tmp_path, monkeypatch, raw, why
):
    c = local(tmp_path)
    set_key(c)
    steps = []

    async def bad_ask(profile, system, user, images):
        op = module(system)
        steps.append(op)
        if op == "ask" and steps.count("ask") == 1:
            assert "只输出一个 JSON 对象" in system
            assert [f["ref"] for f in json.loads(user)["project"]["facts"]] == [1]
            return raw, {"model": "mock", "tokens": 6}
        return await fake(profile, system, user, images)

    monkeypatch.setattr(providers, "complete", bad_ask)
    route = "runs/" + create(c)
    r = request(c, route + "/continue")
    assert r["node"] == "ready" and len(r["turns"]) == 1
    assert "source" not in r["turns"][0] and r["turns"][0]["ref"] == 1
    assert why in r["calls"][-2]["validation"] and "BROKEN_PRIVATE" not in str(r)
    assert "ref" not in r["project"]["facts"][0]
    assert steps == ["generate", "diagnose", "ask", "ask"]
    assert request(c, route + "/continue") == r
    request(c, route + "/action", {"turn": 1, "kind": "answer", "text": "访问网关。"})
    r = request(c, route + "/continue")
    assert steps == ["generate", "diagnose", "ask", "ask", "evaluate", "ask"]
    assert r["node"] == "ready" and len(r["turns"]) == 2
    assert "source" not in r["turns"][1] and r["turns"][1]["follow"]


@pytest.mark.parametrize("mode", ["generate", "document", "image"])
def test_legacy_resume_from_evidence_without_credentials(tmp_path, monkeypatch, mode):
    c = local(tmp_path)
    set_key(c)
    options = {
        "generate": {},
        "document": {"text": "阅览室有两台查询机，分开接入。"},
        "image": {"images": [pic(c)]},
    }
    route = "runs/" + create(c, mode, **options[mode])
    monkeypatch.setattr(providers, "complete", fake)
    r = request(c, route + "/continue")
    r.update(
        node="ask", turns=[], error=questioning.LEGACY_ERROR, version="practice-2.0"
    )
    r["calls"].append(r["calls"][-1])
    r["events"].pop()
    c.app.state.store.save(r)
    request(c, "profile", method="DELETE")
    monkeypatch.setattr(providers, "complete", None)
    assert request(c, route, method="GET")["can_recover"]
    s = request(c, route + "/continue?recover_only=true")
    assert s["node"] == "ready" and not s["error"] and s["calls"] == r["calls"]
    assert s["project"] == r["project"] and s["images"] == r["images"]
    assert len(s["turns"]) == 1 and s["turns"][0]["source"] == "outline"
    assert (
        request(c, route + "/continue?recover_only=true")
        == request(c, route + "/continue")
        == s
    )
    assert not request(c, route, method="GET")["can_recover"]


def test_credentials_and_network_failures_stay_visible(tmp_path, monkeypatch):
    c = local(tmp_path)
    set_key(c)
    route = "runs/" + create(c)

    async def rejected(profile, system, user, images):
        if module(system) == "ask":
            raise HTTPException(502, "DeepSeek（401）API Key 无效或已失效。")
        return await fake(profile, system, user, images)

    monkeypatch.setattr(providers, "complete", rejected)
    assert "401" in request(c, route + "/continue", code=502)["detail"]
    r = request(c, route, method="GET")
    assert not r["can_recover"] and not r["turns"] and r["node"] == "ask"
    monkeypatch.setattr(providers, "complete", None)
    request(c, route + "/continue?recover_only=true", code=409)
    assert request(c, route, method="GET") == r


def test_other_steps_have_specific_redacted_repair_reason(tmp_path, monkeypatch):
    c = local(tmp_path)
    set_key(c)
    route = "runs/" + create(c)
    attempts = []

    async def missing(profile, system, user, images):
        if module(system) == "diagnose":
            attempts.append(system)
            return '{"verdict":"SENSITIVE_MOCK"}', {"model": "mock", "tokens": 6}
        return await fake(profile, system, user, images)

    monkeypatch.setattr(providers, "complete", missing)
    detail = request(c, route + "/continue", code=502)["detail"]
    assert (
        len(attempts) == 2
        and "缺少必填字段" in attempts[-1]
        and "缺少必填字段" in detail
    )
    assert "SENSITIVE_MOCK" not in str(request(c, route, method="GET")) + str(attempts)


def test_topic_and_repeat_control():
    s = valid_state()
    first = scaffold.local(s, coach.next_question(s))
    assert (
        first["ref"] == 1
        and "查阅" in first["question"]
        and "VLAN" not in first["question"]
    )
    coach.transition(s, "ask", first)
    with pytest.raises(questioning.QuestionError, match="重复"):
        coach.validate_answer("ask", json.dumps(first), s)
    s["turns"][-1]["review"] = dict(action="追问", gap="没有说明访客权限")
    follow = scaffold.local(s, coach.next_question(s))
    assert (
        follow["ref"] == 1
        and follow["question"].endswith("？")
        and follow["question"] != first["question"]
    )
    s["turns"] = []
    s["project"]["facts"] = []
    assert not scaffold.candidates(s)
