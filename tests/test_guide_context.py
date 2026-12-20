"""Keep rendered names, screenshots and raw input separate from the AI request."""

import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi import HTTPException

from app import diagram
from app.engineering_review import public
from app.project_guide import channel_check


def test_switch_captions_and_temporary_ids_do_not_collide():
    icons = [diagram.Icon(i, i * 50, i * 15, "交换机") for i in range(1, 7)]
    scanned = (icons, [(i, i + 1, 1) for i in range(1, 6)], (400, 300), None)
    _, layout = diagram.assemble(
        scanned,
        {
            "labels": {
                "2": "SW1",
                "3": "ASW2",
                "4": "门诊交换机",
                "5": "2960-24TT",
                "6": "Fa0/2",
            }
        },
    )
    assert set(layout["points"]) == {
        "临时SW1",
        "SW1",
        "ASW2",
        "门诊交换机",
        "SW5",
        "SW6",
    }
    assert set(layout["temporary"]) == {"临时SW1", "SW5", "SW6"}
    _, duplicate = diagram.assemble(scanned, {"labels": {"2": "ASW1", "3": "asw1"}})
    assert "ASW1" not in duplicate["points"]


def test_saved_review_returns_minimal_port_directory():
    packet = {
        "devices": [],
        "cables": [],
        "skipped": 0,
        "other": 0,
        "version": "8.2",
        "signals": {
            "ports": [
                {
                    "device": "SW2",
                    "port": "Gi0/1",
                    "group": 1,
                    "mode": "active",
                    "helpers": ["IP1"],
                }
            ],
            "checks": [{"unsent": True}],
        },
        "simulation": {"unsent": True},
    }
    data = public(
        {"id": "audit", "_material": {"packet": packet, "snapshots": ["unsent"]}}
    )
    assert data["packet"]["signals"]["ports"][0] == {
        "device": "SW2",
        "port": "Gi0/1",
        "group": 1,
        "mode": "active",
    }
    assert "unsent" not in str(data)
    assert "_material" not in data
    assert public({"id": "legacy"}) == {"id": "legacy"}


@pytest.mark.parametrize(
    "cmd",
    [
        "channel-group 1 mode wrong",
        "channel-group 0 mode on",
        "channel-group 1 mode desirable",
    ],
)
def test_invalid_channel_suggestions(cmd):
    with pytest.raises(HTTPException):
        channel_check(
            [{"device": "SW1", "commands": ["channel-group 1 mode active", cmd]}], []
        )


def test_selected_peers_privacy_and_size():
    frontend = Path(__file__).resolve().parents[1] / "frontend"
    if not shutil.which("node") or not (frontend / "node_modules/esbuild").is_dir():
        pytest.skip("Requires the frontend build dependencies.")
    script = r"""
const assert = require("node:assert/strict");
const {outputFiles} = require("esbuild").buildSync({entryPoints:["src/guideContext.ts"],
  bundle:true, platform:"node", format:"cjs", write:false});
const bundle={exports:{}};
new Function("module",outputFiles[0].text)(bundle);
const {guideQuestion,guideContext} = bundle.exports;
const names = {SW1:"门诊交换机",SW2:"SW1",SW3:"Access-1",SW4:"Access-10",SW5:"ASW.1",SW6:"ASW.1"};
assert.equal(guideQuestion("门诊交换机和access-10",names,"SW1"),"SW1和SW4");
assert.equal(guideQuestion("SW1",names,"SW2"),"SW2");
assert.throws(()=>guideQuestion("SW1",names,"*"));
assert.throws(()=>guideQuestion("ASW.1",names,"*"));
assert.equal(guideQuestion("ASW.1",names,"SW5"),"SW5");
assert.equal(guideQuestion("ASW11",names,"SW5"),"ASW11");
const packet={version:"9.0",devices:Array.from({length:512},(_,i)=>({id:"SW"+(i+1),kind:"交换机",features:["Trunk"],vlans:[10,12]})),
 cables:Array.from({length:511},(_,i)=>({a:"SW1",b:"SW"+(i+2),pa:"Gi0/1",pb:"Gi0/2",media:"光纤"})),
 signals:{speakers:[{device:"SW512",area:0,protocol:"OSPF",ports:["Vlan10"]}],
 ports:[{device:"SW1",group:1,mode:"active",port:"Gi0/1"},{device:"SW512",group:8,mode:"passive",port:"Gi0/2"}],arbitrary:"private"},
 names,local:["private"],layout:{SW2:{x:900,y:32}},text:"private",images:["screenshot"]};
assert.equal(guideContext(packet,"",""),"");
assert.equal(guideContext(packet,"SW999",""),"");
const context=guideContext(packet,"SW512","这台设备如何配置");
assert.match(context,/SW512 Gi0\/2/);
assert.match(context,/1 mode active/);
assert.match(context,/8 mode passive/);
assert.match(context,/OSPF area 0/);
assert.doesNotMatch(context,/门诊|ASW|Access|layout|private|screenshot|SW511/);
const all=guideContext(packet,"*","");
assert(all.length<=6000 && all.includes("其余省略"));
"""
    subprocess.run(["node", "-e", script], cwd=frontend, check=True, timeout=25)
