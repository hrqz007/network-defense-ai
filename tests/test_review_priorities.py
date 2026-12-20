"""The two clients use the same short list. The source review remains intact."""

import shutil
import subprocess
from pathlib import Path

import pytest


def test_review_priorities_rank_evidence_without_merging_unrelated_links():
    root = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (root / "node_modules/esbuild").is_dir():
        pytest.skip("Requires frontend dependencies.")
    script = r"""
const source = String.raw`
import assert from "node:assert/strict";
import {reviewPriorities} from "./src/EngineeringReview";
import {SimulationStatus} from "./src/SimulationPanel";
import {renderToStaticMarkup} from "react-dom/server";
function summary(overrides={}) {
  const simulation={state:"completed",stable:true,devices:2,links:1,seconds:240,...overrides};
  const packet={simulation,devices:[{},{}],cables:[{}],skipped:0,other:0};
  return renderToStaticMarkup(<SimulationStatus packet={packet}/>);
}
assert.match(summary(), /本机仿真已完成</);
assert.match(summary({unsupported:65,boundary:1}), /覆盖有限.*1 台仅部分支持，65 条命令未支持/);
assert.match(summary({truncated:true}), /部分完成.*采样提前结束/);
assert.match(summary({devices:1}), /覆盖有限.*设备未全部纳入/);
assert.match(summary({state:"timeout"}), /仿真超时.*静态分析/);
function finding(ref,rule,level,devices=[],evidence="",title=rule){
  return {ref,rule,level,devices,evidence,title};
}
const a = finding("E1","GRAPH-cut","风险",["SW3","PC1"],"通向外网");
const b = finding("E2","GRAPH-cut","风险",["SW3","PC2"],"通向服务器");
const c = finding("E3","IP-03","问题",["PC8"]);
const d = finding("E4","RUN-NAT-RESULT","风险",["R1"]);
const e = finding("E5","RUN-ROUTE-CHECK","待验证",["R3"]);
const ok = finding("E6","LAYERS","合理");
const view={findings:[e,a,b,d,c,ok],recommended:["E1","E5"]};
const prior=JSON.stringify(view);
assert.deepEqual(reviewPriorities(view),[[c],[d],[a,b]]);
assert.equal(JSON.stringify(view),prior);
assert.deepEqual(reviewPriorities({findings:[ok]}),[]);
const wire = finding("E7","RT-09","风险",["R4","SW2"],
  "R4 FastEthernet0/1 为 N17/30，SW2 FastEthernet0/24 为 N16/30。");
const ospf = finding("E8","SIM-OSPF-PEER","风险",["SW2","R4"],
  "SW2 FastEthernet0/24 与 R4 FastEthernet0/1 的网段不同。");
const parallel = {...wire,ref:"E9",evidence:wire.evidence.replace("0/1","0/2")};
assert.deepEqual(reviewPriorities({findings:[wire,ospf,parallel]}),[[wire,ospf],[parallel]]);
const ports=["SW2","SW3","SW4"].map(device=>({device,port:"Vlan30",
  net:"N4/24",helpers:[device==="SW4"?"IP8":"IP6"]}));
const findings=ports.map(({device},i)=>
  finding("E"+i,"GRAPH-helper","风险",[device],"",device+" · Vlan30 的中继目标"));
assert.deepEqual(reviewPriorities({findings,packet:{signals:{ports}}}),
  [[findings[0],findings[1]],[findings[2]]]);
const lesson = finding("E10","LESSON-6-1","待验证",["R3"],"可对照 E5 的记录。");
assert.deepEqual(reviewPriorities({...view,focus:["6-1"],lessons:[lesson]}),[[e]]);
const hsrp = finding("E11","RUN-HSRP-GATEWAY","风险",["SW1","SW2"],
  "SW1 Vlan20 组 20 v1 虚拟地址 IP5。");
const lease = finding("E12","SIM-DHCP-HSRP","风险",["PC3","SRV1","SW2","SW1"],
  "PC3 取址使用 SW2 Vlan20 的接口地址。HSRP 组 20 使用虚拟地址 IP5。");
const separate = {...lease,ref:"E13",evidence:lease.evidence.replace("IP5","IP6")};
assert.deepEqual(reviewPriorities({findings:[hsrp,lease,separate]}),[[hsrp,lease],[separate]]);
const address = finding("E14","RUN-HSRP-PAIR","风险",["SW2","SW1"],
  "SW2 Vlan20 组 20 v1 虚拟地址 IP5。虚拟地址与真实接口地址相同。");
const simulated = finding("E15","SIM-HSRP-vip-equals-local","风险",["SW2"],
  "SW2 Vlan20 组 20 的接口地址与虚拟地址重复。");
const review = {findings:[address,simulated],
  packet:{signals:{ports:[{device:"SW2",port:"Vlan20",address:"IP5",virtual:["IP5"]}]}}};
assert.deepEqual(reviewPriorities(review),[[address,simulated]]);
review.packet.signals.ports[0].address = "IP4";
assert.deepEqual(reviewPriorities(review),[[address],[simulated]]);
`;
const output = require("esbuild").buildSync({
  stdin:{contents:source,resolveDir:process.cwd(),loader:"tsx"},
  bundle:true,write:false,format:"cjs",platform:"node",packages:"external",jsx:"automatic",
  loader:{".css":"empty"},logLevel:"silent",
});
new Function("require",output.outputFiles[0].text)(require);
"""
    subprocess.run(["node"], input=script.encode(), cwd=root, check=True, timeout=30)
