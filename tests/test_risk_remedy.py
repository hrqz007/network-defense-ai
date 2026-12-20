"""Local, evidence-bound repair plans for the shared online and student UI."""

import shutil
import subprocess
from pathlib import Path

import pytest


def run_node(script: str):
    frontend = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (frontend / "node_modules/esbuild").exists():
        pytest.skip("Requires frontend build dependencies")
    harness = r"""
const assert = require("node:assert/strict");
const mod={exports:{}};
new Function("module","require",require("esbuild").buildSync({
  stdin:{contents:'export * from "./src/riskRemedy"; export * from "./src/RemedyPanel"',resolveDir:process.cwd()},
  platform:"node",bundle:true,format:"cjs",write:false,loader:{".css":"empty"},packages:"external"
}).outputFiles[0].text)(mod,require);
const {riskRemedy:plan}=mod.exports;
const project=(...ids)=>({packet:{devices:ids.map(id=>({id,kind:"交换机",features:[],vlans:[]})),
  cables:[],signals:{hosts:[],ports:[],switchports:[],pools:[],checks:[],routes:[]}}});
const cable=(a,b,ma="",mb="")=>({a,b,pa:"FastEthernet0/1",pb:"FastEthernet0/2",ma,mb,media:"铜缆"});
const view=JSON.stringify;
const demo=()=>{
  const x=project("SW2","SW3","SRV4","SW29","PC36");
  const s=x.packet.signals;
  s.ports=[
    {device:"SRV4",port:"Server",address:"IP6"},
    {device:"SW2",port:"Vlan30",vlan:30,net:"N8/24",address:"IP28",virtual:["IP27"],helpers:["IP6"]},
    {device:"SW3",port:"Vlan30",vlan:30,net:"N8/24",address:"IP40",virtual:["IP27"],helpers:["IP6"]},
    {device:"SW2",port:"Vlan80",vlan:80,net:"N1/24",address:"IP35",virtual:["IP34"]},
    {device:"SW29",port:"Vlan40",vlan:40,net:"N3/24",address:"IP73"}
  ];
  s.hosts=[{device:"SRV4",address:"IP6",gateway:"IP34",net:"N1/24",dhcp:false,gatewayOK:true}];
  s.pools=[
    {device:"SRV4",type:"Server",net:"N1/24",start:"IP2",end:"IP3",capacity:512,enabled:true,rangeOK:false,collision:true},
    {device:"SRV4",type:"Server",net:"N2/24",start:"IP8",end:"IP9",capacity:100,enabled:true,rangeOK:true,collision:false}
  ];
  x.packet.cables=[cable("PC36","SW29","","VLAN 50")];
  return x;
};
"""
    subprocess.run(
        ["node", "-"],
        check=True,
        text=True,
        input=harness + script,
        cwd=frontend,
        timeout=25,
        encoding="utf-8",
    )


def test_pool_and_relay_are_independent():
    run_node(r"""
const x=demo();
const a=plan(x,["SRV4"]);
assert.match(a.where,/SRV4.*Services.*DHCP.*N1\/24.*IP2.*IP3/);
assert.match(a.condition,/512.*254.*保留其他池/);
assert.match(a.fix,/Start IP Address.*Maximum Number of Users.*IP34.*IP6.*255\.255\.255\.0.*Save/);
assert.doesNotMatch(view(a),/N8\/24/);
for (const id of ["SW2","SW3"]){
  const b=plan(x,[id],"GRAPH-helper | "+id+" · Vlan30 的中继目标 | 风险");
  assert.match(b.title,/VLAN 30/);
  assert.match(b.where,/SRV4.*Services.*DHCP.*N8\/24/);
  assert.match(b.condition,/保留指向 IP6 的中继/);
  assert.match(b.fix,/确认.*缺池.*新增.*255\.255\.255\.0.*虚拟网关 IP27.*Add/);
  assert.doesNotMatch(view(b),/IP28|IP40|N1\/24|512|no ip helper-address/);
  assert.match(b.verify,/测试终端.*SRV4.*N8\/24.*IP27/);
}
assert.equal(plan(x,["SW29"]),undefined);
assert.equal(plan(x,["PC36"]),undefined);
""")


