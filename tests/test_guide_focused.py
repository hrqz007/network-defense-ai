"""Offline guide regressions. Inputs are synthetic, including the fake model replies."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from app import project_guide as guide

EDGE = """Packet Tracer 9.0
本轮主要设备 R2
R2 出网复核 EGRESS-ACL PC1
R2 出口候选 wan 内侧 Gi0/1 外侧 Gi0/2 方向 match ACL 101
R2 ACL 101 NAT引用 未见接口绑定 未见其他用途
R2 NAT pat 内侧 Gi0/1 外侧 Gi0/2
R2 独立仿真 PC1 → SRV1 http 经过候选出口 translated_reply
R2 路由器 ACL
直连端口未提取到"""
SERVICE = "报告写了内网出网，也承诺外网访问院内 Web 和邮件。按我选中的 R2 工程配置，分别落实了吗？ACL 在这里做什么？只给最关键的一处修改建议和两条能直接复制的验证命令。"
CUT = "我在 SW1 上设计了两条上联，想给服务器 VLAN 2 做冗余。断开去 SW2 的上联，同 VLAN 两台服务器仍互通却都到不了网关。请基于本工程判断备用上联能否接管，先改什么？只给最关键的建议和带设备名的可复制验证命令。"
UPLINK = """Packet Tracer 9.0
本轮主要设备 SW1
SW1 交换机
SW2 三层交换机
SW4 交换机
直连端口
SW1 FastEthernet0/24 Trunk — SW2 Fa0/24 Trunk 铜缆
SW4 Fa0/9 — SW1 FastEthernet0/23 铜缆"""
TRIAL = "\nSW1 断线仿真 Fa0/24 SW2 Fa0/24 另一路 Fa0/23 SW4 Fa0/9 VLAN 2 网关 SW2 每阶段 20 回复 20/0/20 同段对照 4/4/4"
BAD = json.dumps(
    {
        "answer": "放行所有来源，直接改允许列表。",
        "brief": "全网正常。",
        "configs": [
            {
                "device": "SW1",
                "commands": [
                    "enable",
                    "configure terminal",
                    "interface Fa0/23",
                    "switchport trunk allowed vlan 2",
                    "end",
                ],
            }
        ],
        "memory": "已实测成功",
    }
)


def replies(question, context):
    clean = guide.clean(context, "")
    for r in (
        guide.guidance(BAD, "", "上次笔记", question, clean),
        guide.local_answer(clean, "上次笔记", [], [], "离线测试", question),
    ):
        assert not r["configs"]
        assert "放行所有" not in str(r) and "已实测成功" not in str(r)
        assert len(r["brief"]) < 65 and len(r["nextStep"]) <= 80
        assert len(r["verify"]) == 1
        assert all(
            1 <= len(b["commands"]) <= 3
            and all(c.startswith("show ") for c in b["commands"])
            for b in r["diagnostics"]
        )
        yield r


def test_inbound_and_acl_take_priority_over_selected_egress_template():
    for r in replies(SERVICE, EDGE):
        assert "PAT" in r["brief"] and "未见 Web、SMTP" in r["brief"]
        assert "出站仿真样本" in r["brief"]
        assert "ACL 101" in r["answer"] and "未见接口过滤绑定" in r["answer"]
        (block,) = r["diagnostics"]
        assert block["device"] == "R2" and block["commands"] == [
            "show ip nat translations",
            "show running-config",
        ]
        assert "ACL 101" in block["note"]
    explain = guide.guidance(BAD, "", "", SERVICE, EDGE, mode="原理讲解")
    assert not explain["diagnostics"] and not explain["configs"]


@pytest.mark.parametrize(
    ("binding", "expected"),
    [
        ("接口 Gi0/1 in 未见其他用途", "绑定 Gi0/1 入方向"),
        ("未见接口绑定 另需核实", "过滤用途待核实"),
    ],
)
def test_do_not_treat_mixed_or_incomplete_acl_as_nat_only(binding, expected):
    for r in replies(
        "ACL 101 只是用于 NAT 选源吗，还是也负责接口过滤？",
        EDGE.replace("未见接口绑定 未见其他用途", binding),
    ):
        assert expected in r["brief"] and "仅见" not in r["brief"]
        assert "show access-lists" in r["diagnostics"][0]["commands"]


def test_cross_device_evidence_does_not_follow_selection():
    context = (
        EDGE.replace("R2 ACL", "R3 ACL")
        .replace("R2 NAT", "R3 NAT")
        .replace("R2 独立仿真", "R3 独立仿真")
    )
    for r in replies(SERVICE, context + "\nR3 静态映射 tcp 外端口 80 内端口 80"):
        assert "待核实" in r["brief"]
        assert "出站仿真样本" not in r["answer"] and "仅见" not in r["answer"]
        assert "PAT" not in r["brief"]


def test_static_mapping_is_not_proof_and_web_does_not_cover_smtp():
    context = (
        EDGE
        + "\nR2 静态映射 tcp 外端口 8080 内端口 80\nR2 静态映射 udp 外端口 25 内端口 25"
    )
    for r in replies(SERVICE, context):
        assert "8080→80" in r["brief"] and "未见 SMTP" in r["brief"]
        assert "响应" in r["verify"][0]
    for r in replies(SERVICE, context + "\nR2 静态映射 整地址"):
        assert "整地址" in r["brief"] and "未见 SMTP" not in r["brief"]


def test_pat_comparison_is_not_a_recommendation_to_disable_translation():
    evidence = EDGE + "\nR2 停用PAT仿真 原有转换及回复 12 停用后仍有回复 5"
    for r in replies("如果关掉 PAT 仍能上网吗？", evidence):
        assert "5 项仍有回复" in r["brief"] and "保留原配置" in r["nextStep"]
        assert r["diagnostics"][0]["commands"] == ["show ip nat translations"]


@pytest.mark.parametrize("trial", [TRIAL, ""])
def test_gateway_failure_checks_alternate_endpoints_before_changes(trial):
    for r in replies(CUT, UPLINK + trial):
        assert "SW1 Fa0/23" in r["nextStep"] and "SW4 Fa0/9" in r["nextStep"]
        assert "VLAN 2" in r["nextStep"] and "网关" in r["nextStep"]
        assert ("仿真" in r["brief"]) is bool(trial)
        assert ("20、0、20" in r["answer"]) is bool(trial)
        assert [b["device"] for b in r["diagnostics"]] == ["SW1", "SW4"]
        assert all(
            "show interfaces trunk" in b["commands"]
            and "show spanning-tree" in b["commands"]
            for b in r["diagnostics"]
        )


@pytest.mark.parametrize(
    "trial",
    [
        TRIAL.replace("VLAN 2", "VLAN 3"),
        TRIAL.replace("Fa0/9", "Fa0/8"),
        TRIAL.replace("20/0/20", "20/0/21"),
    ],
)
def test_wrong_cable_vlan_or_invalid_counts_are_not_a_matching_trial(trial):
    for r in replies(CUT, UPLINK + trial):
        assert "仿真" not in r["brief"] and "未接管" not in r["brief"]


def test_no_replacement_of_an_outbound_or_new_observation():
    safe = json.dumps({"answer": "对照新输出核实服务器是否在监听。"})
    updated = guide.guidance(
        safe,
        "",
        "",
        "已查过，外网访问 Web 仍超时，下一步？",
        EDGE,
    )
    assert "监听" in updated["answer"]
    for r in replies("复核出网", EDGE):
        assert (
            "PC1" in r["nextStep"]
            and "show access-lists" in r["diagnostics"][0]["commands"]
        )


def test_browser_both_preview_and_reopened_review_feed_the_guide():
    root = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (root / "node_modules/esbuild").is_dir():
        pytest.skip("Requires the frontend build dependencies.")
    script = r"""
