"""6.0 local lessons. Only pseudonymous, typed evidence may reach the tutor."""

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
const m = {exports:{}};
new Function("module",require("esbuild").buildSync({
  stdin:{contents:'export * from "./src/guideLesson";export * from "./src/networkLesson";export * from "./src/packet"',resolveDir:process.cwd()},
  platform:"node",bundle:true,format:"cjs",write:false
}).outputFiles[0].text)(m);
const {networkLesson:lesson,readNetwork,rememberReading}=m.exports;
const device=(id,kind="交换机")=>({id,kind,features:[],vlans:[]});
const cable=(a,b,ma="",mb="")=>({a,b,pa:"FastEthernet0/1",pb:"FastEthernet0/2",ma,mb,media:"铜缆"});
const shared=({title,role,facts,why,impact,checks})=>JSON.stringify({title,role,facts,why,impact,checks});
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


def test_local_excerpt_and_unconnected_access_ports():
    run_node(r"""
const cli = [
  "hostname privateName", "username privateName password hiddenText",
  "interface FastEthernet0/1", "switchport mode trunk",
  "switchport trunk allowed vlan 40", "description hiddenText",
  "interface FastEthernet0/2","switchport mode access","switchport access vlan 40",
  "interface Vlan40","ip address 192.0.2.1 255.255.255.0", "ip routing",
  "standby 9 authentication hiddenText", "radius-server key hiddenText",
  "ip helper-address 192.0.2.3 hiddenText", "ip route 0.0.0.0 0.0.0.0 192.0.2.7",
];
const preview=readNetwork('<PACKETTRACER5><NETWORK><DEVICES><DEVICE><ENGINE><TYPE>MultilayerSwitch</TYPE><NAME>privateName</NAME><RUNNINGCONFIG>'+cli.map(c=>'<LINE>'+c+'</LINE>').join('')+'</RUNNINGCONFIG></ENGINE></DEVICE></DEVICES></NETWORK></PACKETTRACER5>');
const local=lesson(preview,"SW1");
assert.ok(local.lines.includes(cli[9]));
assert.ok(!JSON.stringify(local).match(/privateName|hiddenText/));
assert.ok(!JSON.stringify(preview.packet).match(/privateName|hiddenText|192\.0\.2|switchport mode|reading/i));
assert.ok(!shared(local).includes("192.0.2"));
assert.ok(local.ports.some(t=>t.port==="FastEthernet0/2" && t.peer==="未见接线" && t.setting.includes("VLAN 40")));
assert.ok(local.ports.some(t=>t.peer==="逻辑接口" && t.port==="Vlan40"));
const clone=structuredClone(preview);
assert.deepEqual(lesson(clone,"SW1").lines,[]);
rememberReading(clone);
assert.deepEqual(lesson(clone,"SW1").lines,local.lines);
""")


def test_real_evidence_only_and_reciprocal_default_route():
    run_node(r"""
const p={devices:[device("SW1"),device("SW2"),device("R1","路由器")],
  cables:[cable("SW1","SW2","Trunk","Trunk"),cable("SW2","R1")],
  signals:{switchports:[{device:"SW1",port:"FastEthernet0/1",allowed:"40",trunk:true}],
    ports:[{device:"SW2",port:"FastEthernet0/1",address:"IP1"},{device:"R1",port:"FastEthernet0/2",address:"IP2"}],
    routes:[{device:"R1",net:"default",hop:"IP1"},{device:"SW2",net:"default",hop:"IP2"}],
    lessons:[{device:"SW1",terms:["fakeName","192.0.2.1"]}]}};
const proj={packet:p,names:{SW1:"fakeName"},findings:[{devices:["SW1"],title:"fakeName",level:"问题"}]};
const a=lesson(proj,"SW1");
assert.ok(a.facts.some(t=>t.includes("放行 VLAN 40")));
assert.ok(!shared(a).match(/fakeName|192\.0\.2|show |已生效|已验证|已配通/));
assert.equal(a.ports[0].peer,"SW2 FastEthernet0/2");
assert.match(shared(lesson(proj,"R1")),/默认路由互指.*可能/);
assert.match(shared(lesson(proj)),/默认路由互指/);
p.signals.routes.pop();
assert.doesNotMatch(shared(lesson(proj,"R1")),/互指/);
""")


