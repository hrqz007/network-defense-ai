"""Offline regression cases for project explanations. All inputs are synthetic."""

import asyncio
import json
import re

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from test_flow import login, req
from test_practice import local, request, set_key

from app import guide_intent, providers
from app import project_guide as guide

CONTEXT = """Packet Tracer 9.0
本轮主要设备 SW24
SW24 交换机 Trunk VLAN 40
SW2 三层交换机 三层转发 HSRP VLAN 40,80
PC3 终端
直连端口
SW24 FastEthernet0/1 Trunk — SW2 FastEthernet0/7 Trunk 铜缆
SW24 FastEthernet0/2 VLAN 40 — PC3 FastEthernet0 铜缆"""
NOTE = {
    "title": "SW24 · 交换机",
    "role": "SW24 连接终端和上级交换机。",
    "facts": ["SW24 的 Fa0/2 属于 VLAN 40，Fa0/1 是 Trunk。"],
    "why": "终端接入 VLAN 40，借助上联与其他交换机交换数据。",
    "impact": "如果上联中断，PC3 到 SW2 的通信可能受影响。",
    "checks": ["仅有 Trunk 设置，不能确认 VLAN 40 的帧能通过。"],
    "lines": ["private-line"],
    "ports": [{"name": "private-name"}],
}
GOOD = {
    "brief": "SW24 把 PC3 接入 VLAN 40。",
    "answer": "Fa0/2 是终端接口，Fa0/1 设为 Trunk，用于和 SW2 交换各 VLAN 的数据。",
    "nextStep": "如果上联没放行 VLAN 40，PC3 可能无法通过 SW2 访问其他网段。",
    "locations": [{"devices": ["SW24", "SW2"], "reason": "交换机互联"}],
}


@pytest.mark.parametrize(
    ("q", "intent"),
    [
        ("我想知道这台设备到底做了哪些网络配置？", "inventory"),
        ("你直接告诉我", "inventory"),
        (
            "请讲解整个网络如何分工，用当前工程中的一个例子说明配置怎样影响业务。",
            "overview",
        ),
        ("这台设备已经做了哪些配置？为什么这样配？对整个网络有什么影响？", "inventory"),
        (
            "这台设备的配置做对了吗？有没有平时能通信、出故障时才会暴露的问题？",
            "assess",
        ),
        ("帮我讲解整个网络。终端怎样接入，哪些设备负责转发？", "overview"),
        (
            "这个网络有哪些配置可能有问题，但平时还能通信？请先讲证据最充分的一项。",
            "assess",
        ),
        ("别给我命令，直接说这台设备的功能是什么", "inventory"),
        ("小组同学是怎么配置的？", "inventory"),
        ("为什么这么配", "why"),
        ("我想了解这个网络是怎么回事", "overview"),
        ("这个配置对整个网络会有什么影响", "impact"),
        ("如果断网，会影响谁", "impact"),
        ("配置是否正确", "assess"),
        ("VLAN 40 真的生效了吗", "assess"),
        ("能 ping 通就说明配置成功了吗", "assess"),
        (
            "根据这台设备和相邻端口判断接法是否合理，指出一项最需要验证的地方。",
            "assess",
        ),
        ("我要答辩该怎么说", "practice"),
        ("给我直接能用的命令", None),
        ("说明命令和验证步骤", None),
        ("请复核这项检查「SW3 · Vlan30 的中继目标」。", None),
        ("我想配置链路聚合", None),
        ("怎么配置 LACP", None),
        ("如何验证配置是否生效", None),
        ("为什么拿不到地址？", None),
    ],
)
def test_student_intent(q, intent):
    assert guide_intent.detect(q, "") == intent


def ask(q, lesson=NOTE, memory=""):
    x = guide.Question(
        question=q,
        context=CONTEXT,
        lesson=json.dumps(lesson, ensure_ascii=False),
        memory=memory,
    )
    return asyncio.run(guide.ask(x, {"key": "sample-secret"}, lambda: None))


