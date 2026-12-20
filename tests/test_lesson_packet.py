"""Device-bound curriculum hints, projected by the real browser code in memory."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from pydantic import ValidationError
from test_config_audit import project as payload

from app.packet import LESSON_TERMS, Network

ROOT = Path(__file__).resolve().parents[1]


def test_allowlist_is_linked_to_actual_lessons_and_legacy_payload():
    data = json.loads((ROOT / "app/course_knowledge.json").read_text(encoding="utf8"))
    assert set(LESSON_TERMS) <= {r["id"] for r in data}
    assert not Network.model_validate(payload()).signals.lessons
    terms = [v for group in LESSON_TERMS.values() for v in group]
    assert len(set(terms)) == len(terms)
    model = Network.model_validate(
        payload() | {"signals": {"lessons": [{"device": "SW1", "terms": terms}]}}
    )
    assert model.signals.lessons[0].terms == terms


@pytest.mark.parametrize(
    "lessons",
    [
        [{"device": "R5", "terms": ["RIP"]}],
        [{"device": "R1", "terms": ["OSPF", "OSPF"]}],
        [{"device": "R1", "terms": ["静态路由"]}, {"device": "R1", "terms": ["RIP"]}],
        [{"device": "R1", "terms": []}],
        [{"device": "R1", "terms": ["ip address 192.0.2.1"]}],
        [{"device": "R1", "terms": ["SSID"], "name": "PRIVATE"}],
        [{"device": "R1", "terms": ["HSRP已通过验证"]}],
    ],
)
def test_lesson_projection_rejects_duplicates_and_raw_input(lessons):
    with pytest.raises(ValidationError):
        Network.model_validate(payload() | {"signals": {"lessons": lessons}})


def project(*specs):
    if (
        not shutil.which("node")
        or not (ROOT / "frontend/node_modules/esbuild").is_dir()
    ):
        pytest.skip(
            "Install the frontend dependencies to test the real browser reader."
        )
    source = r"""
const build=require('./frontend/node_modules/esbuild').buildSync({entryPoints:['frontend/src/packet.ts'],platform:'node',bundle:true,write:false,format:'cjs'});
const mod={};new Function('module','exports',build.outputFiles[0].text)(mod,{});
const devs=JSON.parse(require('fs').readFileSync(0,'utf8')).map(([type,lines,xml],i)=>
  '<DEVICE><ENGINE><TYPE>'+type+'</TYPE><SAVE_REF_ID>'+(i+1)+'</SAVE_REF_ID><RUNNINGCONFIG>'+
  lines.map(s=>'<LINE>'+s+'</LINE>').join('')+'</RUNNINGCONFIG>'+xml+'</ENGINE></DEVICE>');
