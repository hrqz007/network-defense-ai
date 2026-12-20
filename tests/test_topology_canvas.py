"""Exercise the shared interactive network canvas without student files or credentials."""

import shutil
import subprocess
from pathlib import Path

import pytest


def test_topology_canvas_uses_real_edges_and_stable_ids():
    frontend = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (frontend / "node_modules/esbuild").is_dir():
        pytest.skip("Requires the frontend build dependencies.")
    script = r"""
const source = String.raw`
import {renderToStaticMarkup as render} from 'react-dom/server';
import assert from 'node:assert/strict';
import {TopologyCanvas} from './src/TopologyCanvas';
import {diagram,graphIndex,fit,focusCamera,zoomAt,inSelection} from './src/topologyLayout';

const devices=Array.from({length:124},(_,i)=>({
  id:i<4?"SW"+(i+1):"PC"+(i-3),
  kind:i===0?"三层交换机":i<4?"交换机":"终端",features:[],vlans:[]
}));
const cable=(a,b,i)=>({a,b,pa:"FastEthernet0/"+i,pb:"FastEthernet0/2",ma:"",mb:"",media:"铜缆"});
const packet={devices,version:'9.0',skipped:0,other:0,cables:[
  cable("SW2","SW1",1),cable("SW1","SW2",2),
  cable("SW1","SW3",3), cable("SW2","PC1",4), cable("SW3","PC2",5)
]};
const layout=Object.fromEntries(devices.map(({id},i)=>[id,{x:i%13*90,y:Math.floor(i/13)*80,cluster:0}]));
layout.PC120.y=23000;
const original=JSON.stringify({layout,packet});
const g=graphIndex(packet);
const raw=diagram(g,"原始",layout);
assert.equal(raw.nodes.length,124);
assert.equal(raw.distant,1);
assert(raw.bounds.h>raw.home.h*20);
const home=focusCamera(raw,g,[],870,540);
assert(home.k>fit(raw.bounds,870,540).k*20);
for(const {w,h} of [{w:365,h:380},{w:900,h:640}]){
  for(const ids of [["SW1"],["SW2","PC1"],["PC120"],["PC120","SW2"]]){
    const camera=focusCamera(raw,g,ids,w,h);
    const visible=inSelection(raw.nodes,camera,{x:w,y:h},{x:0,y:0});
    for(const id of ids)assert(visible.includes(id),id);
  }
}
const pivot={x:371,y:183};
const zoom=zoomAt(home,pivot,home.k*1.35);
for(const axis of ["x","y"]){
  assert(Math.abs((pivot[axis]-home[axis])/home.k-(pivot[axis]-zoom[axis])/zoom.k)<1e-8);
}
const role={"SW1":"核心层","SW2":"汇聚层","SW3":"接入层"};
const layered=diagram(g,"分层",undefined,[],role);
assert.equal(layered.nodes.length,124);
assert.equal(diagram(g,"原始",undefined).mode,"分层");
const top=id=>layered.nodes.find(n=>n.id===id).y;
assert(top("SW1")<top("SW2")&&top("SW2")<top("SW3")&&top("SW3")<top("PC1"));
const one=diagram(g,"局部",layout,["SW2"]);
assert.deepEqual(one.nodes.map(n=>n.id).sort(),["PC1","SW1","SW2"]);
const neighborhood=diagram(g,"局部",undefined,["SW2","SW1","PC1"]);
const row=id=>neighborhood.nodes.find(n=>n.id===id).y;
assert(row("SW1")<row("SW2")&&row("SW2")<row("PC1"));
const localCamera=focusCamera(neighborhood,g,["SW2"],320,334);
for(const n of neighborhood.nodes){
  const y=n.y*localCamera.k+localCamera.y;
  assert(y>48&&y<265);
}
assert.equal(g.neighbors.get("SW2").size,2);
assert.notEqual(g.offsets[0],0);
assert.equal(g.offsets[0],g.offsets[1]); // opposite orientations, distinct curves
assert.equal(JSON.stringify({layout,packet}),original);

const opts={packet,layout,names:{SW2:"分诊候诊",SW1:"<测试>"},selected:["SW2","SW1"],
  issues:{SW2:"风险"},cableIssues:{0:"问题"},cableIndex:0,path:["SW2","SW1"],onSelect(){},onAsk(){}};
const html=render(<TopologyCanvas {...opts}/>);
assert(html.includes("分诊候诊（SW2）")&&html.includes("&lt;测试&gt;")&&!html.includes("<测试>"));
assert.equal((html.match(/data-device=/g)||[]).length,124);
assert.equal((html.match(/data-cable=/g)||[]).length,5);
assert(html.includes('data-cable="0"')&&html.includes("铜缆 问题"));
assert(html.includes("FastEthernet0/1")&&html.includes("风险"));
assert(!html.includes("NaN")&&!html.includes("Infinity"));
for(const label of ["整网","聚焦所选","图层","框选","放大","缩小"])assert(html.includes('aria-label="'+label+'"'));
const partial={SW1:layout.SW1,SW2:layout.SW1, SW3:{x:0,y:0,cluster:1}};
const mixed=diagram(g,"原始",partial);
assert.equal(mixed.nodes.length,124);
assert.equal(new Set(mixed.nodes.map(n=>n.x+","+n.y)).size,124);
assert(mixed.groups.some(g=>g.title==="无坐标"));
const full={...packet,devices:Array.from({length:512},(_,i)=>({...devices[3],id:"SW"+(i+1)})),
  cables:Array.from({length:512},(_,i)=>cable("SW"+(i+1),"SW"+((i+1)%512+1),i+1))};
const mesh=diagram(graphIndex(full),"分层");
assert.equal(new Set(mesh.nodes.map(n=>n.x+","+n.y)).size,512);
assert.equal(inSelection(mesh.nodes,fit(mesh.bounds,760,480),{x:0,y:0},{x:760,y:480}).length,512);
`;
const result=require("esbuild").buildSync({stdin:{contents:source,resolveDir:process.cwd(),
 loader:"tsx"},platform:"node",bundle:true,format:"cjs",jsx:"automatic",loader:{".css":"empty"},
 packages:"external",write:false,logLevel:"silent"});
new Function("require",result.outputFiles[0].text)(require);
"""
    subprocess.run(
        ["node"], input=script.encode("utf-8"), cwd=frontend, check=True, timeout=30
    )

