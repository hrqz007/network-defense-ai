"""网络问辩的本地工具。调用者传入作品字节，命令与文件路径不由模型提供。"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

BASE = Path(__file__).resolve().parent
REV = "38aff47724178091911491c5fc2221f8007c941c"


def simulate_project(pkt: bytes) -> dict:
    """Return filtered evidence for one project, without a PDF, user ID or API key."""
    if not isinstance(pkt, bytes) or not 0 < len(pkt) <= 8 * 1024 * 1024:
        raise ValueError("请选择一份不超过 8 MB 的 Packet Tracer 工程。")
    node = BASE / "runtime" / "node.exe"
    executable = str(node) if node.is_file() else shutil.which("node")
    if not executable or not (BASE / "worker.cjs").is_file():
        raise RuntimeError("请先构建 OpenPacketLab 工具或使用完整便携包。")
    try:
        p = subprocess.run(
            [executable, str(BASE / "workflow.cjs"), "--stdio"],
            input=pkt,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=85,
            cwd=BASE,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            env={
                k: v
                for k, v in os.environ.items()
                if k.upper() in ("SYSTEMROOT", "WINDIR", "TEMP", "TMP", "LANG")
            },
        )
    except (subprocess.TimeoutExpired, OSError) as exc:
        raise RuntimeError("仿真超时或环境不可用，需人工复查。") from exc
    if p.returncode or len(p.stdout) > 4_000_000:
        raise RuntimeError("没有得到有效仿真结果，不能推断配置错误。")
    obj = json.loads(p.stdout)
    if (
        obj.get("schema") != "nda-opl-review/1"
        or obj.get("engine") != REV
        or obj.get("sha256") != hashlib.sha256(pkt).hexdigest()
        or obj.get("officialRuntime") is not False
        or obj.get("gradeAllowed") is not False
    ):
        raise RuntimeError("工程版本或来源核对失败。")
    return obj


async def simulate_background(pkt: bytes) -> dict:
    """One invocation by the host after owner and size checks. No LLM calls."""
    return await asyncio.to_thread(simulate_project, pkt)


def teaching_evidence(result: dict) -> dict:
    """Compact, anonymized input. Never send the original file or private proof bundle."""
    if result.get("schema") != "nda-opl-review/1" or result.get("engine") != REV:
        raise ValueError("无效的仿真记录")
    stages = []
    for row in result["stages"]:
        stages.append(
            {
                "stage": row["stage"],
                "stable": row["stable"],
                "simulation_only": True,
                "imported": [row["devices"], row["links"]],
                "assumptions": row["mapping"] if row["extra"] else None,
                "routes": row["routing"][:20],
                "routeDevicesOmitted": max(0, len(row["routing"]) - 20),
                "defaultRoutes": [p for p in row["paths"] if p["destination"] == "默认 /0"][:20],
                "importErrors": row["rejected"],
                "missingDevices": row["missing"],
                "dhcp": row["dhcp"],
                "nat": row["nat"],
                "partial": row["servicesLimited"],
            }
        )
    return {
        "kind": "independent_simulation",
        "instruction": "只依据对应作品提问。附加假设不可当作原配置。不能推断真实连通、主备切换、聚合成功或学生成绩。含原始文档的结论要另外对照。",
        "source": result["source"],
        "devices": result["aliases"],
        "stages": stages,
        "missingStages": result["failures"],
        "hsrp_and_channel": "只能核对静态信息，运行状态必须另取 Packet Tracer 证据。",
        "staticOnly": {
            "hsrp": result["staticChecks"]["hsrp"]["groups"][:12],
            "channelPairs": result["staticChecks"]["aggregation"]["links"][:12],
            "limitPerType": 12,
        },
        "follow_up": result["followUp"],
    }
