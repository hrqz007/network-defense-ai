"""Local demonstration launcher. Browser opens only after a successful health check."""

import json
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser

os.environ["NDA_MODE"] = "demo"
import uvicorn

from .db import DATA
from .init import initialize
from .main import app, dist


def main():
    if not (dist / "index.html").exists():
        raise RuntimeError("请先构建前端")
    if "--check" in sys.argv:
        initialize()
        print("应用与演示数据库检查完成", DATA)
        return
    with socket.socket() as probe:
        for port in range(8765, 8785):
            try:
                probe.bind(("127.0.0.1", port))
                break
            except OSError:
                continue
        else:
            raise RuntimeError("本地端口 8765 至 8784 均占用")
    url = "http://127.0.0.1:" + str(port)

    def ready():
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for _ in range(90):
            try:
                with opener.open(url + "/api/status", timeout=1) as r:
                    if json.load(r)["demo"]:
                        if "--no-browser" not in sys.argv:
                            webbrowser.open(url)
                        return
            except Exception:
                time.sleep(0.4)

    print(
        "网络问辩 | 本地演示，课程演示使用虚构数据。在线预答辩自配 AI 会发送材料并可能产生费用。",
        url,
        "按 Ctrl+C 停止。",
        flush=True,
    )
    threading.Thread(target=ready, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=port, workers=1)


if __name__ == "__main__":
    main()
