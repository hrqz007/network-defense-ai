"""Graph analysis and the privacy boundary shared by the portable and web UI."""

import shutil
import subprocess
from pathlib import Path

import pytest


def run_node(checks: str) -> None:
    frontend = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (frontend / "node_modules/esbuild").is_dir():
        pytest.skip("Requires the frontend build dependencies.")
    helpers = r"""
const assert = require("node:assert/strict");
const {outputFiles} = require("esbuild").buildSync({
  stdin:{contents:'export * from "./src/topologyEvidence";export * from "./src/guideContext";',resolveDir:process.cwd()},
  platform:"node",bundle:true,format:"cjs",write:false
});
const mod = {exports:{}};
new Function("module", outputFiles[0].text)(mod);
const {topologyEvidence,physicalPath,guideSelection,compareTopology} = mod.exports;
const device = id=>({id,kind:id.startsWith("SW")?"交换机":"终端",features:[],vlans:[]});
const wire = (a,b,pa="Gi0/1",pb="Gi0/1",ma="",mb="")=>({a,b,pa,pb,ma,mb,media:"铜缆"});
const make = (...cables)=>({
  version:"9.0",devices:[...new Set(cables.flatMap(c=>[c.a,c.b]))].map(device),
  cables,signals:{ports:[],switchports:[]}
});
"""
    subprocess.run(
        ["node", "-e", helpers + checks], cwd=frontend, check=True, timeout=25
    )


def test_layering_and_paths_only_use_distinct_wired_branches():
    run_node(
        r"""
const p = make(
  wire("SW1","SW2"),wire("SW1","SW3"),
  wire("SW2","SW4"),wire("SW2","SW5"),wire("SW3","SW6"),wire("SW3","SW7"),
  wire("SW4","PC1"),wire("SW5","AP1"),wire("SW6","PC2"),wire("SW7","PC3"),
  wire("SW8","SW9"),wire("SW8","SW9"),wire("SW9","PC4"),wire("SW10","PC4"),
);
const {roles} = topologyEvidence({packet:p});
assert.equal(roles.SW1,"核心层");
assert.equal(roles.SW2,"汇聚层");
assert.equal(roles.SW4,"接入层");
assert.equal(roles.SW8,"待核实");
assert.deepEqual(physicalPath(p,["PC1","PC3"]),["PC1","SW4","SW2","SW1","SW3","SW7","PC3"]);
for(const pair of [["SW8","SW10"],["PC3","SW9"],["SW1","SW1"],["PC3"],["PC1","PC2","PC3"],["SW1","SW99"]])
  assert.deepEqual(physicalPath(p,pair),[]);
"""
    )


def test_cable_policies_aggregation_and_evidence_precedence():
    run_node(
        r"""
const p=make(wire("SW1","SW2","Gi0/1","Gi0/1","Trunk","Trunk"),wire("SW1","SW2","Gi0/2","Gi0/2","Trunk","Trunk"),wire("SW2","PC1"));
p.signals.ports=[
  {device:"SW1",port:"Gi0/1",group:1,mode:"passive"},
  {device:"SW2",port:"Gi0/1",group:9,mode:"active"},
  {device:"SW1",port:"Gi0/2",group:2,mode:"passive"},
  {device:"SW2",port:"Gi0/2",group:10,mode:"passive"}
];
p.signals.switchports=[
  {device:"SW1",port:"Port-channel1",trunk:true,native:10},
  {device:"SW2",port:"Port-channel9",trunk:true,native:20}
];
const review={rule:"L2-01",title:"本征不同",level:"风险",devices:["SW1","SW2"],
  evidence:"SW1 Gi0/1 ↔ SW2 Gi0/1",verify:"对照两端",ref:"E5",origin:"配置检查"};
const v=topologyEvidence({packet:p,findings:[review]});
assert.deepEqual(v.cableIssues,{0:"风险",1:"问题"});
assert.equal(v.findings.filter(f=>f.rule==="L2-01").length,1);
assert.equal(v.findings.find(f=>f.ref==="E5").cableIndex,0);
assert.equal(v.findings[0].rule,"AGG-MODE");
assert.equal(v.issues.SW2,"问题");
const summary=guideSelection({packet:p},["SW2","SW1"],"配置链路聚合",1);
assert.match(summary,/本轮主要设备 SW2 SW1/);
assert(summary.indexOf("SW1 Gi0/2 Trunk")<summary.indexOf("SW1 Gi0/1 Trunk"));
assert.match(summary,/SW2 Gi0\/2 channel-group 10 mode passive/);
assert.match(summary,/聚合模式无法协商/);
p.signals.ports[3].mode="active";
p.signals.switchports[1].native=10;
assert.equal(topologyEvidence({packet:p}).findings.length,0);
const ambiguous=topologyEvidence({packet:p,findings:[{...review,evidence:"SW1 ↔ SW2"}]});
assert.deepEqual(ambiguous.cableIssues,{});
"""
    )


