"""Exercise the PKT reader, local ACL evidence and public input contract together."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from pydantic import ValidationError

from app import engineering_review as er
from app import whole_network
from app.packet import Network


def _device(ref, kind, lines=(), *, host="", name="PrivateName"):
    parts = "".join(f"<LINE>{v}</LINE>" for v in lines if v)
    port = ""
    if host:
        gateway = host.rsplit(".", 1)[0] + ".1"
        port = f"""<MODULE><PORT><IP>{host}</IP><SUBNET>255.255.255.0</SUBNET>
        <PORT_GATEWAY>{gateway}</PORT_GATEWAY></PORT></MODULE>"""
    return f"""<DEVICE><ENGINE><TYPE>{kind}</TYPE><NAME>{name}</NAME>
        <SAVE_REF_ID>{ref}</SAVE_REF_ID>{port}<RUNNINGCONFIG>{parts}</RUNNINGCONFIG>
        </ENGINE></DEVICE>"""


def _link(a, b, pa, pb, medium="eCopper"):
    return f"""<LINK><TYPE>{medium}</TYPE><CABLE><FROM>{a}</FROM><TO>{b}</TO>
        <PORT>{pa}</PORT><PORT>{pb}</PORT></CABLE></LINK>"""


def _project(
    rule="",
    *acl,
    reverse=False,
    other_lan=False,
    disconnected=False,
    shutdown=False,
    wan=False,
    truncate=False,
    dual=False,
    core=False,
    back=False,
):
    inside, outside = ("outside", "inside") if reverse else ("inside", "outside")
    edge = [
        "interface FastEthernet0/0",
        "ip address 10.2.0.2 255.255.255.252"
        if core
        else "ip address 10.0.0.1 255.255.255.0",
        f"ip nat {inside}" if rule else "",
        "!",
        "interface Serial0/1/0",
        "ip address 198.51.100.2 255.255.255.252",
        "shutdown" if shutdown else "",
        f"ip nat {outside}" if rule else "",
        "!",
        "ip route 0.0.0.0 0.0.0.0 198.51.100.1",
        "ip route 10.0.0.0 255.255.255.0 10.2.0.1" if back else "",
        f"ip nat inside source list {rule} interface Serial0/1/0 overload"
        if rule
        else "",
        *acl,
        "" if truncate else "end",
    ]
    if dual:
        edge[:0] = [
            "interface Serial0/1/1",
            "ip address 203.0.113.2 255.255.255.252",
            "ip nat outside",
            "!",
        ]
    peer = ["interface Serial0/1/0", "ip address 198.51.100.1 255.255.255.252", "!"]
    ds = [
        _device(1, "Pc", host="10.0.0.2"),
        _device(2, "Pc", host="10.0.0.3"),
        _device(3, "Switch"),
        _device(4, "Router", edge),
    ]
    ls = [
        _link(1, 3, "FastEthernet0", "FastEthernet0/1"),
        _link(2, 3, "FastEthernet0", "FastEthernet0/2"),
        _link(3, 4, "FastEthernet0/3", "FastEthernet0/0"),
    ]
    if other_lan:
        peer += [
            "interface FastEthernet0/0",
            "ip address 10.1.0.1 255.255.255.0",
            "!",
            "ip route 0.0.0.0 0.0.0.0 198.51.100.2",
        ]
        ds.append(_device(6, "PC", host="10.1.0.2"))
        ls.append(_link(5, 6, "FastEthernet0/0", "FastEthernet0"))
    if not disconnected:
        ds.append(_device(5, "Cloud" if wan else "Router", peer + ["end"]))
        ls.append(_link(4, 5, "Serial0/1/0", "Serial0/1/0", "eSerial"))
    if dual:
        ds.append(
            _device(
                7,
                "Router",
                [
                    "interface Serial0/1/1",
                    "ip address 203.0.113.1 255.255.255.252",
                    "end",
                ],
            )
        )
        ls.append(_link(4, 7, "Serial0/1/1", "Serial0/1/1", "eSerial"))
    if core:
        ds.append(
            _device(
                8,
                "Router",
                [
                    "interface FastEthernet0/0",
                    "ip address 10.0.0.1 255.255.255.0",
                    "!",
                    "interface FastEthernet0/1",
                    "ip address 10.2.0.1 255.255.255.252",
                    "!",
                    "ip route 0.0.0.0 0.0.0.0 10.2.0.2",
                    "end",
                ],
            )
        )
        ls[2] = _link(3, 8, "FastEthernet0/3", "FastEthernet0/0")
        ls.append(_link(8, 4, "FastEthernet0/1", "FastEthernet0/0"))
    return f"""<PACKETTRACER5><VERSION>9.0</VERSION><NETWORK>
        <DEVICES>{"".join(ds)}</DEVICES><LINKS>{"".join(ls)}</LINKS></NETWORK></PACKETTRACER5>"""


@pytest.fixture(scope="module")
def projects():
    root = Path(__file__).resolve().parents[1]
    if (
        not shutil.which("node")
        or not (root / "frontend/node_modules/esbuild").is_dir()
    ):
        pytest.skip("Install the frontend dependencies to test the PKT reader.")
    source = r"""
