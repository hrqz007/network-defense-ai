"""Backwards compatibility and redaction at the browser observation boundary."""

import pytest
from pydantic import ValidationError
from test_verification import project

from app import packet, simulation


def sample():
    data = project().model_dump()
    data["simulation"].update(
        engine="opl/0.5",
        unsupported=3,
        coverage=dict(
            cefOff=2,
            pvstIdle=1,
            identity=1,
            vpn=2,
            telephony=0,
            platform=0,
            ospfv3=0,
            qos=0,
            other=0,
        ),
    )
    return data


def test_pending_separate_from_defaults_and_old_packets():
    data = sample()
    view = simulation.describe(packet.Network.model_validate(data))
    assert "3 条命令未支持" in view["summary"]
    lines = "".join(view["lines"])
    for hint in ("账户与认证 1 行", "VPN 2 行", "2 行 no ipv6 cef", "1 行 PVST"):
        assert hint in lines
    assert "IP 电话" not in lines
    del data["simulation"]["coverage"]
    with pytest.raises(ValidationError):
        packet.Network.model_validate(data)
    data["simulation"]["engine"] = "opl/0.4"
    assert (
        "3 条命令"
        in simulation.describe(packet.Network.model_validate(data))["summary"]
    )


@pytest.mark.parametrize(
    "change",
    [
        {"vpn": 3},
        {"identity": -1},
        {"command": "unexpected"},
        {"other": 2000000},
        {"pvstIdle": "unexpected"},
    ],
)
def test_no_unbounded_or_inconsistent_fields(change):
    data = sample()
    data["simulation"]["coverage"].update(change)
    with pytest.raises(ValidationError):
        packet.Network.model_validate(data)
