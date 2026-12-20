"""Only synthetic peers. Never test the student's credentials."""

import json

import pytest
from pydantic import ValidationError
from test_access_study import material

from app import engineering_review as er
from app import ike_lab, protocol_lab
from app.access_study import VpnProfile


def profile(**custom):
    data = {
        "ike": "v1",
        "auth": "psk",
        "cipher": "aes256",
        "group": 2,
        "hash": "unknown",
        "esp": "3des",
        "integrity": "sha1",
    }
    return VpnProfile(**(data | custom))


def review(p, **flags):
    packet = material()
    access = packet["simulation"]["access"]
    access["vpn"][0].update(profile=p.model_dump())
    access.update(flags)
    view = er.build(er.Submission(packet=packet))
    item = next(f for f in view["findings"] if f["rule"] == "ACCESS-IPSEC")
    prompt = json.loads(er.prompt(view, er.RequestAI(consent=True))[1])
    assert prompt["access_tests"][item["ref"]] == item["study"]
    assert item["level"] == "待验证"
    assert "lab" not in view["_material"]["packet"]["simulation"]["access"]["vpn"][0]
    return item["study"]["lab"]


def test_session_specific_gate():
    result = ike_lab.run_tunnel(profile(), lambda: False)
    assert result == {
        "main": 6,
        "quick": 0,
        "esp": [0, 0],
        "integrity": False,
        "replay": False,
    }


@pytest.mark.parametrize(
    "suite",
    [
        {},
        {"cipher": "aes128", "esp": "aes256", "hash": "sha256", "integrity": "sha256"},
        {"cipher": "aes192", "esp": "aes128", "hash": "sha1"},
    ],
)
def test_serialized_authenticated_exchange(suite):
    traces = []

    def capture(name, frame, info):
        if name == "esp":
            assert info["inner"] not in frame
            assert ike_lab._checksum(info["inner"][:20]) == bytes(2)
            assert ike_lab._checksum(info["inner"][20:]) == bytes(2)
        else:
            assert int.from_bytes(frame[24:28], "big") == len(frame)
        traces.append((name, frame))

    first = ike_lab.run_tunnel(profile(**suite), lambda: True, capture)
    assert first == {
        "main": 6,
        "quick": 3,
        "esp": [1, 1],
        "integrity": True,
        "replay": True,
    }
    assert [n for n, _ in traces] == ["main"] * 6 + ["quick"] * 3 + ["esp"] * 2
    assert traces[-1][1][:4] != traces[-2][1][:4]
    assert [v[19] for _, v in traces[:9]] == [0] * 4 + [1] * 5
    again = []
    ike_lab.run_tunnel(
        profile(**suite), lambda: True, lambda _, wire, info: again.append(wire)
    )
    assert all(a != b for (_, a), b in zip(traces, again, strict=True))


@pytest.mark.parametrize(
    "fields",
    [
        {"group": 14},
        {"hash": "md5"},
        {"esp": "des"},
        {"ike": "unknown"},
        {"auth": "rsa"},
        {"integrity": "unknown"},
    ],
)
def test_no_substitution(fields):
    result = review(profile(**fields))
    assert "未替换" in result["status"] and "counts" not in result


def test_no_secret_or_forged_result():
    for key in ["key", "password", "session", "lab", "secret"]:
        with pytest.raises(ValidationError):
            VpnProfile.model_validate(profile().model_dump() | {key: "forbidden"})


def test_lost_radius_stops_the_pair(monkeypatch):
    valid = protocol_lab.run_radius
    n = 0

    def service(**kw):
        nonlocal n
        n += 1
        return valid(**kw) if n == 1 else valid(service_ready=False)

    monkeypatch.setattr(protocol_lab, "run_radius", service)
    result = review(profile())
    assert n == 2 and "counts" not in result


def test_gated_and_limited():
    lab = review(profile())
    assert lab["counts"]["esp"] == [1, 1] and "假设" in lab["details"][0]
    assert "counts" not in review(profile(), limited=True)


def test_unavailable_suite_does_not_fail_the_review(monkeypatch):
    from cryptography.exceptions import UnsupportedAlgorithm

    def unavailable(*a):
        raise UnsupportedAlgorithm("test only")

    monkeypatch.setattr(ike_lab, "run_tunnel", unavailable)
    result = review(profile())
    assert "未替换" in result["status"] and "counts" not in result


def test_proposal_and_state_are_checked():
    a = ike_lab._Peer(0, profile(), b"temporary")
    b = ike_lab._Peer(1, profile(cipher="aes128"), b"temporary")
    with pytest.raises(ValueError):
        b.receive(1, a.send(1))
    with pytest.raises(ValueError):
        b.channel(1)
    with pytest.raises(ValueError):
        a.send(7)


def test_no_route_lookup_as_proof_of_login_and_prioritize_the_observed_gap():
    data = material()
    access = data["simulation"]["access"]
    access["vpn"][0]["profile"] = profile().model_dump()
    access["radius"][0].update(
        service="port", path="oneway", accept="untested", reject="untested"
    )
    access["vpn"][0]["gated"] = [-1, -1, 0]
    view = er.build(er.Submission(packet=data))
    items = {r["rule"]: r for r in view["findings"] if r.get("study")}
    for code in ("ACCESS-RADIUS", "ACCESS-IPSEC"):
        assert "端口" in items[code]["advice"] and not items[code]["study"]["commands"]
        assert "counts" not in items[code]["study"]["lab"]
    assert "先检查 RADIUS" in items["ACCESS-IPSEC"]["study"]["headline"]
