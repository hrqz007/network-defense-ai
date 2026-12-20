"""Build the portable runtime in a new directory using a redistributable managed CPython."""

from pathlib import Path
import os
import shutil
import subprocess
import sys
import platform


def main():
    assert (
        os.name == "nt"
        and platform.machine() == "AMD64"
        and sys.version_info[:2] == (3, 12)
    )
    base = Path(sys.base_prefix)
    target = Path(sys.argv[1]).resolve()
    target.mkdir(parents=True, exist_ok=False)
    for name in [
        "python.exe",
        "python312.dll",
        "python3.dll",
        "LICENSE.txt",
        "vcruntime140.dll",
        "vcruntime140_1.dll",
    ]:
        shutil.copyfile(base / name, target / name)
    shutil.copytree(
        base / "DLLs",
        target / "DLLs",
        ignore=shutil.ignore_patterns("*tk*", "tcl*", "*.pdb", "*test*"),
    )
    shutil.copytree(
        base / "Lib",
        target / "Lib",
        ignore=shutil.ignore_patterns(
            "site-packages",
            "__pycache__",
            "*.pyc",
            "ensurepip",
            "tkinter",
            "idlelib",
            "turtledemo",
            "test",
            "tests",
            "venv",
        ),
    )
    (target / "python312._pth").write_text(
        "Lib\nDLLs\nLib/site-packages\n..\n", encoding="ascii"
    )
    dest = target / "Lib/site-packages"
    subprocess.run(
        [
            "uv",
            "pip",
            "install",
            "--python",
            sys.executable,
            "--target",
            str(dest),
            "--link-mode",
            "copy",
            "--only-binary",
            ":all:",
            "--no-installer-metadata",
            "-r",
            "requirements-student.txt",
        ],
        check=True,
    )
    deny = [
        "onnxruntime",
        "numpy",
        "tensorflow",
        "torch",
        "pymupdf",
        "pymupdf_layout",
        "transformers",
        "tokenizers",
        "huggingface_hub",
    ]
    assert not any((dest / name).exists() for name in deny)
    subprocess.run(
        [
            str(target / "python.exe"),
            "-B",
            "-c",
            'import cryptography,fastapi,sqlite3,httpx,uvicorn,docx,pptx,openpyxl,pypdfium2,PIL,ctypes; print("portable imports OK")',
        ],
        check=True,
    )


if __name__ == "__main__":
    main()
