"""Export only public schemas. Never open a real practice database."""

import json
import sys
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from app import (
    assessment,
    coach,
    diagram,
    guide_intent,
    packet,
    project_guide,
    syllabus,
)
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
        {
            "version": coach.VERSION,
            "general": coach.COMMON,
            "assessment": assessment.POLICY,
            "project_guide": {
                "source": "app/project_guide.py",
                "system": project_guide.SYSTEM,
                "mentor": {
                    "source": "app/guide_intent.py",
                    "system": guide_intent.SYSTEM,
                    "goals": guide_intent.GOALS,
                },
                "memory_limit": project_guide.MAX_MEMORY,
                "image_limit": project_guide.MAX_IMAGE,
            },
            "packet": {
                "source": "app/packet.py + app/network_review.py",
                "instruction": packet.INSTRUCTION,
            },
            "curriculum": syllabus.public(),
            "discussion": {
                "source": "app/tutor.py",
                "recent": 3,
                "max_notes": 48,
                "max_recall": 3,
                "max_summary_chars": 740,
            },
            "steps": coach.NODES,
            "question_contract": {
                "source": "app/questioning.py + app/scaffold.py",
                "strategy": coach.scaffold.STEP,
                "indexed_vision": diagram.VISION,
                "structured_question": coach.StructureQuestion.model_json_schema(),
                "topology": {
                    key: getattr(coach.topology, key)
                    for key in ("READ", "DESIGN", "PRINCIPLE", "CHECK", "ASK", "GRADE")
                },
                "difficulty": dict(
                    zip(coach.scaffold.DIFFICULTIES, coach.scaffold.GOALS)
                ),
                "feedback": coach.scaffold.FEEDBACK,
                "limits": coach.feedback.POLICY,
                "document_review": [
                    coach.report.READ,
                    coach.report.DESIGN,
                    coach.report.EXAM,
                ],
                "example_for_one_fact": coach.questioning.contract(
                    {"project": {"facts": [{}]}}, {"index": 0, "ref": 1}
                ).strip(),
                "rule": "先分析项目及事实，再按课程范围选取具体关系。一次只考一个技术点。结构或依据未通过时重写一次，再失败就等待重试或补充，禁止转用题库。",
            },
            "modules": {
                k: {"prompt": coach.PROMPTS[k], "schema": cls.model_json_schema()}
                for k, cls in coach.SCHEMAS.items()
            },
        },
    ),
]:
    (root / "docs" / (name + ".json")).write_text(
        json.dumps(content, ensure_ascii=False, indent=2), encoding="utf8"
    )
