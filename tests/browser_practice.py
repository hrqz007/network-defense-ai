"""UI smoke test of the personal workbench. The only provider is an in-process fixture."""

import sys, os, socket, time, tempfile, subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
if __name__ == "__main__" and "--serve" in sys.argv:
    import uvicorn
    from app import providers
    from app.practice import app_for
    from studio_fixtures import fake, topology

    providers.complete = fake
    providers.public_host = lambda _: (_ for _ in ()).throw(
        AssertionError("no network allowed")
    )
    dest = Path(sys.argv[-1])
    (dest / "mock.png").write_bytes(topology())
    uvicorn.run(
        app_for(dest / "history"),
        host="127.0.0.1",
        port=int(sys.argv[-2]),
        log_level="warning",
        access_log=False,
        proxy_headers=False,
    )
    sys.exit()


def add_interrupted_run(temp_history):
    """Create an isolated 2.0 checkpoint from the sample exercise, never a real profile."""
    import sqlite3, json, secrets
    from contextlib import closing
    from app.questioning import LEGACY_ERROR

    with closing(sqlite3.connect(temp_history / "practice.sqlite3")) as db, db:
        s = json.loads(
            db.execute(
                "SELECT state FROM runs WHERE mode='generate' AND json_extract(state,'$.online')=0 LIMIT 1"
            ).fetchone()[0]
        )
        s.update(
            id=secrets.token_hex(14),
            version="practice-2.0",
            online=True,
            provider="deepseek",
            turns=[],
            node="ask",
            error=LEGACY_ERROR,
            limit=5,
            level="引导练习",
            calls=[
                dict(step=v, model="mock", tokens=10)
                for v in ["generate", "diagnose", "ask", "ask"]
            ],
        )
        s["events"] = [t for t in s["events"] if t["step"] != "ask"]
        s["project"].update(
            title="旧版中断练习",
            brief="为虚构阅览室规划终端接入。",
            facts=[
                dict(location="阅览区", detail="新增三台公共查询终端，提供图书检索。")
            ],
        )
        s["diagnosis"]["topics"][0] = "业务需求、终端数量与 VLAN 地址规划"
        db.execute(
            "INSERT INTO runs VALUES (?,?,?,?,?,?,?)",
            (
                s["id"],
                s["updated"] + 1,
                s["project"]["title"],
                "generate",
                "0 / 5",
                json.dumps(s),
                "[]",
            ),
        )
        return s["id"]


