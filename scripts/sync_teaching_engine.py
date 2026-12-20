"""Build the local OpenPacketLab teaching branch and vendor its browser-only module."""
import hashlib
import shutil
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
src = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root.parent / "OpenPacketLab"
assert (src / "scripts/teaching/browser.ts").is_file()
subprocess.run([shutil.which("npm"), "run", "teaching:browser"], cwd=src, check=True)
bundle = (src / ".teaching-build/opl.js").read_bytes()
if b"runTeachingLab" not in bundle or b"node:crypto" in bundle:
    raise RuntimeError("unexpected browser bundle")
(root / "frontend/src/opl.js").write_bytes(bundle)
license_dir = root / "frontend/licenses/OpenPacketLab"
license_dir.mkdir(exist_ok=True, parents=True)
for name in ["LICENSE", "NOTICE", "scripts/teaching/PROBES-LICENSE"]:
    shutil.copyfile(src / name, license_dir / Path(name).name)
print("OpenPacketLab worker module SHA-256", hashlib.sha256(bundle).hexdigest())
