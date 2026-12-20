"""Teaching feedback safety and document cross-check. Only synthetic inputs."""

import pytest
from test_engineering_review import network

from app import defense_evidence, feedback, packet, questioning, simulation
from app.joint_audit import Claim


def test_virtual_gateway_keeps_client_setting():
    for line in [
        "主设备故障时备用设备可以接管这个地址，终端不必逐台更改默认网关。",
        "不需要重新配置默认网关。",
        "虚拟地址保持一致，无须修改网关。",
    ]:
        assert not feedback.unsupported(line)
        assert feedback.qualify(line) == line
    assert feedback.unsupported("只要一台交换机，就能绕过网关。") == feedback.LOCAL
    assert feedback.unsupported("终端无需经过网关。") == feedback.LOCAL


def test_nat_role_is_not_the_client():
    state = {
        "defense_items": {
            "1": {"focus": "地址转换", "devices": [], "origin": "独立仿真"}
        }
    }
    t = {"ref": 1, "practice_case": "独立仿真"}
    with pytest.raises(questioning.QuestionError):
        defense_evidence.validate(
            state, t, {"question": "你会从哪台终端核对 NAT 前后的地址？"}
        )
    defense_evidence.validate(
        state, t, {"question": "从终端发起访问后，如何在出口核对 NAT 转换记录？"}
    )


def test_lacp_promise_requires_saved_modes_and_matching_simulation():
    raw = network().model_dump()
    raw["signals"]["ports"][0].update(port="FastEthernet0/7", group=2, mode="on")
    raw["simulation"] = {
        "state": "completed",
        "engine": "opl/0.3",
        "devices": 2,
        "links": 1,
        "boundary": 0,
        "unsupported": 0,
        "stable": True,
        "truncated": False,
        "limited": False,
        "clipped": False,
        "seconds": 240,
        "routes": [],
        "standby": [],
        "diagnostics": [],
        "natSkipped": 0,
        "nat": [],
        "channels": [
            {
                "device": "SW1",
                "group": 2,
                "members": 1,
                "joined": 0,
                "protocol": "-",
                "issues": ["single-member"],
                "reserve": 0,
                "up": False,
            }
        ],
    }

    def found(assertion):
        claim = Claim(
            source="第 4 段", token="LACP", kind="service", assertion=assertion
        )
        return [
            f
            for f in simulation.review(packet.Network.model_validate(raw), [claim])
            if f["rule"] == "SIM-CHANNEL-DOC"
        ]

    assert "0 个与已识别线缆匹配" in found("设计")[0]["evidence"]
    assert not found("提及")
    raw["signals"]["ports"][0]["mode"] = "active"
    assert not found("设计")


def test_old_handoff_recovers_only_named_devices():
    row = {
        "origin": "工程关联",
        "focus": "自动取址",
        "devices": ["SRV1", "SW1", "SW2", "SW3"],
        "detail": "SRV1 通过 SW1、SW2、SW3 供址。PC8 采用自动取址。",
    }
    s = {
        "packet": {
            "devices": [
                {"id": v, "kind": "终端"} for v in ["PC8", "PC9", *row["devices"]]
            ]
        },
        "defense_items": {"1": row},
    }
    t = {"ref": 1, "practice_case": "工程关联"}
    defense_evidence.validate(s, t, {"question": "PC8 怎么确认自己拿到了地址？"})
    with pytest.raises(questioning.QuestionError):
        defense_evidence.validate(s, t, {"question": "PC9 怎么确认自己拿到了地址？"})
    assert "PC8" not in row["devices"]


def test_short_question_preserves_change_of_gateway_condition():
    s = {"defense_items": {"1": {"detail": "PC8 的 DHCP 网关指向真实接口"}}}
    t = {"ref": 1, "practice_case": "独立仿真"}
    q = defense_evidence.clarify_gateway(
        s, t, {"question": "PC8 用虚拟网关主要防什么？"}
    )
    assert q["question"].startswith("若 PC8 改用")
