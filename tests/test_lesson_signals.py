"""Test signal projection, privacy and the shared browser/server vocabulary."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.lesson_signals import LESSON_TERMS, LessonSignal

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = {
    "1-1": "本项目采用 B/S 架构访问管理平台",
    "1-2": "按并发人数计算带宽峰值",
    "1-3": "使用 OSI 七层模型分层定位故障",
    "1-4": "主干使用单模光纤",
    "2-1": "为上联选择千兆以太网",
    "2-2": "按人数计算子网掩码",
    "2-3": "show mac address-table",
    "2-4": "执行 ping 测试网关",
    "2-5": "通过抓包查看 TCP 三次握手",
    "3-1": "部署 Web 服务器供用户访问",
    "3-2": "配置 FTP 用户只读权限",
    "3-3": "通过 CNAME 记录设置别名",
    "3-4": "ip dhcp pool PRIVATE_POOL",
    "3-5": "采用 SMTP 发送邮件",
    "4-1": "无线接入点设置 SSID 为 PRIVATE_WIFI",
    "4-2": "配置无线路由器的 WAN 接口",
    "4-3": "手机通过移动通信网络接入",
    "5-1": "ip routing",
    "5-2": "no switchport",
    "5-3": "switchport mode trunk",
    "5-4": "ip helper-address 192.0.2.10",
    "5-5": "standby 1 ip 192.0.2.1",
    "6-1": "ip route 0.0.0.0 0.0.0.0 192.0.2.1",
    "6-2": "把连续地址块进行路由汇总",
    "6-3": "router rip",
    "6-4": "encapsulation hdlc",
    "6-5": "ip nat inside source list 10 interface GigabitEthernet0/0 overload",
    "X1": "router ospf 12",
    "X2": "access-list 15 permit host 192.0.2.1",
    "X3": "ip access-list extended PRIVATE_POLICY",
    "X4": "采用 EUI-64 生成接口标识",
    "X5": "ipv6 address 2001:db8::1/64",
    "X6": "ipv6 route 2001:db8:2::/64 2001:db8:1::2",
    "X7": "建立站点间 VPN 连接",
    "X8": "配置 RADIUS 进行 AAA 认证",
    "X9": "使用 GRE 隧道连接两个园区",
    "X10": "使用 IPSec 保护链路",
}


def project(texts):
    if (
        not shutil.which("node")
        or not (ROOT / "frontend/node_modules/esbuild").is_dir()
    ):
        pytest.skip("Requires the frontend build dependencies.")
    script = r"""
const esbuild = require('./frontend/node_modules/esbuild');
const build = esbuild.buildSync({ entryPoints: ['frontend/src/lessonSignals.ts'],
  platform:'node',bundle:true,write:false,format:'cjs' });
const m={};new Function('module','exports',build.outputFiles[0].text)(m,{});
const rules=Object.fromEntries(Object.entries(m.exports.lessonRules).map(
  ([lesson,rows])=>[lesson,rows.map(([term])=>term)]
));
const rows=JSON.parse(require('fs').readFileSync(0,'utf8')).map(m.exports.lessonSignals);
process.stdout.write(JSON.stringify({rules,rows}));
"""
    data = json.loads(
        subprocess.check_output(
            ["node", "-e", script],
            input=json.dumps(texts).encode(),
            cwd=ROOT,
            timeout=20,
        )
    )
    assert {k: tuple(v) for k, v in data["rules"].items()} == LESSON_TERMS
    return [
        [LessonSignal.model_validate(record) for record in rows]
        for rows in data["rows"]
    ]


def test_all_lectures_and_safe_locations():
    cards = json.loads((ROOT / "app/course_knowledge.json").read_text(encoding="utf8"))
    assert (
        set(EXAMPLES)
        == set(LESSON_TERMS)
        == {c["id"] for c in cards if c["source"].startswith("课件")}
    )
    combined = "\n".join(
        f"【第 {n} 段】{s}" for n, s in enumerate(EXAMPLES.values(), 1)
    )
    full, table, slide, private = project(
        [
            combined,
            "【表 2 · 第 9 行】ip helper-address 192.0.2.10",
            "【幻灯片 4 · 对象 3 · 表行 2】router rip",
            "【PRIVATE_SHEET · 第 3 行】router ospf 1",
        ]
    )
    assert 37 <= len(full) <= 100
    for i, lesson in enumerate(EXAMPLES, 1):
        assert any(x.lesson == lesson and x.source == f"第 {i} 段" for x in full), (
            lesson
        )
    assert table[0].source == "表 2 · 第 9 行"
    assert slide[0].source == "幻灯片 4 · 对象 3 · 表行 2"
    assert private[0].source == "第 1 行"
    assert all(
        v not in str([full, table, slide, private])
        for v in ("PRIVATE", "192.0.", "2001:")
    )


def test_context_and_specific_acl_types():
    cases = [
        "目录\n第 1 章 RIP 路由设计\n3.4 DHCP 服务...... 17\n免责声明：本材料涉及配置 OSPF 和 HSRP。\n协议、服务、网关、端口、地址、无线、交换机、核心层\nVLAN\nDNS\n带宽\nIP\nACL",
        "配置 ACL 保护网络\nip access-group 110 in\n通过访问控制列表控制访问",
        "配置标准访问控制列表过滤源地址",
        "ip access-list standard OFFICE",
        "access-list 1300 deny host 192.0.2.2",
        "配置扩展 ACL 过滤目标端口",
        "access-list 2000 permit tcp any any eq 80",
        "ip nat inside source list 10 interface FastEthernet0/1 overload",
        "access-list 999 permit any",
        "在汇聚交换机启用 DHCP 中继\nip helper-address 192.0.2.1\nip helper-address 192.0.2.2",
    ]
    rows = project(cases)
    assert not rows[0]
    assert [{x.lesson for x in r} & {"X2", "X3"} for r in rows[1:-1]] == [
        set(),
        {"X2"},
        {"X2"},
        {"X2"},
        {"X3"},
        {"X3"},
        set(),
        set(),
    ]
    assert [x.source for x in rows[-1] if x.lesson == "5-4"] == ["第 2 行"]


def test_invalid_signals_cannot_transport_free_text():
    base = {"lesson": "X2", "term": "标准ACL", "source": "第 1 行"}
    LessonSignal(**base)
    for invalid in [
        {"lesson": "X3"},
        {"term": "任意文字"},
        {"source": "第 0 行"},
        {"source": "第1行\nhello"},
        {"source": "第 123456789 行"},
        {"source": "附件名称"},
        {"text": "附加字段"},
        {"lesson": 2},
    ]:
        with pytest.raises(ValidationError):
            LessonSignal.model_validate(base | invalid)