def test_family_of_devices_and_service_evidence():
    run_node(r"""
const p={devices:[device("PC1","终端"),device("SW1"),device("SRV1","服务器"),device("SRV2","服务器"),device("AP1","无线AP")],
 cables:[cable("SW1","PC1","VLAN 10"),cable("SW1","SRV1")],
 signals:{switchports:[],ports:[],hosts:[{device:"PC1",dhcp:true}],
 pools:[{device:"SRV1",enabled:false,type:"Server"}],lessons:[{device:"SRV1",terms:["DNS客户端"]},{device:"SRV2",terms:["DNS","HTTP"]}]}};
for (const d of p.devices){
 const a=lesson({packet:p},d.id);
 assert.ok(a.role && a.facts.length && a.why && a.impact);
}
assert.match(shared(lesson(p,"PC1")),/DHCP.*VLAN 10/);
assert.doesNotMatch(shared(lesson(p,"SRV1")),/DNS|DHCP/);
assert.match(shared(lesson(p,"SRV2")),/DNS、HTTP/);
""")


def test_snooping_is_distinct_from_connectivity_and_uses_peer_configuration():
    run_node(r"""
const p={devices:[device("SW1"),device("SW2"),device("PC1","打印机")],
 cables:[cable("SW1","SW2","Trunk","Trunk"),cable("PC1","SW1","","VLAN 44")],
 signals:{switchports:[],ports:[],hosts:[{device:"PC1",dhcp:false,address:"IP1"}],
 snooping:[{device:"SW1",trusted:["FastEthernet0/1"],enabled:true,vlanCount:0,partial:false}]}};
const sw=lesson(p,"SW1");
assert.ok(sw.facts.some(f=>f.includes("SW2")&&f.includes("信任端口")));
assert.ok(sw.facts.some(f=>f.includes("PC1")&&f.includes("VLAN 44")));
assert.match(sw.impact,/PC1 使用静态地址/);
assert.match(sw.checks[0],/未读到 DHCP Snooping.*VLAN 44/);
p.signals.snooping[0].vlanCount=1;
assert.doesNotMatch(shared(lesson(p,"SW1")),/未读到 DHCP Snooping/);
""")


def test_subnets_are_related_without_implying_a_live_outage():
    run_node(r"""
const p={devices:[device("SW1"),device("SW2"),device("PC1","终端")],
 cables:[cable("SW1","SW2"),cable("PC1","SW1","","VLAN 16")],
 signals:{switchports:[],ports:[
 {device:"SW1",port:"FastEthernet0/1",net:"N2/30"},
 {device:"SW2",port:"FastEthernet0/2",net:"N3/30"},
 {device:"SW1",port:"Vlan16",vlan:16,net:"N4/24",address:"IP4"}],
 hosts:[{device:"PC1",address:"IP1",net:"N1/24",gateway:"IP2",gatewayOK:false,dhcp:false,gatewayNet:"N5/24"}]}};
assert.match(lesson(p,"SW1").checks.join(),/SW1 Fa0\/1.*N2\/30.*SW2 Fa0\/2.*N3\/30/);
assert.match(lesson(p,"SW2").impact,/可能/);
const pc=lesson(p,"PC1");
assert.match(pc.checks.join(),/SW1.*VLAN 16.*N4\/24/);
assert.match(pc.checks.join(),/静态网关.*N5\/24.*N1\/24/);
""")


def test_offline_router_keeps_shutdown_facts_without_guessing_intent():
    run_node(r"""
const p={devices:[device("R3","路由器")],cables:[],
 signals:{ports:[],switchports:["FastEthernet0/0","Serial0/1/0","Vlan1"].map(port=>({device:"R3",port,shutdown:true}))}};
const local=lesson(p,"R3");
assert.match(local.facts.join(),/2 个物理接口.*关闭/);
assert.match(local.why,/不能判断/);
assert.match(local.impact,/不能认定/);
assert.doesNotMatch(shared(local),/未读到更具体|为了让 R3 暂不/);
""")