def test_incomplete_simulation_never_means_failure_or_unrelated_faults():
    run_node(
        r"""
const packet=make(wire("SW1","PC1"),wire("SW1","PC2"),wire("SW1","SW2"));
packet.signals.speakers=[{device:"SW1",protocol:"OSPF",area:0,ports:["Gi0/1"]}];
packet.simulation={state:"completed",limited:true,dhcp:{sample:[
  {device:"PC1",status:"incomplete"},{device:"PC2",status:"verified",server:"SW2",dora:true}
]},routes:[{device:"SW1",ospf:0}],diagnostics:[{device:"SW2",issue:"unsupported-option"}]};
const v=topologyEvidence({packet});
assert.deepEqual(v.issues,{PC1:"待验证",PC2:"通过",SW1:"待验证"});
packet.simulation={state:"unsupported"};
assert.deepEqual(topologyEvidence({packet}).issues,{});
const overview={cards:[{topic:"cut",title:"SW1 的中断影响",risk:true,devices:["SW1","PC1","PC2"]}]};
assert.deepEqual(topologyEvidence({packet,overview}).issues,{SW1:"风险"});
packet.signals.hosts=[{device:"PC1",net:"N1/24",address:"IP1",gateway:"IP2",gatewayOK:false,dhcp:false}];
packet.signals.pools=[{device:"SW2",type:"Server",enabled:false,rangeOK:false,collision:true}];
assert.deepEqual(topologyEvidence({packet}).issues,{PC1:"问题"});
"""
    )


def test_selection_traces_gateway_relay_and_lease_without_private_text():
    run_node(
        r"""
const packet=make(wire("SW8","SW7","FastEthernet0/1","FastEthernet0/3","Trunk","Trunk"),
  wire("SW8","PC9","Fa0/2","Fa0","VLAN 10"),wire("SW7","SW2"),wire("SW2","SRV4"),wire("SW7","SW99"));
packet.signals.hosts=[{device:"PC9",gateway:"IP7",dhcp:true}];
packet.signals.ports=[
 {device:"SW2",port:"Vlan10",net:"N2/24",address:"IP25",virtual:["IP7"],helpers:["IP6"]},
 {device:"SRV4",port:"Server",address:"IP6"},
 {device:"SW7",port:"Gi0/9",group:2,mode:"on"},
 {device:"SW8",port:"Fa0/2",address:"10.2.1.1",net:"10.2.1.0/24",setting:"private"},
 {device:"SW8",port:"secret",address:"private"}
];
packet.signals.checks=[{device:"SW2",standby:[{port:"Vlan10",group:10,vip:"IP7",priority:120}]}];
packet.signals.pools=[{device:"SRV4",type:"Server",net:"N2/24",gateway:"IP7",enabled:true}];
packet.simulation={state:"completed",dhcp:{sample:[{device:"PC9",status:"verified",dora:true,server:"SRV4"}]}};
const project={packet,names:{SW8:"候诊区"},text:"private",local:["ip address 10.2.1.1"],images:["secret"],
 findings:[{rule:"RT-09",title:"private",evidence:"secret",level:"风险",devices:["SW8"],ref:"E9"}]};
const msg=guideSelection(project,["SW8"],"怎么验证");
assert.match(msg,/SW8 FastEthernet0\/1 Trunk — SW7 FastEthernet0\/3 Trunk 铜缆/);
assert.match(msg,/SW2 Vlan10 N2\/24 IP25 终端网关候选 IP7 DHCP 中继 IP6/);
assert.match(msg,/SW2 HSRP Vlan10 组 10 IP7/);
assert.match(msg,/SRV4 DHCP 池 开启 N2\/24 网关 IP7/);
assert.match(msg,/PC9 DHCP 绑定一致 SRV4 完成四步交换/);
assert.match(msg,/直连接口网段不同 E9/);
assert.doesNotMatch(msg,/候诊区|private|secret|10\.2\.1|channel-group|SW99/);
assert.equal(guideSelection(project,[],""),"");
assert.equal(guideSelection(project,["SW999"],""),"");
assert.equal(guideSelection(project,["SW8"],"",999),"");
assert.match(guideSelection(project,["PC9","SRV4"],""),/有线候选路径 PC9 → SW8 → SW7 → SW2 → SRV4/);
"""
    )


