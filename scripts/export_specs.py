"""Export schema snapshots only. No runtime configuration values or student content."""

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
os.environ["NDA_MODE"] = "demo"
os.environ["NDA_DEMO_DATABASE_URL"] = ""
from app.catalog import LABS, ROLES, RUBRIC
from app.main import app
from app.prompts import GENERAL, PROMPTS, SCHEMAS, VERSION


def write(filename, data):
    (ROOT / "docs" / filename).write_text(
        json.dumps(data, indent=2, ensure_ascii=False), encoding="utf8"
    )


spec = app.openapi()
spec["info"]["description"] = (
    "使用同源会话 Cookie，写请求携带 X-NDA 值 1。演示与正式环境严格分库。"
)
for path, methods in spec["paths"].items():
    for method, info in methods.items():
        if method not in ["get", "head", "options"]:
            info.setdefault("parameters", []).append(
                dict(
                    name="X-NDA",
                    required=True,
                    **{"in": "header", "schema": {"type": "string", "const": "1"}},
                )
            )
write("openapi.json", spec)
write(
    "提示词和响应约束.json",
    dict(
        version=VERSION,
        general=GENERAL,
        roles=ROLES,
        modules={
            k: dict(prompt=PROMPTS[k], schema=v.model_json_schema())
            for k, v in SCHEMAS.items()
        },
    ),
)
write("教学配置.json", dict(rubric=RUBRIC, lab=LABS))
print(
    len(spec["paths"]), "paths,", sum(len(x) for x in spec["paths"].values()), "methods"
)
