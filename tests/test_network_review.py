"""Small, invented physical networks for student and online practice."""

import asyncio
import json

import pytest
from pydantic import ValidationError

from app import coach, practice, scaffold, tutor
from app import network_review as review


def port(d, n, **kw):
    return {
        "device": d,
        "port": n,
        "address": "",
        "net": "",
        "helpers": [],
        "shutdown": False,
        "setting": "",
        "group": 0,
        "mode": "",
    } | kw


def make(ends=("active", "passive"), relay=True):
    devices = {
        "PC1": "终端",
        "SW1": "交换机",
        "SW2": "三层交换机",
        "SRV1": "服务器",
        "SW3": "交换机",
    }
    cables = [
        ("PC1", "SW1", "FastEthernet0", "FastEthernet0/1"),
        ("SW2", "SRV1", "FastEthernet0/1", "FastEthernet0"),
        ("SW1", "SW3", "FastEthernet0/2", "FastEthernet0/2"),
        ("SW3", "SW2", "FastEthernet0/3", "FastEthernet0/3"),
    ]
    ports = [
        port(
            "SW2",
            "Vlan20",
            address="IP1",
            net="N1/24",
            helpers=["IP2"] if relay else [],
        ),
        port("SRV1", "Server", address="IP2"),
    ]
    for i in (23, 24):
        name = f"FastEthernet0/{i}"
        cables.append(("SW1", "SW2", name, name))
        for d, g, m in zip(("SW1", "SW2"), (1, 7), ends):
            ports.append(port(d, name, group=g, mode=m, setting="Trunk"))
    pool = {
        "device": "SRV1",
        "type": "Server",
        "enabled": True,
        "net": "N1/24",
        "gateway": "IP1",
        "dns": "IP3",
        "excluded": 0,
        "gatewayExcluded": None,
        "capacity": 40,
        "rangeOK": True,
        "gatewayOK": True,
        "collision": False,
        "start": "IP4",
        "end": "IP5",
    }
    return {
        "version": "8.2.0",
        "devices": [
            {"id": k, "kind": v, "features": [], "vlans": []}
            for k, v in devices.items()
        ],
        "cables": [
            {
                "a": a,
                "b": b,
                "pa": x,
                "pb": y,
                "ma": "",
                "mb": "VLAN 20" if a == "PC1" else "",
                "media": "铜缆",
            }
            for a, b, x, y in cables
        ],
        "skipped": 0,
        "other": 0,
        "signals": {"ports": ports, "pools": [pool]},
    }


def start(p, **opts):
    return practice.start_state(
        practice.New(mode="image", packet=p, online=False, **opts), False
    )


def cards(s, kind):
    return [c for c in s["overview"]["cards"] if c["kind"] == kind]


@pytest.mark.parametrize(
    "ends,expected,risk",
    [
        (("active", "passive"), "LACP", False),
        (("passive", "passive"), "LACP", True),
        (("active", "on"), "LACP", True),
        (("auto", "auto"), "PAgP", True),
        (("desirable", "auto"), "PAgP", False),
        (("on", "on"), "静态", False),
    ],
)
def test_groups_compare_both_ends_not_local_numbers(ends, expected, risk):
    (c,) = cards(start(make(ends)), review.BUNDLE)
    assert c["risk"] == risk and expected in c["title"]
    assert "channel-group 7 mode " + ends[1] in "\n".join(c["commands"])
    assert "单条流" in c["why"]


@pytest.mark.parametrize(
    "change", ["shutdown", "split", "mode", "missing", "parallel", "orphan"]
)
def test_parallel_is_not_proof(change):
    p = make()
    ports = p["signals"]["ports"]
    if change == "shutdown":
        ports[-1]["shutdown"] = True
    if change == "mode":
        ports[-1]["setting"] = "VLAN 10"
    if change == "split":
        ports[-1]["group"] = 3
    if change == "missing":
        ports.pop()
    if change in ("parallel", "orphan"):
        del ports[2:]
        if change == "orphan":
            ports.append(port("SW2", "Port-channel7"))
    rows = cards(start(p), review.BUNDLE)
    assert rows and all(c["topic"] != "group" for c in rows)
    if change == "parallel":
        assert not rows[0]["commands"] and rows[0]["topic"] == "parallel"


def test_same_subnet_and_actual_relay_target_required():
    p = make()
    (c,) = cards(start(p), review.DHCP)
    assert (
        c["topic"] == "relay"
        and "SW2 Vlan20" in c["evidence"]
        and "PC1 → SW1 → SW2" in c["evidence"]
    )
    p["signals"]["ports"][0]["helpers"] = ["IP99"]
    items = cards(start(p), review.DHCP)
    assert {c["topic"] for c in items} == {"pool", "helper"}
    p["signals"]["pools"][0]["enabled"] = False
    assert all(c["topic"] != "relay" for c in cards(start(p), review.DHCP))
    p["signals"]["ports"][1]["address"] = "10.1.1.1"
    with pytest.raises(ValidationError):
        start(p)


