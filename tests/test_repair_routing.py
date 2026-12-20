"""Offline checks for the browser-only, project-bound routing commands."""

import shutil
import subprocess
from pathlib import Path

import pytest


def run(script):
    root = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (root / "node_modules/esbuild").is_dir():
        pytest.skip("requires Node and installed frontend dependencies")
    setup = r"""
const assert=require('node:assert/strict');
const m={exports:{}};
new Function("module",require("esbuild").buildSync({
 stdin:{contents:'export * from "./src/repairCommands";export * from "./src/repairRouting";export * from "./src/packetReading";export * from "./src/riskRemedy"',resolveDir:process.cwd()},
 platform:"node",format:"cjs",bundle:true,write:false
}).outputFiles[0].text)(m);
const {rememberReading,routingChoices,riskRemedy}=m.exports;
const R=(device,net,hop,port)=>({device,net,hop,port:"",distance:1,direct:[port],misaligned:false});
const P=(device,port,address,net)=>({device,port,address,net,shutdown:false,helpers:[]});
const fa="FastEthernet0/0",fa1="FastEthernet0/1",wan="Serial0/1/0";
const raw={IP1:"192.0.2.1",IP2:"192.0.2.2",IP3:"10.8.0.1",IP4:"198.51.100.1",IP5:"198.51.100.2",IP6:"172.16.2.4",IP7:"172.16.2.252",IP8:"10.8.0.5",
 "N1/30":"192.0.2.0/30","N2/24":"10.8.0.0/24","N3/30":"198.51.100.0/30","N4/24":"172.16.2.0/24"};
const p={devices:["R1","SW5","R2","PC1","SRV1"].map(id=>({id,kind:id.startsWith("R")?"路由器":id==="SW5"?"三层交换机":id==="SRV1"?"服务器":"终端",features:["三层转发"]})),
 cables:[{a:"R1",b:"SW5",pa:fa,pb:fa1},{a:"R2",b:"R1",pa:wan,pb:wan}]};
const s=p.signals={omitted:0,pools:[],speakers:[],ports:[
 P("R1",fa,"IP1","N1/30"),P("SW5",fa1,"IP2","N1/30"),{...P("SW5","Vlan8","IP3","N2/24"),vlan:8},
 P("R1",wan,"IP4","N3/30"),P("R2",wan,"IP5","N3/30")],
 routes:[R("R1","default","IP2",fa),R("SW5","default","IP1",fa1),R("R2","default","IP4",wan)],
 hosts:[{device:"PC1",net:"N2/24",address:"IP8",gateway:"IP3",gatewayOK:true}],
 checks:["SW5","R1","R2"].map(device=>({device,complete:true,nat:[],inside:[],outside:[]}))};
const old="ip route 0.0.0.0 0.0.0.0 ";
const reading={R1:[old+raw.IP2],SW5:[old+raw.IP1],R2:[old+raw.IP4]};
rememberReading({packet:p,reading});
const mutual=()=>riskRemedy({packet:p},["R1"]);
const choices=(plan=mutual(),addresses=raw)=>{
 const out=routingChoices(p,plan,addresses);
 assert.deepEqual(m.exports.optionsFor(p,plan,addresses),out);
 return out;
};
"""
    subprocess.run(
        ["node", "-"],
        input=setup + script,
        cwd=root,
        check=True,
        text=True,
        encoding="utf-8",
        timeout=25,
    )


def test_default_loop_cannot_move_to_other_reciprocal_peer():
    run(r"""
s.egress=[{device:"R1",outside:wan,peer:"R2"}];
const before=JSON.stringify(p);
const options=choices();
assert.equal(options.length,1);
assert.deepEqual(options[0].blocks,[{device:"R1",commands:[
 "enable","configure terminal","ip route 10.8.0.0 255.255.255.0 192.0.2.2",
 "no ip route 0.0.0.0 0.0.0.0 192.0.2.2","end"]}]);
assert.deepEqual(options[0].verify.map(x=>x.device),["R1","SW5"]);
assert.ok(!JSON.stringify(options).includes(raw.IP5));
assert.equal(JSON.stringify(p),before);
""")


