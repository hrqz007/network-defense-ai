"""Synthetic, single-session Cisco IOS excerpts. No network or student inputs."""

import json
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace as NS

import pytest
from pydantic import ValidationError
from test_access_study import material

from app import engineering_review as er
from app import proof


def ios(tx=3, rx=4):
    return f"""DemoEdge#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst            src              state          conn-id status
192.0.2.10     203.0.113.20     QM_IDLE          1550   ACTIVE
IPv6 Crypto ISAKMP SA
DemoEdge#show crypto ipsec sa
interface: Serial0/3/0
    Crypto map tag: LabMap, local addr 192.0.2.10
   protected vrf: (none)
   local  ident (addr/mask/prot/port): (10.1.0.0/255.255.255.0/0/0)
   remote ident (addr/mask/prot/port): (10.2.0.0/255.255.255.0/0/0)
   current_peer 203.0.113.20 port 500
     PERMIT, flags={{origin_is_acl,}}
   #pkts encaps: {tx}, #pkts encrypt: {tx}, #pkts digest: {tx}
   #pkts decaps: {rx}, #pkts decrypt: {rx}, #pkts verify: {rx}
   #pkts compressed: 0, #pkts decompressed: 0
   #send errors 0, #recv errors 0
   local crypto endpt.: 192.0.2.10, remote crypto endpt.: 203.0.113.20
   current outbound spi: 0x800(2048)
   inbound esp sas:
      spi: 0x400(1024)
      transform: esp-aes esp-sha-hmac ,
      Status: ACTIVE(ACTIVE)
   inbound ah sas:
   outbound esp sas:
      spi: 0x800(2048)
      transform: esp-aes esp-sha-hmac ,
      Status: ACTIVE(ACTIVE)
   outbound ah sas:
DemoEdge#"""


@pytest.fixture(scope="module")
def project():
    root = Path(__file__).resolve().parents[1]
    if (
        not shutil.which("node")
        or not (root / "frontend/node_modules/esbuild").is_dir()
    ):
        pytest.skip("Install frontend dependencies for the IOS projection test.")
    source = r"""
const result = require('./frontend/node_modules/esbuild').buildSync({
  entryPoints:['frontend/src/packetProof.ts'], platform:'node', bundle:true, write:false, format:'cjs',
});
const m = {}; new Function('module','exports', result.outputFiles[0].text)(m,{});
const map = {ips:{"192.0.2.10":"IP55", "203.0.113.20":"IP5"}, nets:{}};
const tests = JSON.parse(require('fs').readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(tests.map((text,i)=>{
  try { return m.exports.snapshot(text, process.argv[1], "vpn", i ? "after" : "before", map) }
  catch(err) { return null }
})));
"""

    def run(*texts, device="R4"):
        raw = subprocess.check_output(
            ["node", "-e", source, device],
            cwd=root,
            input=json.dumps(texts).encode(),
            timeout=20,
        )
        for secret in (
            b"10.1.",
            b"203.0.",
            b"192.0.",
            b"DemoEdge",
            b"LabMap",
            b"0x800",
        ):
            assert secret not in raw
        return [
            proof.Snapshot.model_validate(s) if s else None for s in json.loads(raw)
        ]

    return run


def gateway():
    item = NS(
        device="R4",
        port="Serial0/3/0",
        applied=True,
        ready=True,
        peer="R1",
        kind="remote",
    )
    return NS(
        simulation=NS(access=NS(vpn=[item], limited=False)),
        signals=NS(
            ports=[NS(address="IP55", device="R4", port=item.port, shutdown=False)]
        ),
    )


def check(*shots, net=None):
    return proof.vpn_result(net or gateway(), shots, "R4", "Serial0/3/0")


def test_growth_requires_same_device_session_and_selectors(project):
    src = ios(9, 7)
    a, b, *changed = project(
        ios(),
        src,
        src.replace("DemoEdge", "Another"),
        src.replace("LabMap", "OtherMap"),
        src.replace("1550", "1551"),
        src.replace("203.0.113.20", "203.0.113.21"),
        src.replace("0x400(1024)", "0x401(1025)"),
        src.replace("0x800(2048)", "0x801(2049)"),
        src.replace("10.2.0.0", "10.9.0.0"),
        src.replace("10.1.0.0", "10.8.0.0"),
    )
    assert check() is None
    assert not check(a)[0]
    assert not check(a, a)[0]
    ok, explanation = check(b, a)
    assert ok and "6 包" in explanation and "3 包" in explanation
    assert all(v and not check(a, v)[0] for v in changed)
    assert not check(a, project(ios(), src)[1])[0]  # Aliases are preview-local.


