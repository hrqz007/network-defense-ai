"""Exercise the two clients' device map without any files, accounts or network."""

import shutil
import subprocess
from pathlib import Path

import pytest


def test_device_names_are_local_scoped_and_recoverable():
    frontend = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (frontend / "node_modules/esbuild").is_dir():
        pytest.skip("Requires the frontend build dependencies.")
    script = r"""
const source = String.raw`
import React from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import assert from 'node:assert/strict';
import {readNetwork} from './src/packet';
import {auditSelection,bindPracticeNames,AuditSource} from './src/auditPractice';
import {practiceMaterials,initial} from './src/setup';
import {PacketSummary,DeviceDirectory,PacketLinks} from './src/packetView';
import {localNames,localConfig,localLayout,keepNames,retainedNames,deviceIds,labelDevices,
        setDeviceOwner,forgetNames,rememberNames,sameProject,sameAddressBook,
        useGuideProject} from './src/deviceNames';
import {guideSelection} from './src/guideContext';

function device(i, name, x, cluster){
 return "<DEVICE><ENGINE><TYPE>Switch</TYPE><NAME>"+name+"</NAME><SAVE_REF_ID>"+i+
  "</SAVE_REF_ID></ENGINE><WORKSPACE><LOGICAL><X>"+x+"</X><Y>"+i+
  "</Y><DEVCLUSTERID>"+cluster+"</DEVCLUSTERID></LOGICAL></WORKSPACE></DEVICE>";
}
function wire(a,b,pa,pb) {
 return "<LINK><TYPE>eCopper</TYPE><CABLE><FROM>"+a+"</FROM><TO>"+b+
  "</TO><PORT>"+pa+"</PORT><PORT>"+pb+"</PORT></CABLE></LINK>";
}
const preview=readNetwork("<PACKETTRACER5><VERSION>9.0</VERSION><NETWORK><DEVICES>"+
 device(1,"图书馆",0,"sensitive-cluster")+device(2,"图书馆",112.5,"sensitive-cluster")+
 device(3,"SW2",30,"alt")+device(4,"","NaN","alt")+
 "</DEVICES><LINKS>"+wire(2,1,"FastEthernet0/1","FastEthernet0/2")+
 wire(2,1,"FastEthernet0/3","FastEthernet0/4")+"</LINKS></NETWORK></PACKETTRACER5>");
const {packet,names,layout}=preview;
assert.deepEqual(layout.SW1,{x:0,y:1,cluster:0});
assert.deepEqual(layout.SW2,{x:112.5,y:2,cluster:0});
assert.equal(layout.SW3.cluster,1);
assert.equal(layout.SW4,undefined);
assert.equal(labelDevices("图中SW2和sw1，与SW3、SW4",names),
 "图中图书馆（SW2）和图书馆（SW1），与SW2（代号 SW3）、SW4");
assert.equal(labelDevices("ASW2 SW20 X_SW2 SW2abc SW2",names),
 "ASW2 SW20 X_SW2 SW2abc 图书馆（SW2）");
assert.equal(labelDevices("SW2",undefined),"SW2");
assert.equal(labelDevices("打印机 PC29 的默认网关不匹配",{PC29:"行政区打印机"}),
 "行政区打印机（PC29） 的默认网关不匹配");
assert.equal(labelDevices("打印机 PC29 的默认网关不匹配",{PC29:"行政区"}),
 "打印机 行政区（PC29） 的默认网关不匹配");
assert.deepEqual(deviceIds("SW2,sw1 / SW1 SW20 SW99",packet),["SW2","SW1"]);
assert.equal(sameProject(packet,{...packet,simulation:{state:"timeout"}}),true);
for(const change of [
 p=>p.cables[1].pb="FastEthernet0/5",p=>p.devices[0].vlans.push(70),
 p=>p.version="8.1",p=>p.devices.reverse(),p=>p.cables.pop()]){
 const other=structuredClone(packet);
 change(other); assert.equal(sameProject(packet,other),false);
}
const pub=render(<PacketSummary packet={packet} names={names} onRetain={()=>{}}/>);
assert(pub.includes("共用电脑请勿勾选") && !pub.includes('checked=""'));
assert(!pub.includes("图书馆"));
const labeled=render(<PacketSummary packet={packet} names={names} showByDefault/>);
assert(labeled.includes("图书馆（SW2）"));
const panel=render(<DeviceDirectory id="one" packet={packet} focus="SW2"/>);
assert(panel.includes("查找原设备名与接线") && !panel.includes("图书馆"));
const links=render(<PacketLinks packet={packet} names={names} lines={["SW1 — SW2"]} onToggle={()=>{}}/>);
assert(links.includes("2 条线缆") && links.includes("图书馆（SW2）"));
assert(links.indexOf("FastEthernet0/2")<links.indexOf("FastEthernet0/1"));

for(const online of [false,true]){
 const draft={...initial,mode:"image",packet,names,layout,localConfig:["sensitive-IP"],keepDeviceNames:true};
 const body=JSON.stringify(practiceMaterials(draft,online));
 for(const value of ["图书馆","sensitive-","112.5","layout","keepDeviceNames"])assert(!body.includes(value),value);
}
const {sessionStorage:tab, localStorage:disk}=window;
function addresses(project) {
 let value;
 function Probe(){value=useGuideProject(project)?.localAddresses;return null}
 render(<Probe/>);
 return value;
}
const auditMap={ips:{"192.0.2.8":"IP1"},nets:{"192.0.2.0/24":"N1/24"}};
const alternate={ips:{"198.51.100.7":"IP1"},nets:{}};
const resolved={IP1:"192.0.2.8","N1/24":"192.0.2.0/24"};
const imported={mode:"image",packet,auditMap,names,layout,pictures:[]};
assert.deepEqual(addresses(imported),resolved);
const checked=structuredClone(packet);
for(const [id,kind] of [["R1","路由器"],["PC1","终端"],["PC2","终端"],["SRV1","服务器"]])
 checked.devices.push({id,kind,features:[],vlans:[]});
checked.signals.egress=[{device:"R1",reason:"wan",inside:"Gi0/0",outside:"Gi0/1",direction:"match",
 acl:"office-sensitive",sources:[{sample:"PC1",missed:"PC2",net:"N1/24",vlan:30,coverage:"some",
 total:2,matched:1,route:"candidate",back:"unknown",gateway:"SW2",path:["PC1","SW2","R1"]}]}];
checked.simulation={state:"completed",nat:[
 {device:"R1",source:"PC2",target:"SRV1",protocol:"http",via:true,status:"reply_only"},
]};
const issue={title:"R1 · NAT 源匹配有缺口",rule:"EGRESS-ACL",devices:["R1","PC2","SW2"],
 level:"风险",evidence:"private-sensitive",verify:"192.0.2.8"};
const project={...imported,packet:checked,findings:[issue],exitPolicy:"local"};
const sent=guideSelection(project,["PC2"],"请复核「"+issue.title+"」");
for(const v of ["出网策略 local","R1 出网复核 EGRESS-ACL PC2","内侧 Gi0/0 外侧 Gi0/1",
 "源匹配 some 1/2 未匹配 PC2","候选路径 PC1→SW2→R1","独立仿真 PC2 → SRV1 http","reply_only"])
 assert(sent.includes(v),v);
for(const v of ["sensitive","192.0.2.","图书馆",issue.title])assert(!sent.includes(v),v);
assert(!guideSelection(project,["PC2"],"检查 DHCP").includes("出网复核"));
assert(guideSelection(project,["*"],"外网能访问吗").includes("R1 出口候选"));
assert(sent.length<=6000);
const savedProject={...project,packet:{...checked,simulation:undefined},
 egress:[{device:"R1",probes:[{source:"PC2",target:"SRV1",via:true,protocol:"HTTP",status:"reply_only",
 result:"sensitive"}]}]};
const restored=guideSelection(savedProject,["PC2"],"请复核「"+issue.title+"」");
assert(restored.includes("独立仿真 PC2 → SRV1 http 经过候选出口 reply_only"));
assert(!restored.includes("sensitive"));
assert(sameAddressBook(packet,structuredClone(packet)));
const changed=structuredClone(packet);
changed.signals.ports.push({device:"SW2",port:"Vlan30",address:"IP1",helpers:["IP2"]});
assert(!sameAddressBook(packet,changed));
for(const online of [false,true]) {
 setDeviceOwner(online ? "alice" : undefined);
 rememberNames("prior",names,[],packet,layout,true,auditMap);
 rememberNames("another",names,[],packet,layout,false,alternate);
 assert.equal(addresses({...imported,id:"another"}).IP1,"198.51.100.7");
 assert.equal(addresses({...imported,id:"absent"}),undefined);
 bindPracticeNames("linked",auditSelection({id:"prior",packet}));
 bindPracticeNames("fromFile",imported);
 for(const id of ["prior","linked","fromFile"]) assert.deepEqual(addresses({id,packet}),resolved);
 const outgoing=JSON.stringify([practiceMaterials(imported,online),
     guideSelection({...imported,localAddresses:resolved},["SW2"],"DHCP"),...tab.values(),...disk.values()]);
 assert(!outgoing.includes("192.0.2.") && !outgoing.includes("198.51.100."));
 forgetNames("another");
 assert.equal(addresses({id:"another",packet}),undefined);
 setDeviceOwner("bob");
 assert.equal(addresses({id:"prior",packet}),undefined);
 setDeviceOwner(online ? "alice" : undefined);
 assert.equal(addresses({id:"prior",packet}),undefined);
 for(const id of ["prior","linked","fromFile"]) forgetNames(id);
}
setDeviceOwner();
rememberNames("review",names,["sensitive-IP"],packet,layout);
rememberNames("other",{SW2:"体育馆"});
assert.equal(localNames("review").SW2,"图书馆");
assert.equal(localNames("other").SW2,"体育馆");
assert.equal(tab.length,2); assert.equal(disk.length,0);
for(const value of ["sensitive-","FastEthernet","cables"])assert(!tab.getItem(tab.key(0)).includes(value));
setDeviceOwner("A");
assert(!localNames("review"));
rememberNames("review",{SW2:"A1"},["private"],undefined,{SW2:layout.SW2},true);
assert.equal(disk.length,1);
const draft=auditSelection({id:"review",mode:"工程点评",packet});
assert.equal(draft.audit.keepDeviceNames,true);
bindPracticeNames("answer",draft);
assert.equal(retainedNames("answer"),true);
const source=render(<AuditSource s={{id:"answer",audit_context:{summary:"SW2"}}}/>);
assert(source.includes("A1（SW2）"));
setDeviceOwner("B");
assert(!localNames("answer"));
rememberNames("review",{SW2:"B1"});
setDeviceOwner("A");
assert.equal(localNames("review").SW2,"A1");
assert.equal(localLayout("answer").SW2.x,112.5);
assert.equal(localConfig("answer"),undefined);
assert.equal(keepNames("review",false),true);
assert.equal(disk.length,1);
window.dispatchEvent(new Event("sessionExpired"));
assert(!localNames("answer"));
setDeviceOwner("A");
assert(!localNames("review"));
assert.equal(localNames("answer").SW2,"A1");
forgetNames("answer"); assert.equal(disk.length,0);
setDeviceOwner("B");
assert.equal(localNames("review").SW2,"B1");
setDeviceOwner();
assert.equal(localNames("review").SW2,"图书馆");
assert.equal(localLayout("review").SW2.x,112.5);
assert.equal(localConfig("review"),undefined);
disk.blocked=true;
assert.equal(keepNames("review",true),false);
assert.equal(retainedNames("review"),false);
setDeviceOwner("A");setDeviceOwner();
assert.equal(localNames("review").SW1,"图书馆");
tab.blocked=true;
assert.equal(rememberNames("temporary",names,[],packet,layout,true),false);
assert.equal(localNames("temporary").SW1,"图书馆");
forgetNames("review");assert(!localNames("review"));
`;
class Storage extends Map {
 get length(){return this.size}
 key(i){return [...this.keys()][i]}
 setItem(key,value){if(this.blocked)throw new Error("Restricted");this.set(key,value)}
 getItem(key){return this.get(key)??null}
 removeItem(key){this.delete(key)}
}
globalThis.window=Object.assign(new EventTarget(),{sessionStorage:new Storage,localStorage:new Storage});
const result=require("esbuild").buildSync({stdin:{contents:source,resolveDir:process.cwd(),
 loader:"tsx"},platform:"node",bundle:true,format:"cjs",loader:{".css":"empty"},
 packages:"external",write:false,logLevel:"silent"});
new Function("require",result.outputFiles[0].text)(require);
"""
    subprocess.run(
        ["node"], input=script.encode("utf-8"), cwd=frontend, check=True, timeout=30
    )
