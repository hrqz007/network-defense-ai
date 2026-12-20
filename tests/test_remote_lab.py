"""VPN access outcomes must follow measured replies, never just a valid SA."""

import json
from copy import deepcopy
from secrets import token_hex

import pytest
from pydantic import ValidationError
from test_access_study import material
from test_ike_lab import profile

from app import engineering_review as er
from app import ike_lab, radius_lab, remote_lab
from app.access_study import InsidePath


def sample():
    marker = token_hex(16)
    return {
        "capacity": 101,
        "prefix": 24,
        "slot": 2,
        "probes": [
            {
                "target": "SRV1",
                "kind": "server",
                "state": "reply",
                "sent": 2,
                "arrived": 1,
                "replies": 1,
                "nonce": marker,
                "echo": marker,
                "replySeq": 2,
            },
            {
                "target": "PC1",
                "kind": "host",
                "state": "translated",
                "sent": 1,
                "arrived": 1,
                "replies": 0,
                "nonce": token_hex(16),
                "patControl": {"exempt": "limited", "restored": "translated"},
            },
        ],
    }


def submit(path):
    packet = material()
    if "PC1" not in [item["id"] for item in packet["devices"]]:
        packet["devices"].append(
            {"id": "PC1", "kind": "终端", "features": [], "vlans": []}
        )
        packet["simulation"]["devices"] += 1
    packet["simulation"]["access"]["vpn"][0].update(
        profile=profile().model_dump(), inside=path
    )
    return er.Submission(packet=packet)


def test_dynamic_address_used_in_traffic_and_only_observed_echo_returned():
    path = InsidePath.model_validate(sample())
    events = []

    def capture(stage, raw, info):
        events.append(stage)
        if stage == "esp":
            plain = info["inner"]
            assert (
                plain[12:16] if plain[20] == 8 else plain[16:20]
            ) == remote_lab._slot_address(path.slot)
            assert plain[28:].hex() in (p.nonce for p in path.probes)
            assert plain[28:] not in raw
            if plain[20] == 0:
                assert plain[28:].hex() == path.probes[0].echo

    result = remote_lab.exercise(profile(), path, capture)
    assert (
        events
        == ["main"] * 6 + ["xauth"] * 4 + ["config"] * 2 + ["quick"] * 3 + ["esp"] * 4
    )
    assert result["esp"] == [3, 1] and result["controls"] == [
        "reject",
        "timeout",
        "empty",
    ]
    assert result["targets"][0]["verified"] and not result["targets"][1]["verified"]
    assert not any(p.nonce in json.dumps(result) for p in path.probes)


@pytest.mark.parametrize(
    ("control", "status", "frames"),
    [("reject", "rejected", 0), ("timeout", "timeout", 0), ("empty", "accepted", 1)],
)
def test_session_refused(control, status, frames):
    result = remote_lab.run_session(
        profile(), InsidePath.model_validate(sample()), control=control
    )
    assert result["xauth"] == status and result["configFrames"] == frames
    assert result["esp"] == [0, 0] and not result["assigned"] and result["quick"] == 0


def test_wrong_xauth_principal_and_second_attempt_rejected():
    name, pw, verify = radius_lab.temporary_login()
    assert verify(name + b"2", pw) is False
    assert verify(name, pw) is None


def test_no_target_is_not_a_success():
    p = InsidePath.model_validate(sample() | {"probes": []})
    result = remote_lab.exercise(profile(), p)
    assert result["quick"] == 3 and not result["targets"] and result["esp"] == [0, 0]


@pytest.mark.parametrize(
    "change",
    [
        {"target": "PC999", "kind": "host"},
        {"target": "R1"},
        {"echo": "0" * 32},
        {"nonce": "invalid"},
        {"replySeq": None},
        {"arrived": 0},
        {"sent": 0},
        {"state": "translated"},
        {"status": "passed"},
        {"patControl": {"exempt": "reply", "restored": "translated"}},
    ],
)
def test_probe_contract(change):
    path = sample()
    path["probes"][0].update(change)
    with pytest.raises((ValidationError, ValueError)):
        er.build(submit(path))


def test_duplicate_path_and_slot():
    p = sample()
    q = deepcopy(p["probes"][0])
    with pytest.raises(ValidationError):
        InsidePath.model_validate(p | {"probes": [q, q]})
    with pytest.raises(ValidationError):
        InsidePath.model_validate(p | {"slot": 101})


def test_agent_gets_target_specific_summary_without_challenges_or_cli():
    p = sample()
    view = er.build(submit(p))
    item = next(f for f in view["findings"] if f["rule"] == "ACCESS-IPSEC")
    assert (
        "PAT" in item["advice"]
        and "PC1" in item["advice"]
        and not item["study"]["commands"]
    )
    assert item["study"]["lab"]["passed"] == 1 and item["study"]["lab"]["tested"] == 2
    assert item["level"] == "风险" and item["ref"] in view["reviewPlan"]
    public = json.dumps(er.public(view))
    prompt = er.prompt(view, er.RequestAI(consent=True))[1]
    for probe in p["probes"]:
        assert probe["nonce"] not in prompt and probe["nonce"] not in public
    assert "PC1" in prompt and "patControl" in prompt


def test_when_reply_not_observed_no_response_is_synthesized():
    path = sample()
    path["probes"] = [path["probes"][1]]
    result = remote_lab.exercise(profile(), InsidePath.model_validate(path))
    assert result["assigned"] and result["quick"] == 3 and result["esp"] == [1, 0]
    assert not result["targets"][0]["verified"]


def test_unauthorized_peer_cannot_jump_to_quick():
    a = ike_lab._Peer(0, profile(), b"temporary", xauth=True)
    a.stage = 6
    with pytest.raises(ValueError):
        a.start_quick(bytes([1, 2, 3, 4]))