def test_model_reads_project_not_commands_and_follow_up_keeps_subject(monkeypatch):
    calls = []

    async def model(profile, system, user, images):
        payload = json.loads(user)
        assert "不列任务" in system and "course_commands" not in payload
        assert "private" not in user and "sample-secret" not in user
        assert payload["lesson"]["facts"] == NOTE["facts"]
        assert payload["project"] == CONTEXT
        calls.append(payload)
        return json.dumps(
            GOOD
            | {
                "configs": [{"commands": ["reload"]}],
                "memory": "bad",
                "diagnostics": [{"commands": ["show ip route"]}],
            }
        ), {"model": "synthetic"}

    monkeypatch.setattr(providers, "complete", model)
    first = ask("我想知道这台设备到底做了哪些网络配置？")
    assert first["intent"] == "inventory" and first["mentorSource"] == "model"
    assert all(first[k] == v for k, v in GOOD.items())
    assert not first["configs"] and not first["verify"] and "diagnostics" not in first
    assert "bad" not in first["memory"] and "SW24" in first["memory"]
    second = ask("对整网的影响是什么", memory=first["memory"])
    third = ask("你直接告诉我", memory=second["memory"])
    assert len(calls) == 3 and calls[1]["history"] == first["memory"]
    assert second["intent"] == third["intent"] == calls[-1]["intent"] == "impact"
    assert len(third["memory"]) <= 2400


@pytest.mark.parametrize(
    "bad",
    [
        "SW999 提供网关。",
        "SW24 配置了 HSRP。",
        "SW24 配置了 VLAN 80。",
        "使用 OSPF 建立邻接。",
        "它已经生效。",
        "SW24 只配了 VLAN 40，没有其他服务配置。",
        "全网正常。",
        "请执行 show ip interface brief。",
        "Fa0/17 接 PC3。",
        "请访问 192.0.2.4。",
        "说明" * 200,
    ],
)
def test_wrong_device_feature_or_unusable_reply_stays_in_mentor(monkeypatch, bad):
    async def model(*args):
        return json.dumps({"brief": bad, "answer": bad, "nextStep": bad}), {}

    monkeypatch.setattr(providers, "complete", model)
    result = ask("这样配对吗")
    assert result["local"] and result["mentorSource"] == "local"
    assert result["brief"] == NOTE["checks"][0] and result["answer"] == NOTE["facts"][0]
    assert bad not in str(result) and not result["configs"] and not result["verify"]


def test_partial_reply_keeps_safe_part_and_replaces_action(monkeypatch):
    async def model(*args):
        return json.dumps(GOOD | {"nextStep": "请在 SW24 上输入 show vlan brief。"}), {}

    monkeypatch.setattr(providers, "complete", model)
    result = ask("它做了什么")
    assert result["mentorSource"] == "mixed" and result["brief"] == GOOD["brief"]
    assert result["nextStep"] == NOTE["impact"] and "show" not in str(result)


def test_simulated_route_counts_cannot_override_static_route_pair(monkeypatch):
    note = {
        "title": "R1 · 路由器",
        "facts": ["配置了 RIP 动态路由，用来交换网段信息。"],
        "checks": ["R1 与 SW5 的默认路由互指。两端都按这两条路由转发时可能出现环路。"],
    }
    context = """Packet Tracer 9.0
本轮主要设备 R1
R1 路由器 RIP
SW5 三层交换机
直连端口
R1 Fa0/1 — SW5 Fa0/2
独立仿真样本
R1 直连 1 静态 1 RIP 0 OSPF 0 EIGRP 0"""

    async def model(profile, system, user, images):
        assert json.loads(user)["confirmed_default_pair"] == ["R1", "SW5"]
        assert "样本条数" in system
        return json.dumps(
            {
                "brief": "SW5 的默认路由是否指回 R1 未摘录。",
                "answer": "R1 的 RIP 为 0，该协议不会传播路由。",
            }
        ), {}

    monkeypatch.setattr(providers, "complete", model)
    x = guide.Question(
        question="这样配置合理吗",
        context=context,
        lesson=json.dumps(note, ensure_ascii=False),
    )
    result = asyncio.run(guide.ask(x, {"key": "sample-secret"}, lambda: None))
    assert result["mentorSource"] == "local" and "默认路由互指" in result["brief"]
    assert (
        "更具体" in result["answer"]
        and "未摘录" not in str(result)
        and "不会传播" not in str(result)
    )


def test_malformed_reply_does_not_duplicate_or_expose_fields(monkeypatch):
    calls = []

    async def model(profile, system, user, images):
        calls.append(user)
        assert "private" not in user and "sample-secret" not in user
        return "show interfaces trunk", {}

    monkeypatch.setattr(providers, "complete", model)
    result = ask(
        "它做了什么",
        {
            "role": "username private password private",
            "lines": ["private-line"],
            "facts": ["sample-secret"],
        },
    )
    assert len(calls) == 1 and result["local"] and "SW24" in result["brief"]
    with pytest.raises(ValidationError):
        guide.Question(question="讲解", lesson="x" * 2401)


