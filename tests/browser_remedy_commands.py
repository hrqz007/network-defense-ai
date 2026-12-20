"""Offline topology repair regression. Run with Python Playwright and npm ci.

Each browser context has a private clipboard and intercepts every HTTP request.
Set NDA_BROWSER_ARTIFACTS to a directory outside the repository for screenshots.
"""

import json
import os
import re
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SOURCE = r"""
import {createRoot} from "react-dom/client";
import {ProjectGuide} from "./src/ProjectGuide";
import {TopologyWorkspace} from "./src/TopologyWorkspace";
import {useGuideProject} from "./src/deviceNames";
import "./src/style.css";
import "./src/practice.css";

const packet={
  version:"9.0", skipped:0, other:0,
  devices:[
    {id:"SW1",kind:"三层交换机",features:["Trunk","三层转发"],vlans:[10,20]},
    {id:"SW2",kind:"交换机",features:["Trunk"],vlans:[10,20]},
    {id:"PC1",kind:"终端",features:[],vlans:[]},
    {id:"SRV4",kind:"服务器",features:["DHCP地址池"],vlans:[]}
  ],
  cables:[
    {a:"SW1",b:"SW2",pa:"FastEthernet0/7",pb:"FastEthernet0/22",ma:"Trunk",mb:"Trunk",media:"铜缆"},
    {a:"SW2",b:"PC1",pa:"FastEthernet0/3",pb:"FastEthernet0",ma:"VLAN 20",mb:"",media:"铜缆"},
    {a:"SW1",b:"SRV4",pa:"FastEthernet0/4",pb:"FastEthernet0",ma:"VLAN 20",mb:"",media:"铜缆"}
  ],
  signals:{
    ports:[{device:"SW1",port:"Vlan20",vlan:20,address:"IP1",net:"N1/24"}],
    routes:[], checks:[],
    hosts:[{device:"SRV4",address:"IP4",net:"N1/24",dhcp:false,gateway:"IP1"}],
    switchports:[
      {device:"SW1",port:"FastEthernet0/7",trunk:true,allowed:"10",native:null,shutdown:false},
      {device:"SW2",port:"FastEthernet0/22",trunk:true,allowed:"10,20",native:null,shutdown:false},
      {device:"SW2",port:"FastEthernet0/3",trunk:false,allowed:"",native:null,shutdown:true}
    ],
    pools:[
      {device:"SRV4",type:"Server",net:"N1/24",start:"IP2",end:"IP3",
       capacity:512,enabled:true,rangeOK:false,collision:true}
    ]
  }
};
// The shutdown check comes from the live topology, not a saved verdict.
const findings=[
  {ref:"E1",rule:"L2-03",level:"风险",devices:["SW1","SW2"],
   title:"Trunk 两端的显式放行列表不同",
   evidence:"SW1 FastEthernet0/7 ↔ SW2 FastEthernet0/22 对 VLAN 20 的放行设置不同。"},
  {ref:"E2",rule:"GRAPH-pool",level:"风险",devices:["SRV4"],
   title:"SRV4 · N1/24",evidence:"地址池的范围与掩码不一致。"},
  {ref:"E3",rule:"GRAPH-relay",level:"合理",devices:["SW1"],
   title:"接入网段匹配",evidence:"已核对。"}
];
const auditMap={
  ips:{"192.0.2.1":"IP1","192.0.2.2":"IP2","192.0.2.253":"IP3","192.0.2.5":"IP4"},
  nets:{"192.0.2.0/24":"N1/24"}
};
function App(){
  const project=useGuideProject({packet,findings,auditMap,names:{SW1:"东侧交换机",SW2:"西侧交换机"}});
  const auth=location.pathname==="/online"?{payload:()=>({})}:undefined;
  return <ProjectGuide project={project} auth={auth} config={{provider:"mock",configured:true}}
           presets={{mock:{name:"测试"}}} configure={()=>{}} configuring={false}>
    <TopologyWorkspace project={project}/>
  </ProjectGuide>;
}
createRoot(document.querySelector("main")).render(<App/>);
"""
BUILD = r"""
const {outputFiles}=require("esbuild").buildSync({
  stdin:{contents:require("node:fs").readFileSync(0,"utf8"),resolveDir:process.cwd(),loader:"tsx"},
  outfile:"remedy.js",format:"esm",write:false,bundle:true,jsx:"automatic",
  define:{"process.env.NODE_ENV":'"production"'}
});
process.stdout.write(JSON.stringify(Object.fromEntries(
  outputFiles.map(f=>[require("node:path").extname(f.path),f.text])
)));
"""