def test_local_pool_and_ambiguous_range():
    p = make(relay=False)
    pool = p["signals"]["pools"][0]
    pool.update(
        device="SW2", type="IOS", enabled=None, excluded=1, gatewayExcluded=False
    )
    (c,) = cards(start(p), review.DHCP)
    assert "本机同网段接口 Vlan20" in c["evidence"] and not c["risk"]
    pool.update(
        device="SRV1", type="Server", enabled=True, rangeOK=False, collision=True
    )
    (c,) = cards(start(p), review.DHCP)
    assert "范围" in c["evidence"] and c["risk"]


def test_run_discussion_can_follow_a_pair_and_change_one_condition():
    s = start(make())
    asyncio.run(coach.advance(s, lambda _: None, None))

    def ask(text, i):
        v = asyncio.run(
            tutor.run_talk(s, tutor.Message(text=text, count=i, turn=1), None)
        )
        return v["recent"][-1]["coach"]

    assert "PC1 → SW1 → SW2 → SRV1" in ask("PC1 到 SRV1 的路径？", 0)
    assert "找不到" in ask("SW1 停机会怎样？", 1)
    assert "仍有候选路径 SW1 → SW2" in ask("SW1 到 SW2 如果 SW3 停机有路径吗？", 2)
    assert "channel-group 7 mode passive" in ask("SW1 和 SW2 聚合命令是什么", 3)


def test_limited_scope_and_exam_keep_overview_out_of_view():
    s = start(make(), scope=["3-4"], level="教室模拟")
    assert all(x["lesson"] == "3-4" for x in scaffold.candidates(s))
    assert "overview" not in tutor.window(s)
    _, payload = coach.prepare(s)
    assert "roles" not in payload["whole_network"]
    assert "channel-group" not in json.dumps(payload["whole_network"])
    s["node"] = "done"
    assert "overview" in tutor.window(s)


def test_no_endpoint_as_transit_and_no_invented_equipment():
    p = make()
    for l in p["cables"]:
        if l["a"] == "SW1":
            l["a"] = "PC1"
    s = start(p)
    assert "找不到" in review.query(s, "SW1 到 SRV1", [])["result"]
    assert review.query(s, "SW199 到 PC1", [])["missing"]


@pytest.mark.parametrize("level", scaffold.DIFFICULTIES)
@pytest.mark.parametrize("key", ["3-4", "R8c"])
def test_question_and_evaluation_receive_whole_network(level, key):
    s = start(make(), scope=[key], difficulty=level)
    s["online"] = True
    coach.goto(s, "ask")
    _, data = coach.prepare(s)
    meta = coach.next_question(s)
    assert meta["mechanism"] and data["whole_network"]["focus"]
    out = scaffold.local(s, meta)
    out["accept"] = "结合已保存的工程说出一项依据。"
    out = coach.validate_answer("ask", json.dumps(out, ensure_ascii=False), s)
    coach.transition(s, "ask", out)
    t = s["turns"][-1]
    t["answer"] = "单条流一定翻倍" if key == "R8c" else "只要有地址池就一定能取到地址"
    coach.goto(s, "evaluate")
    _, data = coach.prepare(s)
    assert data["whole_network"]["focus"]["kind"] == meta["focus"]
    coach.transition(
        s,
        "evaluate",
        {
            "status": "已说明",
            "quote": t["answer"],
            "comment": "符合",
            "action": "推进",
            "gap": "",
            "tools": [],
        },
    )
    assert t["review"]["status"] == "需修正"
    assert t["reference"]["verify"] == data["whole_network"]["focus"]["check"]


def test_relay_preserves_verified_destination_when_client_pool_missing():
    p = make()
    p["signals"]["pools"][0]["net"] = "N8/24"
    rows = cards(start(p), review.DHCP)
    error = next(c for c in rows if c["topic"] == "helper")
    assert error["devices"] == ["SW2", "SRV1"]
    assert (
        "接口地址一致" in error["evidence"] and "客户端网段 N1/24" in error["evidence"]
    )
    assert "保留中继目标" in error["check"] and "ACK" in error["check"]
    p["signals"]["pools"][0].update(net="N1/24", enabled=False)
    disabled = next(c for c in cards(start(p), review.DHCP) if c["topic"] == "helper")
    assert "关闭状态" in disabled["evidence"] and "启用" in disabled["check"]
    p["signals"]["ports"][0]["helpers"] = ["IP99"]
    indirect = next(c for c in cards(start(p), review.DHCP) if c["topic"] == "helper")
    assert (
        "未能唯一" in indirect["evidence"] and "保留中继目标" not in indirect["check"]
    )
