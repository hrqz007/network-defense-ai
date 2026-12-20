"""Reliability goals stay tied to their own failure, service and source."""

import shutil
import subprocess
from pathlib import Path

import pytest


def test_design_goals_filter_observations_and_keep_fault_deadlines_separate():
    path = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (path / "node_modules/esbuild").exists():
        pytest.skip("requires frontend dependencies")
    subprocess.run(
        ["node", "-"],
        input=r"""
const assert=require("node:assert/strict");
const m={exports:{}};
new Function("module",require("esbuild").buildSync({
 entryPoints:["src/designGoals.ts"],bundle:true,write:false,format:"cjs"
}).outputFiles[0].text)(m);
const {designGoals,goalFacts}=m.exports;
const facts=s=>goalFacts(designGoals(s));
const inspect=s=>facts(s).map(g=>[g.scope,g.service,g.limitMs||g.timing]);
const hospital=facts("【第 41 段】2.1.3可靠性要求\n【第 42 段】当单核心设备、单条网络链路出现故障时，系统可毫秒级自动切换至备用设备与备用链路。\n2.2.1三层架构");
assert.deepEqual(hospital.map(g=>[g.ref,g.scope,g.timing]),[
 ["2.1.3","core","ms"],["2.1.3","link","ms"],["2.2.1","layering","unspecified"]]);
assert.ok(hospital.every(g=>!("quote" in g) && !("location" in g) && !g.limitMs));
for(const sample of ["教材示例：单核心设备故障时应在50ms内切换。",
  "不要求单核心故障后切换。","单条线路中断后未实现自动切换。",
  "实测单台汇聚设备故障，业务在100ms内恢复。","“单核心故障必须毫秒级切换”仅供参考。"])
  assert.deepEqual(inspect(sample),[]);
assert.deepEqual(inspect("单条上联中断时，内外网均应在 350 ms 内恢复。"),[["link","all",350]]);
assert.deepEqual(inspect("单台核心设备故障或单条线路中断时，要求在250毫秒内切换。"),
 [["core","all",250],["link","all",250]]);
const source="单核心设备故障时，内网应在100毫秒内恢复，外网应在1.5秒内恢复";
assert.deepEqual(inspect(source),[["core","internal",100],["core","external",1500]]);
assert.ok(designGoals(source).every(g=>g.quote===source));
assert.deepEqual(inspect("单台核心设备故障时内网应在200ms内恢复，单条网络链路断开时外网应在3秒内恢复。"),
 [["core","internal",200],["link","external",3000]]);
assert.deepEqual(inspect("单核心设备故障时，内网必须保持可用，但不要求外网连续。"),
 [["core","internal","unspecified"]]);
assert.deepEqual(inspect("不承诺单台汇聚设备故障自动恢复，单条上联故障时必须在0.2秒内切换。"),
 [["link","all",200]]);
""",
        cwd=path,
        encoding="utf-8",
        check=True,
        timeout=20,
    )