const link='<LINK><TYPE>eCopper</TYPE><CABLE><FROM>1</FROM><TO>2</TO><PORT>FastEthernet0</PORT><PORT>FastEthernet0</PORT></CABLE></LINK>';
const xml='<PACKETTRACER5><VERSION>9.0.1.0858</VERSION><NETWORK><DEVICES>'+devs.join('')+'</DEVICES><LINKS>'+link+'</LINKS></NETWORK></PACKETTRACER5>';
process.stdout.write(JSON.stringify(mod.exports.readNetwork(xml).packet));
"""
    raw = subprocess.check_output(
        ["node", "-e", source], cwd=ROOT, input=json.dumps(specs).encode(), timeout=20
    )
    assert not any(
        s in raw for s in (b"PRIVATE", b"192.0.", b"2001:db8", b"access-list", b"www.")
    )
    packet = Network.model_validate_json(raw)
    return {row.device: set(row.terms) for row in packet.signals.lessons}


def test_switching_and_routing_lessons_have_distinct_devices():
    switch = [
        "spanning-tree mode rapid-pvst",
        "spanning-tree portfast",
        "spanning-tree bpduguard enable",
        "ip routing",
        "interface Vlan14",
        "ip address 192.0.2.1 255.255.255.0",
        "standby 1 ip 192.0.2.254",
        "interface FastEthernet0/1",
        "switchport mode trunk",
        "channel-group 1 mode passive",
        "interface FastEthernet0/2",
        "switchport access vlan 14",
        "!",
        "interface FastEthernet0/3",
        "no switchport",
        "ip helper-address 192.0.2.15",
        "end",
    ]
    router = [
        "interface GigabitEthernet0/0.30",
        "encapsulation dot1Q 30",
        "ip address 192.0.2.2 255.255.255.0",
        "router rip",
        "version 2",
        "no auto-summary",
        "!",
        "router ospf 3",
        "area 0 range 192.0.2.0 255.255.255.0",
        "ip route 0.0.0.0 0.0.0.0 192.0.2.1",
        "access-list 5 permit 192.0.2.1",
        "ip access-list extended PRIVATE",
        "permit udp any any eq domain",
        "ip access-group PRIVATE in",
        "ip nat inside source list 5 interface GigabitEthernet0/2 overload",
        "end",
    ]
    result = project(("multilayerswitch", switch, ""), ("router", router, ""))
    assert {
        "STP",
        "RSTP",
        "BPDU防护",
        "PortFast",
        "链路聚合",
        "LACP",
        "VLAN",
        "Access",
        "Trunk",
        "SVI",
        "路由口",
        "DHCP中继",
        "HSRP",
    } <= result["SW1"]
    assert {
        "标准ACL",
        "扩展ACL",
        "ACL应用",
        "UDP",
        "单臂路由",
        "802.1Q",
        "默认路由",
        "静态路由",
        "路由汇总",
        "RIP",
        "RIPv2",
        "OSPF",
        "NAT",
        "PAT",
    } <= result["R1"]
    assert "RIP" not in result["SW1"] and "链路聚合" not in result["R1"]


def test_wan_ipv6_security_and_non_evidence():
    lines = [
        "encapsulation ppp",
        "ppp authentication chap pap",
        "interface Tunnel0",
        "tunnel mode gre ip",
        "crypto isakmp policy 10",
        "crypto ipsec transform-set PRIVATE esp-aes esp-sha-hmac",
        "aaa new-model",
        "ipv6 unicast-routing",
        "ipv6 address 2001:db8::1/64",
        "ipv6 router ospf 1",
        "ipv6 dhcp pool PRIVATE",
        "channel-group 1 mode auto",
        "end",
    ]
    misleading = [
        "! channel-group 1 mode active",
        "description PPP GRE HSRP",
        "no ip http server",
        "no auto-summary",
        "username PRIVATE secret 0 PRIVATE",
        "version 2",
        "interface Vlan1",
        "no ip address",
        "interface GigabitEthernet0/1.5",
        "interface Tunnel0",
        "ip route 192.0.2.0 255.255.255.0 192.0.2.1",
        "end",
    ]
    result = project(("router", lines, ""), ("router", misleading, ""))
    assert {
        "PPP",
        "PAP",
        "CHAP",
        "隧道",
        "GRE",
        "IKE",
        "IPSec",
        "AAA",
        "IPv6",
        "IPv6路由",
        "IPv6地址",
        "OSPFv3",
        "DHCPv6",
        "PAgP",
    } <= result["R1"]
    assert result["R2"] == {"隧道", "静态路由"}


def test_server_default_switches_and_dummy_wireless_profile_are_insufficient():
    xml = """<HTTP_SERVER><ENABLED>1</ENABLED></HTTP_SERVER><HTTPS_SERVER><HTTPSENABLED>1</HTTPSENABLED></HTTPS_SERVER>
    <FTP_SERVER><ENABLED>1</ENABLED><USER_ACCOUNT_MNGR><ACCOUNT><USERNAME>PRIVATE</USERNAME></ACCOUNT></USER_ACCOUNT_MNGR></FTP_SERVER>
    <EMAIL_SERVER><POP3_ENABLED>1</POP3_ENABLED><SMTP_ENABLED>1</SMTP_ENABLED></EMAIL_SERVER>
    <WIRELESS_CLIENT><WIRELESS_COMMON><SSID>Default</SSID></WIRELESS_COMMON></WIRELESS_CLIENT>"""
    dns = """<DNS_SERVER><ENABLED>1</ENABLED><NAMESERVER-DATABASE><RESOURCE-RECORD><TYPE>A</TYPE>
    <NAME>www.PRIVATE</NAME><IPADDRESS>192.0.2.7</IPADDRESS></RESOURCE-RECORD>
    <RESOURCE-RECORD><NAME>PRIVATE</NAME><IPADDRESS>192.0.2.8</IPADDRESS></RESOURCE-RECORD></NAMESERVER-DATABASE></DNS_SERVER>"""
    explicit = xml.replace(
        "</EMAIL_SERVER>", "<SMTP_DOMAIN>PRIVATE</SMTP_DOMAIN></EMAIL_SERVER>"
    ).replace(
        "</USER_ACCOUNT_MNGR>",
        "<ACCOUNT><USERNAME>PRIVATE2</USERNAME></ACCOUNT></USER_ACCOUNT_MNGR>",
    )

    def addr(last):
        return f"<MODULE><PORT><IP>192.0.2.{last}</IP></PORT></MODULE>"

    result = project(
        ("server", [], xml + addr(8)),
        ("server", [], explicit + addr(7)),
        ("server", [], dns),
        (
            "accesspoint",
            [],
            "<WIRELESS_SERVER><WIRELESS_COMMON><SSID>PRIVATE</SSID><AUTHEN_TYPE>2</AUTHEN_TYPE></WIRELESS_COMMON></WIRELESS_SERVER>",
        ),
    )
    assert result["SRV1"] == {"IPv4地址"}
    assert {"HTTP", "HTTPS", "FTP", "SMTP", "POP3", "邮件域"} <= result["SRV2"]
    assert result["SRV3"] == {"DNS", "DNS记录"}
    assert result["AP1"] == {"SSID", "无线认证"}
    disabled = dns.replace("<ENABLED>1", "<ENABLED>0")
    result = project(("server", [], xml + addr(7)), ("server", [], disabled))
    assert result["SRV1"] == {"IPv4地址"}
    assert result["SRV2"] == {"DNS记录"}
