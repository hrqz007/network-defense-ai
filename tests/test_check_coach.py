"""Exercise the shared, offline teaching layer with synthetic engineering results."""

import shutil
import subprocess
from pathlib import Path

import pytest


def test_check_coach_matches_device_and_business_without_overclaiming():
    root = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (root / "node_modules/esbuild").is_dir():
        pytest.skip("Requires frontend dependencies.")
    script = r"""
const source = String.raw`
import assert from "node:assert/strict";
import {describeCheck, studentChecks} from "./src/CheckCoach";
const terminal={ref:"E9",level:"问题",title:"终端网关不匹配",rule:"IP-03",devices:["PC52","SW21"]};
const printer={...terminal,ref:"E12",devices:["PC20","SW6"],deviceKinds:{PC20:"打印机"}};
assert.match(describeCheck(terminal).title,/PC52/);
assert.doesNotMatch(describeCheck(terminal).meaning,/打印机/);
assert.match(describeCheck(printer).meaning,/打印机/);
const route={...terminal,ref:"E8",level:"风险",rule:"RT-07",devices:["R5","R8"]};
assert.match(describeCheck(route).title,/R5 和 R8 可能/);
const graph={...route,ref:"E17",rule:"GRAPH-cut",devices:["SW4"],design:{
  device:"SW4",verdict:"目标冲突",trialIndexes:[0,1],headline:"SW4—SW13 单线断开",
  basis:"报告承诺。样本有限。",steps:["确认接口"],acceptance:"再测原来的业务"}};
const whole={device:"SW4",state:"tested",metrics:[{kind:"internal",total:10,down:0,restored:9}]};
const line={device:"SW4",peer:"SW13",port:"FastEthernet0/8",state:"tested",metrics:[
  {kind:"gateway",total:10,down:10,restored:10},
  {kind:"internal",total:10,down:7,restored:9}]};
const lesson=describeCheck(graph,{trials:[whole,line]});
assert.equal(lesson.trial,line);
const selected={...graph,design:{...graph.design,chosenTrial:0,chosenMetric:"internal"}};
assert.equal(describeCheck(selected,{trials:[whole,line]}).trial,whole);
const partial={...whole,state:"partial",reason:"未观察到基线流量"};
assert.equal(describeCheck(graph,{trials:[partial]}).metric,undefined);
assert.match(lesson.title,/SW4 和 SW13.*3 台设备/);
assert.match(lesson.simple,/出口/);
assert.equal(lesson.metric.restored,9);
assert.equal(describeCheck(graph,{trials:[{...whole,state:"unsupported"}]}).metric,undefined);
assert.equal(describeCheck(graph,{trials:[{...whole,metrics:[{kind:"http",total:8,down:8}]}]}).metric,undefined);
const rows=[route,printer,terminal,graph], priorities=[[terminal],[route],[graph]];
assert.deepEqual(studentChecks(rows,priorities,false).map(f=>f.ref),["E9","E17","E8","E12"]);
assert.deepEqual(studentChecks(rows,[[route]],true),[route]);
assert.equal(studentChecks([],[],false).length,0);
`;
const output = require("esbuild").buildSync({
  stdin:{contents:source,resolveDir:process.cwd(),loader:"tsx"},
  bundle:true,write:false,format:"cjs",platform:"node",packages:"external",jsx:"automatic",
  loader:{".css":"empty"},logLevel:"silent",
});
new Function("require",output.outputFiles[0].text)(require);
"""
    subprocess.run(["node"], input=script.encode(), cwd=root, check=True, timeout=30)

