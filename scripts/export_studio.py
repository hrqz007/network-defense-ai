"""Export only public schemas. Never open a real practice database."""

import json
import sys
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from app import coach, syllabus
from app.practice import app_for

with tempfile.TemporaryDirectory() as d:
    spec = app_for(d).openapi()
for methods in spec["paths"].values():
    for op in methods.values():
        op.setdefault("parameters", []).append(
            {
                "in": "header",
                "name": "X-NDA",
                "required": True,
                "schema": {"type": "string", "const": "1"},
            }
        )
for name, content in [
    ("学生版接口", spec),
    (
        "学生版提示词和响应约束",
        dict(
            version=coach.VERSION,
            general=coach.COMMON,
            curriculum=syllabus.public(),
            discussion=dict(
                source="app/tutor.py",
                recent=3,
                max_notes=48,
                max_recall=3,
                max_summary_chars=740,
            ),
            steps=coach.NODES,
            question_contract=dict(
                source="app/questioning.py",
                example_for_one_fact=coach.questioning.contract(
                    {"project": {"facts": [{}]}}, {"index": 0}
                ).strip(),
                rule="按材料实际数量生成编号范围，提问失败后根据已有证据、提纲和阶段整理问题，不重复请求。",
            ),
            modules={
                k: dict(prompt=coach.PROMPTS[k], schema=cls.model_json_schema())
                for k, cls in coach.SCHEMAS.items()
            },
        ),
    ),
]:
    (root / "docs" / (name + ".json")).write_text(
        json.dumps(content, ensure_ascii=False, indent=2), encoding="utf8"
    )
