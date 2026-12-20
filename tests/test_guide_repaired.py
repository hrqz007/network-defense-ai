"""Regression checks for a question through browser evidence and the guide API."""

import asyncio
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from app import project_guide as guide

QUESTIONS = {
    "R1": "R1 和 SW5 的默认路由互指，怎么修复？请直接给我能粘贴到当前工程的修改命令和验证办法。",
    "SW1": "SW1 到 SW2 的主链路断开后到网关不通，备用上联为什么不工作？请结合工程给出可以直接复制的修复命令。",
    "SW19": "SW19 连 SW4 和 SW3 的两个三层端口网段不匹配，应该怎么修复？请给出这个工程可以直接粘贴的修改命令。",
    "SW25": "SW25 和 SW2 相连的两个接口网段不匹配，请根据当前工程给我可以直接复制的修改命令。",
    "PC29": "打印机 PC29 的默认网关不匹配，要怎么改？告诉我应该在哪里填哪些值，以及如何验证。",
    "R2": "这个工程 R2 的 NAT 有没有生效？要改吗？请给出判断依据和对应验证命令。",
}


@pytest.fixture(scope="module")
def projects():
    root = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (root / "node_modules/esbuild").is_dir():
        pytest.skip("Requires the frontend build dependencies.")
    script = r"""
const {outputFiles}=require("esbuild").buildSync({stdin:{
 contents:'export * from "./src/guideContext";export * from "./src/guideLesson";export * from "./src/networkLesson"',
 resolveDir:process.cwd()},bundle:true,platform:"node",format:"cjs",write:false});
const mod={exports:{}};new Function("module",outputFiles[0].text)(mod);
const {guideSelection,guideQuestion,guideLesson,lessonFocus,networkLesson,rememberReading}=mod.exports;
const questions=JSON.parse(require("node:fs").readFileSync(0,"utf8"));
const samples=Array.from({length:12},(_,i)=>({source:"PC"+(i+1),target:"SRV1",protocol:"http",reply:false}));
const devices=["SW1","SW2","SW3","SW4","SW5","SW19","SW25","SW28","PC29","R1","R2","SRV1","SRV2","SRV3","SRV4","SRV8",...samples.map(a=>a.source)]
 .map(id=>({id,kind:id.startsWith("R")?"路由器":id.startsWith("PC")?"打印机":"交换机",features:[],vlans:[]}));
const wires=[
 ["SW1",24,"SW2",24],["SW1",23,"SW4",9],["SW4",2,"SW2",2],
 ["SW19",1,"SW3",2],["SW4",3,"SW19",8],["SW25",4,"SW2",11],["SW2",10,"SW28",3],["R1",0,"SW5",1],
];
const cables=wires.map(([a,pa,b,pb])=>({a,b,pa:"Fa0/"+pa,pb:"Fa0/"+pb,ma:"",mb:"",media:"铜缆"}));
cables.push({a:"SW25",pa:"Fa0/3",ma:"VLAN 16",b:"PC29",pb:"FastEthernet0",mb:"",media:"铜缆"});
const pairs=[["SW19",1,8],["SW3",2,6],["SW4",3,8],["SW19",8,6],["SW25",4,29],["SW2",11,4],["SW28",3,4],["R1",0,14],["SW5",1,14]];
const ports=pairs.map(([device,slot,n],i)=>({device,port:"Fa0/"+slot,net:"N"+n+"/30",address:"IP"+(i+1),helpers:[]}));
ports.push({device:"SW25",port:"Vlan16",net:"N31/24",address:"IP56",helpers:[],raw:"private"});
const hosts=[{device:"PC29",address:"IP91",net:"N35/24",gateway:"IP90",gatewayOK:false,dhcp:false}];
const routes=[{device:"R1",net:"default",hop:"IP9"},{device:"SW5",net:"default",hop:"IP8"}];
const checks=[{device:"R2",nat:["pat"],inside:["Fa0/0"],outside:["Serial0/1/0"],standby:[]}];
const packet={devices,cables,version:"9.0",signals:{ports,hosts,checks,routes}};
const nat=samples.map(r=>({...r,device:"R2",status:"translated_reply",via:true}));
const pat={device:"R2",samples,raw:"private"};
const faults=[{kind:"uplink",action:"link",device:"SW1",port:"Fa0/24",peer:"SW2",remote:"Fa0/24",altPort:"Fa0/23",alternate:"SW4",altRemote:"Fa0/9",sources:["SRV1","SRV2","SRV3","SRV4","SRV8"],gateway:"SW2",vlan:2,replies:[20,0,20],control:[4,4,4]}];
const live={packet:{...packet,simulation:{state:"completed",stable:true,nat,pat,faults}}};
const saved={packet,egress:[{device:"R2",probes:nat}],faults,patStudy:pat,names:{SW25:"private"}};
const results=[live,saved].map(p=>{
 rememberReading({...p,reading:{SW25:["interface Vlan16","ip address 192.168.16.1 255.255.255.0"]}});
 require("node:assert/strict").equal(networkLesson(p,"SW25").lines.length,2);
 require("node:assert/strict").match(guideSelection(p,["SW1"],"备用上联没接管？"),/SW4 Fa0\/2 — SW2 Fa0\/2/);
 require("node:assert/strict").match(guideSelection(p,["SW25"],"这条互联的网段对吗？"),/SW2 Fa0\/10 — SW28 Fa0\/3/);
 return Object.fromEntries(Object.entries(questions).map(([device,q])=>{
   const question=guideQuestion(q,p.names||{},device);
   const focus=lessonFocus(p,[device],question);
   return [device,{question,context:guideSelection(p,focus,question),lesson:guideLesson(p,focus)}];
 }));
});
console.log(JSON.stringify(results));
"""
    outcome = subprocess.run(
        ["node", "-e", script],
        cwd=root,
        check=False,
        input=json.dumps(QUESTIONS),
        capture_output=True,
        text=True,
        encoding="utf8",
        timeout=25,
    )
    assert not outcome.returncode, outcome.stderr[-1100:]
    assert all(
        line not in outcome.stdout
        for line in ("private", "192.168.16.1", "ip address ")
    )
    return json.loads(outcome.stdout)


