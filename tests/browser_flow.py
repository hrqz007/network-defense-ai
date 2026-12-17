import os
import socket
import subprocess
import tempfile
import time
from pathlib import Path

import httpx
from playwright.sync_api import expect, sync_playwright

root = Path.cwd()
qa = Path(tempfile.mkdtemp(prefix="nda-ui-evidence-"))
print(qa)
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
url = f"http://127.0.0.1:{port}"
errors = []


def browser_test():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        p = browser.new_page(viewport={"width": 1440, "height": 960}, locale="zh-CN")
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on(
            "console",
            lambda m: errors.append(m.text) if m.type in ("error", "warning") else None,
        )
        p.on(
            "response",
            lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None,
        )
        p.set_default_timeout(7000)
        p.on("dialog", lambda dialog: dialog.accept())

        def click(t):
            p.get_by_text(t, exact=True).first.click()

        def see(t):
            p.get_by_text(t, exact=True).first.wait_for(state="visible")

        def snap(t):
            p.wait_for_timeout(220)
            p.screenshot(path=qa / (t + ".png"))
            print("screen", t, p.evaluate("document.body.scrollWidth"), flush=True)

        try:
            p.goto(url)
            print(url, p.title())
            see("教师工作台")
            snap("登录")
            click("教师工作台")
            see("教师工作台")
            see("评分标准")
            snap("工作台")
            click("项目案例")
            see("教学任务")
            snap("案例")
            click("教学分析")
            see("暂无有效配对数据")
            snap("分析")
            click("工作台")
            p.set_viewport_size(dict(width=390, height=844))
            snap("手机")
            p.set_viewport_size(dict(width=1440, height=960))
            click("退出登录")
            click("学生一")
            click("提交方案")
            p.get_by_label("选择建设场景").select_option(label="公共机房扩容")
            p.locator("input[type=file]").first.set_input_files(
                str(root / "demo/机房方案.md")
            )
            click("上传并解析")
            see("核对方案解析")
            snap("确认")
            click("确认并锁定")
            click("进入答辩室")
            p.get_by_role("checkbox").check()
            click("开始答辩")
            see("第 1 / 10 轮")
            snap("答辩室")
            p.set_viewport_size(dict(width=390, height=844))
            snap("手机答辩")
            p.set_viewport_size(dict(width=1440, height=960))
            p.locator("textarea").first.fill("本人负责分工与同伴交接。")
            see("已暂存")
            p.reload()
            see("我的任务")
            click("继续答辩")
            expect(p.locator("textarea").first).to_have_value(
                "本人负责分工与同伴交接。"
            )
            for n in range(1, 11):
                see(f"第 {n} / 10 轮")
                if n == 8:
                    snap("变更")
                if n > 1:
                    p.locator("textarea").first.fill(
                        "我负责地址规划，因为网关也需要分配地址，测试前要核算容量并核对同伴的验证记录。"
                    )
                click("提交并结束" if n == 10 else "提交回答")
            see("答辩回放")
            click("退出登录")
            click("教师工作台")
            click("去盲评")
            see("独立评分量规")
            snap("盲评")
            assert "AI 首次" not in p.locator("body").inner_text()

            def grade(vals):
                for j, v in enumerate(vals):
                    p.locator(".scoreRow input[type=number]").nth(j).fill(str(v))
                    p.locator(".scoreRow input:not([type])").nth(j).fill(
                        "依据方案及第 2 轮回答"
                    )

            grade([25, 16, 18, 4, 20])
            click("提交并锁定独立评分")
            click("查看评分与复核")
            see("评分档案")
            snap("复核")
            p.locator(".scoring select").select_option("final")
            grade([27, 17, 18, 4, 22])
            click("确认最终成绩")
            see("评分已封存")
            p.wait_for_timeout(450)
            p.get_by_label("公开最终成绩、教师评语和学习反馈").click()
            expect(p.get_by_label("公开最终成绩、教师评语和学习反馈")).to_be_checked()
            p.get_by_label("选入演示配对（不会进入正式研究）").click()
            expect(p.get_by_label("选入演示配对（不会进入正式研究）")).to_be_checked()
            p.wait_for_timeout(500)
            click("教学分析")
            see("Bland–Altman 一致性图")
            p.get_by_text(
                "AI 与教师评分一致性", exact=True
            ).scroll_into_view_if_needed()
            p.wait_for_timeout(600)
            snap("配对")
            click("退出登录")
            click("学生一")
            click("查看报告")
            click("回放与报告")
            see("学习反馈")
            click("下载报告")
            with p.expect_download() as dl:
                click("PDF")
            dl.value.save_as(qa / "学生报告.pdf")
            click("退出登录")
            click("系统管理")
            click("模型与限额")
            see("外部模型服务")
            snap("管理")
            click("退出登录")
            click("教师工作台")
            see("教师工作台")
            snap("完成后工作台")
            print("Defense and scoring completed", flush=True)
            click("课程与任务")
            click("新建课程")
            dlg = p.get_by_role("dialog")
            dlg.get_by_label("名称").fill("验收课程")
            dlg.get_by_label("学期").fill("模拟学期")
            dlg.get_by_role("button", name="新建课程").click()
            dlg.wait_for(state="hidden")
            click("创建教学班")
            dlg.get_by_label("名称").fill("虚构验收班")
            dlg.get_by_role("button", name="创建教学班").click()
            dlg.wait_for(state="hidden")
            click("导入学生")
            dlg.locator("input[type=file]").set_input_files(
                str(root / "demo/导入示例.csv")
            )
            dlg.get_by_role("button", name="导入学生").click()
            dlg.wait_for(state="hidden")
            click("发布任务")
            dlg.get_by_label("名称").fill("五项量规验收")
            dlg.get_by_label("公共机房扩容").check()
            dlg.get_by_role("button", name="发布任务").click()
            dlg.wait_for(state="hidden")
            click("工作台")
            see("五项量规验收")
            expect(p.locator("tbody")).to_contain_text("演示甲")
            expect(p.locator("tbody tr")).to_have_count(2)
            snap("新任务")
            print("Course creation completed", flush=True)
            assert not errors, errors
        except Exception:
            snap("失败")
            print(p.locator("body").inner_text()[-620:])
            raise
        finally:
            print("console", errors)
            browser.close()


with tempfile.TemporaryDirectory(prefix="nda-ui-", ignore_cleanup_errors=True) as d:
    with (qa / "ui.log").open("w", encoding="utf8") as log:
        proc = subprocess.Popen(
            [
                str(
                    root
                    / (
                        ".venv/Scripts/python.exe"
                        if os.name == "nt"
                        else ".venv/bin/python"
                    )
                ),
                "-m",
                "uvicorn",
                "app.main:app",
                "--port",
                str(port),
                "--host",
                "127.0.0.1",
            ],
            env=dict(os.environ, NDA_MODE="demo", NDA_DEMO_DATABASE_URL="", NDA_DATA=d),
            stdout=log,
            stderr=log,
        )
        try:
            for _ in range(50):
                try:
                    if httpx.get(url + "/api/status", trust_env=False).is_success:
                        break
                except httpx.HTTPError:
                    pass
                time.sleep(0.25)
            browser_test()
        finally:
            proc.terminate()
            proc.wait()
            time.sleep(0.8)