def test_no_remediation_for_matching_or_disabled_pools_or_successful_review():
    run_node(r"""
const x=demo();
const s=x.packet.signals;
s.pools[0].enabled=false;
s.pools.push({...s.pools[1],net:"N8/24",gateway:"IP27"});
assert.equal(plan(x,["SW2"]),undefined);
assert.equal(plan(x,["SRV4"]),undefined);
x.findings=[{rule:"GRAPH-relay",title:"SRV4 · N8/24",devices:["SRV4","SW2"],level:"合理"}];
s.pools[0].enabled=true;
assert.equal(plan(x,["SRV4"],"GRAPH-relay | SRV4 · N8/24 | 合理"),undefined);
assert.equal(plan(x,["SW2"],"已通过 DHCP 中继"),undefined);
assert.equal(plan(x,["SW2"],"DHCP 未见问题？"),undefined);
assert.equal(plan(x,["SW2"],"GRAPH-helper | Vlan30 的中继目标 | 风险"),undefined);
assert.equal(plan(x,["SRV4"],"GRAPH-pool | SRV4 · N2/24 | 风险"),undefined);
assert.equal(plan(x,["SRV4"],"DHCP 地址池无问题"),undefined);
""")


def test_real_gateways_and_routing_are_separate():
    run_node(r"""
const x=project("PC29","SW25","SW2");
x.packet.devices[0].kind="打印机";
x.packet.cables=[cable("SW25","SW2"),cable("PC29","SW25","","VLAN 16")];
const s=x.packet.signals;
s.hosts=[{device:"PC29",net:"N35/24",address:"IP91",dhcp:false,gatewayOK:false,gateway:"IP90"}];
s.ports=[{device:"SW25",port:"Vlan16",vlan:16,net:"N31/24",address:"IP56"},
 {device:"SW25",port:"FastEthernet0/1",net:"N29/30",address:"IP55"},
 {device:"SW2",port:"FastEthernet0/2",net:"N4/30",address:"IP9"}];
const g=plan(x,["PC29"]);
assert.match(g.where,/Config.*SW25.*VLAN 16/);
assert.match(g.fix,/若规划确认.*N31\/24.*IP56/);
const r=plan(x,["SW25"]);
assert.match(r.condition,/N29\/30.*N4\/30/);
assert.match(r.where,/SW25 FastEthernet0\/1.*SW2 FastEthernet0\/2/);
assert.ok(r.commands.every(line=>line.startsWith("show ")));
s.hosts[0].dhcp=true;
assert.equal(plan(x,["PC29"]),undefined);
""")


def test_static_routes_only_flag_unique_live_mutual_next_hops():
    run_node(r"""
const x=project("R1","SW5");
const s=x.packet.signals;
s.ports=[{device:"R1",port:"FastEthernet0/1",address:"IP21",net:"N14/30"},
 {device:"SW5",port:"FastEthernet0/2",address:"IP23",net:"N14/30"}];
s.routes=[{device:"R1",net:"default",hop:"IP23"},{device:"SW5",net:"default",hop:"IP21"}];
assert.equal(plan(x,["R1"]),undefined);
x.packet.cables.push(cable("R1","SW5"));
const b=plan(x,["SW5"]);
assert.match(b.title,/默认路由互指/);
assert.match(b.condition,/只有.*两端.*才可能/);
assert.doesNotMatch(view(b),/no ip route/);
s.routes[1].distance=255;
assert.equal(plan(x,["R1"]),undefined);
""")