const build=require('./frontend/node_modules/esbuild').buildSync({
   entryPoints:['frontend/src/packet.ts'],platform:'node',bundle:true,write:false,format:'cjs'
});
const m={exports:{}};
new Function('module','exports','require',build.outputFiles[0].text)(m,m.exports,require);
const samples=JSON.parse(require('fs').readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(Object.fromEntries(
   Object.entries(samples).map(([k,xml])=>[k,m.exports.readNetwork(xml).packet])
)));
"""
    permit = "access-list 101 permit ip 10.0.0.0 0.0.0.255 any"
    samples = {
        "missing": _project(),
        "wan": _project(wan=True),
        "internal": _project(other_lan=True),
        "local": _project(disconnected=True),
        "clean": _project("101", permit),
        "dual": _project("101", permit, dual=True),
        "wrong_target": _project("101", permit).replace(
            "Serial0/1/0 overload", "Serial0/1/1 overload"
        ),
        "core": _project(core=True),
        "return": _project(core=True, back=True),
        "reverse": _project("101", permit, reverse=True),
        "truncated": _project("101", permit, truncate=True),
        "stopped": _project("101", permit, shutdown=True),
        "absent": _project("101"),
        "incompatible": _project("101", permit).replace(
            "ip address 198.51.100.1 ", "ip address 198.51.100.5 "
        ),
        "unparsed": _project(
            "PrivatePolicy",
            "ip access-list extended PrivatePolicy",
            "10 permit ip any any",
            "20 evaluate other",
            "!",
        ),
        "deny": _project("101", "access-list 101 deny ip host 10.0.0.3 any", permit),
        "wide": _project("1", "access-list 1 permit any"),
        "narrow": _project("101", "access-list 101 permit ip host 10.0.2.2 any"),
        "conditional": _project(
            "101", "access-list 101 permit tcp any any eq 80", permit
        ),
        "named": _project(
            "PrivatePolicy",
            "ip access-list standard PrivatePolicy",
            "10 permit host 10.0.0.3",
            "20 deny any",
            "!",
        ),
        "unsorted": _project(
            "PrivatePolicy",
            "ip access-list standard PrivatePolicy",
            "20 permit any",
            "10 deny any",
            "!",
        ),
    }
    raw = subprocess.check_output(
        ["node", "-e", source], cwd=root, input=json.dumps(samples).encode(), timeout=20
    )
    assert all(
        v not in raw
        for v in (
            b"10.0.",
            b"198.51.",
            b"203.0.",
            b"10.2.",
            b"PrivateName",
            b"PrivatePolicy",
            b"access-list",
            b"ip nat ",
        )
    )
    return {k: Network.model_validate(packet) for k, packet in json.loads(raw).items()}


@pytest.fixture(scope="module")
def results(projects):
    return {k: packet.signals.egress for k, packet in projects.items()}


def test_external_link_can_be_found_without_nat(results):
    (edge,) = results["missing"]
    assert (edge.device, edge.peer, edge.reason) == ("R1", "R2", "serial")
    (src,) = edge.sources
    assert src.path == ["PC1", "SW1", "R1"] and src.gateway == "R1"
    assert src.coverage == "unknown" and src.total == 2
    assert results["wan"][0].reason == "wan"


def test_two_teaching_lans_on_a_public_serial_link_are_not_internet_proof(results):
    assert not results["local"] and not results["internal"]


def test_default_is_checked_per_uplink_including_the_translation_interface(results):
    primary, secondary = results["dual"]
    assert (
        primary.sources[0].route == "candidate" and primary.sources[0].coverage == "all"
    )
    assert (
        secondary.sources[0].route == "bypass"
        and secondary.sources[0].coverage == "unknown"
    )
    assert (
        secondary.outside == "Serial0/1/1" and secondary.translated == primary.outside
    )
    (mismatch,) = results["wrong_target"]
    assert (
        mismatch.sources[0].route == "candidate"
        and mismatch.sources[0].coverage == "unknown"
    )
    assert mismatch.translated == "Serial0/1/1"


def test_intermediate_private_router_and_lpm_return_path(results):
    (edge,) = results["core"]
    (src,) = edge.sources
    assert src.path == ["PC1", "SW1", "R3", "R1"] and src.route == "candidate"
    assert src.back == "bypass"
    (edge,) = results["return"]
    assert edge.sources[0].back == "candidate"


def test_direction_is_inferred_from_network_not_from_nat_labels(results):
    (edge,) = results["reverse"]
    assert (edge.inside, edge.outside) == ("FastEthernet0/0", "Serial0/1/0")
    assert edge.direction == "reversed"
    assert results["clean"][0].direction == "match"


def test_first_match_explicit_deny_and_implicit_deny(results):
    (edge,) = results["deny"]
    (src,) = edge.sources
    assert edge.acl == "101" and not edge.wide
    assert (src.coverage, src.matched, src.missed) == ("some", 1, "PC2")
    assert src.path[0] == src.missed
    assert results["narrow"][0].sources[0].coverage == "none"
    assert results["clean"][0].sources[0].coverage == "all"
    assert results["wide"][0].wide
    (edge,) = results["named"]
    assert not edge.acl and edge.sources[0].missed == "PC1"


@pytest.mark.parametrize(
    "kind",
    [
        "absent",
        "truncated",
        "stopped",
        "conditional",
        "unsorted",
        "incompatible",
        "unparsed",
    ],
)
def test_unknown_and_conditional_rules_are_not_acl_misses(results, kind):
    (edge,) = results[kind]
    assert edge.sources[0].coverage == "unknown" and not edge.wide


def audit(projects, name, **options):
    return er.build(er.Submission(packet=projects[name], **options))


def outbound(v):
    return [f for f in v["findings"] if f["rule"].startswith("EGRESS-")]


def test_without_report_intent_extract_real_path_and_supply_teaching_context(projects):
    v = audit(projects, "missing")
    f = outbound(v)[0]
    assert f["rule"] == "EGRESS-MISSING" and f["level"] == "风险"
    assert f["ref"] in v["recommended"]
    assert "PC1 → SW1 → R1" in f["evidence"]
    assert any(f["ref"] in r["refs"] for r in v["relations"])
    assert f["ref"] in {
        x["ref"] for x in whole_network.handoff(v, er.teaching_priorities(v))["items"]
    }
    assert not outbound(audit(projects, "internal"))
    assert not outbound(audit(projects, "local"))
    visible = er.public(v)
    assert visible["packet"]["signals"]["egress"][0]["device"] == "R1"
    assert "_material" not in visible
    body = json.loads(er.prompt(v, er.RequestAI())[1])
    assert body["whole_network"]["egress"][0]["examples"][0]["path"] == [
        "PC1",
        "SW1",
        "R1",
    ]


@pytest.mark.parametrize("policy", ["upstream", "routed"])
def test_local_nat_is_not_mandatory_if_another_device_owns_it(projects, policy):
    v = audit(projects, "missing", exitPolicy=policy, goals=["NAT"])
    assert not any("NAT-MISSING" in f["rule"] for f in v["findings"])
    assert all(
        f["level"] == "待验证" and "show ip nat" not in f["verify"] for f in outbound(v)
    )
    assert "EGRESS-CHECK" in {f["rule"] for f in outbound(v)}


@pytest.mark.parametrize(
    ("name", "code"),
    [
        ("deny", "ACL"),
        ("reverse", "DIRECTION"),
        ("wrong_target", "PATH"),
        ("stopped", "PATH"),
        ("incompatible", "PATH"),
        ("absent", "ACL"),
        ("clean", "CHECK"),
    ],
)
def test_card_prioritizes_first_action(projects, name, code):
    v = audit(projects, name)
    assert v["egress"][0]["rule"] == "EGRESS-" + code
    assert outbound(v)[0]["title"] == v["egress"][0]["headline"]
    if name == "deny":
        row = v["egress"][0]["rows"][0]
        assert (row["terminal"], row["matched"], row["total"]) == ("PC2", 1, 2)
        assert "PC2" in v["egress"][0]["next"]


def test_requested_lesson_bounds_exit_context(projects):
    v = audit(projects, "deny", focus=["6-5.4"])
    assert "PC2" in v["lessons"][0]["evidence"]
    ctx = json.loads(er.prompt(v, er.RequestAI())[1])["whole_network"]
    assert ctx["egress"][0]["gaps"] == 1
    assert "Private" not in json.dumps(ctx)
    other = audit(projects, "deny", focus=["5-3.1"])
    assert (
        "egress" not in json.loads(er.prompt(other, er.RequestAI())[1])["whole_network"]
    )


@pytest.mark.parametrize(
    "changes",
    [
        {"path": ["PC1", "SW99", "R1"]},
        {"path": ["PC2", "R1"]},
        {"path": ["PC1", "SW1"]},
        {"matched": 3},
        {"matched": 1},
        {"net": "10.0.0.0/24"},
        {"sample": "not-a-device"},
    ],
)
def test_refuse_bad_alias_or_coverage(projects, changes):
    data = projects["clean"].model_dump()
    data["signals"]["egress"][0]["sources"][0].update(changes)
    with pytest.raises(ValidationError):
        Network.model_validate(data)


def probe(project, status):
    data = project.model_dump()
    data["simulation"] = {
        "state": "completed",
        "engine": "opl/0.4",
        "devices": 5,
        "links": 4,
        "boundary": 0,
        "unsupported": 0,
        "stable": True,
        "truncated": False,
        "limited": False,
        "clipped": False,
        "seconds": 240,
        "routes": [],
        "natSkipped": 0,
        "standby": [],
        "diagnostics": [],
        "channels": [],
        "nat": [
            {
                "device": "R1",
                "source": "PC1",
                "target": "R2",
                "protocol": "icmp",
                "via": True,
                "attempts": 1,
                "status": status,
            }
        ],
    }
    return data


@pytest.mark.parametrize(
    ("status", "code"),
    [("reply_only", "REPLY"), ("translated_only", "RETURN"), ("unverified", "CHECK")],
)
def test_do_not_equate_translation_with_reply(projects, status, code):
    v = er.build(er.Submission(packet=probe(projects["clean"], status)))
    assert v["egress"][0]["rule"] == "EGRESS-" + code
    assert v["egress"][0]["probes"][0]["status"] == status
    assert all(f["level"] == "待验证" for f in outbound(v))


def test_sample_success_cannot_overrule_other_hosts_or_another_link(projects):
    v = er.build(er.Submission(packet=probe(projects["deny"], "translated_reply")))
    c = v["egress"][0]
    assert c["rule"] == "EGRESS-ACL" and "PC2" in c["next"]
    assert c["rows"][0]["samples"][0]["source"] == "PC1"
    dual = er.build(er.Submission(packet=probe(projects["dual"], "translated_reply")))
    assert all(not c["probes"] and "未区分" in c["summary"] for c in dual["egress"])


def test_do_not_override_conflicting_manual_snapshot(projects):
    v = audit(
        projects,
        "missing",
        snapshots=[
            {"device": "R1", "kind": "nat", "phase": "after", "translations": 2}
        ],
    )
    assert outbound(v)[0]["level"] == "待验证"
    assert "访问后2" in v["egress"][0]["summary"]
