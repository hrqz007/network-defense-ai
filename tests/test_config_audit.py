"""Synthetic Packet Tracer cases. No real engineering files or credentials."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.config_audit import analyze
from app.packet import Network


def interface(device, name, address, net, **extras):
    return {
        "device": device,
        "port": name,
        "address": address,
        "net": net,
        "helpers": [],
        "shutdown": False,
        "setting": "",
        "group": 0,
        "mode": "",
        **extras,
    }


def wire(a, b, pa, pb, ma="", mb=""):
    return {"a": a, "b": b, "pa": pa, "pb": pb, "ma": ma, "mb": mb, "media": "铜缆"}


def project(**signals):
    return {
        "version": "9.0.1.0858",
        "skipped": 0,
        "other": 0,
        "devices": [
            {"id": k, "kind": kind, "features": [], "vlans": []}
            for k, kind in [
                ("PC1", "终端"),
                ("SW1", "交换机"),
                ("SW2", "三层交换机"),
                ("R1", "路由器"),
                ("R2", "路由器"),
            ]
        ],
        "cables": [
            wire("PC1", "SW1", "FastEthernet0", "FastEthernet0/1", mb="VLAN 30"),
            wire(
                "SW1",
                "SW2",
                "GigabitEthernet0/1",
                "GigabitEthernet0/2",
                "Trunk",
                "Trunk",
            ),
            wire("R1", "R2", "Serial0/1", "Serial0/2"),
        ],
        "signals": signals,
    }


def host(**extras):
    return {
        "device": "PC1",
        "address": "IP1",
        "net": "N1/28",
        "gateway": "IP2",
        "gatewayOK": True,
        "dhcp": False,
        **extras,
    }


def codes(data):
    return {x["rule"] for x in analyze(Network.model_validate(data))["findings"]}


def test_cidr_overlap_gateway_and_duplicate_checks():
    sample = project(
        hosts=[host(gatewayOK=False)],
        ports=[interface("SW2", "Vlan30", "IP1", "N2/24", virtual=["IP2"])],
        overlaps=[{"a": "N1/28", "b": "N2/24"}],
    )
    assert codes(sample) >= {"IP-03", "IP-04", "IP-05"}
    result = analyze(Network.model_validate(sample))
    assert result["segments"][0]["virtual"] == ["IP2"]
    assert result["segments"][0]["vlan"] == result["hosts"][0]["vlan"] == 30
    assert result["segments"][0]["capacity"] == 254
    sample["signals"]["ports"][0].update(isolated=True)
    assert codes(sample) == {"IP-03"}


def test_unknown_mask_is_not_proof_of_a_wrong_gateway():
    data = project(hosts=[host(badMask=True, gatewayOK=False)])
    assert codes(data) == {"IP-02"}
    data["signals"]["hosts"][0]["gateway"] = "IP1"
    assert codes(data) == {"IP-02", "IP-03"}


def test_ip_alias_equality_and_subnet_capacity():
    data = project(
        ports=[
            interface("SW2", "Vlan30", "IP2", "N1/28"),
            interface("R1", "Serial0/1", "IP4", "N2/31"),
            interface("R2", "Serial0/2", "IP5", "N2/31"),
        ],
        hosts=[host()],
    )
    assert not codes(data)
    result = analyze(Network.model_validate(data))
    assert [s["capacity"] for s in result["segments"]] == [14, 2, 2]
    assert result["segments"][0]["observed"] == 2


def test_vlan_cut_rechecks_parallel_link():
    sample = project(
        hosts=[host()],
        ports=[interface("SW2", "Vlan30", "IP2", "N1/28")],
        switchports=[
            {
                "device": "SW1",
                "port": "GigabitEthernet0/1",
                "allowed": "1,20-29",
                "native": 10,
            },
            {
                "device": "SW2",
                "port": "GigabitEthernet0/2",
                "allowed": "all",
                "native": 11,
            },
        ],
    )
    assert codes(sample) >= {"L2-01", "L2-03", "L2-04"}
    sample["cables"].append(
        wire("SW1", "SW2", "GigabitEthernet0/3", "GigabitEthernet0/3")
    )
    assert "L2-04" not in codes(sample)


def test_ospf_areas_and_default_route_evidence():
    data = project(
        ports=[
            interface("R1", "Serial0/1", "IP3", "N1/30"),
            interface("R2", "Serial0/2", "IP4", "N1/30"),
        ],
        speakers=[
            {
                "device": d,
                "protocol": "OSPF",
                "ports": [f"Serial0/{n}"],
                "nets": ["N1/30"],
                "area": n,
            }
            for d, n in [("R1", 1), ("R2", 2)]
        ],
        routes=[
            {
                "device": "R1",
                "net": "default",
                "hop": "IP4",
                "port": "",
                "direct": ["Serial0/1"],
            },
            {
                "device": "R2",
                "net": "default",
                "hop": "IP3",
                "port": "",
                "direct": ["Serial0/2"],
            },
        ],
    )
    assert codes(data) == {"RT-07", "RT-10"}
    data["signals"]["speakers"][1]["area"] = 1
    data["signals"]["routes"][0]["net"] = "N3/24"
    assert "RT-07" not in codes(data)  # Different destinations.
    data["signals"]["routes"][1]["net"] = "N3/24"
    (risk,) = analyze(Network.model_validate(data))["findings"]
    assert (
        risk["rule"] == "RT-07" and risk["level"] == "风险" and "N3/24" in risk["title"]
    )
    data["signals"]["routes"][1]["distance"] = 255
    assert "RT-07" not in codes(data)
    data["signals"]["routes"][1]["distance"] = 1
    data["cables"][-1]["pa"] = "Serial1/0"
    assert "RT-07" not in codes(data)
    data["signals"]["routes"][0]["hop"] = "IP3"
    assert codes(data) == {"RT-02"}


def test_recursive_and_inactive_routes():
    data = project(
        ports=[interface("R1", "Serial0/1", "IP3", "N1/30", shutdown=True)],
        routes=[
            {
                "device": "R1",
                "net": "N2/24",
                "hop": "IP4",
                "port": "",
                "direct": ["Serial0/1"],
            },
            {
                "device": "R1",
                "net": "N3/24",
                "hop": "IP5",
                "port": "",
                "recursive": ["N2/24"],
            },
        ],
    )
    assert codes(data) == {"RT-03", "RT-04"}
    result = analyze(Network.model_validate(data))
    assert result["routes"][1]["status"] == "可能递归解析"
    assert all(z["level"] != "问题" for z in result["findings"])


@pytest.mark.parametrize(
    "signals",
    [
        {"hosts": [host(address="192.0.2.10")]},
        {"hosts": [host(device="PC8")]},
        {"speakers": [{"device": "R1", "protocol": "OSPF", "ports": ["secret"]}]},
        {"switchports": [{"device": "SW1", "port": "Ethernet0", "allowed": "20-10"}]},
        {
            "routes": [
                {
                    "device": "R1",
                    "net": "default",
                    "hop": "IP8",
                    "port": "Ethernet0",
                    "direct": ["Serial0/0"],
                }
            ]
        },
        {"overlaps": [{"a": "N1/24", "b": "N2/28"}]},
        {
            "checks": [
                {
                    "device": "SW10",
                    "nat": [],
                    "inside": [],
                    "outside": [],
                    "missingACL": False,
                    "complete": True,
                    "other": False,
                    "standby": [],
                }
            ]
        },
    ],
)
def test_reject_raw_or_dangling_references(signals):
    with pytest.raises(ValidationError):
        Network.model_validate(project(**signals))


def test_worker_projection_with_synthetic_ios_and_9x_references():
    root = Path(__file__).resolve().parents[1]
    if (
        not shutil.which("node")
        or not (root / "frontend/node_modules/esbuild").is_dir()
    ):
        pytest.skip(
            "Install the frontend dependencies for the Packet Tracer worker test."
        )
    # Bundle the real reader in memory. Only the allow-listed projection crosses the boundary.
    source = r"""
