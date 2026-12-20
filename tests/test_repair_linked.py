"""Local evidence and ambiguity checks for cross-device repair candidates."""

import shutil
import subprocess
from pathlib import Path

import pytest


def run(script):
    root = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (root / "node_modules/esbuild").is_dir():
        pytest.skip("requires Node and installed frontend dependencies")
    setup = r"""
const assert=require("node:assert/strict");
const m={exports:{}};
new Function("module",require("esbuild").buildSync({
 stdin:{contents:'export * from "./src/repairLinked";export * from "./src/packetReading";export * from "./src/repairCommands"',resolveDir:process.cwd()},
 platform:"node",format:"cjs",bundle:true,write:false
}).outputFiles[0].text)(m);
const {rememberReading,linkedChoices,validChoice}=m.exports;
const s={omitted:0,overlaps:[],switchports:[],checks:[],hosts:[],pools:[],ports:[]};
const devices=["SW71","SW92","SW17","PC10"].map(id=>({
 id,kind:id==="PC10"?"打印机":"三层交换机",features:["三层转发"],vlans:[35]}));
const p={devices,signals:s,cables:[],skipped:0,other:0},reading={},local={},names={};
for(const {id} of devices) {
  s.checks.push({device:id,complete:true});
  reading[id]=["ip routing","spanning-tree mode pvst"];
}
const gi=n=>"GigabitEthernet0/"+n;
const wire=(a,x,b,y,ma="",mb="")=>p.cables.push({a,pa:gi(x),b,pb:gi(y),ma,mb});
const port=(device,i,address,net)=>{
 const isSvi=typeof i==="string", name=isSvi?i:gi(i);
 s.ports.push({device,port:name,address,net,setting:isSvi?"":"三层口"});
 reading[device].push("interface "+name,...(isSvi?[]:["no switchport"]),
    "ip address "+local[address]+(isSvi?" 255.255.255.0":" 255.255.255.252"));
};
const select=(a,pa,b,pb)=>({devices:[a,b],context:{topic:"network",rule:"RT-09",
 ports:[{device:a,port:gi(pa)},{device:b,port:gi(pb)}]}});
function network(blank=false) {
 Object.assign(local,{IP1:"10.15.0.9",IP2:"10.15.0.10",IP3:"10.15.0.18",
 "N1/30":"10.15.0.8/30","N2/30":"10.15.0.16/30"});
 wire("SW71",12,"SW92",1);
 wire("SW17",3,"SW71",2);
 port("SW71",12,"IP1","N1/30");
 port("SW17",3,"IP2","N1/30");
 port("SW92",1,"IP3","N2/30");
 if(!blank){local.IP4="10.15.0.17";port("SW71",2,"IP4","N2/30")}
 return select("SW92",1,"SW71",12);
}
function terminal() {
 Object.assign(local,{IP5:"172.23.35.254","N3/24":"172.23.35.0/24",IP6:"10.0.1.2",IP7:"10.0.2.254"});
 wire("PC10",1,"SW71",7,"","VLAN 35");
 reading.SW71.push("interface "+gi(7),"switchport access vlan 35");
 port("SW71","Vlan35","IP5","N3/24");
 s.hosts.push({device:"PC10",dhcp:false,address:"IP6",gateway:"IP7",gatewayOK:false});
 names.PC10="财务打印机172.23.35.9";
 return {devices:["PC10","SW71"],context:{topic:"gateway",net:"N3/24",vlan:35,target:"IP5"}};
}
function backup() {
 terminal();
 wire("SW71",13,"SW92",1,"Trunk","Trunk");
 wire("SW17",3,"SW71",2);
 wire("SW92",5,"SW17",7);
 wire("SW17",6,"SW92",4);
 // Gateway belongs to the neighboring distribution switch.
 s.ports[0].device="SW92";reading.SW92.push(...reading.SW71.splice(-2));
 devices[2].vlans=[];
 const trial={kind:"uplink",action:"link",device:"SW71",peer:"SW92",port:gi(13),remote:gi(1),
 alternate:"SW17",altPort:gi(2),altRemote:gi(3),gateway:"SW92",sources:["PC10"],vlan:35,replies:[4,0,4]};
 p.simulation={faults:[trial]};
 return {devices:["SW71","SW92","SW17"],context:{topic:"backup",rule:"FAULT-UPLINK"}};
}
rememberReading({packet:p,reading});
function choices(plan) {
 const before=JSON.stringify([p,reading,names,local,plan]);
 const result=linkedChoices(p,plan,local,names);
 assert.equal(before,JSON.stringify([p,reading,names,local,plan]));
 for(const row of result)assert.ok(validChoice(p,row));
 return result;
}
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


def test_crossed_interfaces_make_one_atomic_proposal_from_either_end():
    run(r"""
const a=network(),b=select("SW71",2,"SW17",3);
const rows=choices(a);
assert.equal(rows.length,1);
assert.deepEqual(rows,choices(b));
assert.deepEqual(rows[0].blocks,[{device:"SW71",commands:[
 "enable","configure terminal","interface "+gi(2),"no ip address","exit",
 "interface "+gi(12),"ip address 10.15.0.17 255.255.255.252","exit",
 "interface "+gi(2),"ip address 10.15.0.9 255.255.255.252","end"]}]);