def test_both_student_routes_use_same_grounded_mentor(client, tmp_path, monkeypatch):
    calls = []

    async def model(profile, system, user, images):
        calls.append(json.loads(user))
        return json.dumps(GOOD), {"model": "synthetic"}

    monkeypatch.setattr(providers, "complete", model)
    monkeypatch.setenv("NDA_PREP_PROVIDERS", "deepseek")
    body = {
        "question": "这台设备已经做了哪些配置？为什么这样配？对整个网络有什么影响？",
        "context": CONTEXT,
        "lesson": json.dumps(NOTE, ensure_ascii=False),
    }
    online = TestClient(client.app, headers={"x-nda": "1"})
    login(online, "student1")
    lesson = req(
        online,
        "POST",
        "prep/guide",
        json=body
        | {"provider": "deepseek", "key": "own-session-test-key", "workspace": ""},
    )
    student = local(tmp_path)
    set_key(student)
    assert request(student, "guide", body) == lesson
    assert len(calls) == 2 and calls[0] == calls[1]
    assert calls[0]["lesson"]["facts"] == NOTE["facts"] and "private" not in str(calls)
    assert lesson["intent"] == "inventory" and lesson["mentorSource"] == "model"


def test_followup_preserves_focus_and_is_shorter():
    graph = guide.Topology(CONTEXT)
    text = json.dumps(GOOD, ensure_ascii=False)
    short = guide_intent.interpret(
        text, "inventory", NOTE, graph, str, question="你直接告诉我"
    )
    assert short["brief"] == GOOD["brief"] and not short["answer"]
    assert short["nextStep"] == ""
    without_reason = json.dumps(GOOD | {"answer": "Fa0/2 属于 VLAN 40。"})
    result = guide_intent.interpret(
        without_reason, "inventory", NOTE, graph, str, question="做了什么配置，为什么？"
    )
    assert result["answer"] == NOTE["why"] and result["mentorSource"] == "mixed"


def test_host_address_and_pool_are_independent():
    text = "Packet Tracer 9.0\n本轮主要设备 PC1\nPC1 终端\nPC1 静态地址 IP1 N1/24\nPC1 DHCP 池 关闭 N1/24\nSW1 DHCP 池 开启 N1/24 DNS IP4"
    graph = guide.Topology(text)
    note = {
        "facts": ["PC1 配有静态地址。"],
        "why": "访问其他网段通常要用网关。",
        "impact": "网关配置错误可能影响跨网段访问。",
    }
    payload = {
        "brief": "PC1 的 DHCP 池关闭，所以使用静态地址。",
        "answer": "配置了 IP1/N1/24。",
        "locations": [{"devices": ["PC1"], "reason": "DNS 为 IP4"}],
    }
    out = guide_intent.interpret(json.dumps(payload), "inventory", note, graph, str)
    assert out["brief"] == note["facts"][0] and "IP4" not in str(out)
    assert "池 关闭" not in guide_intent.for_mentor(text, "这台设备做了什么配置")
    assert text == guide_intent.for_mentor(text, "DHCP 地址池配对了吗？")


def test_saved_value_does_not_confirm_lease():
    graph = guide.Topology(
        "Packet Tracer 9.0\n本轮主要设备 PC1\nPC1 终端\nPC1 DHCP 客户端 IP1 N1/24"
    )
    raw = json.dumps({"brief": "PC1 已自动取得 IP1。", "answer": "动态取址便于管理。"})
    out = guide_intent.interpret(
        raw, "inventory", {"facts": ["PC1 设置为自动取址。"]}, graph, str
    )
    assert "已自动取得" not in str(out) and out["mentorSource"] == "mixed"


def test_switch_does_not_invent_forwarding_policy():
    graph = guide.Topology(CONTEXT)
    note = NOTE | {
        "facts": [
            "1 个接口设为 Trunk，接到 SW2。",
            "2 个已接线端口设置接入 VLAN 40。",
            "全局启用 DHCP Snooping，通向 SW2 的 Fa0/1 设为信任端口。",
        ]
    }
    raw = json.dumps(
        {
            "brief": "SW24 配了 VLAN 90。",
            "answer": "上联只带必要 VLAN。",
            "nextStep": "同 VLAN 终端必须经过网关。",
        }
    )
    result = guide_intent.interpret(raw, "inventory", note, graph, str)
    assert all(x in result["brief"] for x in ["SW24", "VLAN 40", "Trunk", "Snooping"])
    assert result["answer"] == note["why"] and result["nextStep"] == note["impact"]