def test_dhcp_saved_adapter_is_not_lease_and_never_leaks_real_address():
    run_node(r"""
const client={device:"PC41",dhcp:true,address:"",net:"",gateway:""};
const p={devices:[device("PC41","终端"),device("SW19"),device("AP1")],cables:[],
 signals:{switchports:[],ports:[],hosts:[client,{...client,address:"IP102",net:"N36/16"}],
 pools:[{device:"SW19",enabled:null,type:"IOS",net:"N28/24",gateway:"IP52"}]},
 simulation:{state:"completed",stable:true,dhcp:{
   sample:[{device:"PC41",status:"verified",server:"SW19",gateway:"IP52",conflict:false}],
   wireless:[{device:"PC41",state:"bridged",ap:"AP1"}]}}};
const a=lesson(p,"PC41");
assert.match(a.facts.join(),/DHCP.*地址记录 IP102 N36\/16.*不能当作本轮租约/);
assert.match(a.checks[0],/仿真.*AP1.*SW19.*N28\/24.*不同/);
assert.doesNotMatch(shared(a),/已自动取得|已分配 IP102/);
p.signals.hosts[1].address="192.0.2.123";
p.signals.hosts[1].net="192.0.2.0/24";
assert.doesNotMatch(shared(lesson(p,"PC41")),/192\.0\.2/);
p.simulation.dhcp.sample[0].conflict=true;
assert.doesNotMatch(shared(lesson(p,"PC41")),/绑定一致/);
""")


def test_local_switching_and_rip_are_separate_from_remote_access():
    run_node(r"""
const router={...device("SW1","三层交换机"),features:["三层转发","RIP"]};
const p={devices:[router,device("SW2"),device("PC1","终端"),device("PC2","终端")],
 cables:[cable("SW2","SW1","Trunk"),cable("PC1","SW2","","VLAN 8"),cable("PC2","SW2","","VLAN 8")],
 signals:{switchports:[],ports:[8,9].map(vlan=>({device:"SW1",vlan,port:"Vlan"+vlan,address:"IP"+vlan})),hosts:[{device:"PC1",dhcp:false,address:"IP1"}]}};
assert.match(lesson(p,"SW1").why,/直连.*RIP.*远端/);
assert.match(lesson(p,"SW1").impact,/远端.*直连网段.*仍可能正常/);
assert.match(lesson(p,"SW2").why,/VLAN 8.*本机直接交换.*网关/);
assert.match(lesson(p,"SW2").checks[0],/仅确认本端.*未读到 SW1/);
assert.match(lesson(p,"PC1").why,/同网段直接发送.*本地网关/);
""")


def test_lessons_keep_local_fields_off_the_wire_and_track_the_subject():
    run_node(r"""
const {guideLesson,lessonFocus}=m.exports;
const project = {
  names:{SW1:"私有名称"},layout:{SW1:{x:1,y:2}},
  packet:{devices:[device("SW1"),device("SW2")],cables:[cable("SW1","SW2","Trunk","Trunk")]},
  reading:{SW1:["interface FastEthernet0/1","switchport mode trunk"]},
};
rememberReading(project);
assert(lesson(project,"SW1").lines.length);
const output = guideLesson(project,["SW1"]);
assert.deepEqual(Object.keys(JSON.parse(output)).sort(),["checks","facts","impact","role","title","why"]);
assert(!/私有名称|interface FastEthernet|switchport mode/.test(output));
assert.equal(guideLesson(project,[]),"");
assert.equal(guideLesson(project,["SW500"]),"");
assert.deepEqual(lessonFocus(project,["*"],"SW1做了什么？"),["SW1"]);
assert.deepEqual(lessonFocus(project,["*"],"你直接告诉我","SW1"),["SW1"]);
assert.deepEqual(lessonFocus(project,["SW1"],"介绍整个网络","SW1"),["*"]);
assert.deepEqual(lessonFocus(project,["SW1"],"那 SW2 做了什么？","SW1"),["SW2"]);
assert.deepEqual(lessonFocus(project,["SW1"],"这台和 SW2 之间的链路呢？"),["SW1"]);
assert.deepEqual(lessonFocus(project,[],"SW1做了什么？"),[]);
assert.deepEqual(lessonFocus(project,["*"],"你直接告诉我","SW500"),["*"]);
""")


def test_disconnected_policy_is_not_trunk_peer_evidence():
    run_node(r"""
const packet={devices:[device("SW1"),device("SW2")], cables:[cable("SW1","SW2","Trunk","Trunk")],
 signals:{switchports:[{device:"SW1",port:"FastEthernet0/9",allowed:"40",trunk:true}]}};
const d=lesson({packet},"SW1");
assert(d.facts.some(x=>x.includes("1 个接口设为 Trunk") && x.includes("另有 1 个 Trunk 口未见接线")));
assert(!d.facts.some(x=>x.includes("放行 VLAN 40")));
""")