const {outputFiles}=require("esbuild").buildSync({entryPoints:["src/guideContext.ts"],bundle:true,platform:"node",format:"cjs",write:false});
const mod={exports:{}};
new Function("module",outputFiles[0].text)(mod);
const {guideSelection}=mod.exports;
const [service,cut]=JSON.parse(require("node:fs").readFileSync(0,"utf8"));
const masked=mod.exports.guideQuestion(service,{SRV1:"Web"},"R2");
require("node:assert/strict").match(masked,/SRV1（网站）/);
const fault={kind:"uplink",action:"link",device:"SW1",port:"Fa0/24",remote:"Fa0/24",peer:"SW2",altPort:"Fa0/23",alternate:"SW4",altRemote:"Fa0/9",sources:["SRV1","SRV2"],gateway:"SW2",vlan:2,replies:[8,0,8],control:[4,4,4],description:"private"};
const packet={version:"9.0",devices:["SW1","SW2","SW4","R2","SRV1","SRV2","PC1"].map(id=>({id,kind:id==="R2"?"路由器":"交换机",features:[],vlans:[]})),
 cables:[{a:"SW1",pa:"Fa0/24",b:"SW2",pb:"Fa0/24"},{a:"SW4",pa:"Fa0/9",b:"SW1",pb:"Fa0/23"}],
 signals:{checks:[{device:"R2",nat:["pat"]}],
 filters:[{device:"R2",number:"101",nat:true,defined:true,partial:false,other:false,bindings:[],raw:"private"}],
 publications:[{device:"R2",protocol:"tcp",insidePort:80,outsidePort:8080,inside:"private",outside:"private"}]}};
const probe={source:"PC1",target:"SRV1",protocol:"http",status:"translated_reply",via:true};
const saved={packet,egress:[{device:"R2",probes:[probe]}],faults:[fault],names:{SW1:"private"}};
const preview={packet:{...packet,simulation:{state:"completed",faults:[fault],nat:[{...probe,device:"R2"}]}}};
const power={...fault,kind:"hsrp",action:"power",group:2,active:["SW2","SW4","SW2"]};
const hsrp=guideSelection({...saved,faults:[power]},["SW2"],"HSRP 主备切换");
require("node:assert/strict").match(hsrp,/主网关断电仿真 SW2 组 2 Active SW2\/SW4\/SW2/);
require("node:assert/strict").doesNotMatch(hsrp,/断线仿真/);
console.log(JSON.stringify([preview,saved].map(p=>[guideSelection(p,["R2"],masked),guideSelection(p,["SW1"],cut)])));
"""
    res = subprocess.run(
        ["node", "-e", script],
        cwd=root,
        input=json.dumps([SERVICE, CUT]),
        capture_output=True,
        text=True,
        encoding="utf8",
        check=True,
        timeout=25,
    )
    assert "private" not in res.stdout
    for edge, cut in json.loads(res.stdout):
        for r in replies(SERVICE, edge):
            assert (
                "8080→80" in r["brief"]
                and "PAT" in r["brief"]
                and "ACL 101" in r["answer"]
            )
            assert "出站仿真样本" in r["brief"]
        for r in replies(CUT, cut):
            assert (
                "未接管" in r["brief"]
                and "8、0、8" in r["answer"]
                and "SW4 Fa0/9" in r["nextStep"]
            )
