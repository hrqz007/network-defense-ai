"""Build the shared audit-to-practice components in memory, without HTTP or a browser."""

import shutil
import subprocess
from pathlib import Path

import pytest


def test_saved_review_handoff_does_not_upload_other_draft_materials():
    root = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (root / "node_modules/esbuild").is_dir():
        pytest.skip("Requires the frontend build dependencies.")
    script = r"""
const source = String.raw`
import React from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import assert from 'node:assert/strict';
import {AuditSource, auditSelection, bindPracticeNames} from './src/auditPractice';
import {localNames, rememberNames} from './src/packetView';
import {initial, practiceMaterials, Setup} from './src/setup';
const review={id:"a".repeat(32), mode:"联合点评", title:"项目甲", claims:3,
  overview:{counts:{devices:4,links:3}},proofs:[{device:"SW1"}],
  findings:[{area:"默认路由"}]};
const selected=auditSelection(review);
assert.equal(selected.mode,"image");
assert.equal(auditSelection({mode:"报告点评"}).mode,"document");
assert.equal(auditSelection({mode:"工程点评"}).mode,"image");
const draft={...initial,...selected,difficulty:"基础应用",limit:8};
for(const online of [true,false]){
  const mixed={...draft,topic:"旧题",text:"旧报告",packet:{},pictures:[{url:"private",selected:true}]};
  assert.deepEqual(practiceMaterials(mixed,online),{audit_id:review.id});
}
const plain=practiceMaterials({...initial,mode:"document",text:"新报告"},false);
assert.equal(plain.text,"新报告");
assert(!("audit_id" in plain));
for(const prefix of ["","prep/"]){
  const studio={prefix,guides:[],config:{provider:"demo",configured:true},presets:{demo:{name:"demo"}}};
  const page=render(<Setup {...{draft,studio}} />);
  for(const t of ["更换点评","项目甲","4 台设备","运行记录 1 组","开始 AI 答辩","按点评自练","基础应用","8 轮"])
    assert(page.includes(t),t);
  assert(!page.includes('type="file"'));
}
rememberNames(review.id,{SW1:"PRIVATE_LOCAL"});
bindPracticeNames("first",draft);
assert.equal(localNames("first").SW1,"PRIVATE_LOCAL");
const run={id:"first",overview:review.overview,audit_context:{...review,proofs:1,
  summary:"提取的摘要", items:[{ref:"E1",title:"目标前缀",evidence:"两台网关",verify:"核对回程"}],
  rows:[{source:"第 7 段",document:"业务范围",project:"已核对"}],
  relations:[{title:"网关与出口",evidence:"去程情况",verify:"复测路径"}]}};
const replay=auditSelection(run);
assert.deepEqual(practiceMaterials(replay,false),{audit_id:review.id});
bindPracticeNames("second",replay);
assert.equal(localNames("second").SW1,"PRIVATE_LOCAL");
bindPracticeNames("third",auditSelection({...review,id:"b".repeat(32)}));
assert.equal(localNames("third"),undefined);
const room=render(<AuditSource s={run}/>);
for(const text of ["资料来源","项目甲","提取的摘要","第 7 段","目标前缀","网关与出口"])
  assert(room.includes(text),text);
assert(!room.includes("PRIVATE_LOCAL") && !room.includes("核对回程"));
assert(render(<AuditSource s={run} review/>).includes("核对回程"));
assert.equal(render(<AuditSource s={{}}/>),"");
`;
const result=require("esbuild").buildSync({stdin:{contents:source,resolveDir:process.cwd(),
 loader:"tsx"},platform:"node",bundle:true,format:"cjs",loader:{".css":"empty"},
 packages:"external",write:false,logLevel:"silent"});
new Function("require",result.outputFiles[0].text)(require);
"""
    subprocess.run(["node", "-e", script], cwd=root, check=True, timeout=30)
