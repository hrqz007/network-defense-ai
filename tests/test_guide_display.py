"""Exercise the shared TypeScript command renderer with real backend results."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from app import project_guide as guide

FRONTEND = Path(__file__).resolve().parents[1] / "frontend"


def run_node(test, **data):
    if not shutil.which("node") or not (FRONTEND / "node_modules/esbuild").is_dir():
        pytest.skip("Requires the frontend build dependencies.")
    source = r"""
const assert = require("node:assert/strict");
const {outputFiles} = require("esbuild").buildSync({
  entryPoints:["src/guideDisplay.ts"], platform:"node",bundle:true,format:"cjs",write:false
});
const mod={exports:{}};
new Function("module",outputFiles[0].text)(mod);
const {guideAddresses, guideText, mentionedAddresses, displayBlocks, startMode, mainPoint}=mod.exports;
const data=JSON.parse(require("node:fs").readFileSync(0,"utf8"));
"""
    subprocess.run(
        ["node", "-e", source + test],
        input=json.dumps(data).encode(),
        cwd=FRONTEND,
        check=True,
        timeout=25,
    )


def test_relay_ping_is_rendered_only_from_this_turn_and_never_added_to_summary():
    context = """Packet Tracer 9.0.1.0858
本轮主要设备 SW3
SW3 三层交换机 核心层 三层转发 Trunk
直连端口
SW2 FastEthernet0/3 Trunk — SW3 FastEthernet0/3 Trunk 铜缆
接口摘录
SW3 Vlan30 IP40 N8/24 虚拟网关 IP27 DHCP 中继 IP6
地址和服务配置
SRV4 中继目标地址匹配 IP6 Vlan30 N8/24 已读池中未匹配此网段的可用池，请在目标上核实"""
    reply = guide.guidance(
        json.dumps({"answer": "请检查地址池。"}),
        "",
        "",
        "请复核 SW3 Vlan30 的中继目标。",
        context,
    )
    run_node(
        r"""
const {context,reply}=data;
const initial=JSON.stringify(reply);
const map={IP6:"192.0.2.6",IP27:"198.51.100.254","N8/24":"198.51.100.0/24",IP99:"203.0.113.8"};
const local=guideAddresses(mentionedAddresses(context),map);
assert.equal(local.IP99,undefined);
assert.match(guideText(reply.brief,local),/SRV4/);
assert.match(guideText(reply.nextStep,local),/Services → DHCP.*198\.51\.100\.0\/24/);
assert.equal(guideText("IP6 → IP99、IP60、XIP6、IP6x、N8/24",local),
    "192.0.2.6 → IP99、IP60、XIP6、IP6x、198.51.100.0/24");
const original=["show ip interface brief","show ip route"];
function lines(addresses){
  const {blocks,withheld}=displayBlocks(reply.diagnostics,addresses,true);
  assert(!withheld && blocks.length===1 && blocks[0].device==="SW3");
  return blocks[0].commands;
}
assert.deepEqual(lines(local),[...original,"ping 192.0.2.6"]);
assert.deepEqual(lines({}),original);
assert.deepEqual(lines(guideAddresses(mentionedAddresses("另一轮只有 IP27"),map)),original);
assert.deepEqual(lines(guideAddresses(mentionedAddresses(context),undefined)),original);
assert.equal(initial,JSON.stringify(reply));
assert(!initial.includes("192.0.2.6") && !initial.includes("198.51.100.0"));
""",
        context=context,
        reply=reply,
    )


def test_invalid_ledger_entries_and_non_host_ping_targets_are_not_copied():
    run_node(
        r"""
const ledger=Object.assign(Object.create({IP2:"203.0.113.1"}),{
  IP3:"1.02.3.4", IP4:"10.1.2.256", IP5:"10.1.2.3\nshow ip route", IP6:["10.0.0.1"],
  "N8/24":"198.51.100.0/25","N9/33":"192.0.2.0/33","N7/24":"192.0.2.0/24/1",
  IP7:"192.0.2.7", IP8:"192.0.2.8", IP0:"10.0.0.1"
});
const clean=guideAddresses(["IP2","IP3","IP4","IP5","IP6","IP7","IP0","N8/24","N9/33","N7/24"],ledger);
assert.deepEqual(clean,{IP7:"192.0.2.7"});
const check={device:"SW3",commands:["show ip route"],pingTarget:"IP7"};
for(const value of ["0.0.0.0","127.0.0.1","224.0.0.5","255.255.255.255","10.0.0.6\nshow vlan brief"]){
  assert.deepEqual(displayBlocks([check],{IP7:value},true).blocks[0].commands,["show ip route"]);
}
const applied={...check,commands:["show ip route","ping 192.0.2.7"]};
assert.deepEqual(displayBlocks([applied],clean,true).blocks[0].commands,applied.commands);
const writes={...check,commands:["enable","configure terminal","interface Fa0/2","switchport access vlan 10","end"]};
assert.deepEqual(displayBlocks([writes],clean,false).blocks[0].commands,writes.commands);
"""
    )


def test_never_copy_a_partial_aggregate_or_use_an_alias_as_a_parameter():
    run_node(
        r"""
