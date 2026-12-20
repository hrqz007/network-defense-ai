"""Two independent browsers, no real provider calls, deliberately isolated data."""

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
if "--serve" in sys.argv:
    import uvicorn
    from browser_locator import add_fixture_positions
    from studio_fixtures import fake, topology

    from app import providers
    from app.main import app

    add_fixture_positions()

    (Path(os.environ["NDA_DATA"]).parent / "topology.png").write_bytes(topology())

    async def chat(profile, system, user, images):
        if "课程助教" in system:
            return json.dumps(
                {
                    "reply": "先检查广播域边界。你会在哪个接入口验证？",
                    "takeaway": "待确认端口归属",
                    "issue": "补充 VLAN 表",
                }
            ), {"model": "sample", "tokens": 3}
        return await fake(profile, system, user, images)

    providers.complete = chat
    providers.public_host = lambda *_: (_ for _ in ()).throw(AssertionError())
    uvicorn.run(
        app,
        host="127.0.0.1",
        port=int(sys.argv[-1]),
        access_log=False,
        log_level="warning",
    )
    sys.exit()


def run():
    import httpx
    from browser_locator import check_locator, check_packet
    from playwright.sync_api import expect, sync_playwright

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}/"
    qa = Path(tempfile.mkdtemp(prefix="prep-ui-"))
    print(qa, flush=True)
    env = {
        **os.environ,
        "NDA_MODE": "demo",
        "NDA_DATA": str(qa / "temp"),
        "NDA_DEMO_DATABASE_URL": "",
        "NDA_PREP_HOME": "1",
    }
    python = root / (
        ".venv/Scripts/python.exe" if os.name == "nt" else ".venv/bin/python"
    )
    proc = subprocess.Popen(
        [str(python), str(Path(__file__).resolve()), "--serve", str(port)],
        env=env,
        cwd=root,
    )
    try:
        for _ in range(100):
            try:
                if httpx.get(url, trust_env=False).is_success:
                    break
            except httpx.HTTPError:
                time.sleep(0.1)
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True)
            errors = []

            def page(role):
                p = b.new_page(viewport={"width": 1536, "height": 1024})
                p.set_default_timeout(5500)
                p.on("dialog", lambda d: d.accept())
                p.on("pageerror", lambda e: errors.append(str(e)))
                p.on(
                    "response",
                    lambda r: (
                        errors.append((r.status, r.url)) if r.status >= 400 else None
                    ),
                )
                p.on(
                    "request",
                    lambda r: (
                        errors.append("external") if not r.url.startswith(url) else None
                    ),
                )
                p.goto(url)
                click(p, role)
                see(p, "已发布任务" if role == "教师工作台" else "教师任务")
                return p

            def click(p, name):
                p.get_by_text(name, exact=True).first.click()

            def see(p, name):
                p.get_by_text(name, exact=True).first.wait_for(state="visible")

            def snap(p, name):
                p.wait_for_timeout(270)
                p.screenshot(path=qa / (name + ".png"))
                assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), (
                    name
                )
                assert (
                    p.locator("footer.projectCredit").inner_text()
                    == ((root / "LICENSE").read_text(encoding="utf8").splitlines()[2])
                )
                assert p.locator("#appViewport").evaluate(
                    """el => {
                       const f = document.querySelector('footer.projectCredit').getBoundingClientRect();
                       return Math.abs(f.bottom - innerHeight) < 1 &&
                           el.getBoundingClientRect().bottom <= f.top + 1 &&
                           el.scrollWidth <= el.clientWidth + 1;
                    }"""
                )
                print("OK", name, flush=True)

            def task(p, name, ai=False):
                click(p, "发布预答辩")
                if ai:
                    click(p, "教师指定范围")
                p.get_by_label("任务名称").fill(name)
                p.get_by_label("任务说明").fill("提交脱敏作品，解释设计和验收依据。")
                p.locator(".scopeBtn").click()
                click(p, "跨网段服务")
                snap(p, "教师范围")
                click(p, "确定范围")
                if ai:
                    p.get_by_label("提问轮数").select_option("3")
                click(p, "发布到本班")
                see(p, name)

            t = page("教师工作台")
            u = page("学生一")
            try:
                from browser_review import check_review

                check_review(u, qa)
                see(u, "教师任务")
                click(t, "班级与账号")
                click(t, "管理有效期")
                see(t, "选择全班")
                click(t, "选择全班")
                t.get_by_label("有效天数").fill("1.5")
                expect(t.get_by_text("重设有效期", exact=True)).to_be_disabled()
                t.get_by_label("有效天数").fill("150")
                expect(t.get_by_text("重设有效期", exact=True)).to_be_enabled()
                snap(t, "账号有效期")
                t.get_by_label("关闭", exact=True).first.click()
                click(t, "导入学生")
                expect(t.locator("input[type=number]").last).to_have_value("150")
                t.get_by_label("关闭", exact=True).first.click()
                t.locator("nav").get_by_text("在线预答辩").click()
                title = "校园网方案预答辩"
                task(t, title)
                click(u, "刷新")
                click(u, title)
                upload = u.locator(".prepForm").get_by_label("选择一个或多个文件")
                upload.set_input_files(
                    {
                        "name": "课堂示例.pkt",
                        "mimeType": "application/octet-stream",
                        "buffer": b"stub",
                    }
                )
                expect(u.locator(".prepIssue")).to_contain_text("设计说明")
                expect(u.get_by_text("提交作品给教师", exact=True)).to_be_disabled()
                u.get_by_label("移除 课堂示例.pkt", exact=True).click()
                upload.set_input_files(
                    {
                        "name": "校园网设计.md",
                        "mimeType": "text/markdown",
                        "buffer": "机房与办公区分属两个 VLAN。由中心服务器发放地址。".encode(),
                    }
                )
                click(u, "提交作品给教师")
                see(u, "等待教师提问")
                click(t, title)
                t.get_by_label("筛选提交状态").select_option("waiting")
                t.get_by_label("查找学生").fill("林一")
                expect(t.locator(".taskPrep")).to_have_count(1)
                snap(t, "待提问作品")
                t.locator(".taskPrep").filter(has_text="林一").click()
                for i, q in enumerate(
                    [
                        "为什么要把机房和办公区划分到不同的 VLAN？",
                        "跨网段的终端怎样获取地址？",
                        "怎样核对回程路径是否可用？",
                    ]
                ):
                    if i:
                        click(t, "添加问题")
                    t.get_by_label("问题 " + str(i + 1), exact=True).fill(q)
                    t.get_by_label(f"第 {i + 1} 题知识点").select_option(
                        ["5-3", "5-4", "6-1"][i]
                    )
                second = t.get_by_label("问题 2", exact=True)
                question = second.input_value()
                second.fill(t.get_by_label("问题 1", exact=True).input_value())
                expect(t.get_by_text("下发全部问题", exact=True)).to_be_disabled()
                second.fill(question)
                snap(t, "教师提问")
                click(t, "保存问题草稿")
                see(t, "已保存")
                click(t, "下发全部问题")
                see(t, "问题与回答")
                click(u, "刷新")
                see(u, "我的回答")
                if u.locator("button.toast").is_visible():
                    u.locator("button.toast").click()
                snap(u, "学生讨论")
                u.set_viewport_size({"width": 390, "height": 844})
                u.locator(".qlist>button").first.click()
                snap(u, "手机作答")
                u.set_viewport_size({"width": 1536, "height": 1024})
                click(u, "AI 设置")
                u.get_by_label("API Key", exact=True).fill("test-fake-personal")
                click(u, "本页使用")
                expect(u.get_by_label("向 AI 提问")).to_be_hidden()
                u.locator(".prepDiscuss > summary").click()
                u.get_by_label("向 AI 提问").fill("如何在模拟器检验广播域？")
                u.get_by_label("发送讨论").click()
                see(u, "先检查广播域边界。你会在哪个接入口验证？")
                u.get_by_text("本题记忆 · 1 轮", exact=True).click()
                snap(u, "讨论记忆")
                for j in range(3):
                    u.locator(".qlist>button").nth(j).click()
                    u.get_by_label("我的回答", exact=True).fill(
                        "核对端口和服务的记录 " + str(j)
                    )
                    if j == 0:
                        click(u, "去答第 2 题")
                        expect(u.locator(".qlist>button.selected")).to_contain_text(
                            "跨网段"
                        )
                click(u, "保存草稿")
                see(u, "草稿已保存")
                click(u, "提交全部回答")
                u.get_by_text("提交全部回答", exact=True).wait_for(state="hidden")
                click(t, "刷新")
                t.get_by_label("第 2 题点评").fill("补充中继目标。")
                t.get_by_label("总体点评").fill("请补充第 2 题。")
                click(t, "退回补充")
                see(t, "问题与回答")
                click(u, "刷新")
                feedback = u.locator(".writing .prepFeedback")
                expect(feedback).to_contain_text("补充中继目标。")
                for width in (390, 1536):
                    u.set_viewport_size({"width": width, "height": 1024})
                    expect(feedback).to_be_visible()
                    assert feedback.evaluate("""el => {
                        const area = el.closest('.writing').getBoundingClientRect();
                        const box = el.getBoundingClientRect();
                        return box.left >= area.left && box.right <= area.right &&
                            box.top >= area.top && box.bottom <= area.bottom;
                    }""")
                expect(u.locator(".qlist>button.selected")).to_contain_text("跨网段")
                expect(u.get_by_label("我的回答", exact=True)).to_have_value(
                    "核对端口和服务的记录 1"
                )
                u.get_by_label("我的回答", exact=True).fill(
                    "核对中继目标和 DHCP 服务器地址。"
                )
                if u.locator("button.toast").is_visible():
                    u.locator("button.toast").click()
                snap(u, "按点评补充")
                click(u, "提交全部回答")
                u.get_by_text("提交全部回答", exact=True).wait_for(state="hidden")
                click(t, "刷新")
                expect(t.get_by_label("总体点评")).to_have_value("")
                expect(t.locator(".submittedAnswer").nth(1)).to_contain_text(
                    "核对中继目标"
                )
                t.get_by_label("第 1 题点评").fill("说明了接口，还可以展示成员表。")
                t.get_by_label("总体点评").fill("请增加一组实际对照。")
                snap(t, "教师点评")
                click(t, "发布最终点评")
                see(t, "请增加一组实际对照。")
                click(u, "刷新")
                see(u, "请增加一组实际对照。")
                snap(u, "学生收到点评")
                click(u, "全部任务")
                click(u, "自选范围练习")
                u.locator(".scopeBtn").click()
                click(u, "实验报告专题")
                see(u, "已选 27 项")
                click(u, "清空")
                u.get_by_label("搜索知识点").fill("R8b")
                u.locator(".catalogList input").first.check()
                click(u, "确定范围")
                click(u, "3 轮")
                click(u, "免密钥体验示例流程")
                see(u, "第 1 / 3 轮")
                snap(u, "自主练习")
                click(u, "换个简单问法")
                see(u, "查看原题")
                see(u, "第 1 / 3 轮")
                u.get_by_label("我的回答", exact=True).fill("我先检查VLAN成员。")
                click(u, "提交回答")
                see(u, "第 2 / 3 轮")
                u.locator(".lastFeedback summary").first.click()
                u.locator(".courseRef summary").first.click()
                u.locator(".courseExample summary").first.click()
                see(u, "示例中的条件只用于演示答题方法，请换成自己作品的证据。")
                see(u, "常见误区")
                see(u, "延伸追问")
                snap(u, "参考回答")
                click(u, "全部任务")
                task(return_home(t, click), "指定范围课堂", True)
                click(u, "刷新")
                click(u, "指定范围课堂")
                see(u, "教师指定范围")
                click(u, "提高")
                expect(u.locator(".difficultyChoices .on")).to_have_text("提高")
                see(u, "教师指定 · 3 轮")
                expect(u.locator(".roundChoices button")).to_have_count(0)
                snap(u, "指定范围选择难度")
                click(u, "免密钥体验示例流程")
                for j in range(3):
                    see(u, f"第 {j + 1} / 3 轮")
                    expect(u.locator(".compose textarea")).to_have_count(1)
                    expect(u.locator(".compose textarea")).to_have_value("")
                    if j == 0:
                        expect(u.locator(".roundTitle")).to_contain_text("提高")
                        opt = u.get_by_label("后续难度", exact=True)
                        opt.select_option("基础应用")
                        expect(opt).to_have_value("基础应用")
                    if j == 1:
                        expect(u.locator(".roundTitle")).to_contain_text("基础应用")
                    u.get_by_label("我的回答", exact=True).fill(
                        "结合接入口核对各业务的状态。"
                    )
                    click(u, "提交并复盘" if j == 2 else "提交回答")
                click(u, "提交给教师")
                see(u, "我的回答")
                click(u, "任务列表")
                see(u, "教师任务")
                click(u, "新建练习")
                see(u, "AI 出项目")
                click(u, "练习记录")
                see(u, "个人练习记录")
                see(u, "继续练习")
                click(t, "新建预答辩")
                see(t, "发布到本班")
                # Online image runs keep the preview behind a student-only URL.
                click(u, "新建练习")
                click(u, "拓扑图答辩")
                u.get_by_label("选择 .pkt 工程或拓扑图").set_input_files(
                    qa / "topology.png"
                )
                u.locator(".previewPic").first.wait_for()
                click(u, "点评拓扑并开始答辩")
                see(u, "SW1 直接连接 PC1 和 PC2，更像哪一层的设备？")
                check_locator(u)
                snap(u, "在线拓扑定位")
                click(u, "查看材料")
                u.locator(".networkMap summary").click()
                expect(u.locator(".networkMap")).to_contain_text("PC1 → SW1 → R1")
                expect(u.locator(".netPair")).to_have_count(3)
                preview = u.get_by_alt_text("拓扑材料 1")
                expect(preview).to_have_js_property("naturalWidth", 760)
                assert preview.get_attribute("src").startswith("/api/prep/runs/")
                u.get_by_role("button", name="关闭", exact=True).click()
                with u.expect_response(lambda r: r.url.endswith("/action")) as draft:
                    u.get_by_label("我的回答", exact=True).fill("先核对接入链路")
                assert draft.value.json() == {"saved": True, "turn": 1}
                expect(u.locator(".compose small")).to_contain_text("草稿已保存")
                snap(u, "拓扑草稿")
                click(u, "新建练习")
                click(u, "拓扑图答辩")
                check_packet(u)
                snap(u, "在线工程答辩")
                print("navigation OK")
                print("errors", errors)
                assert not errors, errors
            except Exception:
                for p, n in [(t, "teacher"), (u, "student")]:
                    p.screenshot(path=qa / (n + "-fail.png"))
                    print(p.locator("body").inner_text()[-215:], flush=True)
                print(errors)
                raise
            finally:
                b.close()
    finally:
        proc.terminate()
        proc.wait(timeout=12)


def return_home(t, click):
    click(t, "返回作品列表")
    click(t, "全部任务")
    return t


if __name__ == "__main__":
    run()
