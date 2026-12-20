"""Anonymous per-device reference checks in a Packet Tracer classroom lab."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from pydantic import ValidationError
from test_egress_evidence import _device, _link

from app import engineering_review as er
from app.packet import Network


@pytest.fixture(scope="module")
def projects():
    root = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (root / "node_modules/esbuild").is_dir():
        pytest.skip("Install browser reader dependencies")
    common = [
        "aaa new-model",
        "aaa authentication login privateList group radius local",
        "radius-server host 192.0.2.10",
        "crypto isakmp client configuration group privateGroup",
        "pool privatePool",
        "!",
        "crypto dynamic-map privateDynamic 1",
        "set transform-set privateSet",
        "!",
        "crypto map privateMap client authentication list privateList",
        "crypto map privateMap 1 ipsec-isakmp dynamic privateDynamic",
        "crypto map draftMap 2 ipsec-isakmp",
        "match address 122",
        "!",
        "interface FastEthernet0/0",
        "crypto map privateMap",
        "!",
    ]
    extra = [
        "username privateLocal",
        "crypto ipsec transform-set privateSet demo",
        "ip local pool privatePool 192.0.2.11 192.0.2.12",
        "access-list 122 permit ip any any",
        "interface FastEthernet0/1",
        "crypto map draftMap",
        "!",
    ]
    ds = "".join(
        _device(i, "Router", lines)
        for i, lines in enumerate(
            [
                common + ["end"],
                common + extra + ["end"],
                common,
            ]
        )
    )
    links = "".join(
        _link(i, i + 1, "FastEthernet0/0", "FastEthernet0/1") for i in [0, 1]
    )
    xml = f"<PACKETTRACER5><NETWORK><DEVICES>{ds}</DEVICES><LINKS>{links}</LINKS></NETWORK></PACKETTRACER5>"
    js = """
const source = require('esbuild').buildSync({
  entryPoints:['src/packet.ts'],platform:'node',bundle:true,write:false,format:'cjs'
}).outputFiles[0].text;
const mod={exports:{}};
new Function("module","exports","require",source)(mod,mod.exports,require);
console.log(JSON.stringify(mod.exports.readNetwork(require("fs").readFileSync(0,"utf8")).packet));
"""
    raw = subprocess.run(
        ["node", "-e", js],
        input=xml,
        capture_output=True,
        text=True,
        check=True,
        encoding="utf8",
        cwd=root,
        timeout=20,
    ).stdout
    assert "private" not in raw.lower() and "192.0.2." not in raw
    return json.loads(raw)


def test_anonymous_references(projects):
    first, second = projects["signals"]["courseChecks"]
    assert (
        first["filters"]
        == first["unapplied"]
        == first["pools"]
        == first["transforms"]
        == 1
    )
    assert (
        second["filters"]
        == second["unapplied"]
        == second["pools"]
        == second["transforms"]
        == 0
    )
    findings = er.build(er.Submission(packet=projects))["findings"]
    assert {
        (f["rule"], f["devices"][0], f["level"])
        for f in findings
        if f["rule"] in {"AAA-FALLBACK", "VPN-REFERENCES"}
    } == {("AAA-FALLBACK", "R1", "待验证"), ("VPN-REFERENCES", "R1", "待验证")}


@pytest.mark.parametrize(
    "patch", [{"checked": 0}, {"local": -1}, {"device": "R99"}, {"name": "private"}]
)
def test_invalid_references(projects, patch):
    first = projects["signals"]["courseChecks"][0] | patch
    with pytest.raises(ValidationError):
        Network.model_validate(projects | {"signals": {"courseChecks": [first]}})
