"""Project a local running-config into bounded facts, then check its use."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from pydantic import ValidationError
from test_egress_evidence import _project

from app import acl_learning
from app.engineering_review import Submission
from app.packet import Network

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def projects():
    if (
        not shutil.which("node")
        or not (ROOT / "frontend/node_modules/esbuild").is_dir()
    ):
        pytest.skip("Install frontend dependencies to test the browser import.")
    script = r"""
const code=require('./frontend/node_modules/esbuild').buildSync({
    entryPoints:['frontend/src/packet.ts'],bundle:true,write:false,platform:'node',format:'cjs'
}).outputFiles[0].text;
const m={exports:{}};
new Function('module','exports','require',code)(m,m.exports,require);
const input=JSON.parse(require('fs').readFileSync(0,'utf8'));
const out=Object.fromEntries(Object.entries(input).map(([label,xml])=>[label,m.exports.readNetwork(xml).packet]));
process.stdout.write(JSON.stringify(out))
"""
    interface = ["interface Vlan90", "ip access-group 101 in", "!"]
    deny = "access-list 101 deny icmp host 10.0.0.2 any"
    allow = "access-list 101 permit ip any any"
    named = [
        "interface GigabitEthernet0/0.20",
        "ip access-group PrivateList out",
        "!",
        "ip access-list standard PrivateList",
    ]
    samples = {
        "none": _project(),
        "nat": _project("101", deny, allow),
        "dual": _project("101", deny, allow, *interface),
        "vty": _project("", deny, allow, "line vty 0 4", "access-class 101 in"),
        "map": _project(
            "", deny, allow, "route-map PrivateMap permit 10", "match ip address 101"
        ),
        "vpn": _project(
            "", deny, allow, "crypto map PrivateMap 5 ipsec-isakmp", "match address 101"
        ),
        "loose": _project("", deny, allow),
        "permit_only": _project("", allow),
        "wrong": _project(
            "", *interface, deny.replace("101", "100"), allow.replace("101", "100")
        ),
        "missing": _project("", *interface),
        "foreign": _project("", *interface).replace(
            "<LINE>ip address 198.51.100.1 255.255.255.252</LINE>",
            f"<LINE>ip address 198.51.100.1 255.255.255.252</LINE><LINE>!</LINE><LINE>{allow}</LINE>",
        ),
        "partial": _project("", *interface, truncate=True),
        "bound": _project("", *interface, deny, allow),
        "shadow": _project("", *interface, allow, deny),
        "empty": _project("", *named, "remark PrivateComment"),
        "named": _project("", *named, "5 deny host 10.0.0.2", "10 permit any"),
        "unsorted": _project("", *named, "10 permit any", "5 deny host 10.0.0.2"),
        "many": _project(
            "",
            *(
                line
                for i in range(101, 108)
                for line in (f"interface Vlan{i}", f"ip access-group {i} in", "!")
            ),
        ),
    }
    raw = subprocess.check_output(
        ["node", "-e", script], input=json.dumps(samples).encode(), cwd=ROOT, timeout=20
    )
    for forbidden in (
        b"Private",
        b"10.0.",
        b"198.51.",
        b"access-list",
        b"ip access-group",
        b"ip nat ",
    ):
        assert forbidden not in raw
    return {k: Network.model_validate(v) for k, v in json.loads(raw).items()}


def check(projects, sample, **props):
    return acl_learning.review(Submission(packet=projects[sample], **props), [])


@pytest.mark.parametrize("name", ["none", "nat", "vty", "vpn", "map", "permit_only"])
def test_no_filtering_assumption_from_selection_or_other_acl_purpose(projects, name):
    assert check(projects, name, focus=["X2.2", "X3.1"]) == []


def test_nat_cannot_substitute_for_a_filter_goal(projects):
    (f,) = check(projects, "nat", targets=["ACL"])
    assert f["rule"] == "LEARN-ACL-TARGET" and f["level"] == "待验证"
    assert "NAT" in f["evidence"] and "未见接口引用" not in f["title"]
    (f,) = check(projects, "dual")
    assert f["rule"] == "LEARN-ACL-CHECK" and "Vlan90 入方向" in f["evidence"]


def test_intent_changes_severity_without_claiming_runtime_failure(projects):
    (f,) = check(projects, "loose")
    assert f["rule"] == "LEARN-ACL-UNBOUND" and f["level"] == "待验证"
    (f,) = check(projects, "loose", targets=["ACL"])
    assert f["level"] == "风险"
    assert "是否用于业务过滤" in f["advice"]
    (noted,) = check(
        projects,
        "permit_only",
        claims=[
            {"kind": "service", "token": "ACL", "assertion": "设计", "source": "第2段"}
        ],
    )
    assert noted["rule"] == "LEARN-ACL-UNBOUND" and noted["level"] == "待验证"


@pytest.mark.parametrize(
    "sample", ["wrong", "missing", "empty", "foreign", "partial", "many"]
)
def test_another_device_or_another_list_cannot_explain_a_local_reference(
    projects, sample
):
    (f,) = check(projects, sample)
    assert f["devices"] == ["R1"] and f["rule"] == "LEARN-ACL-MISSING"
    assert f["level"] == ("待验证" if sample == "partial" else "风险")
    if sample == "wrong":
        assert "101" in f["title"] and "100" in f["evidence"]
    if sample == "many":
        assert "7 个列表" in f["evidence"]


def test_correct_binding_still_needs_allowed_and_denied_services(projects):
    (f,) = check(projects, "bound")
    assert f["level"] == "待验证" and "ICMP" in f["advice"]
    assert (
        "允许" in f["verify"]
        and "拒绝" in f["verify"]
        and "show access-lists" in f["verify"]
    )
    (g,) = check(projects, "named")
    assert "标准 ACL" in g["title"] and "GigabitEthernet0/0.20 出方向" in g["evidence"]


def test_broad_first_action_requires_unambiguous_order(projects):
    (f,) = check(projects, "shadow")
    assert f["rule"] == "LEARN-ACL-SHADOW" and f["level"] == "风险"
    (g,) = check(projects, "unsorted")
    assert g["level"] == "待验证" and g["rule"] == "LEARN-ACL-CHECK"


@pytest.mark.parametrize(
    "bad",
    [
        {"number": "PrivateList"},
        {"number": "31"},
        {"device": "R73"},
        {"name": "PrivateList"},
        {"bindings": [{"port": "PrivatePort", "direction": "in"}]},
        {"defined": False},
        {"deny": 0, "shadow": True},
    ],
)
def test_signal_validation_rejects_private_or_inconsistent_facts(projects, bad):
    value = projects["bound"].model_dump()
    value["signals"]["filters"][0].update(bad)
    with pytest.raises(ValidationError):
        Network.model_validate(value)
