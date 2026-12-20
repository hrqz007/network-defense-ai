"""Learning memory on the project record, shared by both student editions."""

import json

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app import practice
from app import project_book as pb


def change(book, op="learn", **kw):
    pb.change(
        book, pb.Change(id=book["active"], op=op, revision=book["revision"], **kw)
    )
    book["revision"] += 1


def test_project_learning_is_bounded_private_and_revisable():
    book = pb.blank()
    change(book, "create", title="项目一")
    one = book["active"]
    p = pb.project(book, one)
    change(book, learning={"result": "level", "level": "提高"})
    for _ in range(3):
        change(book, learning={"result": "help", "topic": "VLAN", "token": "ab2"})
    assert p["learning"]["entries"]["VLAN"]["helps"] == 1
    for i in range(90):
        change(
            book, learning={"result": "guided", "topic": "DNS", "token": format(i, "x")}
        )
    assert len(p["learning"]["recent"]) == 80
    change(book, learning={"result": "independent", "topic": "VLAN"})
    assert p["learning"]["entries"]["VLAN"]["status"] == "independent"
    change(book, learning={"result": "practice", "topic": "VLAN"})
    change(book, learning={"result": "seen", "topic": "VLAN"})
    assert p["learning"]["entries"]["VLAN"]["status"] == "practice"
    assert not p["events"]
    change(book, "create", title="项目二")
    assert "learning" not in pb.project(book, book["active"])
    with pytest.raises(HTTPException):
        pb.change(
            book,
            pb.Change(
                op="learn",
                revision=book["revision"],
                id=one,
                learning={"result": "reset"},
            ),
        )
    assert p["learning"]["level"] == "提高"
    pb.change(book, pb.Change(op="select", revision=book["revision"], id=one))
    change(book, learning={"result": "clear", "topic": "DNS"})
    assert "DNS" not in p["learning"]["entries"]
    change(book, "reset")
    assert "learning" not in p
    assert "VLAN" not in json.dumps(p)


def test_only_course_terms_travel_to_practice():
    base = {"mode": "generate", "topic": "学校网络", "online": False}
    req = practice.New(**base, need_topics=["VLAN", "VLAN", "RIP"])
    state = practice.start_state(req, False)
    assert state["need_topics"] == ["VLAN", "RIP"]
    with pytest.raises(ValidationError):
        practice.New(**base, need_topics=["private raw account or payload"])
    with pytest.raises(ValidationError):
        pb.LessonChange(result="help", topic="全段回答")
    with pytest.raises(ValidationError):
        pb.LessonChange(result="help", topic="RIP", token="识别信息")
