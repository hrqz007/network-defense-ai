"""Cross-edition review UI checks with an isolated synthetic worker response."""

import json

from playwright.sync_api import expect


def preview():
    """Layout fixture only. Parser and simulation coverage live in their own tests."""
    devices = []
    cables = []
    layout = {}
    for i in range(124):
        key = "SW" + str(i + 1)
        devices.append({"id": key, "kind": "交换机", "features": [], "vlans": []})
        layout[key] = {"x": (i % 13) * 110, "y": (i // 13) * 105, "cluster": 0}
        if i:
            cables.append(
                {
                    "a": "SW" + str(i),
                    "b": key,
                    "pa": "Fa0/2",
                    "pb": "Fa0/1",
                    "ma": "",
                    "mb": "",
                    "media": "铜缆",
                }
            )
    for i in (1, 2):
        cables.append(
            {
                "a": "SW" + str(i),
                "b": "SW" + str(26 + i),
                "pa": "Fa0/3",
                "pb": "Fa0/3",
                "ma": "",
                "mb": "",
                "media": "铜缆",
            }
        )
    return {
        "packet": {
            "version": "9.0.1.0858",
            "devices": devices,
            "cables": cables,
            "skipped": 0,
            "other": 0,
        },
        "local": [],
        "names": {},
        "layout": layout,
    }


def check_review(page, qa):
    """Before entering an API key, check both the configuration entry and the sticky actions."""
    previous = page.viewport_size

    def fixture(route):
        route.fulfill(
            content_type="application/javascript",
            body=(
                "self.onmessage=()=>{self.postMessage({preview:"
                + json.dumps(preview())
                + "});self.postMessage({simulation:{state:'unsupported'}})}"
            ),
        )

    url = "**/packetWorker-*.js"
    page.context.route(url, fixture)
    try:
        page.get_by_text("项目检查", exact=True).first.click()
        bar = page.locator(".engLaunchActions")
        ai = bar.get_by_role("button", name="AI 点评", exact=True)
        rules = bar.get_by_role("button", name="规则检查", exact=True)
        expect(rules).to_be_disabled()
        expect(ai).to_be_enabled()
        ai.click()
        expect(page.locator(".dialog")).to_be_focused()
        page.keyboard.press("Escape")
        expect(ai).to_be_focused()
        page.get_by_label("选择工程", exact=True).set_input_files(
            {
                "name": "大图布局样例.pkt",
                "mimeType": "application/octet-stream",
                "buffer": b"ui-fixture",
            }
        )
        expect(page.locator(".engUpload").first).to_contain_text(
            "124 台设备 · 125 条链路"
        )
        expect(rules).to_be_enabled()
        viewport = page.locator("#appViewport")
        for w, h in [(1366, 768), (390, 844), (320, 568)]:
            page.set_viewport_size({"width": w, "height": h})
            for edge in ("start", "end"):
                viewport.evaluate(
                    "(e,k)=>e.scrollTop=k==='start'?0:e.scrollHeight", edge
                )
                page.wait_for_timeout(270)
                assert viewport.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
                for button in [ai, rules]:
                    expect(button).to_be_in_viewport(ratio=0.99)
                    assert button.evaluate("""e=>{
                       const r=e.getBoundingClientRect();
                       return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
                         && r.bottom<=document.querySelector('.projectCredit').getBoundingClientRect().top;
                    }"""), (w, edge)
                page.screenshot(path=qa / f"review-{w}-{edge}.png")
        bar.get_by_text("点评设置", exact=True).click()
        expect(page.locator("#eng-settings")).to_be_focused()
        page.get_by_text("完成设置", exact=True).click()
        expect(page.locator("#eng-settings")).to_be_hidden()
        print("review actions OK at 1366/390/320", flush=True)
    finally:
        page.context.unroute(url, fixture)
        page.set_viewport_size(previous)
        page.reload()