def run():
    import httpx
    from playwright.sync_api import sync_playwright, expect

    qa = Path(tempfile.mkdtemp(prefix="student-smoke-"))
    print(qa, flush=True)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}/"
    venv = root / (
        ".venv/Scripts/python.exe" if os.name == "nt" else ".venv/bin/python"
    )
    proc = subprocess.Popen(
        [str(venv), str(Path(__file__).resolve()), "--serve", str(port), str(qa)],
        cwd=root,
    )
    try:
        for n in range(90):
            try:
                if httpx.get(url, trust_env=False).is_success:
                    break
            except httpx.HTTPError:
                pass
            time.sleep(0.15)
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True)
            c = b.new_context(locale="zh-CN", viewport={"width": 1440, "height": 960})
            p = c.new_page()
            errors = []
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.on(
                "response",
                lambda r: errors.append([r.status, r.url]) if r.status >= 400 else None,
            )
            p.on(
                "console",
                lambda m: (
                    errors.append(m.text) if m.type in ("error", "warning") else None
                ),
            )
            p.on("dialog", lambda d: d.accept())
            p.set_default_timeout(6000)

            def click(x):
                p.get_by_text(x, exact=True).first.click()

            def see(x):
                p.get_by_text(x, exact=True).first.wait_for(state="visible")

            def snap(x):
                p.wait_for_timeout(145)
                p.screenshot(path=qa / (x + ".png"))
                assert p.evaluate("document.body.scrollWidth<=window.innerWidth"), x
                assert p.locator("footer.projectCredit").inner_text() == (
                    (root / "LICENSE").read_text(encoding="utf8").splitlines()[2]
                )
                assert p.locator("#appViewport").evaluate(
                    """el => {
                       const f = document.querySelector('footer.projectCredit').getBoundingClientRect();
                       return Math.abs(f.bottom - innerHeight) < 1 &&
                           el.getBoundingClientRect().bottom <= f.top + 1 &&
                           el.scrollWidth <= el.clientWidth + 1;
                    }"""
                )
                print("ok", x, flush=True)

            def answer(txt):
                p.get_by_label("我的回答").fill(txt)
                click("提交回答")

            def mobile(on):
                p.set_viewport_size(
                    {"width": 390, "height": 844}
                    if on
                    else {"width": 1440, "height": 960}
                )

            try:
                p.goto(url)
                see("AI 出项目")
                snap("学生首页")
                p.set_viewport_size({"width": 1366, "height": 768})
                snap("笔记本首页")
                mobile(True)
                snap("手机首页")
                mobile(False)
                p.locator(".apiGear").click()
                see("保存设置")
                snap("设置")
                sel = p.get_by_label("模型服务商")
                sel.select_option("kimi")
                see("kimi-k3.1-pro")
                sel.select_option("deepseek")
                p.get_by_label("API Key", exact=True).fill("test-only-do-not-use")
                click("测试连接")
                see("文字连接成功 · mock")
                click("保存设置")
                click("拓扑图答辩")
                pic = (qa / "mock.png").read_bytes()
                import base64

                p.evaluate(
                    """async url=>{let blob=Uint8Array.from(atob(url.split(',')[1]),c=>c.charCodeAt(0));let f=new File([blob],"clipboard.png",{type:"image/png"});let d=new DataTransfer();d.items.add(f); window.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true}))}""",
                    "data:image/png;base64," + base64.b64encode(pic).decode(),
                )
                if not p.locator(".previewPic").count():
                    p.wait_for_timeout(400)
                p.locator(".previewPic").click()
                p.get_by_role("button", name="放大", exact=True).click()
                p.locator(".imgLayer>button").click()
                snap("粘贴拓扑")
                click("点评拓扑并开始答辩")
                see("从 PC1 访问 R1 时，SW1 负责什么？")
                snap("拓扑点评")
                click("识别有误？补充或更正材料")
                p.get_by_label("更正说明").fill("PC1 位于模拟机房，网关是 R1。")
                click("更正后重新提问")
                see("已根据你的 1 条补充重新点评。")
                click("给我提示")
                see("先沿图中一条路径依次说出经过的设备。")
                answer("网关")
                see("你提到了网关，怎样判断地址需求是否包含它？")
                snap("连续追问")
                mobile(True)
                snap("手机答辩")
                assert p.locator(".thread").evaluate(
                    "el=>el.scrollHeight-el.scrollTop-el.clientHeight<4"
                )
                mobile(False)
                p.get_by_label("我的回答").fill("在 192.0.2.0/27 内核对 28 个接口")
                p.wait_for_timeout(900)
                p.reload()
                expect(p.get_by_label("我的回答")).to_have_value(
                    "在 192.0.2.0/27 内核对 28 个接口"
                )
                click("提前复盘")
                see("五项自查")
                snap("复盘")
                p.pdf(path=qa / "复盘.pdf", format="A4", print_background=True)
                click("再练一次")
                click("方案答辩")
                p.locator("input[type=file]").set_input_files(
                    str(root / "demo/机房方案.md")
                )
                see("移除")
                snap("文档预览")
                click("开始 AI 答辩")
                see("方案点评")
                snap("方案答辩")
                click("项目指南")
                see("可以按这三步准备")
                snap("项目指南")
                click("用这个方向出题")
                click("教室模拟")
                click("3 轮")
                click("生成项目并开始答辩")
                see("项目委托")
                snap("AI出题")
                assert not p.get_by_text("给我提示", exact=True).count()
                answer("先核对地址和端口数量，再用业务终端逐一验证。")
                see("2 / 3 轮")
                answer("检查回程和链路，再对一项服务做使用对照。")
                see("3 / 3 轮")
                p.get_by_label("我的回答").fill("用新终端验证后保留证据。")
                click("提交并复盘")
                see("五项自查")
                click("练习记录")
                expect(p.locator(".record")).to_have_count(3)
                snap("练习记录")
                p.get_by_label("删除练习").first.click()
                expect(p.locator(".record")).to_have_count(2)
                p.locator(".apiGear").click()
                click("清除密钥")
                click("模拟答辩")
                click("免密钥体验示例流程")
                see("项目委托")
                uid = add_interrupted_run(qa / "history")
                requests = []
                p.on(
                    "request",
                    lambda req: (
                        requests.append(req.url) if req.method == "POST" else None
                    ),
                )
                click("练习记录")
                click("旧版中断练习")
                see("已按项目提纲整理本题，未重复请求模型")
                see(
                    "以“阅览区”为例，如何根据业务需求和终端数量划分 VLAN 并规划地址段？"
                )
                snap("恢复首题")
                p.reload()
                see("已按项目提纲整理本题，未重复请求模型")
                expect(p.locator(".question")).to_have_count(1)
                assert len(requests) == 1 and requests[0].endswith(
                    uid + "/continue?recover_only=true"
                ), requests
                p.get_by_label("我的回答").fill("按检索业务和并发量估算地址。")
                click("提交回答")
                see("保存设置")
                p.get_by_label("API Key", exact=True).fill("test-only-do-not-use")
                click("保存设置")
                expect(p.get_by_label("我的回答")).to_have_value(
                    "按检索业务和并发量估算地址。"
                )
                click("提交回答")
                see("2 / 5 轮")
                assert not errors, errors
                print("console", errors)
            except Exception:
                p.screenshot(path=qa / "失败.png")
                print(p.locator("body").inner_text()[-400:], errors, flush=True)
                raise
            finally:
                b.close()
    finally:
        proc.terminate()
        proc.wait(timeout=10)


if __name__ == "__main__":
    run()