assert.deepEqual(rows[0].probe.pairs.map(t=>[t.a,t.pa,t.b,t.pb,t.ipA,t.ipB]),[
 ["SW71",gi(2),"SW17",gi(3),"10.15.0.9","10.15.0.10"],
 ["SW71",gi(12),"SW92",gi(1),"10.15.0.17","10.15.0.18"]]);
""")


def test_two_related_interfaces_with_one_missing_address():
    run(r"""
const a=network(true);
const rows=choices(a);
assert.deepEqual(rows[0].blocks,[{device:"SW71",commands:[
 "enable","configure terminal","interface "+gi(12),"ip address 10.15.0.17 255.255.255.252","exit",
 "interface "+gi(2),"no switchport","ip address 10.15.0.9 255.255.255.252","no shutdown","end"]}]);
local.IP55="10.15.0.17";assert.deepEqual(choices(a),[]);delete local.IP55;
s.switchports.push({device:"SW71",port:gi(2),shutdown:true});
assert.deepEqual(choices(a),[]);s.switchports.pop();
reading.SW71.push("interface "+gi(2),"switchport mode access");
assert.deepEqual(choices(a),[]);
""")


def test_never_fix_only_one_end_if_ambiguity_or_conflicting_evidence():
    run(r"""
const a=network();
const refuse=()=>assert.deepEqual(choices(a),[]);
s.ports[2].group=5;refuse();s.ports[2].group=0;
s.checks[0].complete=false;refuse();s.checks[0].complete=true;
s.hosts.push({address:"IP1"});refuse();s.hosts.pop();
s.overlaps.push({a:"N2/30",b:"N93/29"});refuse();s.overlaps.pop();
s.omitted=1;refuse();s.omitted=0;
local.IP1="10.15.0.11";refuse();local.IP1="10.15.0.9";
local["N1/30"]="10.15.0.8/29";refuse();local["N1/30"]="10.15.0.8/30";
assert.equal(choices(a).length,1);
p.cables.pop();refuse();
""")


def test_static_host_needs_a_single_unused_address_and_a_matching_gateway():
    run(r"""
const plan=terminal(),refuse=()=>assert.deepEqual(choices(plan),[]);
const [r]=choices(plan);
assert.deepEqual(r.blocks,[]);
assert.deepEqual(r.probe,{kind:"host",device:"PC10",ip:"172.23.35.9",mask:"255.255.255.0",gateway:"172.23.35.254"});
for(const rejected of ["","172.23.35.255","172.23.35.254","172.23.35.9 172.23.35.8","172.23.36.9"]) {
 names.PC10=rejected;refuse();
}
names.PC10="打印机 172.23.35.9";
s.hosts[0].dhcp=true;refuse();s.hosts[0].dhcp=false;
names.PC11=names.PC10;refuse();delete names.PC11;
local.IP8="172.23.35.9";refuse();delete local.IP8;
s.pools.push({net:"N3/24",enabled:true});refuse();s.pools.pop();
p.cables[0].mb="VLAN 33";refuse();
""")


def test_backup_candidates_cover_the_entire_vlan_path_and_keep_its_main_link():
    run(r"""
const plan=backup();
const rows=choices(plan);
assert.equal(rows.length,2);
for(const r of rows){
 assert.equal(r.probe.kind,"backup");
 assert.deepEqual(r.blocks.map(b=>b.device),["SW71","SW17","SW92"]);
 assert.deepEqual(r.probe.sources,["PC10"]);
 assert.ok(r.blocks[1].commands.includes("vlan 35"));
 assert.equal(r.blocks[1].commands.filter(c=>c==="switchport trunk allowed vlan 1,35").length,2);
 assert.ok(!r.blocks[0].commands.includes("interface "+gi(13)));
 assert.ok(!r.blocks[2].commands.includes("interface "+gi(1)));
}
assert.ok(rows[0].blocks[2].commands.includes("interface "+gi(4)));
assert.ok(rows[1].blocks[2].commands.includes("interface "+gi(5)));
const secondary=p.cables[2];
secondary.ma="Trunk";
s.switchports.push({device:secondary.a,port:secondary.pa,trunk:true,allowed:"1-10,50"});
const change=choices(plan)[0].blocks[1].commands;
assert.ok(change.includes("switchport trunk allowed vlan add 35"));
assert.equal(change.filter(c=>c==="switchport trunk allowed vlan 1,35").length,1);
""")


def test_backup_rejects_unrelated_or_healthy_paths_and_protected_ports():
    run(r"""
const plan=backup(),fault=p.simulation.faults[0];
const refuse=()=>assert.deepEqual(choices(plan),[]);
fault.replies=[4,4,4];refuse();fault.replies=[4,0,4];
fault.sources=["PC12"];refuse();fault.sources=["PC10"];
plan.context.rule="GRAPH-cut";refuse();plan.context.rule="FAULT-UPLINK";
p.cables[3].ma="VLAN 22";assert.equal(choices(plan).length,1);
s.ports.push({device:"SW17",port:gi(6),group:5});refuse();s.ports.pop();
p.cables[2].mb="Access";refuse();p.cables[2].mb="";
plan.context.trial={...fault,kind:"backup"};
delete p.simulation;assert.equal(choices(plan).length,1);
delete plan.context.trial;refuse();
""")