def ask(monkeypatch, payload):
    async def complete(profile, system, body, images):
        # Simulate a provider ignoring evidence in the packet. Neither the
        # answer nor the follow-up memory should repeat its conclusion.
        assert "private" not in body and "192.168.16.1" not in body
        return json.dumps(
            {
                "brief": "随意重配即可。",
                "answer": "旧判断，与本次工程不符。",
                "nextStep": "保留旧判断。",
                "memory": "旧判断。",
            }
        ), {"model": "mock"}

    monkeypatch.setattr(guide.providers, "complete", complete)
    return asyncio.run(guide.ask(guide.Question(**payload), {"key": ""}, lambda: None))


def test_repair_questions_use_the_same_facts_in_preview_and_review(
    projects, monkeypatch
):
    for project in projects:
        out = {k: ask(monkeypatch, p) for k, p in project.items()}
        for key, r in out.items():
            assert (
                not r["configs"]
                and "旧判断" not in r["memory"]
                and "随意重配" not in r["brief"]
            ), key
        assert "TTL" in out["R1"]["answer"]
        backup = out["SW1"]
        assert backup["repairTopic"] == "backup" and "20、0、20" in backup["answer"]
        assert "SW4 到 SW2" in backup["answer"] and "网关 SW2" in backup["nextStep"]
        assert [d["device"] for d in backup["diagnostics"]] == ["SW1", "SW4", "SW2"]
        crossed = out["SW19"]
        assert crossed["repairTopic"] == "network" and "交叉错配" in crossed["brief"]
        assert "SW3 Fa0/2" in crossed["nextStep"] and "SW4 Fa0/3" in crossed["nextStep"]
        adjacent = out["SW25"]
        assert adjacent["repairTopic"] == "network" and "SW28" in adjacent["nextStep"]
        assert "还未确认" in adjacent["answer"]
        pc = out["PC29"]
        assert pc["repairTopic"] == "ip" and "只改网关不够" in pc["brief"]
        assert "地址、掩码和网关" in pc["nextStep"] and "VLAN 16" in pc["nextStep"]
        pat = out["R2"]
        assert (
            pat["repairTopic"] == "pat-ok"
            and "12/12" in pat["brief"]
            and "0/12" in pat["brief"]
        )
        assert pat["diagnostics"][0]["commands"] == [
            "show ip nat translations",
            "show ip nat statistics",
        ]


def test_mentor_explanation_never_duplicates_commands(projects, monkeypatch):
    for project in projects:
        r = ask(
            monkeypatch, project["R2"] | {"question": "R2 配置的 PAT 真的生效了吗？"}
        )
        assert r["intent"] == "assess" and r["mentorSource"] == "local"
        assert "12/12" in r["brief"] and not r["diagnostics"] and not r["configs"]


def test_do_not_transfer_another_trial_or_guess_missing_cables(projects):
    for project in projects:
        for key, question in (
            ("SW19", "SW19 的 Fa0/7 直连网段正确吗？"),
            ("SW1", "SW1 到 SW4 的主链路断开后，备用上联有问题吗？"),
            ("PC29", "PC29 的 VLAN 18 网关是什么？"),
            ("R2", "PC7 的 NAT 生效了吗？"),
        ):
            result = guide.local_answer(
                project[key]["context"], "", [], [], "", question
            )
            assert not result.get("repairTopic")
        q = project["R2"]
        for old, new in [
            ("R2 停用PAT", "R1 停用PAT"),
            ("停用后仍有回复 0", "停用后仍有回复 13"),
            ("经过候选出口 translated_reply", "经过候选出口 reply_only"),
        ]:
            r = guide.local_answer(
                q["context"].replace(old, new), "", [], [], "", q["question"]
            )
            assert not r.get("repairTopic")
        for key, wrong in (
            ("SW19", "SW4 Fa0/3 — SW19"),
            ("SW25", "SW2 Fa0/10 — SW28"),
            ("PC29", "SW25 Fa0/3 VLAN 16 — PC29"),
        ):
            payload = project[key]
            context = payload["context"].replace(wrong, "unmatched")
            r = guide.local_answer(context, "", [], [], "", payload["question"])
            assert not r.get("repairTopic"), key