def test_vlan_snooping_trunk_nat_and_weak_evidence():
    run_node(r"""
const x=project("SW1","SW2","PC1","R1");
const s=x.packet.signals;
x.packet.cables.push(cable("SW1","SW2","Trunk","Trunk"),cable("PC1","SW1","","VLAN 44"));
s.switchports=[{device:"SW1",port:"FastEthernet0/1",trunk:true,allowed:"44"},
 {device:"SW2",port:"FastEthernet0/2",trunk:true,allowed:""}];
assert.equal(plan(x,["SW1"]),undefined);
s.switchports[1].allowed="10,44";
assert.match(plan(x,["SW2"]).condition,/VLAN 10/);
s.snooping=[{device:"SW1",enabled:true,trusted:["FastEthernet0/1"],vlanCount:0}];
assert.match(plan(x,["SW1"]).fix,/VLAN 44/);
s.egress=[{device:"R1",outside:"Serial0/0",direction:"reversed",sources:[]}];
assert.match(plan(x,["R1"]).fix,/inside.*outside/);
x.exitPolicy="upstream";
assert.equal(plan(x,["R1"]),undefined);
const q=plan(x,["PC1"],"无线接入异常 hiddenName 192.0.2.55");
assert.match(q.condition,/确认不一致/);
assert.doesNotMatch(view(q),/hiddenName|192\.0\.2/);
""")


def test_confirmed_simulation_samples_do_not_contaminate_unrelated_devices():
    run_node(r"""
const x=project("SW1","SW2","SRV1");
x.findings=[
 {rule:"FAULT-CHANNEL",level:"待验证",title:"SW1 聚合成员 · 样本可达",devices:["SW1","SW2","SRV1"],evidence:"故障后仍有回复",origin:"独立仿真"},
 {rule:"SIM-CHANNEL",level:"待验证",title:"SW1 的聚合口 Po1",devices:["SW1","SW2"],evidence:"入组 2/2，逻辑口已启用。",origin:"独立仿真"},
 {rule:"SIM-CHANNEL",level:"待验证",title:"SW1 的聚合口 Po2",devices:["SW1"],evidence:"未识别成员口。",origin:"独立仿真"}];
assert.equal(plan(x,["SRV1"]),undefined);
assert.equal(plan(x,["SW1"],"SIM-CHANNEL | SW1 的聚合口 Po1 | 待验证"),undefined);
assert.match(plan(x,["SW1"],"SIM-CHANNEL | SW1 的聚合口 Po2 | 待验证").where,/Port-channel2/);
""")


def test_old_public_projection_reconstructs_only_unambiguous_graph_pool():
    run_node(r"""
const x=demo();
const s=x.packet.signals;
const pool=s.pools[0];
for (const field of ["start","end","capacity","excluded"]) delete pool[field];
for (const p of s.ports) delete p.vlan;
const f={rule:"GRAPH-pool",title:"SRV4 · N1/24",devices:["SRV4"],level:"风险",
 evidence:"SRV4 · Server-PT 服务已开启 · N1/24。网关 未列出，DNS 未列出。起始 IP2，结束 IP3。最多 512 个地址。需核对范围。"};
x.findings=[f];
const hint=[f.rule,f.title,f.evidence].join(" | ");
const a=plan(x,["SRV4"],hint);
assert.match(a.where,/IP2 至 IP3/);
assert.match(a.condition,/512.*254/);
assert.match(a.fix,/IP34/);
assert.match(plan(x,["SW3"]).fix,/虚拟网关 IP27/);
assert.equal(pool.capacity,undefined);
const hasOriginal=()=>/IP2 至 IP3|512/.test(view(plan(x,["SRV4"])));
assert.ok(hasOriginal());
s.pools.push({...pool});
assert.equal(hasOriginal(),false);
s.pools.pop();
x.findings.push({...f});
assert.equal(hasOriginal(),false);
x.findings.pop();
x.findings=[{...f,rule:"GRAPH-relay"}];
assert.equal(hasOriginal(),false);
x.findings=[{...f,devices:["SW2"]}];
assert.equal(hasOriginal(),false);
x.findings=[{...f,title:"SRV4 · N2/24"}];
assert.equal(hasOriginal(),false);
x.findings=[{...f,evidence:f.evidence.replace("IP2","privateName").replace("512","192.0.2.1")}];
assert.doesNotMatch(view(plan(x,["SRV4"])),/privateName|192\.0\.2|IP2 至 IP3|512/);
x.findings=[f];
Object.assign(pool,{start:"IP12",end:"IP13",capacity:300});
const current=plan(x,["SRV4"]);
assert.match(current.where,/IP12 至 IP13/);
assert.match(current.condition,/300.*254/);
assert.doesNotMatch(view(current),/IP2 至 IP3|512/);
""")


