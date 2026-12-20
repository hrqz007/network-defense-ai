"""Offline Playwright smoke test of the real project guide's copy buttons.

Run with Python + Playwright and the frontend build dependencies. Every HTTP
request is intercepted in memory. No application credentials or model calls.
"""

import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

FRONTEND = Path(__file__).resolve().parents[1] / "frontend"
SOURCE = r"""
import {createRoot} from "react-dom/client";
import {ProjectGuide,MapGuide,GuideHome} from "./src/ProjectGuide";
import {useGuideProject} from "./src/deviceNames";
import "./src/style.css";
import "./src/practice.css";
const packet={
  version:"9.0",devices:[
    {id:"SW3",kind:"三层交换机",features:["三层转发"],vlans:[30]},
    {id:"SRV4",kind:"服务器",features:[],vlans:[]}
  ],
  cables:[{a:"SW3",b:"SRV4",pa:"Fa0/1",pb:"Fa0",ma:"VLAN 10",mb:"",media:"铜缆"}],
  signals:{
    ports:[
      {device:"SW3",port:"Vlan30",net:"N8/24",address:"IP40",virtual:["IP27"],helpers:["IP6"]},
      {device:"SRV4",port:"Server",address:"IP6"}
    ],
    pools:[{device:"SRV4",type:"Server",net:"N3/24",enabled:true}]
  }
};
const auditMap={ips:{"192.0.2.6":"IP6","198.51.100.254":"IP27"},nets:{"198.51.100.0/24":"N8/24"}};
const config={provider:"mock",configured:true}, presets={mock:{name:"本地测试"}};
function App(){
  const project=useGuideProject({packet,auditMap,names:{SW3:"交换机乙",SRV4:"地址服务器"}});
  const auth=location.pathname==="/online"?{payload:()=>({})}:undefined;
  if(location.search==="?home") return <ProjectGuide {...{config,presets,auth}} configure={()=>{}} configuring={false}><GuideHome/></ProjectGuide>;
  return <ProjectGuide {...{project,config,presets,auth}} configure={()=>{}} configuring={false}>
    <MapGuide visible project={project} dock={{ids:["SW3"],locate:()=>{}}} request={null} close={()=>{}}/>
  </ProjectGuide>;
}
createRoot(document.querySelector("main")).render(<App/>);
"""
BUILD = r"""
require("esbuild").buildSync({
  stdin:{contents:require("node:fs").readFileSync(0,"utf8"),resolveDir:process.cwd(),loader:"tsx"},
  outfile:process.argv[1],bundle:true,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}
});
"""
CHECKS = ["show ip interface brief", "show ip route"]
BLOCKS = [
    {
        "device": device,
        "commands": [
            "enable",
            "configure terminal",
            f"interface range FastEthernet0/{start} - {start + 1}",
            "channel-group 1 mode active",
            "end",
        ],
        "note": "仅供实验副本使用。",
    }
    for device, start in [("SW1", 1), ("SW2", 3)]
]