def test_no_default_replacement_from_missing_ambiguous_or_stale_evidence():
    run(r"""
const plan=mutual();
const held=()=>assert.deepEqual(choices(plan),[]);
for(const value of [undefined,"192.0.2.256","192.0.2.0","192.0.2.3","192.0.2.2\nexit","192.0.2.2;end","192.0.2.12"]){
 assert.deepEqual(choices(plan,{...raw,IP2:value}),[]);
}
assert.deepEqual(choices(plan,{}),[]);
assert.deepEqual(choices(plan,{...raw,"N2/24":"10.8.0.0/16"}),[]);
reading.R1[0]+=" track 2";held();reading.R1=[old+raw.IP2];
s.routes[0].distance=2;held();s.routes[0].distance=1;
s.speakers=[{device:"R1",protocol:"RIP"}];held();s.speakers=[];
s.routes.push(R("R1","default","IP5",wan));held();s.routes.pop();
s.ports[2].shutdown=true;held();s.ports[2].shutdown=false;
s.hosts=[];held();
""")


def test_helper_changes_only_on_the_evidenced_client_interface():
    run(r"""
const svr={device:"SRV1",address:"IP6",net:"N4/24",gatewayOK:true,dhcp:false};
s.hosts.push(svr);
s.ports[2].helpers=["IP7"];
s.pools=[{device:"SRV1",type:"Server",net:"N2/24",enabled:true,rangeOK:true,collision:false,gatewayOK:true,gateway:"IP3"}];
reading.SW5.push("interface Vlan8","ip helper-address "+raw.IP7);
const plan=riskRemedy({packet:p},["SW5"],"VLAN 8 的 DHCP 中继目标错误");
assert.deepEqual(choices(plan)[0].blocks,[{device:"SW5",commands:["enable","configure terminal","interface Vlan8",
 "ip helper-address 172.16.2.4","no ip helper-address 172.16.2.252","end"]}]);
reading.SW5.splice(2,0,"interface Vlan9");assert.deepEqual(choices(plan),[]);
reading.SW5.splice(2,1);
s.pools[0].enabled=false;assert.deepEqual(choices(plan),[]);
s.pools[0].enabled=true;s.ports[2].helpers=["IP7","IP6"];assert.deepEqual(choices(plan),[]);
s.ports[2].helpers=["IP7"];
s.hosts.push({...svr,address:"IP7",device:"SRV2"});
assert.deepEqual(choices(plan),[]);
""")


def test_new_pat_uses_only_eligible_inside_subnet_and_an_unused_acl():
    run(r"""
s.routes=s.routes.slice(1);
s.filters=[{device:"R1",number:"99",defined:true}];
s.egress=[{device:"R1",outside:wan,inside:fa,peer:"R2",direction:"unknown",omitted:0,sources:[
 {route:"candidate",back:"candidate",sample:"PC1",path:["PC1","SW5","R1"],net:"N2/24",coverage:"unknown"}]}];
const plan=riskRemedy({packet:p,exitPolicy:"local"},["R1"],"出网 NAT 存在风险");
const result=()=>choices(plan);
assert.deepEqual(result()[0].blocks,[{device:"R1",commands:["enable","configure terminal",
 "access-list 98 permit 10.8.0.0 0.0.0.255","interface FastEthernet0/0","ip nat inside","exit",
 "interface Serial0/1/0","ip nat outside","exit","ip nat inside source list 98 interface Serial0/1/0 overload","end"]}]);
plan.context.exitPolicy="upstream";assert.deepEqual(result(),[]);
plan.context.exitPolicy="local";s.checks[1].nat=["pat"];assert.deepEqual(result(),[]);
s.checks[1].nat=[];s.egress[0].sources[0].back="unknown";assert.deepEqual(result(),[]);
s.egress[0].sources[0].back="candidate";s.egress[0].outside="Serial0/1/0\nend";assert.deepEqual(result(),[]);
""")


def test_copy_only_complete_groups_and_never_copy_aliases_or_a_failed_peer():
    run(r"""
const {validChoice}=m.exports;
const clean=choices()[0];
assert.equal(validChoice(p,clean),true);
const block=clean.blocks[0];
for(const v of ["no ip route 0.0.0.0 0.0.0.0 192.0.2.2", "show ip route",
   "ip route 10.0.0.0 255.0.0.0 IP9","interface FastEthernet0/1\nend", "ip route 10.0.0.0 255.0.0.0 192.0.2.999",
   "switchport trunk allowed vlan 20","access-list 1 permit any","reload","no ip helper-address 192.0.2.2"]){
 const bad={device:"SW5",commands:["enable","configure terminal",v,"end"]};
 assert.equal(validChoice(p,{...clean,blocks:[block,bad]}),false);
}
assert.equal(validChoice(p,{...clean,blocks:[{...block,device:"SRV1"}]}),false);
assert.equal(validChoice(p,{...clean,blocks:[{...block,commands:block.commands.slice(1)}]}),false);
""")
