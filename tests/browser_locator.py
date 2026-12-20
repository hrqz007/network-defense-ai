"""Shared browser regression checks for the four-node drawing in studio_fixtures."""


def add_fixture_positions():
    """Give the UI the coordinates of our synthetic drawing, independent of recognition."""
    from app import tutor

    original = tutor.window

    def window(state):
        if (
            state.get("network")
            and state.get("project", {}).get("title") == "虚构实验室接入拓扑"
            and not state.get("revision")
        ):
            state = {
                **state,
                "layout": {
                    "points": {
                        "R1": [380 / 760, 48 / 340],
                        "SW1": [380 / 760, 158 / 340],
                        "PC1": [138 / 760, 282 / 340],
                        "PC2": [620 / 760, 282 / 340],
                    }
                },
            }
        return original(state)

    tutor.window = window


def check_locator(page):
    from playwright.sync_api import expect

    panel = page.locator(".edgeFocus")
    summary = panel.locator("summary")
    expect(panel).to_have_count(1)
    summary.click()
    expect(panel.locator("img")).to_have_js_property("naturalWidth", 760)
    expect(panel.locator(".edgeCrop .pin")).to_have_count(2)
    choices = page.locator(".edgeList b").all_text_contents()
    assert len(choices) > 1
    for k, choice in enumerate(choices):
        if k:
            panel.get_by_role("button", name="下一条").click()
        expect(panel.locator(".edgeLegend span")).to_have_text(choice.split(" — "))
    expect(panel.get_by_role("button", name="下一条")).to_be_disabled()
    answer = page.get_by_label("我的回答", exact=True)
    answer.fill("连接归属还要核对")
    level = page.get_by_label("后续难度", exact=True)
    initial = level.input_value()
    for value in ("提高" if initial != "提高" else "入门", initial):
        level.select_option(value)
        expect(level).to_be_enabled()
        expect(level).to_have_value(value)
        page.get_by_role("button", name="查看材料", exact=True).click()
        page.get_by_role("button", name="关闭", exact=True).click()
        expect(panel).to_have_count(1)
        expect(answer).to_have_value("连接归属还要核对")
        expect(panel.locator(".edgeLegend span")).to_have_text(choices[-1].split(" — "))
        summary.click()
        expect(panel.locator("img")).not_to_be_visible()
        summary.click()
        expect(panel.locator("img")).to_be_visible()
    expect(answer).to_have_count(1)
    assert page.locator("#appViewport").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
    assert (
        panel.bounding_box()["x"] + panel.bounding_box()["width"]
        <= answer.bounding_box()["x"]
    )
    answer.fill("")


def check_packet(page):
    """A synthetic switch, router and two PCs with adjacent 20-digit references."""
    import base64

    from playwright.sync_api import expect

    binary = base64.b64decode(
        "XYzgJb7OYnK0GjPLq97x1hcmbN+s2dNADXcfFciPjwFric2/uoy1oxSWJMDZulKFb6RHXKVwiWaLt1P7bXL54ZaJEgcosHAgbhckl42wIfxWBFWezhLrl7/2gRuSbV10DMX1fXf/7zQlqhn+7DwCztPlO69px7gOjmaFFGH3JEplDrHR2UENbbW5EyDud+fl9y5E6548rdocx7PcP3BmGgpBHe25PpWgrbU8YtKYfm/34DpRqOmmh1zZq510OSM3PbtCsC2vDwOJ9ECcfA5WLCymNDxz9D7ftfoBL2CFW890bt1sFqA3dLk/hMPeCp4xF+7BlIDYNoqOeuga0wXMARGP1/uBnYyaMHDhhPGPlL4e5TtruC7MM9wPsw0QaWEym4y/uuMr5WwV2ZR5zMCv1dLfdt1sIQQ0gP+Q6T7buRs2ft143giFZvZMMXVcl/9mKrQ6M/k0xIbJbRPIUBsHblhDYxf1J5inPvMzO+NjS0Mzt7ekTRYWnvs="
    )
    upload = page.get_by_label("选择 .pkt 工程或拓扑图")

    def read(b):
        upload.set_input_files(
            {
                "name": "private-file.pkt",
                "mimeType": "application/octet-stream",
                "buffer": b,
            }
        )

    read(binary[:-2] + b"xx")
    expect(page.get_by_text("工程校验失败", exact=False)).to_be_visible()
    read(binary)
    page.get_by_text("工程摘要、设备名称与接线", exact=True).click()
    expect(page.locator(".pktStats")).to_be_visible()
    expect(page.locator(".pktStats")).to_have_text(
        "4 台设备 · 3 条数据线缆 · 3 对相邻设备"
    )
    expect(page.locator(".pktRecords")).to_contain_text("VLAN 20")
    page.get_by_text("对照原设备名", exact=False).click()
    expect(page.locator(".pktRecords")).to_contain_text("private-name")
    with page.expect_request(
        lambda r: r.method == "POST" and r.url.endswith("/runs")
    ) as received:
        page.get_by_text("点评拓扑并开始答辩", exact=True).click()
    body = received.value.post_data_json
    assert len(body["packet"]["cables"]) == 3 and body["images"] == []
    assert (
        "private-" not in received.value.post_data
        and "save-ref-id" not in received.value.post_data
    )
    expect(page.locator(".question")).to_contain_text("SW1")
    expect(page.locator(".tw .tcMain")).to_be_visible()
    page.get_by_label("我的回答").fill("保留输入，再核对交换机")
    query = page.get_by_label("查找原设备名与接线", exact=True)
    query.fill("SW1")
    query.press("Enter")
    expect(page.locator(".twInfo h3")).to_contain_text("SW1")
    page.locator(".twInfo .twGo").click()
    expect(page.locator(".pgDock .pgContext")).to_contain_text("SW1")
    page.get_by_text("回到本题", exact=True).click()
    expect(page.get_by_label("我的回答")).to_have_value("保留输入，再核对交换机")
    expect(page.locator(".edgeFocus")).to_have_count(0)
    page.get_by_text("整网分析", exact=True).click()
    expect(page.locator(".nwHead")).to_contain_text("4 台设备")
    expect(page.locator(".nwPaths")).to_contain_text("SW1")
    page.get_by_role("button", name="关闭", exact=True).click()
    expect(page.locator(".pktLookup")).to_have_count(1)
    page.locator(".pktLookup summary").click()
    expect(page.locator(".pktLookup .pktWire").first).to_contain_text("FastEthernet0/2")
    expect(page.locator(".pktLookup .pktWire").first).to_contain_text("PC1")
    expect(page.locator(".compose textarea")).to_be_enabled()
