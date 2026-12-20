"""End-to-end static path rules. Fixtures contain only synthetic, pseudonymized data."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from pydantic import ValidationError
from test_config_audit import host, interface, project, wire
from test_network_review import make

from app.config_audit import analyze
from app.network_review import dhcp
from app.packet import Network


def check(data):
    result = analyze(Network.model_validate(data))
    return result["paths"][0], {f["rule"]: f for f in result["findings"]}


def scenario(**kw):
    data = project(
        hosts=[host(**kw)], ports=[interface("SW2", "Vlan30", "IP2", "N1/28", vlan=30)]
    )
    return data


def test_address_and_gateway_both_outside_candidate_vlan():
    data = scenario(gateway="IP9", gatewayOK=False, net="N3/28", gatewayNet="N4/28")
    path, items = check(data)
    assert path["hops"] == ["PC1", "SW1", "SW2"]
    assert path["port"] == "FastEthernet0/1" and path["vlan"] == 30
    assert path["status"] == "参数不符" and path["candidates"][0]["net"] == "N1/28"
    row = items["IP-03"]
    assert row["evidence"].count("不属于 N1/28") == 2
    assert all(v in row["evidence"] for v in ["IP9", "N4/28", "SW2 Vlan30", "Trunk"])
    assert "PATH-VLAN" not in items


def test_gateway_consistent_with_host_but_wrong_vlan():
    data = scenario(gateway="IP9", net="N3/28")
    row = check(data)[1]["PATH-VLAN"]
    assert row["level"] == "风险" and "IP9" in row["evidence"]
    data["signals"]["ports"].append(interface("SW1", "Vlan30", "IP8", "N3/28"))
    path, items = check(data)
    assert "PATH-VLAN" not in items
    assert "不同网段" in path["evidence"]


def test_multiple_adapters_do_not_inherit_a_single_access_port():
    data = scenario(gateway="IP9", gatewayOK=False)
    data["signals"]["hosts"].append(host(address="", net="", gateway="IP9", dhcp=True))
    path, rows = check(data)
    assert path["status"] == "多接口" and path["vlan"] is None
    assert rows["PATH-MULTI"]["level"] == "待验证" and "IP-03" not in rows


def test_trunk_block_and_alternative_path_and_shutdown():
    data = scenario()
    data["signals"]["switchports"] = [
        {
            "device": "SW1",
            "port": "GigabitEthernet0/1",
            "allowed": "1-20",
            "trunk": True,
        }
    ]
    path, rows = check(data)
    assert not path["candidates"] and "L2-04" in rows
    data["cables"].append(
        wire("SW1", "SW2", "GigabitEthernet0/8", "GigabitEthernet0/9", "Trunk", "Trunk")
    )
    path, rows = check(data)
    assert "L2-04" not in rows and "GigabitEthernet0/9" in path["links"][0]
    data["signals"]["switchports"].append(
        {"device": "SW2", "port": "GigabitEthernet0/9", "trunk": True, "shutdown": True}
    )
    assert not check(data)[0]["candidates"]


def test_unknown_uplink_and_routed_ports_do_not_prove_same_vlan():
    data = scenario(gateway="IP9", net="N3/28")
    data["cables"][1].update(ma="", mb="")
    path, rows = check(data)
    assert "PATH-VLAN" not in rows and "待核" in path["evidence"]
    data["signals"]["ports"].append(
        interface("SW1", "GigabitEthernet0/1", "IP5", "N5/24", setting="三层口")
    )
    assert not check(data)[0]["candidates"]


def test_lease_and_static_are_distinct_virtual_gateway_is_accepted():
    data = make()
    sig = data["signals"]
    sig["ports"][0]["virtual"] = ["IP9"]
    sig["hosts"] = [host(gateway="IP9", net="N1/24", address="IP6")]
    path, rows = check(data)
    assert path["pools"] == ["SRV1"] and "HSRP 虚拟地址" in path["evidence"]
    assert "中继指向" in rows["PATH-STATIC"]["evidence"]
    assert rows["PATH-STATIC"]["level"] == "待验证"
    sig["hosts"][0]["dhcp"] = True
    path, rows = check(data)
    assert "PATH-STATIC" not in rows and "需另查租约" in path["evidence"]
    sig["ports"][0]["helpers"] = ["IP7"]
    assert not check(data)[0]["pools"]
    sig["ports"][0]["helpers"] = ["IP2"]
    sig["pools"][0]["enabled"] = False
    assert not check(data)[0]["pools"]


@pytest.mark.parametrize(
    "patch",
    [
        {"gatewayNet": "192.0.2.0/28"},
        {"gatewayNet": "N2/27"},
        {"excludedBy": ["SW9"]},
        {"excludedBy": ["SW1", "SW1"]},
    ],
)
def test_reject_raw_or_inconsistent_relations(patch):
    with pytest.raises(ValidationError):
        Network.model_validate(scenario(**patch))


def test_browser_to_review_static_exclusion_snooping_and_multiple_interfaces():
    root = Path(__file__).resolve().parents[1]
    if (
        not shutil.which("node")
        or not (root / "frontend/node_modules/esbuild").is_dir()
    ):
        pytest.skip("Install frontend dependencies to test IOS parsing.")
    source = r"""
