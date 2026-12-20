"""Fault jobs must come from the imported network, even for a small report."""

from copy import deepcopy

import pytest
from pydantic import ValidationError
from test_network_review import make

from app.design_plan import PlanRequest, plan


def test_core_and_line_are_independent_and_bounded():
    payload = make()
    before = deepcopy(payload)
    opts = {"packet": payload, "core": True, "focus": ["SW2", "PC1", "SW99"]}
    jobs = plan(PlanRequest(**opts))["jobs"]
    assert {"device": "SW2"} in jobs
    assert all("peer" not in j and j["device"].startswith("SW") for j in jobs)
    pair = plan(PlanRequest(**opts, link=True))
    assert pair == plan(PlanRequest(**opts, link=True))
    assert len(jobs) < len(pair["jobs"]) <= 12
    links = [j for j in pair["jobs"] if "peer" in j]
    assert len({frozenset((j["device"], j["peer"])) for j in links}) == len(links)
    for j in links:
        assert any(
            (c["a"], c["b"], c["pa"]) == (j["device"], j["peer"], j["port"])
            or (c["b"], c["a"], c["pb"]) == (j["device"], j["peer"], j["port"])
            for c in payload["cables"]
        )
    assert payload == before


def test_skip_shutdown_and_reject_raw_material():
    data = make()
    for p in data["signals"]["ports"]:
        if p["device"] == "SW2" and p["group"]:
            p["shutdown"] = True
    jobs = plan(PlanRequest(packet=data, core=True, link=True, focus=["SW2"]))["jobs"]
    assert not any({j["device"], j.get("peer")} == {"SW1", "SW2"} for j in jobs)
    with pytest.raises(ValidationError):
        PlanRequest(packet=data, link=True, quote="raw report")
