"""Offline canvas interaction test. Run with Python + Playwright and the frontend build dependencies."""

import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

FRONTEND = Path(__file__).resolve().parents[1] / "frontend"
# Exercise the same cascade as a student opening a PKT in engineering review.
# All topology data below is synthetic. The callback only records its arguments.
SOURCE = r"""
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import './src/style.css';
import './src/practice.css';
import './src/engineeringReview.css';
import {TopologyCanvas} from './src/TopologyCanvas';

const devices=Array.from({length:124},(_,i)=>({
  id:i<3?"SW"+(i+1):"PC"+(i-2),
  kind:i===0?"三层交换机":i<3?"交换机":"终端", features:[], vlans:[]
}));
const cables=devices.slice(1).map((d,i)=>({
  a:i<2?"SW1":i<5?"SW2":i<8?"SW3":"SW1",b:d.id,pa:"FastEthernet0/"+(i+1),pb:"FastEthernet0",
  ma:i<2?"Trunk":"VLAN 10",mb:"",media:"铜缆"
}));
const packet={devices,cables,version:"9.0",skipped:0,other:0};
const names={SW1:"汇聚",SW2:"门诊部",SW3:"检验科",PC1:"终端甲",PC2:"终端乙",PC3:"终端丙"};
function Demo(){
  const [state,set]=useState({ids:["SW2","PC1","PC2","PC3"]});
  const select=(ids,cable)=>{set({ids,cable});window.choice={ids,cable}};
  window.select=select;
  return <TopologyCanvas packet={packet} names={names} selected={state.ids} cableIndex={state.cable}
    issues={{SW2:"风险"}} cableIssues={{0:"问题"}} onSelect={select}
    onAsk={(ids,cable)=>{select(ids,cable);window.asked={ids,cable}}}/>;
}
createRoot(document.querySelector("main")).render(<Demo/>);
"""


def run_demo(folder):
    build = r"""
require("esbuild").buildSync({
  stdin:{contents:require("node:fs").readFileSync(0,"utf-8"),resolveDir:process.cwd(),loader:"tsx"},
  outfile:process.argv[1],bundle:true,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}
});
"""
    bundle = folder / "demo.js"
    subprocess.run(
        ["node", "-e", build, str(bundle)],
        cwd=FRONTEND,
        input=SOURCE.encode("utf-8"),
        check=True,
        timeout=30,
    )
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": 880, "height": 640})
        page.set_default_timeout(4000)
        page.context.set_offline(True)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_content(
            '<!doctype html><meta charset="utf-8"><main class="studentApp eng" '
            'style="width:100vw;height:100vh;padding:0;margin:0"></main>'
        )
        page.add_style_tag(path=folder / "demo.css")
        page.add_script_tag(path=bundle)
        page.wait_for_selector(".tcMain")

        def button(name):
            page.get_by_role("button", name=name, exact=True).click()

        def center(device):
            rect = page.locator(f"[data-device={device}] .tcGlyph").bounding_box()
            return rect["x"] + rect["width"] / 2, rect["y"] + rect["height"] / 2

        def expect(ids):
            page.wait_for_function(
                "ids=>JSON.stringify(window.choice?.ids)===JSON.stringify(ids)", arg=ids
            )

        def neighborhood(ids):
            page.wait_for_function(
                """ids=>JSON.stringify([...document.querySelectorAll('[data-device]')]
                  .map(g=>g.dataset.device).sort())===JSON.stringify(ids)""",
                arg=sorted(ids),
            )
            for device in ids:
                x, y = center(device)
                viewport = page.viewport_size
                assert 14 < x < viewport["width"] - 14
                assert 45 < y < viewport["height"] - 50

        neighborhood(["SW1", "SW2", "PC1", "PC2", "PC3"])
        assert page.locator(".tcMain").bounding_box()["width"] == 880
        assert page.locator(".tcCable").count() == 4
        assert "门诊部" in page.locator("[data-device=SW2]").get_attribute("aria-label")
        assert "问题" in page.locator("[data-cable='0']").get_attribute("aria-label")
        button("图层")
        page.get_by_text("接口与 VLAN", exact=True).click()
        button("图层")
        assert any(
            "Trunk" in text for text in page.locator("[data-cable='0'] text").all_text_contents()
        )
        button("图层")
        page.get_by_text("接口与 VLAN", exact=True).click()
        button("图层")

        x, y = page.locator("[data-cable='0'] .tcWire").evaluate(
            """p=>{const q=p.getPointAtLength(p.getTotalLength()/2).matrixTransform(p.getScreenCTM());
            return [q.x,q.y]}"""
        )
        page.mouse.click(x, y, button="right")
        assert page.evaluate("window.asked") == {"ids": ["SW1", "SW2"], "cable": 0}
        page.evaluate("window.select(['SW3'])")
        neighborhood(["SW1", "SW3", "PC4", "PC5", "PC6"])
        page.mouse.click(*center("SW3"), button="right")
        answer = page.evaluate("window.asked")
        assert answer["ids"] == ["SW3"] and answer.get("cable") is None

        page.keyboard.down("Control")
        page.mouse.click(*center("PC4"))
        expect(["SW3", "PC4"])
        page.mouse.click(*center("PC4"))
        expect(["SW3"])
        page.keyboard.up("Control")
        page.mouse.click(*center("SW3"), click_count=2)
        page.wait_for_function(
            """()=>{const r=document.querySelector('[data-device=SW3] .tcGlyph').getBoundingClientRect();
            return Math.abs(r.x+r.width/2-440)<2&&Math.abs(r.y+r.height/2-320)<2}"""
        )
        button("聚焦所选")
        button("框选")
        page.mouse.move(100, 100)
        page.mouse.down()
        page.mouse.move(730, 567, steps=6)
        page.mouse.up()
        page.wait_for_function("()=>window.choice.ids.length>=4")
        button("框选")
        button("整网")
        page.wait_for_function("()=>document.querySelectorAll('.tcDevice').length===124")
        assert page.locator(".tcCable").count() == 123
        scale = page.locator(".tcScale").inner_text()
        page.mouse.move(400, 304)
        page.mouse.wheel(0, -200)
        page.wait_for_function("s=>document.querySelector('.tcScale').textContent!==s", arg=scale)
        before = center("SW3")
        page.mouse.move(180, 185)
        page.mouse.down()
        page.mouse.move(130, 135, steps=5)
        page.mouse.up()
        page.wait_for_function(
            """x=>{const r=document.querySelector('[data-device=SW3] .tcGlyph').getBoundingClientRect();
            return Math.abs(r.x+r.width/2-x+50)<2}""",
            arg=before[0],
        )

        page.set_viewport_size({"width": 320, "height": 334})
        page.evaluate("window.select(['SW2','PC1','PC2','PC3'])")
        button("局部")
        neighborhood(["SW1", "SW2", "PC1", "PC2", "PC3"])
        page.locator(".tcMini").click()
        page.wait_for_function("()=>document.querySelectorAll('.tcDevice').length===124")
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as dest:
        run_demo(Path(dest))
    print("Topology canvas interactions passed.")