const ok={device:"SW2",commands:["enable","configure terminal","interface range Fa0/1 - 2","channel-group 1 mode active","end"]};
const local={IP6:"192.0.2.6","N8/24":"198.51.100.0/24"};
for(const value of [
    "interface <接口>","interface Gi0/X","switchport access vlan [ID]",
    "ip address 192.0.2.X 255.255.255.0","ip helper-address IP6",
    "ip route N8/24 255.255.255.0 IP6","ip address 300.0.0.2 255.255.255.0",
    "ip helper-address SERVER_IP","ip route 0.0.0.0 0.0.0.0 NEXT_HOP",
    "ip address 192.0.2.1 MASK","ip address 192.0.2.8","switchport access vlan 4095",
    "switchport access vlan VLAN_ID","ip route 0.0.0.0 0.0.0.0","vlan 30-20",
    "ip address 300.10.0.1.1 255.0.0.0","show ip route","interface Gx/0/0",
    "no ip route 0.0.0.0 0.0.0.0 192.0.2.1","ip address 192.0.2.3 255.0.255.0",
    "ip address 192.0.2.255 255.255.255.0","ip route 192.0.2.1 255.255.255.0 192.0.2.1",
    "ip route 192.0.2.0 0.0.0.255 192.0.2.1","ip route 0.0.0.0 0.0.0.0 127.0.0.1",
    "ip route 0.0.0.0 0.0.0.0 192.0.2.1 255","ip helper-address 0.0.0.0",
    "vlan TODO","switchport access vlan","interface","ip address","channel-group",
    "interface …","ip helper-address {服务器}","ip helper-address 192.0.2.6\nend"
]){
  const other={device:"SW3",commands:["enable","configure terminal",value,"channel-group 1 mode active","end"]};
  const result=displayBlocks([ok,other],local,false);
  assert(result.withheld && !result.blocks.length,value);
}
const pair=displayBlocks([ok,{...ok,device:"SW3"}],local,false);
assert(!pair.withheld && pair.blocks.length===2);
assert.equal(pair.blocks[0].commands.join("\n"),ok.commands.join("\n"));
const read={device:"SW2",commands:["show ip interface brief","show ip route"]};
const rest=displayBlocks([read,{device:"SW3",commands:["ping <网关>"]}],local,true);
assert(rest.withheld);
assert.deepEqual(rest.blocks,[read]);
for(const cmd of ["ping $IP","configure terminal","interface Fa0/2","switchport access vlan 30","no shutdown","reload"]){
  const response=displayBlocks([{device:"SW2",commands:["show ip route",cmd]}],local,true);
  assert(response.withheld && !response.blocks.length,cmd);
}
for(const broken of [null,{commands:null},{commands:"show ip route"},{commands:["show ip route",null]}]){
  assert(displayBlocks([broken],local,true).withheld);
}
"""
    )


def test_supported_direct_commands_and_paired_lacp_remain_unchanged():
    run_node(
        r"""
for (const lines of [
  ["ip route 8.8.8.0 255.255.255.0 202.1.1.2","ip route 198.51.100.0 255.255.255.0 Serial0/1/0 192.0.2.1 150"],
  ["interface loopback0","ip address 192.0.2.255 255.255.255.255"],
  ["interface GigabitEthernet0/1.10","encapsulation dot1q 10","ip address 10.1.2.1 255.255.255.0","no shutdown"],
  ["ip route 0.0.0.0 0.0.0.0 192.0.2.1","ip route 198.51.100.0 255.255.255.0 Serial0/1/0"],
  ["interface vlan 30","ip helper-address 192.0.2.1","standby 30 ip 198.51.100.254"],
  ["interface Gi0/0","ip address dhcp","no shutdown"],
  ["ip default-gateway 192.0.2.1"],
  ["ip routing","router ospf 1","network 192.0.2.0 0.0.0.255 area 0"],
  ["vlan 10,20-22","exit","interface Fa0/4","switchport mode access","switchport access vlan 10"],
  ["interface range FastEthernet0/1 - 2","switchport mode trunk","channel-group 1 mode active","exit",
   "interface Port-channel1","switchport trunk native vlan 10","switchport trunk allowed vlan add 10,20"]
]){
  const block={device:"SW1",commands:["enable","configure terminal",...lines,"end"]};
  const response=displayBlocks([block],{},false);
  assert(!response.withheld,lines.join("\n"));
  assert.deepEqual(response.blocks,[block]);
}
const statuses={device:"R1", commands:data.checks};
assert.deepEqual(displayBlocks([statuses],{},true).blocks,[statuses]);
""",
        checks=sorted(
            guide.COMMON | guide.SWITCH | guide.ROUTING | guide.NAT | guide.PC
        )
        + [
            "ping 192.0.2.1",
            "traceroute 192.0.2.1",
            "tracert 198.51.100.1",
            "nslookup office.test",
        ],
    )


def test_mode_and_summary_do_not_crop_commands_or_conditions():
    run_node(
        r"""
for(const command of ["enable","en"]) assert.match(startMode([command]),/>/);
for(const command of ["show vlan brief","show ip route","traceroute 192.0.2.1","configure terminal","conf t"])
  assert.match(startMode([command]),/#/);
for(const command of ["ipconfig /all","arp -a","tracert 192.0.2.1","nslookup office.test"])
  assert.match(startMode([command]),/电脑/);
assert.match(startMode(["interface Fa0/3"]),/全局/);
assert.match(startMode(["ping 192.0.2.8"],"PC9"),/电脑/);
assert.match(startMode(["ping 192.0.2.8"],"R1"),/#/);
assert.equal(mainPoint("已配置中继。请检查地址池。"),"已配置中继。");
const concise="先在 SRV4 检查地址池。";
assert.equal(mainPoint("结论："+concise+"\n"+"检查".repeat(90)),concise);
assert.equal(mainPoint("若"+"两端都没有更具体的路由".repeat(15)+"，才有环路风险。"),"");
assert.equal(mainPoint("下一步：在 SW3 运行 show ip route"),"在 SW3 运行 show ip route");
"""
    )
