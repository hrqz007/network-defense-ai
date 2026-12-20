"""Synthetic IOS excerpts through the browser projector and the shared review rules."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from test_engineering_review import network, rows

from app import engineering_review as er
from app import proof
from app.joint_audit import Claim

NAT = "Pro Inside global Inside local Outside local Outside global\n"
STATIC = "tcp 203.0.113.1:80 10.0.0.1:80 --- ---"
SESSION = "tcp 203.0.113.1:80 10.0.0.1:80 192.0.2.1:38112 192.0.2.1:38112"
HSRP = "P indicates configured to preempt.\n|\nInterface Grp Pri P State Active Standby Virtual IP\n"
ACTIVE = "Vl10 1 110 P Active local 10.0.0.2 10.0.0.3"
ROUTE = "Codes: C - connected, S - static\nO - OSPF, IA - OSPF inter area\nGateway of last resort is not set\n"
REMOTE = "O IA 10.0.1.0/24 [110/20] via 10.0.0.1, 00:00:12, Vlan10"


@pytest.fixture(scope="module")
def project():
    root = Path(__file__).resolve().parents[1]
    if (
        not shutil.which("node")
        or not (root / "frontend/node_modules/esbuild").is_dir()
    ):
        pytest.skip("Install the frontend dependencies for the show parser test.")
    source = r"""
