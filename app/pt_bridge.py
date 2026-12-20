"""Optional Windows-only, user-initiated opening of a separate PT project copy.

The public interface accepts only a digest and a version. Discovery is limited
to fixed executable names under system-defined Program Files. No settings,
credentials, paths from requests, or Packet Tracer control APIs are used.
"""

import ctypes
import hashlib
import hmac
import os
import re
import stat
import subprocess
import tempfile
import threading
from ctypes import wintypes as wt
from pathlib import Path

_MAX_BYTES = 8 * 1024 * 1024
_DIALOG = threading.Lock()
_NUMERIC = re.compile(r"[0-9]{1,4}(?:\.[0-9]{1,5}){1,4}")
_FOLDER = re.compile(
    r"Cisco Packet Tracer(?: ([0-9]{1,2}(?:\.[0-9]{1,5}){1,3})(?:sv)?)?", re.IGNORECASE
)
# Windows SDK GUID-independent folder identifiers. Never use the process PATH
# or user-controlled ProgramFiles environment variables to locate a program.
_PROGRAM_FILES = 0x26
_PROGRAM_FILES_X86 = 0x2A


def _library(name):
    return ctypes.WinDLL(name, winmode=0x800)  # LOAD_LIBRARY_SEARCH_SYSTEM32


def _program_files():
    if os.name != "nt":
        return []
    get_folder = _library("shell32.dll").SHGetFolderPathW
    get_folder.argtypes = (wt.HWND, ctypes.c_int, wt.HANDLE, wt.DWORD, wt.LPWSTR)
    get_folder.restype = ctypes.c_long
    roots = []
    for code in (_PROGRAM_FILES, _PROGRAM_FILES_X86):
        buf = ctypes.create_unicode_buffer(260)
        if get_folder(None, code, None, 0, buf) == 0 and buf.value:
            root = Path(buf.value)
            if root.is_absolute() and root not in roots:
                roots.append(root)
    return roots


def _file_version(executable):
    """Fixed numeric version resources only. Some older PT binaries lack one."""
    lib = _library("version.dll")
    size = lib.GetFileVersionInfoSizeW
    size.argtypes = (wt.LPCWSTR, ctypes.POINTER(wt.DWORD))
    size.restype = wt.DWORD
    n = size(str(executable), None)
    if not 0 < n <= 1048576:
        return ()
    data = ctypes.create_string_buffer(n)
    read = lib.GetFileVersionInfoW
    read.argtypes = (wt.LPCWSTR, wt.DWORD, wt.DWORD, ctypes.c_void_p)
    read.restype = wt.BOOL
    if not read(str(executable), 0, n, data):
        return ()
    query = lib.VerQueryValueW
    query.argtypes = (
        ctypes.c_void_p,
        wt.LPCWSTR,
        ctypes.POINTER(ctypes.c_void_p),
        ctypes.POINTER(wt.UINT),
    )
    query.restype = wt.BOOL
    addr = ctypes.c_void_p()
    length = wt.UINT()
    if (
        not query(data, "\\", ctypes.byref(addr), ctypes.byref(length))
        or length.value < 52
        or not addr.value
    ):
        return ()
    fields = (wt.DWORD * 13).from_address(addr.value)
    if fields[0] != 0xFEEF04BD:
        return ()
    for offset in (4, 2):  # VS_FIXEDFILEINFO product, then file version.
        major_minor, patch_build = fields[offset], fields[offset + 1]
        if 5 <= major_minor >> 16 <= 99:
            return (
                major_minor >> 16,
                major_minor & 65535,
                patch_build >> 16,
                patch_build & 65535,
            )
    return ()


def _regular(path, *, directory=False):
    info = path.lstat()
    if getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        return False
    return stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)


def _find_installation():
    installs = []
    for root in _program_files():
        try:
            if not _regular(root, directory=True):
                continue
            folders = list(root.iterdir())
        except OSError:
            continue
        for folder in folders:
            match = _FOLDER.fullmatch(folder.name)
            if not match:
                continue
            label = tuple(map(int, match[1].split("."))) if match[1] else ()
            for name in ("PacketTracer.exe", "PacketTracer6.exe", "PacketTracer5.exe"):
                executable = folder / "bin" / name
                try:
                    if (
                        not _regular(folder, directory=True)
                        or not _regular(executable.parent, directory=True)
                        or not _regular(executable)
                        or executable.resolve(strict=True) != executable
                    ):
                        continue
                    actual = _file_version(executable)
                    if actual and label and actual[:2] != label[:2]:
                        continue
                    version = actual or label
                    if version:
                        installs.append((version, executable))
                except OSError:
                    continue
    return max(installs, key=lambda x: x[0], default=((), None))


def _version(parts):
    return ".".join(map(str, parts))


def available() -> dict:
    try:
        version, executable = _find_installation()
        return {"installed": executable is not None, "version": _version(version)}
    except (OSError, ValueError, AttributeError):
        return {"installed": False, "version": ""}