def test_reject_mixed_output_and_inactive_or_missing_sa(project):
    src = ios()
    samples = [
        src.replace("QM_IDLE", "MM_NO_STATE"),
        src.replace("ACTIVE", "DELETED"),
        src.replace("203.0.113.20", "203.0.113.21", 1),
        src.replace("DemoEdge#", "Another#", 1),
        src.replace("spi: 0x400(1024)", "spi: 0x400(1025)"),
        src.replace("spi: 0x400(1024)", "spi: 0x000(0)"),
        src.replace("spi: 0x800(2048)", "spi: 0x900(2304)", 1),
        src.replace("esp-aes", "esp-null"),
        src.replace("255.255.255.0", "255.0.255.0"),
        src.replace("192.0.2.10", "192.0.2.11"),
        src.replace("spi: 0x400(1024)", "spi: 0x400(1024)\nspi: 0x500"),
        src.replace("outbound esp sas:", "outbound ah sas:"),
        src.replace("current_peer", "current_peer 203.0.113.20\ncurrent_peer"),
        src.replace("interface:", "--More--\ninterface:"),
        src.replace("interface:", "x" * 33000 + "\ninterface:"),
        src.split("outbound esp sas:")[0] + "DemoEdge#",
        src[:-1],
        src + "\n" + src,
    ]
    assert all(x is None for x in project(*samples))


def test_counter_reset_stagnation_one_way_and_wrong_binding(project):
    a, b, *invalid = project(
        ios(),
        ios(8, 9),
        ios(),
        ios(3, 10),
        ios(9, 4),
        ios(5, 1),
        ios(8, 8).replace("encrypt: 8", "encrypt: 7"),
    )
    assert all(v and not check(a, v)[0] for v in invalid)
    assert not check(a, b.model_copy(update={"partial": True}))[0]
    assert not check(a, b.model_copy(update={"device": "R5"}))[0]
    net = gateway()
    net.signals.ports[0].address = "IP7"
    assert not check(a, b, net=net)[0]
    net = gateway()
    net.simulation.access.vpn *= 2
    assert not check(a, b, net=net)[0]
    net = gateway()
    net.simulation.access.vpn[0].kind = "site"
    assert not check(a, b, net=net)[0]
    net.simulation.access.vpn.append(
        NS(
            device="R1",
            applied=True,
            port="Serial0",
            ready=True,
            peer="R4",
            kind="site",
        )
    )
    net.signals.ports.append(
        NS(address="IP5", device="R1", port="Serial0", shutdown=False)
    )
    assert check(a, b, net=net)[0]
    net.signals.ports[-1].address = "IP9"
    assert not check(a, b, net=net)[0]


def test_projection_request_schema_and_unmapped_policy(project):
    a = project(ios())[0]
    for update in ({"kind": "route"}, {"tunnel": None}, {"staticCount": 1}):
        with pytest.raises(ValidationError):
            proof.Snapshot.model_validate(a.model_dump() | update)
    for update in (
        {"encrypt": -2},
        {"session": "DemoEdge"},
        {"local": "192.0.2.10"},
        {"spi": 1},
    ):
        with pytest.raises(ValidationError):
            proof.Tunnel.model_validate(a.tunnel.model_dump() | update)
    result = proof.review(None, [], [], [a])
    assert [r["rule"] for r in result] == ["RUN-VPN"]
    assert result[0]["level"] == "待验证"


def test_esp_profile_must_match_known_configuration(project):
    a, b = project(
        *(
            s.replace("esp-aes esp-sha-hmac", "esp-aes-256 esp-sha256-hmac")
            for s in [ios(), ios(8, 9)]
        )
    )
    assert (a.tunnel.esp, a.tunnel.integrity) == ("aes256", "sha256")
    net = gateway()
    edge = net.simulation.access.vpn[0]
    edge.profile = NS(esp="aes256", integrity="sha256")
    assert check(a, b, net=net)[0]
    edge.profile.esp = "aes128"
    assert not check(a, b, net=net)[0]


def test_automatic_card_and_agent_only_receive_evidence(project):
    a, b, one_way = project(ios(), ios(8, 9), ios(8, 4), device="R1")
    data = material()
    data["signals"]["ports"].append(
        {
            "device": "R1",
            "port": "Serial0/3/0",
            "address": "IP55",
            "net": "N10/24",
            "helpers": [],
            "shutdown": False,
            "setting": "",
            "group": 0,
            "mode": "",
        }
    )
    for end, level in ((b, "合理"), (one_way, "待验证")):
        view = er.build(er.Submission(packet=data, snapshots=[a, end]))
        cards = [row for row in view["findings"] if row["rule"] == "ACCESS-IPSEC"]
        assert len(cards) == 1 and cards[0]["level"] == level
        assert not any(row["rule"] == "RUN-VPN" for row in view["findings"])
        prompt = er.prompt(view, er.RequestAI(consent=True))[1]
        assert a.tunnel.session not in prompt and "DemoEdge" not in prompt
        checks = json.loads(prompt)["access_tests"]
        assert checks[cards[0]["ref"]]["runtime"] == cards[0]["study"]["runtime"]
