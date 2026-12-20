"""Race the real Answer component against a pending draft, offline.

Run with Python + Playwright and the frontend build dependencies. The in-memory
entry point uses the private component without changing the production module.
"""

import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

FRONTEND = Path(__file__).resolve().parents[1] / "frontend"
BUILD = r"""
const fs = require("node:fs");
require("esbuild").buildSync({
  stdin:{
    contents:fs.readFileSync("src/practiceRoom.tsx","utf8")+"\n"+fs.readFileSync(0,"utf8"),
    resolveDir:require("node:path").resolve("src"), loader:"tsx"
  },
  outfile:process.argv[1], bundle:true, jsx:"automatic", format:"esm",
  define:{"process.env.NODE_ENV":'"production"'}
});
"""
HARNESS = r"""
import {createRoot} from "react-dom/client";
const prefix = location.pathname === "/online" ? "prep/" : "";
const session = {id:"practice", revision:7, draft:"", turns:[{},{}], limit:3};
function App() {
  const [busy, wait] = useState(false);
  const [done, finish] = useState(false);
  async function act(kind, text) {
    wait(true);
    await api(prefix + "runs/" + session.id + "/action", {
      kind, text, turn:session.turns.length, revision:session.revision
    });
    finish(true);
  }
  return done ? <p>已提交</p> :
    <Answer s={session} studio={{prefix}} busy={busy} act={act}/>;
}
createRoot(document.querySelector("main")).render(<App/>);
"""
FIRST = "先核对接口。"
LATEST = "把接口的 IP 和掩码与表 6 对照。"


def check(browser, bundle, online, enter, fail):
    page = browser.new_page()
    page.set_default_timeout(2500)
    origin = "http://127.0.0.1"
    path = "/online" if online else "/portable"
    endpoint = origin + ("/api/prep/" if online else "/api/") + "runs/practice/action"
    errors, calls, pending = [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def serve(route):
        req = route.request
        if req.url == origin + path:
            route.fulfill(content_type="text/html", body="<main></main>")
        elif req.url == endpoint and req.method == "POST":
            # Hold each response until the test explicitly releases it. This
            # guarantees the student submits before the draft request finishes.
            calls.append(req.post_data_json)
            pending.append(route)
        else:
            errors.append(req.url)
            route.abort()

    page.route("**/*", serve)
    page.goto(origin + path)
    page.add_script_tag(path=bundle, type="module")
    editor = page.get_by_label("我的回答")
    button = page.locator(".compose button.primary")
    expect(button).to_contain_text("提交回答")
    with page.expect_request(endpoint):
        editor.fill(FIRST)
    expect(button).to_be_enabled()
    assert calls == [{"kind": "draft", "text": FIRST, "turn": 2, "revision": 7}], calls
    editor.fill(LATEST)
    if enter:
        editor.press("Enter")
    else:
        button.click()
    # Another press/click while waiting must not schedule a second submission.
    page.keyboard.press("Enter")
    button.evaluate("b => b.click()")
    page.wait_for_timeout(500)  # beyond the 400 ms autosave debounce
    if len(calls) != 1:
        for route in pending:
            route.abort()
        raise AssertionError(("submitted during autosave", calls))
    with page.expect_request(endpoint):
        if fail:
            pending[0].fulfill(status=503, json={"detail": "模拟草稿保存失败"})
        else:
            pending[0].fulfill(json={"ok": True})
    button.evaluate("b => b.click()")
    pending[1].fulfill(json={"ok": True})
    expect(page.get_by_text("已提交")).to_be_visible(timeout=2000)
    assert calls[1:] == [
        {"kind": "answer", "text": LATEST, "turn": 2, "revision": 7}
    ], calls
    assert not errors, errors
    page.close()
    print("PASS", path, "Enter" if enter else "click", "draft", 503 if fail else 200)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        bundle = Path(folder) / "answer.js"
        subprocess.run(
            ["node", "-e", BUILD, str(bundle)],
            cwd=FRONTEND,
            input=HARNESS.encode(),
            check=True,
            timeout=10,
        )
        with sync_playwright() as p:
            chromium = p.chromium.launch()
            try:
                for online in (False, True):
                    for enter in (False, True):
                        check(chromium, bundle, online, enter, fail=online != enter)
            finally:
                chromium.close()