class _OpenFilename(ctypes.Structure):
    _fields_ = [
        ("lStructSize", wt.DWORD),
        ("hwndOwner", wt.HWND),
        ("hInstance", wt.HINSTANCE),
        ("lpstrFilter", wt.LPCWSTR),
        ("lpstrCustomFilter", wt.LPWSTR),
        ("nMaxCustFilter", wt.DWORD),
        ("nFilterIndex", wt.DWORD),
        ("lpstrFile", wt.LPWSTR),
        ("nMaxFile", wt.DWORD),
        ("lpstrFileTitle", wt.LPWSTR),
        ("nMaxFileTitle", wt.DWORD),
        ("lpstrInitialDir", wt.LPCWSTR),
        ("lpstrTitle", wt.LPCWSTR),
        ("Flags", wt.DWORD),
        ("nFileOffset", wt.WORD),
        ("nFileExtension", wt.WORD),
        ("lpstrDefExt", wt.LPCWSTR),
        ("lCustData", wt.LPARAM),
        ("lpfnHook", ctypes.c_void_p),
        ("lpTemplateName", wt.LPCWSTR),
        ("pvReserved", ctypes.c_void_p),
        ("dwReserved", wt.DWORD),
        ("FlagsEx", wt.DWORD),
    ]


def _select():
    common = _library("comdlg32.dll")
    dialog = common.GetOpenFileNameW
    dialog.argtypes = (ctypes.POINTER(_OpenFilename),)
    dialog.restype = wt.BOOL
    file = ctypes.create_unicode_buffer(32768)
    options = _OpenFilename()
    options.lStructSize = ctypes.sizeof(options)
    options.lpstrTitle = "请选择刚才导入的 .pkt 原件，将在 Packet Tracer 中打开独立副本"
    options.lpstrFilter = "Packet Tracer 工程 (*.pkt)\0*.pkt\0\0"
    options.nFilterIndex = 1
    options.lpstrFile = ctypes.cast(file, wt.LPWSTR)
    options.nMaxFile = len(file)
    options.lpstrDefExt = "pkt"
    # Explorer, no shortcuts, no recent list, existing paths and files, no cwd changes.
    options.Flags = 0x80000 | 0x100000 | 0x2000000 | 0x1000 | 0x800 | 0x8 | 0x4
    if dialog(ctypes.byref(options)):
        return Path(file.value)
    if common.CommDlgExtendedError():
        raise OSError()
    return None


def _is_local(path):
    if not re.fullmatch(r"[A-Za-z]:", path.drive) or ":" in str(path)[2:]:
        return False
    drive_type = _library("kernel32.dll").GetDriveTypeW
    drive_type.argtypes = (wt.LPCWSTR,)
    drive_type.restype = wt.UINT
    return drive_type(path.anchor) in (2, 3)  # Local removable or fixed disk.


def _open_copy(executable, data):
    # Keep the copy available for the independently running desktop application.
    # A failed launch cleans up only the exact file and directory we just created.
    folder = Path(tempfile.mkdtemp(prefix="NDA-project-"))
    copy = folder / "practice.pkt"
    created = False
    try:
        with copy.open("xb") as stream:
            created = True
            stream.write(data)
        subprocess.Popen(
            [str(executable), str(copy)],
            cwd=str(executable.parent),
            shell=False,
            close_fds=True,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except (OSError, ValueError):
        if created:
            copy.unlink(missing_ok=True)
        folder.rmdir()
        raise


def launch(sha256: str, version: str) -> dict:
    """Blocking desktop action. Call from a desktop-only, protected sync route."""
    current = ""

    def answer(message, opened=False):
        return {"opened": opened, "version": current, "message": message}

    if (
        not isinstance(sha256, str)
        or not re.fullmatch(r"[0-9a-fA-F]{64}", sha256)
        or not isinstance(version, str)
        or not _NUMERIC.fullmatch(version)
    ):
        return answer("无法核对工程版本或文件校验值，请重新导入普通 .pkt 工程。")
    if not _DIALOG.acquire(blocking=False):
        return answer("已有文件选择窗口，请先完成上一次操作。")
    try:
        installed, exe = _find_installation()
        if not exe:
            return answer(
                "未发现可识别的 Packet Tracer 安装。可手动在模拟器中打开工程副本。"
            )
        current = _version(installed)
        expected = tuple(map(int, version.split(".")))
        # Ignore build differences and compare only components known for both.
        known = min(3, len(expected), len(installed))
        if installed[:known] < expected[:known]:
            return answer(
                f"本机 Packet Tracer {current} 低于工程版本 {version}，请使用同版或更新版本。"
            )
        src = _select()
        if not src:
            return answer("已取消选择，未打开模拟器。")
        if (
            not src.is_absolute()
            or src.suffix.lower() != ".pkt"
            or not _is_local(src)
            or not _regular(src)
            or src.resolve(strict=True) != src
        ):
            return answer("请从本机磁盘选择普通 .pkt 文件，不能使用链接或网络路径。")
        with src.open("rb") as stream:
            if not 0 < os.fstat(stream.fileno()).st_size <= _MAX_BYTES:
                return answer("仅支持非空且不超过 8 MB 的 .pkt 文件。")
            data = stream.read(_MAX_BYTES + 1)
        if not 0 < len(data) <= _MAX_BYTES or not hmac.compare_digest(
            hashlib.sha256(data).hexdigest(), sha256.lower()
        ):
            return answer("文件与本次导入的工程不一致。若已修改，请先重新导入。")
        _open_copy(exe, data)
        return answer(
            "已请求 Packet Tracer 打开临时副本。修改后请另存到自己的文件夹，原件不会自动更新。",
            True,
        )
    except (OSError, ValueError, AttributeError):
        return answer("未能打开工程副本，请确认本机安装及文件读取权限，或手动打开。")
    finally:
        _DIALOG.release()
