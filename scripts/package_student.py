"""Ship a clean student edition. No application data or developer environment included."""

import hashlib
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODULES = "mentor defense_teaching design_plan design_figures design_review guide_intent mode_config remote_lab protocol_lab radius_lab ike_lab access_study verification publishing learning acl_learning route_learning egress assessment project_book project_guide __init__ portable_check practice_launch practice simulation pt_bridge lessons lesson_review lesson_signals packet defense_evidence whole_network path_audit network_review engineering_review engineering config_audit joint_audit proof local_store coach scaffold topology diagram report feedback questioning syllabus tutor rehearsal materials providers math_tools catalog"
WEB = "designFigures.tsx designGoals.ts designTrials.ts designWorker.ts DesignBoard.tsx DesignAnswer.tsx designBoard.css RepairBoard.tsx useRepairTrial.ts repairLinked.ts repairSession.ts repairWorker.ts RepairActions.tsx repairTypes.ts repairSwitch.ts repairRouting.ts repairCommands.ts repairFields.ts riskRemedy.ts RemedyPanel.tsx remedyPanel.css guideLesson.ts packetReading.ts networkLesson.ts NetworkLessonPanel.tsx networkLesson.css accessStudy.ts commandCoverage.ts faultStudy.ts patStudy.ts publishing.ts CourseOutcome.tsx VerificationPanel.tsx verification.css egressEvidence.ts studentLearning.ts LearningPanel.tsx CheckCoach.tsx checkCoach.css ProjectDesk.tsx projectDesk.css projectMemory.ts TopologyWorkspace.tsx topologyWorkspace.css TopologyCanvas.tsx topologyCanvas.css topologyLayout.ts topologyEvidence.ts ProjectGuide.tsx projectGuide.css guideContext.ts guideDisplay.ts deviceNames.ts DeviceDirectory.tsx deviceDirectory.css roomDevices.css simulation.ts opl.js SimulationPanel.tsx auditPractice.tsx courseScope.tsx courseScope.css practice.tsx setup.tsx practiceRoom.tsx practiceReview.css EgressPanel.tsx packetView.tsx packet.ts pktContainer.ts packetWorker.ts packetEvidence.ts packetProof.ts lessonSignals.ts lessonPacket.ts LecturePicker.tsx auditReport.ts EngineeringReview.tsx engineeringReview.css networkReview.tsx core.tsx style.css practice.css"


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
        z.writestr(
            base + "运行环境自检.bat",
            (ROOT / "scripts/student_check.bat")
            .read_text("utf8")
            .replace("\n", "\r\n")
            .encode("utf8"),
        )
        put("docs/学生版先读.txt", "先读我.txt")
        put("docs/课件知识点与生效判据.html", "课件知识点与生效判据.html")
        put("LICENSE")
        put("app/course_knowledge.json")
        put("app/engineering_knowledge.json")
        put("app/lesson_checks.json")
        put("app/lesson_commands.json")
        put("app/starter_questions.json")
        put("THIRD_PARTY_NOTICES.md")
        for label in ("LICENSE", "NOTICE", "PROBES-LICENSE"):
            put(
                "frontend/licenses/OpenPacketLab/" + label,
                "资料/第三方许可/OpenPacketLab/" + label,
            )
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
            "demo/医院网络拓扑.png",
            "demo/医院网络连接.txt",
            "demo/机房方案.md",
            "demo/无线方案.txt",
            "docs/学生智能体.md",
            "docs/设备定位与AI项目指导.md",
            "docs/PacketTracer工程导入.md",
            "docs/网络工程点评知识依据.md",
            "docs/工程联合点评指南.md",
            "docs/主动故障验证.md",
            "docs/仿真命令与核实方法.md",
            "app/lesson_checks.json",
            "app/course_knowledge.json",
            "docs/课件逐讲核验对照.md",
            "docs/课件常用命令与验证.md",
            "docs/课件知识点与生效判据.md",
            "scripts/packet-tracer/README.md",
            "scripts/packet-tracer/collect.js",
            "docs/网络问辩智能体详细设计.md",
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
            "scripts/student_check.bat",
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
    with zipfile.ZipFile(dest, "a", compression=zipfile.ZIP_DEFLATED) as z:
        hashes = {
            name[len(base) :]: hashlib.sha256(z.read(name)).hexdigest()
            for name in z.namelist()
        }
        assert len(hashes) == len(z.infolist())
        z.writestr(
            base + "文件校验.json", json.dumps(hashes, ensure_ascii=False, indent=1)
        )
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