const transform=require('./frontend/node_modules/esbuild').buildSync({entryPoints:['frontend/src/packet.ts'],platform:'node',bundle:true,write:false,format:'cjs'});
const m={};new Function("module","exports",transform.outputFiles[0].text)(m,{});
const pcs='<MODULE><SLOT><MODULE><PORT><IP>192.0.2.6</IP><SUBNET>255.255.255.240</SUBNET><PORT_GATEWAY>192.0.2.1</PORT_GATEWAY><PORT_DHCP_ENABLE>false</PORT_DHCP_ENABLE></PORT></MODULE></SLOT></MODULE>';
const cli=["ip routing","interface Vlan30","ip address 192.0.2.2 255.255.255.0","standby 1 ip 192.0.2.1","!","interface GigabitEthernet0/1","switchport mode trunk","switchport trunk allowed vlan 10,30","switchport trunk allowed vlan remove 30","!","router ospf 1","network 192.0.2.0 0.0.0.255 area 2","!","ip route 0.0.0.0 0.0.0.0 192.0.2.3","username Student secret PRIVATELITERAL","end"];
const ids=["18446744073709551611","18446744073709551612"];
const xml='<PACKETTRACER5><VERSION>9.0.1.0858</VERSION><NETWORK><DEVICES><DEVICE><ENGINE><TYPE>pc</TYPE><SAVE_REF_ID>'+ids[0]+'</SAVE_REF_ID>'+pcs+'</ENGINE></DEVICE><DEVICE><ENGINE><TYPE>multilayerswitch</TYPE><SAVE_REF_ID>'+ids[1]+'</SAVE_REF_ID><RUNNINGCONFIG>'+cli.map(v=>"<LINE>"+v+"</LINE>").join("")+'</RUNNINGCONFIG></ENGINE></DEVICE></DEVICES><LINKS><LINK><TYPE>eCopper</TYPE><CABLE><FROM>'+ids[0]+'</FROM><TO>'+ids[1]+'</TO><PORT>FastEthernet0</PORT><PORT>GigabitEthernet0/1</PORT></CABLE></LINK></LINKS></NETWORK></PACKETTRACER5>';
const result=m.exports.readNetwork(xml);
process.stdout.write(JSON.stringify(result));
"""
    result = json.loads(
        subprocess.check_output(["node", "-e", source], cwd=root, timeout=20)
    )
    pkt = result["packet"]
    assert not any(
        x in json.dumps(pkt)
        for x in ("192.0.", "PRIVATELITERAL", "184467440", "auditMap")
    )
    net = Network.model_validate(pkt)
    assert net.signals.hosts[0].gateway == result["auditMap"]["ips"]["192.0.2.1"]
    assert net.signals.ports[0].net == result["auditMap"]["nets"]["192.0.2.0/24"]
    assert net.signals.speakers[0].area == 2 and net.signals.speakers[0].ports == [
        "Vlan30"
    ]
    assert net.signals.routes[0].net == "default" and net.signals.routes[0].direct == [
        "Vlan30"
    ]
    assert net.signals.switchports[0].allowed == "10"
    assert "IP-05" in codes(pkt)
