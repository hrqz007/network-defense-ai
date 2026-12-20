"""Exercise the same offline browser engine and redaction boundary as a PKT import."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest


def _device(i, kind, *lines, host=False):
    commands = "".join(f"<LINE>{line}</LINE>" for line in (*lines, "end"))
    nic = ""
    if host:
        nic = f"""<MODULE><PORT><TYPE>eCopperFastEthernet</TYPE>
        <IP>10.0.0.{i + 10}</IP><SUBNET>255.255.255.0</SUBNET>
        <PORT_GATEWAY>10.0.0.1</PORT_GATEWAY></PORT></MODULE>"""
    return f"""<DEVICE><ENGINE><TYPE>{kind}</TYPE><NAME>private-{i}</NAME>
        <SAVE_REF_ID>{i + 100}</SAVE_REF_ID>{nic}
        <RUNNINGCONFIG>{commands}</RUNNINGCONFIG></ENGINE></DEVICE>"""


def _link(i, j, a, b, cross=False):
    cable = "eCrossOver" if cross else "eStraightThrough"
    return f"""<LINK><TYPE>eCopper</TYPE><CABLE><FROM>{i + 100}</FROM><TO>{j + 100}</TO>
        <PORT>FastEthernet{a}</PORT><PORT>FastEthernet{b}</PORT>
        <TYPE>{cable}</TYPE></CABLE></LINK>"""


def _project(mode):
    def _sw(port):
        cfg = [f"interface FastEthernet0/{port}", "switchport mode access"]
        # Router-facing access ports must forward during the initial HSRP hold
        # timer to observe the incumbent instead of two isolated elections.
        if mode in ("hsrp", "nonpreempt"):
            cfg.append("spanning-tree portfast")
        if mode in ("channel", "upstream"):
            cfg.append("channel-group 2 mode active")
        if mode == "broken" and port == 4:
            cfg.append("switchport access vlan 2")
        return [*cfg, "!"]

    ds = [
        _device(1, "Pc", host=True),
        _device(2, "Server", host=True),
        _device(3, "Switch", *_sw(3), *_sw(4)),
    ]
    links = [_link(1, 3, "0", "0/1"), _link(2, 3, "0", "0/2")]
    if mode in ("hsrp", "nonpreempt"):
        for idx, priority in ((4, 120), (5, 90)):
            ds.append(
                _device(
                    idx,
                    "Router",
                    "interface FastEthernet0/0",
                    f"ip address 10.0.0.{idx} 255.255.255.0",
                    "standby 1 ip 10.0.0.1",
                    f"standby 1 priority {priority}",
                    *(["standby 1 preempt"] if mode == "hsrp" else []),
                    "no shutdown",
                    "!",
                )
            )
            links.append(_link(3, idx, f"0/{idx - 1}", "0/0"))
    else:
        last = 9 if mode == "no_gateway" else 1
        ds.append(
            _device(
                4,
                "MultiLayerSwitch",
                "ip routing",
                *_sw(3),
                *_sw(4),
                "interface Vlan1",
                f"ip address 10.0.0.{last} 255.255.255.0",
                "no shutdown",
                "!",
            )
        )
        links.append(_link(3, 4, "0/3", "0/3", True))
        if mode != "single":
            links.append(_link(3, 4, "0/4", "0/4", True))
        if mode == "upstream":
            ds.append(_device(5, "Switch"))
            links[:2] = [
                _link(1, 5, "0", "0/1"),
                _link(2, 5, "0", "0/2"),
                _link(5, 3, "0/3", "0/1", True),
            ]
        if mode == "oversized":
            ds.extend(_device(i, "Pc") for i in range(5, 162))
    return f"""<PACKETTRACER5><VERSION>9.0</VERSION><NETWORK>
        <DEVICES>{"".join(ds)}</DEVICES><LINKS>{"".join(links)}</LINKS>
        </NETWORK></PACKETTRACER5>"""


@pytest.fixture(scope="module")
def cases():
    root = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (root / "node_modules/esbuild").is_dir():
        pytest.skip("Frontend dependencies unavailable")
    source = r"""