def test_specific_vlan_keeps_both_interfaces_and_relay_target_in_large_projects():
    run_node(
        r"""
const packet=make(wire("SW2","SW3"),wire("SW2","SRV4"));
packet.signals.checks=[];
for(const device of ["SW2","SW3"]){
  const standby=[];
  for(let i=1;i<=48;i++){
    const port="Vlan"+i, vip="IP"+(100+i);
    packet.signals.ports.push({device,port,net:"N"+i+"/24",virtual:[vip],helpers:["IP6"]});
    standby.push({port,group:i,vip,priority:100});
  }
  packet.signals.checks.push({device,standby});
}
packet.signals.ports.push({device:"SRV4",port:"Server",address:"IP6"});
packet.signals.pools=[{device:"SRV4",type:"Server",net:"N3/24",enabled:true}];
const context=()=>guideSelection({packet},["SW2","SW3"],"请对照 VLAN 30 的中继目标");
const msg=context();
assert(msg.length<=6000);
for(const id of ["SW2","SW3"]){
  assert(msg.includes(id+" Vlan30 N30/24 虚拟网关 IP130 DHCP 中继 IP6"));
  assert(msg.includes(id+" HSRP Vlan30 组 30 IP130"));
}
assert.match(msg,/SRV4 中继目标地址匹配 IP6 Vlan30 N30\/24 已读池中未匹配此网段的可用池/);
packet.signals.pools[0].net="N30/24";
assert.match(context(),/匹配池配置，仍需复核租约/);
"""
    )


def test_comparison_requires_stable_identity_and_corroborating_connection():
    run_node(
        r"""
const before={packet:make(wire("SW1","PC1","Gi0/1","Fa0","VLAN 5")),names:{SW1:"东区",PC1:"工作站"}};
const after={packet:make(wire("PC2","SW3","Fa0","Gi0/1","","VLAN 5")),names:{SW3:"东区",PC2:"工作站"}};
before.packet.signals.ports=[{device:"SW1",port:"Vlan5",address:"IP3",net:"N3/24"}];
after.packet.signals.ports=[{device:"SW3",port:"Vlan5",address:"IP1",net:"N1/24"}];
assert.deepEqual(compareTopology(before,after),{matched:2,ambiguous:0,changes:[]});
after.packet.cables[0].mb="VLAN 10";
const changes=compareTopology(before,after).changes;
assert.equal(changes.length,1);
assert.equal(changes[0].device,"SW3");
assert.equal(changes[0].before,"SW1");
assert.match(changes[0].detail,/VLAN 5.*VLAN 10/);
assert.equal(compareTopology({packet:before.packet},after).matched,0);
after.packet.devices.push(device("PC3"));
after.names.PC3="工作站";
assert.deepEqual(compareTopology(before,after),{matched:0,ambiguous:3,changes:[]});
"""
    )
