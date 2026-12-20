"""Check the shared online/portable student views without network or private files."""

import shutil
import subprocess
from pathlib import Path

import pytest


def test_project_device_labels_and_precise_replay_evidence():
    root = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (root / "node_modules/esbuild").is_dir():
        pytest.skip("Requires the frontend build dependencies.")
    script = r"""
const source = String.raw`
import React from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import assert from 'node:assert/strict';
import {rememberNames, forgetNames} from './src/packetView';
import {Room, Material, Report} from './src/practiceRoom';
import {Reference, Discussion} from './src/courseScope';
import {NetworkReview} from './src/networkReview';
const names={SW2:"楼宇汇聚",SW20:"宿舍接入",R1:"出口路由"};
const devices=Object.keys(names).map(id=>({id,kind:"设备",features:[],vlans:[]}));
const packet={version:"8.2", devices, cables:[
  {a:"SW20",b:"SW2",pa:"Fa0/1",pb:"Fa0/2",media:"铜缆"},
  {a:"R1",b:"SW2",pa:"Gi0/0",pb:"Gi0/1",media:"铜缆"},
]};
const fact={location:"工程线缆 1–2",links:[{},{}],
  detail:"SW20（Fa0/1） — SW2（Fa0/2）；R1（Gi0/0） — SW2（Gi0/1）"};
const t={ref:1,question:"SW2与R1之间如何验证？",connections:["SW2 — R1"],
  answer:"我认为 SW2 需要检查",reference:{example:"检查 SW2 上联",principle:"检查端口",verify:"检查 R1"},
  review:{comment:"SW2 还需核对",gap:"在 R1 做验证"}};
const overview={counts:{devices:3,links:2},roles:[{name:"汇聚",nodes:[{id:"SW2",basis:"汇集 SW20"}]}],
  paths:[{label:"出口",path:["SW2","R1"]}],cards:[],
  simulation:{summary:"路由表",lines:["SW2 直连"],leases:[
    {device:"SW20",path:"经 SW2",verified:true,status:"通过",detail:"R1 供址"}]}};
const s={id:"run",mode:"image",level:"引导练习",calls:[],events:[],turns:[t],
  project:{brief:"测试",facts:[fact]},images:[],tools:[],diagnosis:{verdict:"核查 R1"},
  packet,overview,limit:5,draft:"",report:{summary:"核验 SW2",checks:[],todo:["检查 R1"],resources:[]}};
const snapshot=JSON.stringify(s);
rememberNames(s.id,names,[],packet);
for (const studio of [{prefix:""},{prefix:"prep/"}]) {
  const room=render(<Room s={s} studio={studio}/>);
  assert(room.includes("楼宇汇聚（SW2）与出口路由（R1）之间如何验证？"));
  assert(room.includes("tcMain") && room.includes("查找原设备名与接线") && room.includes("Gi0/1"));
  const material=render(<Material s={s} />);
  assert.match(material,/class="pktCited"[^>]*>.*出口路由（R1）.*Gi0\/0.*楼宇汇聚（SW2）.*Gi0\/1/);
  const replay=render(<Report s={s} studio={studio}/>);
  for(const text of ["核验 楼宇汇聚（SW2）","楼宇汇聚（SW2） 还需核对",
    "检查 楼宇汇聚（SW2） 上联","检查 出口路由（R1）","我认为 SW2 需要检查"])
    assert(replay.includes(text),text);
  const citation=replay.match(/class="citation"[^>]*>(.*?)<\/button>/s)[1];
  assert(citation.includes("Gi0/1") && !citation.includes("Fa0/2"));
  const rubric=[30,20,20,5,25].map((max,i)=>({name:"课程指标"+i,max}));
  const checks=rubric.map((_,i)=>({turn:i===3?0:1,advice:"复核依据"+i}));
  const corrected=render(<Report studio={{...studio,rubric}} s={{...s,
    turns:[{...t,review:{...t.review,status:"需修正"}}],
    report:{...s.report,priority_turn:1,checks,retry:t.question}}} />);
  assert(corrected.includes("先纠正这一点") && corrected.includes("回看第 1 轮"));
  assert(corrected.indexOf("五项自查") < corrected.indexOf("tcMain"));
  assert.equal(corrected.match(/<details class="crit">/g).length,5);
  for(const [i,r] of rubric.entries()){
    assert(corrected.includes(r.name+"　"+r.max+"%") && corrected.includes("复核依据"+i));
  }
  assert(!corrected.includes("再练一题") && corrected.includes("待补证据"));
  assert.equal(render(<Reference value={{}}/>),"");
  const example=render(<Reference value={{example:"检查两端",verify:"检查两端"}}/>);
  assert.equal(example.match(/检查两端/g).length,1);
  assert(render(<Discussion offline={true}/>).includes("讨论不随回答提交给教师"));
  const net=render(<NetworkReview id={s.id} packet={packet} review={overview}/>);
  assert(net.includes("汇集 宿舍接入（SW20）") && net.includes("经 楼宇汇聚（SW2）"));
  assert(net.includes("出口路由（R1） 供址"));
  const other=render(<Room s={{...s,id:"other"}} studio={studio}/>);
  assert(other.includes(t.question) && !other.includes("楼宇汇聚"));
}
assert.equal(snapshot,JSON.stringify(s));
forgetNames(s.id);
const restored=render(<Report s={s} studio={{}}/>);
assert(restored.includes("pktLocator") && !restored.includes("楼宇汇聚"));
`;
const result=require("esbuild").buildSync({stdin:{contents:source,resolveDir:process.cwd(),
 loader:"tsx"},platform:"node",bundle:true,format:"cjs",loader:{".css":"empty"},
 packages:"external",write:false,logLevel:"silent"});
new Function("require",result.outputFiles[0].text)(require);
"""
    subprocess.run(["node", "-e", script], cwd=root, check=True, timeout=30)