const input = JSON.parse(require("fs").readFileSync(0,"utf8"));
const code = require("esbuild").buildSync({
  stdin: {contents: "export {readNetwork} from './src/packet'; export {runSimulation} from './src/simulation'",
    resolveDir:process.cwd(),loader:"ts"},
  format:"cjs",platform:"node",bundle:true,write:false
}).outputFiles[0].text;
const m={exports:{}};
new Function("module","exports","require",code)(m,m.exports,require);
const {readNetwork,runSimulation}=m.exports;
const initial = Math.random;
const result={};
for (const [k,xml] of Object.entries(input)){
  const p=readNetwork(xml);
  if(k==="mismatch") p.packet.cables.at(-1).pa="FastEthernet0/10";
  const before=JSON.stringify(p);
  result[k]=runSimulation(xml,p);
  if (JSON.stringify(p)!==before || Math.random!==initial) throw Error("side effects");
}
process.stdout.write(JSON.stringify(result));
"""
    names = (
        "hsrp",
        "channel",
        "broken",
        "healthy",
        "single",
        "no_gateway",
        "mismatch",
        "upstream",
        "nonpreempt",
        "oversized",
        "repeat",
    )
    result = subprocess.run(
        ["node", "-e", source],
        cwd=root,
        check=True,
        text=True,
        input=json.dumps({k: _project(k) for k in names}),
        capture_output=True,
        timeout=30,
    )
    assert "private-" not in result.stdout and "10.0.0." not in result.stdout
    return json.loads(result.stdout)


def test_aggregation_has_member_counts_and_same_host_test(cases):
    s = cases["channel"]
    assert s["faultScope"] == "sampled"
    (row,) = s["faults"]
    assert row["kind"] == "channel" and row["action"] == "link" and row["group"] == 2
    assert row["joined"] == [2, 1, 2]
    assert row["replies"] == [8, 8, 8] and row["control"] == [4, 4, 4]
    assert row["sources"] == ["SRV1", "PC1"]
    assert all(channel["joined"] == 2 for channel in s["channels"])


def test_hsrp_role_transfer_is_observed(cases):
    s = cases["hsrp"]
    (row,) = s["faults"]
    assert row["kind"] == "hsrp" and row["action"] == "power" and row["group"] == 1
    assert row["active"] == ["R1", "R2", "R1"]
    assert row["gateway"] == "R1" and row["alternate"] == "R2"
    assert row["replies"] == [8, 8, 8]
    assert [r["device"] for r in s["standby"] if r["role"] == "Active"] == ["R1"]


def test_no_assumed_re_election_on_restored_power(cases):
    (row,) = cases["nonpreempt"]["faults"]
    assert row["active"] == ["R1", "R2", "R2"] and row["replies"] == [8, 8, 8]


def test_upstream_bundle_carries_business_traffic(cases):
    (row,) = cases["upstream"]["faults"]
    assert row["device"] == "SW1" and row["peer"] == "SW2"
    assert row["joined"] == [2, 1, 2] and row["replies"] == [8, 8, 8]


def test_same_vlan_and_gateway_are_distinct(cases):
    (broken,) = cases["broken"]["faults"]
    assert broken["kind"] == "uplink" and broken["action"] == "link"
    assert broken["replies"] == [8, 0, 8] and broken["control"] == [4, 4, 4]
    (good,) = cases["healthy"]["faults"]
    assert good["replies"] == [8, 8, 8]
    assert cases["repeat"] == cases["healthy"]


def test_unavailable_or_unattributed_data_is_not_a_failure(cases):
    for key, scope in [
        ("single", "none"),
        ("no_gateway", "baseline"),
        ("mismatch", "limited"),
        ("oversized", "limited"),
    ]:
        assert cases[key]["state"] == "completed"
        assert cases[key]["faults"] == [] and cases[key]["faultScope"] == scope