const build=require('./frontend/node_modules/esbuild').buildSync({entryPoints:['frontend/src/packetProof.ts'],platform:'node',bundle:true,write:false,format:'cjs'});
const m={};new Function('module','exports',build.outputFiles[0].text)(m,{});
const map={ips:{"10.0.0.3":"IP3"},nets:{"10.0.1.0/24":"N1/24"}}
const tests=JSON.parse(require('fs').readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(tests.map(([kind,text])=>{
 try{return m.exports.snapshot(text,"SW1",kind,"after",map)}
 catch(err){return null}
})));
"""

    def run(kind, *texts):
        data = json.dumps([[kind, s] for s in texts]).encode()
        raw = subprocess.check_output(
            ["node", "-e", source], cwd=root, input=data, timeout=20
        )
        assert not any(
            secret in raw
            for secret in (b"10.0.", b"192.0.", b"203.0.", b"PrivateRouter")
        )
        return [
            proof.Snapshot.model_validate(s) if s is not None else None
            for s in json.loads(raw)
        ]

    return run


def test_nat_port_mapping_lacks_outside_peer(project):
    base = "--- 203.0.113.2 10.0.0.4 --- ---"
    (static, both, fragment) = project(
        "nat", NAT + STATIC, NAT + STATIC + "\n" + base + "\n" + SESSION, SESSION
    )
    assert (static.translations, static.staticCount, static.partial) == (0, 1, False)
    assert (both.translations, both.staticCount, both.partial) == (1, 2, False)
    assert fragment.translations == 1 and fragment.partial
    net = network()
    net.signals.checks[0].nat = ["static"]
    (result,) = rows(net, "NAT-RESULT", static)
    assert result["level"] == "待验证" and "仅映射" in result["evidence"]
    net.signals.checks[0].nat = ["pat"]
    assert rows(net, "NAT-RESULT", static)[0]["level"] == "风险"
    assert rows(net, "NAT-RESULT", both)[0]["level"] == "待验证"


def test_nat_empty_prompt_vs_header_and_malformed_rows(project):
    closed = "PrivateRouter#show ip nat translations\r\nPrivateRouter#"
    empty, header, *bad = project(
        "nat",
        closed,
        NAT,
        NAT + STATIC[:-4],
        NAT + STATIC.replace("--- ---", "--- 192.0.2.5:123"),
        NAT + SESSION.replace(":80", ":70000"),
        NAT + SESSION.replace("192.", "392."),
        NAT + "--More--",
    )
    assert not empty.partial and not empty.translations
    for v in [header, *bad]:
        assert v.partial and not v.staticCount and not v.translations
    net = network()
    net.signals.checks[0].nat = ["pat"]
    assert rows(net, "NAT-RESULT", empty)[0]["level"] == "风险"
    assert rows(net, "NAT-RESULT", header)[0]["level"] == "待验证"


def test_no_mixed_unsupported_or_invalid_commands(project):
    assert (
        project(
            "nat",
            "SW1#show ip route\n" + NAT,
            "SW1#show ip nat translations\n"
            + NAT
            + SESSION
            + "\nSW1#show ip nat translations\n"
            + NAT,
            "% Invalid input detected\n" + NAT,
            "PrivateRouter#show ip nat translations",
            "password",
        )
        == [None] * 5
    )


def test_route_extracts_prefix_when_present_only(project):
    valid = (
        ROUTE
        + "S* 0.0.0.0/0 [1/0] via 10.0.0.1\nC 10.0.0.0/24 is directly connected, Vlan10\n"
        + REMOTE
    )
    complete, nomask, omitted, filtered, compact = project(
        "route",
        valid,
        ROUTE + REMOTE.replace("/24", ""),
        ROUTE
        + "O 10.0.1.0/24 [110/20] via\nO 10.0.0.9/24 [110/20] via 10.0.0.1\nO 10.0.0.0/33 [110/20] via 10.0.0.1",
        "SW1#show ip route | include O\n" + valid,
        ROUTE + "O*E2 0.0.0.0/0 [110/1] via 10.0.0.1",
    )
    assert not complete.partial
    assert [(r.code, r.net) for r in complete.routes] == [
        ("S", "default"),
        ("C", ""),
        ("O", "N1/24"),
    ]
    assert compact.routes[0].net == "default"
    assert not nomask.routes[0].net
    assert omitted.partial and not omitted.routes
    assert (
        filtered.partial
        and rows(network(), "ROUTE-SEEN", filtered)[0]["level"] == "待验证"
    )


def test_route_mismatch_only_when_precise_and_not_truncated():
    c = Claim(source="第 1 段", kind="route", device="SW1", token="OSPF", net="N2/24")
    record = proof.Snapshot(
        device="SW1", kind="route", routes=[{"code": "O", "net": "N1/24"}]
    )
    for change in [
        {},
        {"routes": [*record.routes, {"code": "S", "net": c.net}], "partial": True},
    ]:
        v = proof.Snapshot.model_validate(record.model_dump() | change)
        result = proof.review(network(), [c], [], [v])
        flags = [
            f for f in result if f["rule"] in ("RUN-ROUTE-SEEN", "RUN-ROUTE-TARGET")
        ]
        assert len(flags) == 2 and all(f["level"] == "待验证" for f in flags)
    assert (
        rows(network(), "ROUTE-LEARN", proof.Snapshot(device="SW1", kind="route"))[0][
            "level"
        ]
        == "待验证"
    )


def test_standby_rejects_inconsistent_and_unknown_rows(project):
    ok, confused, invalid, unknown, empty = project(
        "hsrp",
        HSRP + ACTIVE,
        HSRP + ACTIVE.replace("Active", "Standby"),
        HSRP + ACTIVE.replace("1 110", "4100 110"),
        HSRP + ACTIVE.replace("10.0.0.3", "10.0.0.9"),
        HSRP + "PrivateRouter#",
    )
    assert not ok.partial and ok.groups[0].vip == "IP3"
    assert (
        confused.partial
        and invalid.partial
        and not confused.groups
        and not invalid.groups
    )
    assert unknown.partial and not unknown.groups[0].vip
    assert rows(network(), "HSRP-UNKNOWN", empty)[0]["level"] == "待验证"


def test_standby_repeated_or_ambiguous_role_is_not_takeover():
    def state(device, status, phase="before", partial=False):
        return proof.Snapshot(
            device=device,
            kind="hsrp",
            phase=phase,
            partial=partial,
            groups=[{"group": 1, "vip": "IP3", "state": status}],
        )

    a, b = state("SW1", "active"), state("SW2", "standby")
    after = state("SW2", "active", "after")
    net = network()
    for left in [
        a.model_copy(update={"partial": True}),
        a.model_copy(update={"groups": [*a.groups, *b.groups]}),
    ]:
        flags = rows(net, "HSRP-STATE", left, b, after)
        assert all(
            f["level"] == "待验证" and "此前为备用" not in f["evidence"] for f in flags
        )
    net.signals.checks[1].standby[0].group = 2
    assert all(f["level"] == "待验证" for f in rows(net, "HSRP-STATE", a, b, after))


def test_channel_snapshot_and_course_card(project):
    text = "PrivateRouter#show etherchannel summary\nFlags: D - down P - bundled in port-channel\nGroup Port-channel Protocol Ports\n------+-------------+-----------+--------------------------------------------\n1 Po1(SU) LACP Fa0/1(P) Fa0/2(P)\nPrivateRouter#"
    good, suspended, broken, mixed, duplicate, wrapped = project(
        "channel",
        text,
        text.replace("Fa0/2(P)", "Fa0/2(I)"),
        text.replace("Po1", "Po2"),
        text + "\nPrivateRouter#show ip route",
        text.replace("1 Po1", "1 Po1(SU) - Gi1/2(P)\n1 Po1"),
        text.replace(" Fa0/2", "\n       Fa0/2"),
    )
    assert not good.partial and good.channels == wrapped.channels
    c = good.channels[0]
    assert c.up and c.joined == c.members == 2 and c.protocol == "LACP"
    assert suspended.channels[0].suspended == 1 and suspended.channels[0].joined == 1
    assert broken.partial and not broken.channels
    assert mixed is None and duplicate is None
    for shot, level in ((good, "待验证"), (suspended, "风险")):
        v = er.build(
            er.Submission(packet=network(), targets=["LACP"], snapshots=[shot])
        )
        item = next(r for r in v["findings"] if r["rule"] == "LEARN-CHANNEL-TABLE")
        assert item["level"] == level
        card = next(f for f in v["lessons"] if f["key"] == "5-5.2")["outcome"]
        assert card["command"] == "show etherchannel summary"
        assert item["ref"] in card["refs"] and "LACP" in card["observed"]

    # The latest sample must address the same group on the same device.
    (many,) = project(
        "channel",
        text.replace(
            "1 Po1(SU) LACP Fa0/1(P) Fa0/2(P)",
            "1 Po1(SU) LACP Gi0/1(P) Gi0/2(P)\n2 Po2(SD) - Gi0/3(I) Gi0/4(I)",
        ),
    )
    v = er.build(er.Submission(packet=network(), targets=["LACP"], snapshots=[many]))
    item = next(f for f in v["lessons"] if f["key"] == "5-5.2")["outcome"]
    assert "Po2" in item["observed"] and "0/2" in item["observed"]
    many.phase = "before"
    v = er.build(
        er.Submission(packet=network(), targets=["LACP"], snapshots=[many, good])
    )
    card = next(f for f in v["lessons"] if f["key"] == "5-5.2")["outcome"]
    assert "Po1" in card["observed"] and "Po2" not in card["reason"]