@pytest.mark.parametrize(
    "wrong",
    ["PC1 的静态地址和网关与 SW2 一致。", "网关地址与 SW2 一致，说明经 SW2 接入。"],
)
def test_static_address_is_distinct_from_gateway(wrong):
    graph = guide.Topology(
        "Packet Tracer 9.0\n本轮主要设备 PC1\nPC1 终端\nPC1 静态地址 IP1 N1/24 网关 IP2\nSW2 三层交换机"
    )
    note = {"facts": ["PC1 配有静态地址。"], "why": "同网段直接发送。"}
    result = guide_intent.interpret(
        json.dumps({"brief": "PC1 设有网关。", "answer": wrong}),
        "inventory",
        note,
        graph,
        str,
    )
    assert result["answer"] == note["why"]


def test_ambiguous_chinese_question_about_correctness_not_pairing():
    q = "这台路由器配对了吗？"
    assert (
        guide_intent.teaching_question(q, guide_intent.detect(q, ""))
        == "这台路由器配置正确了吗？"
    )
    assert (
        guide_intent.teaching_question("蓝牙配对了吗？", "assess") == "蓝牙配对了吗？"
    )
    graph = guide.Topology(
        "Packet Tracer 9.0\n本轮主要设备 R1\nR1 路由器\nSW2 三层交换机"
    )
    result = guide_intent.interpret(
        json.dumps(
            {
                "brief": "已配对，但默认路由互指。",
                "answer": "已确认配对，双方都命中默认路由。",
            }
        ),
        "assess",
        {},
        graph,
        str,
        ("R1", "SW2"),
        q,
    )
    assert "配对" not in str(result) and "互指" in result["brief"]


ADDRESS_SAMPLE = """Packet Tracer 9
本轮主要设备 SW29
SW29 交换机 VLAN 40,50
SW7 三层交换机
直连端口
SW29 FastEthernet0/1 VLAN 50 — PC1 FastEthernet0 铜缆
SW29 FastEthernet0/2 VLAN 50 — PC2 FastEthernet0 铜缆
SW29 FastEthernet0/3 VLAN 50 — PC3 FastEthernet0 铜缆
SW29 FastEthernet0/4 Trunk — SW7 FastEthernet0/4 Trunk 铜缆
接口摘录
SW29 FastEthernet0/1 VLAN 50
SW29 Vlan40 IP73 N3/24
SW7 Vlan50 IP80 N9/24 虚拟网关 IP81
SW29 静态路由 default IP91
SW29 DHCP 池 开启 N10/24 网关 IP92 DNS IP93
PC1 静态地址 IP1 N9/24 网关 IP81"""


def read_project(q, context=ADDRESS_SAMPLE, memory=""):
    item = guide.Question(question=q, context=context, memory=memory)
    return asyncio.run(guide.ask(item, {"key": "fake"}, lambda: None))


@pytest.mark.parametrize(
    "q",
    ["配的什么地址？", "SW29 的 IP？", "网段是什么？", "VLAN 40 接口 IP 地址是多少？"],
)
def test_local_address_does_not_borrow_access_vlan_pool_or_peer(q, monkeypatch):
    def forbidden(*args):
        pytest.fail("saved fact lookup must not call a provider")

    monkeypatch.setattr(providers, "complete", forbidden)
    r = read_project(q)
    assert r["mentorSource"] == "local" and not r["configs"] and not r["verify"]
    assert r["addressEvidence"] == [
        {
            "device": "SW29",
            "kind": "interface",
            "port": "Vlan40",
            "address": "IP73",
            "net": "N3/24",
        }
    ]
    assert r["locations"][0]["devices"] == ["SW29"]
    assert all(part in r["brief"] for part in ["SW29", "Vlan40", "IP73", "N3/24"])
    assert not re.search("VLAN 50|IP80|IP81|IP91|IP92|IP93|N10/24|核对|排查", str(r))
    saved = read_project("你直接告诉我", memory=r["memory"])
    assert saved["brief"] == r["brief"]


def test_vlan_scope_and_no_default_gateway_inference():
    assert read_project("Vlan50 上配的什么 IP？")["addressEvidence"] == []
    assert read_project("Fa0/1 上的地址？")["addressEvidence"] == []
    assert read_project("这台设备的默认网关地址是？")["addressEvidence"] == []
    assert "255.255.255.0" in read_project("掩码是多少")["brief"]
    local = ADDRESS_SAMPLE + "\nSW29 默认网关 IP73"
    assert "默认网关是 IP73" in read_project("网关？", local)["brief"]


