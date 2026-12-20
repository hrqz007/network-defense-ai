"""Student launcher. Bind only to loopback and open the student's own browser."""

import os
import sys
import threading
import time
import urllib.request
from .portable_check import ROOT, available_port, check


def main():
    if "--check" in sys.argv and (ROOT / "runtime").is_dir():
        check()
        return
    from .practice import app_for, DIST
    import uvicorn

    if not (DIST / "practice.html").is_file() or not all(
        any((DIST / "assets").glob("*." + ext)) for ext in ("css", "js")
    ):
        raise RuntimeError("缺少学生版网页，请完整解压后运行环境自检。")
    if "--check" in sys.argv:
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as tmp:
            app_for(Path(tmp))
            print("学生版源码与网页启动检查通过")
        return
    app = app_for()
    port = available_port()
    url = f"http://127.0.0.1:{port}/"

    def browse():
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for _ in range(80):
            try:
                with opener.open(url, timeout=1) as r:
                    if r.status == 200:
                        if os.name == "nt":
                            try:
                                os.startfile(url)
                            except OSError:
                                print(
                                    "浏览器未能自动打开，请复制上方地址到 Edge 或 Chrome。",
                                    flush=True,
                                )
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
