"""Exercise the browser's local IOS generator without a provider or saved PKT."""

import shutil
import subprocess
from pathlib import Path

import pytest


def run_node(script):
    folder = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (folder / "node_modules/esbuild").exists():
        pytest.skip("Requires frontend build dependencies")
    harness = r"""
const assert = require("node:assert/strict");
const mod={exports:{}};
new Function("module","require",require("esbuild").buildSync({
  stdin:{contents:'export * from "./src/riskRemedy"; export * from "./src/repairSwitch";export * from "./src/guideDisplay";',resolveDir:process.cwd()},
  platform:"node",bundle:true,format:"cjs",write:false,packages:"external"
}).outputFiles[0].text)(mod,require);
const {riskRemedy,switchChoices,displayBlocks}=mod.exports;
const a={device:"SW1",port:"FastEthernet0/7"},b={device:"SW2",port:"FastEthernet0/22"};
const wire={a:a.device,b:b.device,pa:a.port,pb:b.port,ma:"Trunk",mb:"Trunk",media:"铜缆"};
const make=()=>({
 devices:["SW1","SW2","PC1","SW3"].map(id=>({id,kind:id==="PC1"?"终端":"交换机",features:[],vlans:[10,20]})),
 cables:[{...wire}],signals:{ports:[],hosts:[],pools:[],routes:[],checks:[],
 switchports:[{...a,trunk:true,allowed:"10"},{...b,trunk:true,allowed:"10,20"}]}
});
const plan=(topic,rule,extras={})=>({devices:["SW1","SW2"], context:{topic,rule,ports:[a,b],...extras}});
const compile=(p,remedy)=>{
  assert.ok(remedy?.context, "missing evidence scope");
  const choices=switchChoices(p,remedy);
  for(const opt of choices){
    assert.ok(opt.blocks.length && opt.verify.length && opt.condition);
    assert.deepEqual(displayBlocks(opt.blocks,{},false).blocks,opt.blocks);
    assert.deepEqual(displayBlocks(opt.verify,{},true).blocks,opt.verify);
    for(const b of opt.blocks){
      assert.ok(b.commands.every(s=>!/[\n\r<>$]|IP\d+|N\d+\/|^\s*shutdown|write memory/.test(s)));
    }
  }
  return choices;
};
const cmd=(x,...lines)=>({device:x.device,commands:["enable","configure terminal","interface "+x.port,...lines,"end"]});
"""
    subprocess.run(
        ["node", "-"],
        cwd=folder,
        input=harness + script,
        encoding="utf-8",
        timeout=25,
        check=True,
    )


def test_switch_trunk_add_only_the_missing_vlan_and_preserve_existing_policy():
    run_node(r"""
const p=make();
const remedy=riskRemedy({packet:p},["SW1"]);
const result=compile(p,remedy);
assert.equal(result.length,1);
assert.deepEqual(result[0].blocks,[cmd(a,"switchport trunk allowed vlan add 20")]);
assert.deepEqual(result[0].verify.map(x=>x.device),["SW1","SW2"]);
assert.equal(p.signals.switchports[0].allowed,"10");
const target=plan("trunk","L2-03",{vlan:20});
p.signals.switchports[1].allowed="10";
assert.deepEqual(compile(p,target),[]);
assert.equal(compile(p,plan("trunk","L2-04",{vlan:20}))[0].blocks.length,2);
const cut=plan("trunk","L2-04",{vlan:20});
cut.devices=["PC1","SW1","SW3"];
assert.equal(compile(p,cut)[0].blocks.length,2);
delete cut.context.vlan;
assert.deepEqual(compile(p,cut),[]);
p.signals.switchports[1].allowed="10,20";
p.signals.switchports[0].allowed="";
assert.deepEqual(compile(p,target),[]);
p.signals.switchports[0].allowed="10";
for(const v of [0,-1,4095,"20\nshutdown",2.5])assert.deepEqual(compile(p,plan("trunk","L2-03",{vlan:v})),[]);
p.cables.push({...wire});
assert.deepEqual(compile(p,target),[]);
""")


def test_shutdown_requires_actual_connected_disabled_port_with_unambiguous_identity():
    run_node(r"""
const p=make();
p.cables=[{...wire,b:"PC1",pb:"FastEthernet0",ma:"VLAN 10",mb:""}];
p.signals.switchports=[{...a,shutdown:true}];
const remedy=riskRemedy({packet:p},["SW1"],"PORT-OFF | 连接涉及已关闭接口 | 风险");
assert.deepEqual(compile(p,remedy)[0].blocks,[cmd(a,"no shutdown")]);
p.signals.switchports[0].shutdown=false;
assert.deepEqual(compile(p,remedy),[]);
p.signals.switchports[0].shutdown=true;
p.cables[0].pa="FastEthernet0/70";
assert.deepEqual(compile(p,remedy),[]);
const bad="FastEthernet0/7\nshutdown";
p.cables[0].pa=bad;
p.signals.switchports[0].port=bad;
assert.deepEqual(compile(p,{devices:["SW1","PC1"],context:{topic:"off",ports:[{...a,port:bad},{device:"PC1",port:"FastEthernet0"}]}}),[]);
""")