def test_addresses_separate_host_gateway_virtual_and_relay():
    host = ADDRESS_SAMPLE.replace("主要设备 SW29", "主要设备 PC1")
    assert read_project("网关 IP 多少？", host)["brief"] == "PC1 的默认网关是 IP81。"
    auto = read_project("IP 地址是什么？", host.replace("静态地址", "DHCP 客户端"))
    assert "保存的地址" in auto["brief"] and "租约" in auto["nextStep"]
    svi = ADDRESS_SAMPLE.replace(
        "Vlan40 IP73 N3/24", "Vlan40 IP73 N3/24 虚拟网关 IP82 DHCP 中继 IP77"
    )
    assert "IP82" not in read_project("配的什么地址？", svi)["brief"]
    assert "IP82" in read_project("虚拟网关是多少？", svi)["brief"]
    assert "IP77" not in str(read_project("虚拟网关是多少？", svi))


@pytest.mark.parametrize(
    "q",
    [
        "为什么要给它配置地址",
        "我该怎么配地址",
        "DHCP 池网关是多少",
        "要配置哪个网段",
        "改一下地址",
        "为什么其他网段不通",
        "SW7 的网关是多少",
        "请给网关验证命令",
    ],
)
def test_address_lookup_does_not_take_over_another_task(q):
    assert guide_intent.address_reply(q, guide.Topology(ADDRESS_SAMPLE)) is None


def test_missing_pool_is_distinct_from_wrong_relay_address():
    data = """Packet Tracer 9
本轮主要设备 SW2 SW3
直连端口未提取到
SW2 Vlan30 IP15 N8/24 虚拟网关 IP16 DHCP 中继 IP6
SW3 Vlan30 IP17 N8/24 虚拟网关 IP16 DHCP 中继 IP6
SRV4 中继目标地址匹配 IP6 Vlan30 N8/24 已读池中未匹配此网段的可用池，请在目标上核实
SRV4 DHCP 池 开启 N1/24 网关 IP33"""
    q = "VLAN 30 的 DHCP 中继地址是不是写错了？"
    r = read_project(q, data)
    assert r["relayEvidence"] == {
        "devices": ["SW2", "SW3"],
        "server": "SRV4",
        "helper": "IP6",
        "net": "N8/24",
        "vlan": 30,
        "pool": "unmatched",
    }
    assert "一致" in r["brief"] and "N8/24" in r["answer"] and "N1/24" not in str(r)
    assert "可能" in r["nextStep"] and not r["configs"] and not r["verify"]
    other = guide.Topology(data.replace("中继目标地址匹配 IP6", "中继目标地址匹配 IP4"))
    assert not guide.relay_explanation(other, q, "assess")


def test_mentor_retains_facts_without_delegating_a_check():
    raw = json.dumps(
        GOOD
        | {
            "answer": "Fa0/2 接 PC3。请自行核对两端配置。",
            "nextStep": "建议你在软件中仔细排查。",
        }
    )
    r = guide_intent.interpret(raw, "inventory", NOTE, guide.Topology(CONTEXT), str)
    assert (
        r["answer"] == "Fa0/2 接 PC3。"
        and "核对两端" not in str(r)
        and "排查" not in str(r)
    )


def test_why_after_address_stays_on_current_interface():
    lookup = read_project("配的什么地址？")
    response = read_project("为什么这样配？", memory=lookup["memory"])
    assert response["intent"] == "why" and response["mentorSource"] == "local"
    assert "Vlan40" in response["brief"] and "IP73" in response["brief"]
    assert "管理" in response["answer"] and "VLAN 50" not in str(response)
    other = ADDRESS_SAMPLE.replace("SW29", "SW26")
    assert (
        guide_intent.address_reply(
            "为什么这样配？", guide.Topology(other), lookup["memory"]
        )
        is None
    )
    newer = ADDRESS_SAMPLE.replace("IP73", "IP66")
    assert (
        "IP66" in read_project("这个地址有什么用？", newer, lookup["memory"])["brief"]
    )


@pytest.mark.parametrize(
    "claim", ["有地址池，电脑不用手填就能上网。", "拿到地址就可以访问外网。", "自动分配地址即可正常上网。"]
)
def test_address_assignment_is_not_proof_of_internet_access(monkeypatch, claim):
    async def model(*args):
        return json.dumps(GOOD | {"answer": claim}), {}

    monkeypatch.setattr(providers, "complete", model)
    reply = ask("它做了什么")
    assert claim not in str(reply)
    assert reply["brief"] == GOOD["brief"]
