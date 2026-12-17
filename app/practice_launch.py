"""Student launcher. Bind only to loopback and open the student's own browser."""

import os
import sys
import socket
import threading
import time
import urllib.request
import uvicorn
from .practice import app_for, DIST


def main():
    if not (DIST / "practice.html").is_file():
        raise RuntimeError("请解压完整目录，缺少学生版网页。")
    app = app_for()
    if "--check" in sys.argv:
        print("学生版启动检查通过", len(app.state.store.history()), "条个人练习")
        return
    port = 8795
    for port in range(8795, 8895):
        with socket.socket() as sock:
            try:
                sock.bind(("127.0.0.1", port))
            except OSError:
                continue
        break
    else:
        raise RuntimeError("本机端口占用，请关闭旧的答辩窗口后重试。")
    url = f"http://127.0.0.1:{port}/"

    def browse():
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for _ in range(80):
            try:
                with opener.open(url, timeout=1) as r:
                    if r.status == 200:
                        if os.name == "nt":
                            os.startfile(url)
                        else:
                            import webbrowser

                            webbrowser.open(url)
                        return
            except OSError:
                time.sleep(0.25)

    print(
        "网络问辩  /  学生模拟答辩室\n\n浏览器地址   "
        + url
        + "\n请保留这个窗口。练习结束后按 Ctrl+C 退出。\n",
        flush=True,
    )
    if "--no-browser" not in sys.argv:
        threading.Thread(target=browse, daemon=True).start()
    uvicorn.run(
        app,
        host="127.0.0.1",
        port=port,
        workers=1,
        access_log=False,
        log_level="warning",
        proxy_headers=False,
    )


if __name__ == "__main__":
    main()