def test_solution_follows_the_finding_and_the_student_question():
    run_node(r"""
const x=demo();
const {findingRemedy,replyRemedy}=mod.exports;
const pool={ref:'E7',rule:'GRAPH-pool',devices:['SRV4'],level:'风险',title:'SRV4 · N1/24'};
const relay={ref:'E8',rule:'GRAPH-helper',devices:['SW2','SRV4'],level:'风险',title:'SW2 · Vlan30 的中继目标'};
x.findings=[pool,relay];
const chapter={level:'待验证',rule:'LESSON-5-4.2',title:'集中供址',outcome:{refs:['E8']}};
assert.match(findingRemedy(x,chapter).where,/N8\/24/);
assert.equal(findingRemedy(x,{...chapter,level:'合理'}),undefined);
const why={intent:'why',answer:'集中发放地址，减少逐台设置。',configs:[]};
const previous=replyRemedy(x,['SRV4'],'为什么这样配？',why);
assert.match(previous.condition,/512/);
assert.equal(replyRemedy(x,['SRV4'],'怎么改？',{answer:''},previous),previous);
assert.match(replyRemedy(x,['SW2'],'中继有问题吗？',{...why,relayEvidence:{vlan:30,pool:'unmatched'}}).title,/VLAN 30/);
assert.equal(replyRemedy(x,['SW2'],'已匹配吗？',{...why,relayEvidence:{vlan:30,pool:'matched'}}),undefined);
assert.equal(replyRemedy(x,['SRV4'],'配的什么地址？',{...why,addressEvidence:[]}),undefined);
assert.equal(replyRemedy(x,['SW29'],'为什么这样配？',{...why,answer:'如果上联未放行 VLAN 50，访问网关就会受阻。'}),undefined);
assert.equal(replyRemedy(x,['SRV4'],'如果当面答辩怎么说？',{...why,intent:'practice'}),undefined);
""")


def test_backup_must_survive_a_whole_device_loss_and_nat_has_one_owner():
    run_node(r"""
const x=project("SW4","SW1","SW2","FW1","R1");
x.findings=[
 {rule:"GRAPH-cut",title:"SW4 中断的影响",level:"风险",devices:["SW4","SW1","SW2"],evidence:"例：SW1 → SW4 → SW2。"},
 {rule:"EGRESS-MISSING",title:"FW1 · 发现外联线索，未见本机 NAT 规则",level:"待验证",devices:["FW1","R1"],evidence:"连接外侧。"}
];
const {findingRemedy}=mod.exports;
const b=findingRemedy(x,x.findings[0]);
assert.match(b.where,/SW1 → SW4 → SW2/);
assert.match(b.fix,/绕开 SW4/);
assert.match(b.verify,/关闭整台 SW4/);
const n=findingRemedy(x,x.findings[1]);
assert.match(n.fix,/仅当 FW1 负责转换.*PAT/);
assert.equal(n.commands,undefined);
x.exitPolicy='upstream';
assert.match(findingRemedy(x,x.findings[1]).condition,/不要求在本机增加 NAT/);
""")
