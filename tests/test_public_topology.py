"""Archived reviews may restore pseudonymous facts only for the owner."""

import copy

from test_engineering_review import network
from test_flow import login, req
from test_practice import local
from test_prep import client_for

from app import engineering_review as er


def source():
    p = network().model_dump(exclude_defaults=True)
    s = p["signals"]
    s["ports"][0]["helpers"] = ["IP4"]
    s["checks"][0].update(nat=["pat"], inside=["Vlan10"], outside=["FastEthernet0/1"])
    s["pools"] = [
        {
            "device": "SW1",
            "type": "IOS",
            "enabled": None,
            "net": "N1/24",
            "gateway": "IP3",
            "dns": "IP5",
            "rangeOK": None,
            "gatewayOK": True,
            "collision": False,
            "start": "IP8",
            "end": "IP9",
            "excluded": 3,
            "gatewayExcluded": True,
            "capacity": 100,
        }
    ]
    s["routes"] = [{"device": "SW2", "net": "default", "hop": "IP1", "port": ""}]
    s["speakers"] = [
        {"device": "SW2", "protocol": "OSPF", "area": 0, "ports": ["Vlan10"]}
    ]
    s["switchports"] = [
        {"device": "SW1", "port": "FastEthernet0/1", "trunk": True, "allowed": "10,20"}
    ]
    return p


def test_directory_restores_gateway_relay_and_routing_without_private_material():
    view = er.build(er.Submission(packet=source()))
    packet = view["_material"]["packet"]
    # Even extra nested keys from a future archive must not be echoed.
    packet.update(simulation={"trace": "private"}, names={"SW1": "private"})
    packet["devices"][0]["name"] = "private"
    packet["cables"][0]["note"] = "private"
    packet["signals"]["checks"][0]["standby"][0]["credentials"] = "private"
    packet["signals"]["ports"][0]["cli"] = "private"
    packet["signals"]["ports"].extend(
        [
            {"device": "SW1", "address": "10.0.0.1", "port": "Vlan8"},
            {"device": "SW998", "address": "IP99", "port": "Vlan9"},
        ]
    )
    view["_material"]["snapshots"] = ["private"]
    before = copy.deepcopy(view)
    response = er.public(view)
    assert view == before
    assert "_material" not in response
    directory = response["packet"]
    assert "private" not in str(directory)
    assert "10.0.0.1" not in str(directory)
    assert "SW998" not in str(directory)
    assert "simulation" not in directory
    rows = directory["signals"]
    assert rows["ports"][0]["helpers"] == ["IP4"]
    assert rows["ports"][0]["virtual"] == ["IP3"]
    assert rows["checks"][0]["standby"][0] == {
        "port": "Vlan10",
        "group": 1,
        "vip": "IP3",
        "priority": 110,
        "preempt": True,
    }
    assert rows["checks"][0]["nat"] == ["pat"]
    assert rows["pools"][0]["gateway"] == "IP3"
    assert {"start", "end", "capacity", "excluded"}.isdisjoint(rows["pools"][0])
    assert rows["switchports"][0]["allowed"] == "10,20"
    assert rows["speakers"][0]["area"] == 0
    assert rows["routes"][0]["hop"] == "IP1"


def test_both_editions_restore_same_directory_and_reject_nonowners(client, tmp_path):
    owner = client_for(client)
    login(owner, "student1")
    body = {"packet": source()}
    online = req(owner, "POST", "prep/audits", json=body)
    portable = local(tmp_path)
    saved = req(portable, "POST", "audits", json=body)
    path = "prep/audits/" + online["id"]
    directory = online["packet"]
    assert req(owner, "GET", path)["packet"] == directory
    assert req(portable, "GET", "audits/" + saved["id"])["packet"] == directory
    for user in ("student5", "teacher"):
        other = client_for(client)
        login(other, user)
        req(other, "GET", path, 404)
        req(other, "POST", "prep/audits", 404, json={**body, "previous": online["id"]})