def check(browser, bundle, role, artifacts):
    context = browser.new_context(
        viewport={"width": 1366, "height": 850}, service_workers="block"
    )
    # Never grant a browser permission that can alter the user's clipboard.
    context.add_init_script("""Object.defineProperty(navigator, 'clipboard', {
        value:{writeText:async t=>window.copied=t, readText:async ()=>window.copied}
    })""")
    url = "http://127.0.0.1/" + role
    errors = []

    def intercept(route):
        if route.request.url != url or not route.request.is_navigation_request():
            errors.append(route.request.url)
            route.abort()
            return
        route.fulfill(
            content_type="text/html",
            body=f'<!doctype html><meta charset="utf-8"><title>{role}</title>'
            '<main class="studentApp" style="height:100dvh"></main>',
        )

    context.route("**/*", intercept)
    page = context.new_page()
    page.set_default_timeout(5000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on(
        "console",
        lambda msg: (
            errors.append(msg.text) if msg.type in ("warning", "error") else None
        ),
    )
    page.goto(url)
    page.add_style_tag(content=bundle[".css"])
    page.add_script_tag(type="module", content=bundle[".js"])
    expect(page).to_have_url(url)
    expect(page).to_have_title(role)
    expect(page.locator(".twTop")).to_contain_text("拓扑工作区")
    expect(page.locator("vite-error-overlay, nextjs-portal")).to_have_count(0)
    page.locator(".twTop").get_by_text("全屏", exact=True).click()
    expect(page.locator(".twFull")).to_be_visible()

    def finding(title):
        return page.locator(".twFinding").filter(
            has=page.get_by_text(title, exact=True)
        )

    def copy(button):
        page.evaluate("window.copied=null")
        button.click()
        page.wait_for_function("typeof window.copied === 'string'")
        return page.evaluate("navigator.clipboard.readText()").strip().splitlines()

    def capture(label):
        dest = artifacts / f"{role}-{label}.png" if artifacts else None
        screenshot = page.screenshot(path=dest, animations="disabled")
        assert len(screenshot) > 5000

    def config(title, target, port, command, show, label):
        panel = finding(title).locator(".remedyBox")
        summary = panel.locator(":scope > summary")
        summary.click()
        # This fixture contains only a redacted record. No original PKT is
        # bound to its session, so no proposed write may reach the clipboard.
        repair = panel.locator(".rmTest")
        expect(repair).to_contain_text("重新导入原工程")
        expect(panel.locator(".rmCopyConfig")).to_have_count(0)
        expect(panel).not_to_contain_text(command)
        repair.evaluate("el=>el.scrollIntoView({block:'center'})")
        assert panel.evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        assert page.locator(".twPanels").evaluate(
            "el=>el.scrollWidth<=el.clientWidth+1"
        )
        expect(repair).to_be_in_viewport()
        capture(label)
        checks = panel.locator(".rmVerifyCommands")
        expect(checks).to_contain_text(show)
        command_button = checks.get_by_role("button").filter(has_text=show).first
        assert copy(command_button) == [show]
        summary.click()
        expect(repair).not_to_be_visible()

    try:
        for width, height in [(1366, 850), (360, 740)]:
            page.set_viewport_size({"width": width, "height": height})
            page.locator(".twTabs").get_by_text(re.compile("^检查")).click()
            expect(page.locator(".twPanels")).to_be_visible()
            expect(finding("接入网段匹配")).to_be_visible()
            expect(finding("接入网段匹配").locator(".remedyBox")).to_have_count(0)
            config(
                "Trunk 两端的显式放行列表不同",
                "SW1",
                "FastEthernet0/7",
                "switchport trunk allowed vlan add 20",
                "show interfaces trunk",
                f"trunk-{width}",
            )
            config(
                "连接涉及已关闭接口",
                "SW2",
                "FastEthernet0/3",
                "no shutdown",
                "show ip interface brief",
                f"port-{width}",
            )
            pool = finding("SRV4 · 192.0.2.0/24").locator(".remedyBox")
            summary = pool.locator(":scope > summary")
            summary.click()
            expect(pool.locator(".rmContent")).to_be_visible()
            expect(pool).to_contain_text("Services → DHCP")
            expect(pool).to_contain_text("Start IP Address")
            expect(pool).to_contain_text("Maximum Number of Users")
            expect(pool.locator(".rmCopyConfig")).to_have_count(0)
            expect(pool).to_contain_text("服务下发尚未验证")
            expect(pool.locator(".rmFields button")).to_have_count(0)
            pool.locator(".rmFields").evaluate(
                "el=>el.scrollIntoView({block:'center'})"
            )
            capture(f"server-{width}")
            summary.click()
            assert not errors, errors
        print(
            "PASS", role, "scoped Trunk and shutdown fixes, checks, Server-PT, mobile"
        )
    finally:
        context.close()


if __name__ == "__main__":
    folder = os.environ.get("NDA_BROWSER_ARTIFACTS")
    dest = Path(folder).resolve() if folder else None
    if dest:
        assert not dest.is_relative_to(ROOT)
        dest.mkdir(parents=True, exist_ok=True)
    compiled = subprocess.run(
        ["node", "-e", BUILD],
        cwd=ROOT / "frontend",
        input=SOURCE.encode(),
        check=True,
        stdout=subprocess.PIPE,
        timeout=30,
    )
    with sync_playwright() as playwright:
        engine = playwright.chromium.launch()
        try:
            for name in ("portable", "online"):
                check(engine, json.loads(compiled.stdout), name, dest)
        finally:
            engine.close()