def check(browser, bundle, online):
    context = browser.new_context(
        viewport={"width": 390, "height": 840},
        permissions=["clipboard-read", "clipboard-write"],
    )
    page = context.new_page()
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    origin = "http://127.0.0.1"
    path = "/online" if online else "/portable"
    endpoint = "/api/prep/guide" if online else "/api/guide"
    requests = []

    def serve(route):
        request = route.request
        if request.url in (origin + path, origin + path + "?home"):
            route.fulfill(
                content_type="text/html",
                body='<!doctype html><meta charset="utf-8"><main class="studentApp" style="width:100vw;height:100vh"></main>',
            )
            return
        if request.url != origin + endpoint or request.method != "POST":
            errors.append(request.url)
            route.abort()
            return
        requests.append(request.post_data_json)
        reply = {
            "brief": "SW3 已配置中继。",
            "nextStep": "请核对 SRV4 是否有对应 N8/24 的地址池。",
            "answer": "核查依据。" * 60,
            "diagnostics": [
                {
                    "device": "SW3",
                    "commands": CHECKS,
                    "pingTarget": "IP6",
                    "note": "核对 VLAN 30。",
                }
            ],
            "configs": [],
            "verify": [],
            "missing": [],
            "cautions": [],
            "references": [],
            "model": "mock",
            "memory": "确认下一步。",
        }
        if len(requests) == 2:
            reply.update(
                nextStep="点第一台电脑。打开 Desktop。",
                missing=["两台电脑的 IP 地址是多少？"],
            )
        if len(requests) >= 3:
            reply.update(
                brief="两端核对。", nextStep="", diagnostics=[], configs=BLOCKS
            )
        if len(requests) == 4:
            reply["configs"] = [
                BLOCKS[0],
                {
                    "device": "SW2",
                    "commands": ["interface <端口>", "channel-group 1 mode active"],
                },
            ]
        if len(requests) == 5:
            reply.update(
                brief="SW3 已配置中继。",
                nextStep="在 SRV4 打开 Services → DHCP，核对 N8/24。",
                answer="SW3 已配置中继。实际租约待查。",
                verify=["在 SRV4 打开 Services → DHCP，核对 N8/24。"],
                auxiliaryChecks=True,
                configs=[],
                diagnostics=[
                    {
                        "device": "SW3",
                        "commands": CHECKS,
                        "note": "查看 Vlan30 是否 up/up。",
                    }
                ],
            )
        if len(requests) == 6:
            reply.update(
                brief="确认两个端口。",
                nextStep="再检查通道。",
                missing=["两端组号是否空闲？"],
            )
        if len(requests) == 7:
            reply.update(
                configs=[],
                walkthrough={
                    "title": "仿真中断开一条线，1 台电脑没通过。",
                    "meaning": "还有一台电脑能访问服务器。",
                    "basic": "备用线是另一条路。",
                    "plain": "一台能用，另一台不行。",
                    "example": "示例电脑 PC1 没通过。",
                    "steps": [
                        {"text": "找到 SW3。", "check": "看端口。", "devices": ["SW3"]},
                        {
                            "text": "再看第二条线。",
                            "check": "确认两端。",
                            "devices": [],
                        },
                    ],
                },
            )
        route.fulfill(json=reply)

    page.route("**/*", serve)
    page.goto(origin + path)
    page.add_style_tag(path=bundle.with_suffix(".css"))
    page.add_script_tag(path=bundle)
    turns = page.locator(".pgTurn")

    def send(question):
        editor = page.get_by_label("项目指导问题")
        before = turns.count()
        editor.fill(question)
        editor.press("Enter")
        expect(turns).to_have_count(before + 1)
        return turns.last

    def copied(turn, commands, mode):
        block = turn.locator(".pgCommands:visible")
        expect(block).to_have_count(1)
        expect(block.locator(".pgMode")).to_contain_text(mode)
        expected = "\n".join(commands) + "\n"
        assert block.locator("code").text_content() == expected
        block.get_by_role("button", name="复制命令").click()
        expect(block.get_by_role("button", name="已复制")).to_be_visible()
        # Windows clipboard text may use CRLF even when the DOM contains LF.
        actual = page.evaluate("navigator.clipboard.readText()")
        assert actual.replace("\r\n", "\n") == expected
        if commands[0].startswith("show") and len(commands) > 1:
            for index, command in enumerate(commands, 1):
                block.get_by_role("button", name=f"复制第 {index} 条检查命令").click()
                actual = page.evaluate("navigator.clipboard.readText()")
                assert actual.replace("\r\n", "\n") == command + "\n"
        else:
            assert block.locator(".pgReadLine").count() == 0

    first = send("在交换机乙检查 VLAN 30 的中继目标。")
    expect(first.locator(".pgNext")).to_contain_text("198.51.100.0/24")
    expect(first.locator(".pgMore")).not_to_have_attribute("open", "")
    expect(first.locator(".pgObserve")).to_have_text("核对 VLAN 30。")
    expect(first.locator(".pgPasteHelp")).to_be_hidden()
    copied(first, [*CHECKS, "ping 192.0.2.6"], "#")
    assert "SW3" in requests[0]["question"] and "IP6" in requests[0]["context"]
    page.get_by_label("附带工程信息").uncheck()
    page.get_by_label("指导方式").select_option(label="分步教学")
    second = send("请核对 VLAN 30。")
    copied(second, CHECKS, "#")
    expect(second.locator(".pgNext")).to_have_text("点第一台电脑。打开 Desktop。")
    expect(second.locator(".pgMore")).to_contain_text("两台电脑的 IP 地址是多少？")
    assert requests[1]["guidance_mode"] == "分步教学"
    assert not requests[1]["context"] and not requests[1]["memory"]
    third = send("两台交换机用两条线做 LACP。")
    copied(third, BLOCKS[0]["commands"], ">")
    third.locator(".pgDevices").get_by_role("button", name="2 · SW2").click()
    copied(third, BLOCKS[1]["commands"], ">")
    fourth = send("再检查一次。")
    expect(fourth.locator(".pgCommands")).to_have_count(0)
    expect(fourth.locator(".pgNotice")).to_be_visible()
    page.get_by_label("附带工程信息").check()
    fifth = send("核对地址池。")
    expect(fifth.locator(".pgCommands")).to_be_hidden()
    expect(fifth.locator(".pgNext")).to_contain_text("Services → DHCP")
    fifth.locator(".pgChecks summary").click()
    expect(fifth.locator(".pgObserve")).to_have_text("查看 Vlan30 是否 up/up。")
    fifth.locator(".pgMore summary").click()
    assert fifth.inner_text().count("已配置中继。") == 1
    assert fifth.inner_text().count("Services → DHCP") == 1
    sixth = send("继续配置。")
    expect(sixth.locator(".pgNext")).to_have_text("两端组号是否空闲？")
    # A model response cannot authorise a change to an attached project.
    expect(sixth.locator(".pgCommands")).to_have_count(0)
    expect(sixth.locator(".pgNotice")).to_contain_text("本机副本验证")
    sixth.get_by_role("button", name="说简单一点").click()
    expect(turns.last.locator(".pgAnswer")).to_contain_text("断开一条线")
    assert (
        requests[-1]["help_action"] == "simple"
        and requests[-1]["student_level"] == "入门"
    )
    turn = turns.last
    turn.get_by_role("button", name="一步一步教我").click()
    expect(turn.locator(".pgWalk")).to_contain_text("第 1 步")
    turn.get_by_role("button", name="下一步").click()
    turn.get_by_role("button", name="举个例子").click()
    expect(turn.locator(".pgExample")).to_contain_text("PC1")
    expect(turn.locator(".pgWalk")).to_contain_text("第 2 步")
    turn.get_by_role("button", name="上一步").click()
    expect(turn.locator(".pgWalk")).to_contain_text("第 1 步")
    for w in (320, 390, 1024):
        page.set_viewport_size({"width": w, "height": 820})
        assert page.locator(".pgLog").evaluate(
            "el => el.scrollWidth <= el.clientWidth+1"
        )

    # A pasted screenshot should not reach the underlying practice form.
    page.goto(origin + path + "?home")
    page.add_style_tag(path=bundle.with_suffix(".css"))
    page.add_script_tag(path=bundle)
    page.evaluate("""() => {
        window.formPastes=0;
        document.addEventListener("paste",()=>window.formPastes++);
    }""")

    def paste(label):
        page.get_by_label(label, exact=True).evaluate("""e=>{
          const data = new DataTransfer();
          data.items.add(new File([new Uint8Array([1])],"fixture.png",{type:"image/png"}));
          e.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data, bubbles:true,cancelable:true}));
        }""")
        expect(page.get_by_label("移除截图")).to_be_visible()
        expect(page.locator(".pgSend")).to_be_disabled()
        assert page.evaluate("window.formPastes") == 0
        page.get_by_label("移除截图").click()

    paste("首页项目问题")
    paste("项目指导问题")
    for text in ("198.51.100.", "192.0.2.6", "交换机乙", "地址服务器"):
        assert text not in str(requests)
    assert not errors, errors
    assert len(requests) == 7
    context.close()
    print("PASS", path, "clipboard, scoped IP, paired devices, incomplete peer")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        bundle = Path(folder) / "guide.js"
        subprocess.run(
            ["node", "-e", BUILD, str(bundle)],
            cwd=FRONTEND,
            input=SOURCE.encode(),
            check=True,
            timeout=30,
        )
        with sync_playwright() as p:
            chromium = p.chromium.launch()
            try:
                for online in (False, True):
                    check(chromium, bundle, online)
            finally:
                chromium.close()