const build=require('./frontend/node_modules/esbuild').buildSync({entryPoints:['frontend/src/packet.ts'],platform:'node',bundle:true,write:false,format:'cjs'});
const m={};new Function("module","exports",build.outputFiles[0].text)(m,{});
const adapter=(ip,dhcp)=>'<PORT><PORT_DHCP_ENABLE>'+dhcp+'</PORT_DHCP_ENABLE><IP>'+ip+'</IP><SUBNET>255.255.255.0</SUBNET></PORT>'
const devs=[
 ['pc',[], '<GATEWAY>192.0.2.1</GATEWAY><MODULE>'+adapter('192.0.2.5',false)+'</MODULE>'],
 ['switch',['interface FastEthernet0/1','switchport access vlan 44','interface FastEthernet0/2','ip dhcp snooping trust','switchport mode trunk','switchport trunk allowed vlan 44','end'],''],
 ['multilayerswitch',['ip dhcp excluded-address 192.0.2.3 192.0.2.8','ip dhcp pool PRIVATE','network 192.0.2.0 255.255.255.0','default-router 192.0.2.1','!','interface Vlan44','ip address 192.0.2.1 255.255.255.0','interface FastEthernet0/5','switchport mode trunk','end'],''],
 ['pda',[],'<GATEWAY>192.0.2.1</GATEWAY><MODULE>'+adapter('',true)+adapter('198.51.100.3',true)+'</MODULE>'],
 ['printer',[],'<GATEWAY>203.0.113.3</GATEWAY><MODULE>'+adapter('198.51.100.7',false)+'</MODULE>']
].map(([kind,lines,xml],idx)=>'<DEVICE><ENGINE><TYPE>'+kind+'</TYPE><SAVE_REF_ID>'+(idx+1)+'</SAVE_REF_ID><RUNNINGCONFIG>'+lines.map(l=>'<LINE>'+l+'</LINE>').join('')+'</RUNNINGCONFIG>'+xml+'</ENGINE></DEVICE>');
const links=[[1,2,'0','0/1'],[2,3,'0/2','0/5']].map(([a,b,pa,pb])=>'<LINK><TYPE>eCopper</TYPE><CABLE><FROM>'+a+'</FROM><TO>'+b+'</TO><PORT>FastEthernet'+pa+'</PORT><PORT>FastEthernet'+pb+'</PORT></CABLE></LINK>');
const xml='<PACKETTRACER5><VERSION>6.3.0.0009</VERSION><NETWORK><DEVICES>'+devs.join('')+'</DEVICES><LINKS>'+links.join('')+'</LINKS></NETWORK></PACKETTRACER5>';
process.stdout.write(JSON.stringify(m.exports.readNetwork(xml).packet))
"""
    raw = subprocess.check_output(["node", "-e", source], cwd=root, timeout=20)
    assert not any(v in raw for v in [b"192.0.2.", b"198.51.", b"203.0.", b"PRIVATE"])
    payload = json.loads(raw)
    net = Network.model_validate(payload)
    assert net.signals.hosts[0].excludedBy == ["SW2"]
    assert all(not x.gateway for x in net.signals.hosts if x.device == "PC2")
    assert net.signals.hosts[-1].gatewayNet != net.signals.hosts[-1].net
    branch, rows = check(payload)
    assert "排除范围" in rows["PATH-STATIC"]["evidence"]
    assert "Trunk" in branch["links"][0]
    assert any(
        x.trunk and x.allowed == "44"
        for x in net.signals.switchports
        if x.device == "SW1"
    )
    assert "不能当作 DHCP 租约" in dhcp(net, {})[0]["evidence"]