def test_native_vlan_is_a_choice_and_mode_change_requires_compatible_switch():
    run_node(r"""
const p=make();
p.signals.switchports[0].native=10;
p.signals.switchports[1].native=20;
const choices=compile(p,plan("trunk","L2-01"));
assert.deepEqual(choices.map(x=>x.blocks),[
 [cmd(b,"switchport trunk native vlan 10")],[cmd(a,"switchport trunk native vlan 20")]
]);
p.signals.switchports=[{...a,trunk:true}];
p.cables[0].mb="Access";
assert.deepEqual(compile(p,plan("trunk","L2-02"))[0].blocks,[cmd(b,"switchport mode trunk")]);
p.cables[0].mb="VLAN 60";
p.signals.switchports=[{...a,trunk:true,allowed:"60"},{...b,allowed:"60"}];
const fromSelection=riskRemedy({packet:p},["SW2"]);
assert.match(compile(p,fromSelection)[0].condition,/VLAN 60/);
assert.deepEqual(compile(p,fromSelection)[0].blocks,[cmd(b,"switchport mode trunk")]);
p.cables[0].mb="VLAN 20";
assert.deepEqual(compile(p,fromSelection),[]);
p.cables[0].mb="VLAN 60";
p.devices[1].kind="三层交换机";
assert.deepEqual(compile(p,plan("trunk","L2-02")),[]);
""")


def test_aggregate_policy_uses_the_logical_port_and_not_the_member():
    run_node(r"""
const p=make();
const po={device:"SW1",port:"Port-channel3"};
const other={device:"SW2",port:"Port-channel1"};
p.signals.ports=[{...a,group:3},{...b,group:1},po,other];
p.signals.switchports=[{...po,trunk:true,allowed:"1-19"},{...other,trunk:true,allowed:"1-20"}];
const fix=plan("trunk","L2-03",{vlan:20});
assert.deepEqual(compile(p,fix)[0].blocks,[cmd(po,"switchport trunk allowed vlan add 20")]);
p.signals.ports.push({device:"SW1",port:"FastEthernet0/8",group:3});
p.cables.push({...wire,b:"SW3",pa:"FastEthernet0/8"});
assert.deepEqual(compile(p,fix),[]);
""")


def test_empty_bundle_needs_two_distinct_matching_spare_links_to_the_same_peer():
    run_node(r"""
const p=make();
const po={device:"SW1",port:"Port-channel2"};
const f={ref:"E10",rule:"GRAPH-链路聚合",level:"风险",title:"SW1 · Port-channel2",devices:["SW1"],evidence:"SW1 有逻辑口 Port-channel2，未找到对应成员。"};
p.signals.ports=[{...po,setting:"Trunk",group:0}];
p.signals.switchports=[{...po,trunk:true}];
const x=riskRemedy({packet:p,findings:[f]},["SW1"],[f.rule,f.title,f.level,f.evidence].join(" | "));
assert.deepEqual(compile(p,x),[]);
p.cables.push({...wire,pa:"FastEthernet0/8",pb:"FastEthernet0/23"});
const result=compile(p,x);
assert.equal(result.length,1);
assert.equal(result[0].blocks.length,2);
assert.deepEqual(result[0].blocks[0],cmd(a,"channel-group 2 mode active","exit","interface FastEthernet0/8","channel-group 2 mode active","exit"));
assert.deepEqual(result[0].blocks[1],cmd(b,"channel-group 2 mode active","exit","interface FastEthernet0/23","channel-group 2 mode active","exit"));
p.signals.ports.push({...a,group:3});
assert.deepEqual(compile(p,x),[]);
p.signals.ports.pop();
p.signals.ports.push({...b,group:2});
assert.deepEqual(compile(p,x),[]);
p.signals.ports.pop();
p.cables[1].b="SW3";
assert.deepEqual(compile(p,x),[]);
""")


def test_snooping_does_not_enable_trust_or_protect_a_speculative_vlan():
    run_node(r"""
const p=make();
p.cables.push({...wire,pa:"FastEthernet0/2",b:"PC1",pb:"FastEthernet0",ma:"VLAN 10",mb:""});
p.signals.snooping=[{device:"SW1",enabled:true,vlanCount:0,trusted:[a.port],partial:false}];
const c=plan("snoop");
assert.deepEqual(compile(p,c)[0].blocks,[{device:"SW1",commands:["enable","configure terminal","ip dhcp snooping vlan 10","end"]}]);
p.signals.switchports[0].allowed="20";
assert.deepEqual(compile(p,c),[]);
p.signals.switchports[0].allowed="10";
p.signals.snooping[0].trusted=[];
assert.deepEqual(compile(p,c),[]);
p.signals.snooping[0].trusted=["FastEthernet0/2"];
assert.deepEqual(compile(p,c),[]);
""")
