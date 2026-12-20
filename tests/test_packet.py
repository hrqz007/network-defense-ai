"""Validate the contract at the untrusted browser boundary for both editions."""

import asyncio
import json

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from studio_fixtures import fake, module

from app import coach, practice


def payload():
    return {
        "version": "8.2.0",
        "devices": [
            {
                "id": name,
                "kind": kind,
                "features": ["Trunk"] if name == "SW1" else [],
                "vlans": [20] if name == "SW1" else [],
            }
            for name, kind in (
                ("PC1", "终端"),
                ("PC2", "终端"),
                ("SW1", "交换机"),
                ("R1", "路由器"),
            )
        ],
        "cables": [
            {
                "a": "SW1",
                "b": name,
                "pa": f"FastEthernet0/{i}",
                "pb": "FastEthernet0" if i <= 2 else f"GigabitEthernet0/{i}",
                "ma": "VLAN 20" if i <= 2 else "Trunk",
                "mb": "",
                "media": "铜缆",
            }
            for i, name in enumerate(["PC1", "PC2", "R1", "R1"], 1)
        ],
        "other": 1,
        "skipped": 0,
    }


def start(online=True, **values):
    data = {
        "mode": "image",
        "packet": payload(),
        "online": online,
        "provider": "deepseek",
        "consent": True,
        **values,
    }
    return practice.start_state(practice.New(**data), True)


def test_import_bypasses_vision_and_preserves_physical_evidence():
    s = start(text="补充说明 PC1 — PC2")
    assert s["node"] == "diagnose" and s["calls"] == []
    assert not s["images"]
    assert len(s["network"]["links"]) == 3
    assert len(s["packet"]["cables"]) == 4
    assert s["project"]["facts"][0]["location"].startswith("工程线缆")
    calls = []

    async def invoke(system, user, images):
        op = module(system)
        calls.append(op)
        assert not images and "Packet Tracer" in system
        data = json.loads(user)
        if op == "diagnose":
            assert "FastEthernet0/4" in user and "VLAN 20" in user
            assert data["devices"]["SW1"] == "交换机"
        if op == "ask":
            assert "SW1 — PC1" in data["structure"]["connections"]
        return await fake(None, system, user, images)

    asyncio.run(coach.advance(s, lambda _: None, invoke))
    assert calls == ["diagnose", "ask"]
    assert "SW1" in s["turns"][0]["question"]
    with pytest.raises(HTTPException):
        practice.apply_action(
            s, practice.Action(kind="correct", turn=1, ref=1, text="PC1 — PC2")
        )
    practice.apply_action(s, practice.Action(kind="correct", turn=1, text="PC1 — PC2"))
    assert len(s["network"]["links"]) == 3


@pytest.mark.parametrize(
    "params",
    [
        {"mode": "document"},
        {"topic": "无关题目"},
        {"images": ["x"]},
        {"consent": False},
        {"text": "文" * 401},
    ],
)
def test_packet_scope_and_consent(params):
    with pytest.raises(HTTPException):
        start(**params)


@pytest.mark.parametrize(
    "where,values",
    [
        ("devices", {"name": "姓名"}),
        ("devices", {"kind": "交换机"}),
        ("devices", {"id": "PC2"}),
        ("devices", {"features": ["完整的配置命令"]}),
        ("devices", {"vlans": [4095]}),
        ("cables", {"a": "PC1"}),
        ("cables", {"a": "SW99"}),
        ("cables", {"pa": "任意指令"}),
        ("cables", {"ma": "VLAN 4098"}),
    ],
)
def test_packet_rejects_extra_data_and_inconsistent_endpoints(where, values):
    p = payload()
    p[where][0].update(values)
    with pytest.raises(ValidationError):
        start(packet=p)


def test_packet_worksheet_uses_real_neighbors():
    s = start(online=False)
    asyncio.run(coach.advance(s, lambda _: None, None))
    assert not s["calls"] and s["turns"][0]["structure"]["device"] == "SW1"
    assert "PC1" in s["turns"][0]["question"]
