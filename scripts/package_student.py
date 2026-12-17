"""Ship a clean student edition. No application data or developer environment included."""

from pathlib import Path
import sys
import zipfile
import hashlib

ROOT = Path(__file__).resolve().parents[1]
MODULES = "__init__ practice_launch practice local_store coach questioning syllabus tutor rehearsal materials providers math_tools catalog"
WEB = "courseScope.tsx courseScope.css practice.tsx setup.tsx practiceRoom.tsx core.tsx style.css practice.css"


def build(runtime, dest):
    runtime = runtime.resolve()
    assert (runtime / "python312._pth").is_file()
    dest.parent.mkdir(exist_ok=True, parents=True)
    base = "网络问辩学生版/"
    with zipfile.ZipFile(
        dest, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6
    ) as z:

        def put(p, rel=None):
            path = ROOT / p
            assert path.is_file() and not path.is_symlink()
            z.write(path, base + (rel or p))

        z.writestr(
            base + "启动网络问辩.bat",
            (ROOT / "scripts/student_portable.bat")
            .read_text("utf8")
            .replace("\n", "\r\n")
            .encode("utf8"),
        )
        put("docs/学生版先读.txt", "先读我.txt")
        put("LICENSE")
        put("app/course_knowledge.json")
        put("THIRD_PARTY_NOTICES.md")
        assert any(
            (runtime / "Lib/site-packages").glob(
                "pypdfium2-*.dist-info/licenses/BUILD_LICENSES/pdfium.txt"
            )
        )
        for ext in ("docx", "pdf"):
            put(
                "docs/手册/00 学生模拟答辩使用指南." + ext,
                "学生模拟答辩使用指南." + ext,
            )
        for name in MODULES.split():
            put("app/" + name + ".py")
        for pattern in ("practice.html", "assets/*.css", "assets/*.js"):
            paths = list((ROOT / "frontend/dist-student").glob(pattern))
            assert paths
            for path in paths:
                put(path.relative_to(ROOT).as_posix())
        for item in [
            "demo/机房方案.md",
            "demo/无线方案.txt",
            "docs/学生智能体.md",
            "docs/课程知识点与参考回答.md",
            "docs/智能体记忆验证.json",
            "scripts/check_agent_memory.py",
            "docs/学生版接口.json",
            "docs/学生版提示词和响应约束.json",
            "requirements-student.txt",
            "frontend/package.json",
            "frontend/package-lock.json",
            "frontend/tsconfig.json",
            "frontend/practice.html",
            "frontend/vite.practice.config.ts",
            "scripts/prepare_runtime.py",
            "scripts/student_portable.bat",
            "scripts/package_student.py",
        ]:
            put(item, "资料/" + item)
        for f in WEB.split():
            put("frontend/src/" + f, "资料/frontend/src/" + f)
        for name in ("lucide-react", "react", "react-dom", "scheduler"):
            put(
                "frontend/node_modules/" + name + "/LICENSE",
                "资料/第三方许可/" + name + ".txt",
            )
        for f in sorted(runtime.rglob("*")):
            if not f.is_file():
                continue
            k = f.relative_to(runtime)
            if any(
                part in (".git", "__pycache__", "bin", "Scripts", "node_modules")
                for part in k.parts
            ) or f.suffix in (".pyc", ".pyo", ".pdb"):
                continue
            assert not f.is_symlink() and f.suffix.lower() not in {
                ".db",
                ".sqlite3",
                ".sqlite",
                ".key",
                ".env",
                ".log",
            }
            assert not any(
                item in k.as_posix().lower()
                for item in [
                    "onnxruntime",
                    "tensorflow",
                    "transformers",
                    "torch/",
                    "pymupdf",
                ]
            )
            z.write(f, base + "runtime/" + k.as_posix())
    with zipfile.ZipFile(dest) as z:
        assert z.testzip() is None
        assert not any(
            x.endswith(
                (".env", "sqlite3", "-wal", "-shm", ".db", ".pkt", ".pkz", ".log")
            )
            for x in z.namelist()
        )
        print(
            len(z.infolist()),
            dest.name,
            dest.stat().st_size,
            hashlib.sha256(dest.read_bytes()).hexdigest(),
        )


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]))
