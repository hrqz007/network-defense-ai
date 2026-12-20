"""No real dialogs, simulator launches, or student files in this suite."""

import hashlib
from pathlib import Path
from unittest.mock import Mock

import pytest

from app import pt_bridge as bridge


@pytest.fixture
def desktop(tmp_path, monkeypatch):
    # All Windows dependencies, including process creation, are replaced.
    original = tmp_path / "测试 & example name.pkt"
    original.write_bytes(b"synthetic PT test data")
    app = tmp_path / "Cisco Packet Tracer 9.0.1" / "bin" / "PacketTracer.exe"
    app.parent.mkdir(parents=True)
    app.write_bytes(b"not an executable")
    picker = Mock(return_value=original)
    spawn = Mock()
    monkeypatch.setattr(bridge, "_program_files", lambda: [tmp_path])
    monkeypatch.setattr(bridge, "_file_version", lambda _: ())
    monkeypatch.setattr(bridge, "_select", picker)
    monkeypatch.setattr(bridge, "_is_local", lambda _: True)
    monkeypatch.setattr(bridge.tempfile, "tempdir", str(tmp_path))
    monkeypatch.setattr(bridge.subprocess, "Popen", spawn)
    return (
        original,
        app,
        picker,
        spawn,
        hashlib.sha256(original.read_bytes()).hexdigest(),
    )


def test_discovery_uses_only_fixed_paths_and_highest_version(desktop):
    src, exe, pick, spawn, _ = desktop
    for folder, name in [
        ("Cisco Packet Tracer 9.5.0", "unknown.exe"),
        ("Cisco Packet Tracer 6.2sv", "PacketTracer6.exe"),
        ("Other 10.1", "PacketTracer.exe"),
    ]:
        p = src.parent / folder / "bin" / name
        p.parent.mkdir(parents=True)
        p.write_bytes(b"test")
    assert bridge.available() == {"installed": True, "version": "9.0.1"}
    exe.unlink()
    assert bridge.available() == {"installed": True, "version": "6.2"}
    pick.assert_not_called()
    spawn.assert_not_called()


def test_open_verified_temp_copy_only(desktop):
    original, exe, pick, spawn, digest = desktop
    initial = original.read_bytes()
    result = bridge.launch(digest.upper(), "9.0.1.0858")
    assert result["opened"] and result["version"] == "9.0.1"
    pick.assert_called_once_with()
    args, kwargs = spawn.call_args
    assert len(args) == 1 and len(args[0]) == 2 and args[0][0] == str(exe)
    copied = Path(args[0][1])
    assert copied != original and copied.name == "practice.pkt"
    assert copied.parent.parent == original.parent and copied.parent.name.startswith(
        "NDA-project-"
    )
    assert copied.read_bytes() == initial == original.read_bytes()
    assert kwargs["shell"] is False and kwargs["cwd"] == str(exe.parent)
    assert str(original.parent) not in str(result)
    assert bridge.launch(digest, "9.0.1")["opened"]
    assert spawn.call_args.args[0][1] != str(copied)


@pytest.mark.parametrize(
    "version", ["9.0.2.0100", "10.0", "9.0 --arg", "bad", "", None]
)
def test_unsupported_project_never_opens_picker(desktop, version):
    _, _, pick, spawn, digest = desktop
    assert not bridge.launch(digest, version)["opened"]
    assert not bridge.launch("x" * 64, "9.0")["opened"]
    pick.assert_not_called()
    spawn.assert_not_called()


def test_missing_installation_or_dialog_in_use(desktop, monkeypatch):
    _, _, pick, spawn, digest = desktop
    with bridge._DIALOG:
        assert not bridge.launch(digest, "9.0")["opened"]
    monkeypatch.setattr(bridge, "_program_files", list)
    assert bridge.available() == {"installed": False, "version": ""}
    assert not bridge.launch(digest, "9.0")["opened"]
    pick.assert_not_called()
    spawn.assert_not_called()


def test_picker_rejects_cancel_wrong_extension_unverified_and_invalid_size(desktop):
    src, exe, pick, spawn, digest = desktop
    for option in [None, Path("relative.pkt"), exe]:
        pick.return_value = option
        assert not bridge.launch(digest, "9.0")["opened"]
    pick.return_value = src
    for data in (b"", b"different", b"x" * (8 * 1024 * 1024 + 1)):
        src.write_bytes(data)
        assert not bridge.launch(digest, "9.0")["opened"]
    spawn.assert_not_called()


def test_failure_cleans_copy_and_never_returns_paths(desktop):
    src, _, pick, spawn, digest = desktop
    spawn.side_effect = OSError(str(src))
    result = bridge.launch(digest, "8.2")
    assert not result["opened"] and str(src) not in str(result)
    assert not list(src.parent.glob("NDA-project-*")) and src.exists()
    pick.side_effect = OSError(str(src))
    result = bridge.launch(digest, "8.2")
    assert not result["opened"] and str(src) not in str(result)
