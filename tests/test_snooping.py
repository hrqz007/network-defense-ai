"""A trust declaration and a VLAN activation are distinct saved evidence."""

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
    root = Path(__file__).resolve().parents[1]
    if (
        not shutil.which("node")
        or not (root / "frontend/node_modules/esbuild").is_dir()
    ):
        pytest.skip("Install frontend dependencies for browser reader tests")
    script = """
const source = require('./frontend/node_modules/esbuild').buildSync({
  entryPoints:['frontend/src/packet.ts'],platform:'node',bundle:true,write:false,format:'cjs'
}).outputFiles[0].text;
const mod={exports:{}};
new Function("module","exports","require",source)(mod,mod.exports,require);
const xmls=JSON.parse(require("fs").readFileSync(0,"utf8"));
process.stdout.write(JSON.stringify(xmls.map(xml=>mod.exports.readNetwork(xml).packet)));
"""
    cases = [
        [
            "ip dhcp snooping",
            "!",
            "interface FastEthernet0/1",
            "ip dhcp snooping trust",
            "end",
        ],
        [
            "ip dhcp snooping",
            "ip dhcp snooping vlan 10,12-17",
            "no ip dhcp snooping vlan 14-16",
            "end",
        ],
        ["ip dhcp snooping", "no ip dhcp snooping", "end"],
        ["ip dhcp snooping", "ip dhcp snooping vlan 90-81", "end"],
        [
            "ip dhcp snooping",
            "interface FastEthernet0/1",
            "ip dhcp snooping trust",
            "interface fastethernet0/1",
            "no ip dhcp snooping trust",
            "interface FastEthernet0/2.10",
            "ip dhcp snooping trust",
        ],
        [],
    ]
    ds = "".join(_device(i, "Switch", lines) for i, lines in enumerate(cases))
    links = "".join(
        _link(i, i + 1, "FastEthernet0/1", "FastEthernet0/2")
        for i in range(len(cases) - 1)
    )
    xml = f"<PACKETTRACER5><NETWORK><DEVICES>{ds}</DEVICES><LINKS>{links}</LINKS></NETWORK></PACKETTRACER5>"
    result = subprocess.run(
        ["node", "-e", script],
        input=json.dumps([xml]),
        check=True,
        text=True,
        capture_output=True,
        cwd=root,
        encoding="utf8",
        timeout=20,
    )
    assert "PrivateName" not in result.stdout and "RUNNINGCONFIG" not in result.stdout
    return json.loads(result.stdout)[0]


def test_snooping_configuration_and_scope_remain_distinct(projects):
    raw = projects["signals"]["snooping"]
    assert len(raw) == 5
    assert raw[0] == {
        "device": "SW1",
        "enabled": True,
        "vlanCount": 0,
        "trusted": ["FastEthernet0/1"],
        "partial": False,
    }
    assert raw[1]["vlanCount"] == 4
    assert raw[2]["enabled"] is False
    assert raw[3]["partial"] and raw[4]["partial"]
    assert raw[4]["trusted"] == []
    view = er.build(er.Submission(packet=Network.model_validate(projects)))
    checks = {
        f["devices"][0]: f
        for f in view["findings"]
        if f["rule"] == "DHCP-SNOOPING-SCOPE"
    }
    assert set(checks) == {"SW1", "SW4", "SW5"}
    assert all(f["level"] == "待验证" for f in checks.values())
    assert "FastEthernet0/1" in checks["SW1"]["evidence"]
    assert "未见指定监听 VLAN" in checks["SW1"]["evidence"]
    assert "show ip dhcp snooping" in checks["SW1"]["verify"]
    assert "不完整" in checks["SW4"]["evidence"]
    assert "不完整" in checks["SW5"]["evidence"]


@pytest.mark.parametrize(
    "patch",
    [
        {"device": "SW99"},
        {"device": "SW2"},
        {"trusted": ["Vlan1"]},
        {"trusted": ["description private"]},
        {"vlanCount": 4095},
        {"trusted": ["FastEthernet0/1", "FastEthernet0/1"]},
    ],
)
def test_snooping_rejects_foreign_or_ambiguous_data(projects, patch):
    bad = projects["signals"]["snooping"][0] | patch
    with pytest.raises(ValidationError):
        Network.model_validate(
            projects
            | {"signals": {"snooping": [bad, *projects["signals"]["snooping"][1:]]}}
        )
