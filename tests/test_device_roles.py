"""A static client, its switch and a pool can occur in any order."""

import pytest
from test_defense_evidence import reviewed

from app import defense_evidence as de


def test_roles_in_review_question_prompt_and_reference():
    s = reviewed()
    s["packet"]["signals"]["hosts"] = [
        {
            "device": "PC1",
            "dhcp": False,
            "address": "IP7",
            "net": "N1/24",
            "gateway": "IP1",
        }
    ]
    s["audit_context"]["relations"] = [
        {
            "title": title,
            "devices": ["PC1", "SW1", "SRV1"],
            "evidence": "PC1 静态配置，同网段 DHCP 候选池 SRV1。不能作为租约证据。",
            "verify": "核查实际的地址来源。",
            "refs": ["E1"],
        }
        for title in ("PC1 · 接入 VLAN 与网关", "DHCP 与接入路径")
    ]
    de.install(s)
    directions = {
        d["focus"]: d | {"tier": 0}
        for d in reversed(de.directions(s, []))
        if d["practice_case"] == "工程关联"
    }
    gw = de.worksheet(s, directions["终端网关"], "")
    assert "PC1" in gw["question"] and "网关" in gw["question"]
    d = directions["自动取址"]
    assert "SRV1" in de.worksheet(s, d, "")["question"]
    roles = de.context(s, d)["project_check"]["device_roles"]
    assert roles["pool_candidates"] == ["SRV1"]
    assert roles["static_clients"] == ["PC1"]
    with pytest.raises(ValueError):
        de.validate(s, d, {"question": "怎样确认电脑从 PC1 取得地址？"})
    s["online"] = True
    t = d | {"reference": {"example": "电脑从 PC1 取得地址", "source": "课件"}}
    de.reference(s, t)
    assert (
        "PC1" not in t["reference"]["example"] and "租约" in t["reference"]["example"]
    )
