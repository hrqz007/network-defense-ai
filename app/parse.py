"""Extract indexable evidence. No Office macros, OCR or Packet Tracer execution."""

import hashlib
import re
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from .materials import TYPES, extract
from pydantic import Field

from .access import AUTH, DB, Input, available, exclusive, record, role, task
from .db import FILES, Asset, Case, Defense, Plan, add, audit, check, data, get, require
from .teaching import assets, plan_brief

router = APIRouter(prefix="/api")
STATES = ["文档明确说明", "根据材料推断", "材料存在矛盾", "尚未提供", "无法识别"]
PATTERNS = {
    "项目名称": r"^#|项目名|方案名",
    "建设目标": r"目标|旨在|实现|确保",
    "需求分析": r"需求|并发|需要|同时|用户",
    "网络拓扑": r"拓扑|连接|互联|上联",
    "网络分层结构": r"接入层|汇聚|核心层|分层|三层架构",
    "设备类型与数量": r"\d+\s*[台套部个]|设备|交换机|路由器",
    "IP 地址规划": r"(?:\d+\.){3}\d+|网关|IP\s*地址",
    "子网划分": r"/[0-9]{1,2}|掩码|子网",
    "VLAN 划分": r"VLAN|虚拟局域网",
    "路由设计": r"路由|OSPF|RIP|下一跳",
    "DHCP 与 DNS": r"DHCP|DNS|租约|域名",
    "无线网络规划": r"无线|Wi-?Fi|\bAP\b|漫游",
    "可靠性设计": r"可靠|冗余|备份|恢复|双机|HSRP|STP",
    "带宽与容量": r"带宽|容量|吞吐|bps|并发|兆",
    "项目成本预算": r"预算|成本|单价|元|费用",
    "测试与验收": r"验收|测试|验证|ping|复测|T0[123]",
    "技术选型依据": r"由于|因为|因此|选型|考虑|理由|依据|相比",
    "尚未说明的内容": r"待补|暂缺|未说明|待定",
}


def infer(blocks):
    fields = []
    lines = [
        (b["id"], line.strip())
        for b in blocks
        for line in b["text"].splitlines()
        if line.strip()
    ]
    for i, (name, rx) in enumerate(PATTERNS.items()):
        hits = [(k, v) for k, v in lines if re.search(rx, v, re.I)]
        if i == 0:
            hits = hits[:1] or lines[:1]
        status = STATES[0] if hits else STATES[3] if lines else STATES[4]
        if i == 0 and hits and not re.search(rx, hits[0][1]):
            status = STATES[1]
        if i == 7:
            nets = re.findall(
                r"\b((?:\d+\.){3}\d+)/(\d+)", " ".join(x[1] for x in hits)
            )
            if len(set(nets)) > len(set(n[0] for n in nets)):
                status = STATES[2]
        if i == 17 and not hits:
            missing = [x["name"] for x in fields if not x["value"]]
            fields.append(
                dict(
                    name=name,
                    status=STATES[1] if missing and lines else status,
                    value="、".join(missing) if lines else "",
                    refs=list(dict.fromkeys(k for k, v in lines))[:30]
                    if lines and missing
                    else [],
                )
            )
            continue
        fields.append(
            dict(
                name=name,
                status=status,
                value="\n".join(v[:300] for k, v in hits[:4]),
                refs=list(dict.fromkeys(k for k, v in hits[:4])),
            )
        )
    return fields


def save_file(s, u, name, raw, kind, **kwargs):
    a = add(
        s,
        Asset,
        owner=u.id,
        name=Path(name.replace("\\", "/")).name[:160],
        sha=hashlib.sha256(raw).hexdigest(),
        kind=kind,
        **kwargs,
    )
    s.info.setdefault("pending_files", []).append(a.id)
    (FILES / a.id).write_bytes(raw)
    return a


def readfile(file):
    name = file.filename or ""
    raw = file.file.read(25_000_001)
    require(
        name.split(".")[-1].lower() in TYPES and 0 < len(raw) <= 25_000_000,
        "类型不支持、空文件或超过 25 MB",
    )
    return name, raw


import threading

parser_lock = threading.Lock()


def index_files(s, u, files, **kwargs):
    require(0 < len(files) <= 10, "每次 1 至 10 份文件")
    blocks = []
    total = 0
    for f in files:
        name, raw = readfile(f)
        total += len(raw)
        require(total <= 50_000_000, "本次文件总计超过 50 MB")
        is_pt = name.lower().endswith((".pkt", ".pkz"))
        a = save_file(
            s, u, name, raw, "工程附件（未解析）" if is_pt else "原件", **kwargs
        )
        try:
            with parser_lock:
                chunks = extract(
                    name,
                    raw,
                    lambda b, loc: (
                        save_file(
                            s, u, "预览.png", b, "预览", location=loc, **kwargs
                        ).id
                    ),
                )
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(
                422, "文件损坏、受保护或含不支持的对象，请转换为 PDF 或 PNG 后重试"
            ) from e
        for block in chunks:
            blocks.append(dict(id=len(blocks) + 1, source=a.id, **block))
    require(blocks, "请同时提供可阅读的方案或拓扑截图，工程文件只归档")
    return blocks


@router.post("/cases/{i}/background")
def background(i: str, files: list[UploadFile], u=AUTH, s=DB):
    c = get(s, Case, i)
    check(c.owner == u.id)
    b = index_files(s, u, files, case_id=i)
    audit(s, u, "归档背景原件", i)
    s.commit()
    return dict(blocks=b)


@router.post("/tasks/{i}/plans")
def upload(i: str, scenario: str = Form(), files: list[UploadFile] = [], u=AUTH, s=DB):
    role(u, "student")
    with exclusive(u.id + i):
        t = task(s, u, i)
        available(t)
        require(scenario in t.scenarios, "请选择任务内场景")
        prev = (
            s.query(Plan)
            .filter_by(task=i, student=u.id)
            .order_by(Plan.version.desc())
            .first()
        )
        if prev:
            check(
                t.policy["multiple"] and (t.policy["revise"] or not prev.confirmed),
                "教师未开放再次提交或修改",
            )
            check(
                not s.query(Defense)
                .filter_by(task=i, student=u.id, state="进行中")
                .first(),
                "请先结束当前答辩",
            )
        p = add(
            s,
            Plan,
            task=i,
            student=u.id,
            scenario=scenario,
            version=prev.version + 1 if prev else 1,
        )
        p.blocks = index_files(s, u, files, plan=p.id)
        p.fields = p.original = infer(p.blocks)
        audit(s, u, "提交方案", p.id)
        s.commit()
        return plan_brief(p)


@router.get("/plans/{i}")
def show(i: str, u=AUTH, s=DB):
    p = record(s, u, i, Plan)
    return (
        plan_brief(p)
        | data(p, "blocks fields original")
        | dict(files=assets(s, plan=i), states=STATES)
    )


class Finding(Input):
    name: str
    value: str = Field(max_length=3000)
    status: Literal[
        "文档明确说明", "根据材料推断", "材料存在矛盾", "尚未提供", "无法识别"
    ]
    refs: list[int]


class Confirmation(Input):
    fields: list[Finding]


@router.post("/plans/{i}/confirm")
def confirm(i: str, x: Confirmation, u=AUTH, s=DB):
    role(u, "student")
    with exclusive(i):
        p = record(s, u, i, Plan)
        t = task(s, u, p.task)
        available(t)
        check(not p.confirmed, "已锁定，请提交新版本", 409)
        require([b.name for b in x.fields] == list(PATTERNS), "提取项不完整")
        result = []
        for b, orig in zip(x.fields, p.original):
            require(
                all(1 <= j <= len(p.blocks) for j in b.refs)
                and (not b.value or b.refs),
                "有内容的条目必须指向原文或图号",
            )
            result.append(b.model_dump() | dict(corrected=b.model_dump() != orig))
        require(
            all(not v["value"] or v["status"] not in STATES[3:] for v in result),
            "请为已有内容选择明确、推断或矛盾状态",
        )
        require(
            any(x["value"] and x["status"] not in STATES[3:] for x in result[:-1]),
            "请先补充至少一项可识别的设计并关联证据",
        )
        p.fields = result
        p.confirmed = True
        audit(s, u, "确认解析", i)
        s.commit()
        return plan_brief(p)


@router.get("/assets/{i}")
def file(i: str, u=AUTH, s=DB):
    a = get(s, Asset, i)
    if a.case_id:
        check(a.owner == u.id)
    elif a.plan:
        record(s, u, a.plan, Plan)
    else:
        record(s, u, a.defense)
    check((FILES / a.id).is_file(), "附件缺失，请从备份恢复", 404)
    return FileResponse(
        FILES / a.id,
        media_type="image/png" if a.kind == "预览" else "application/octet-stream",
        filename=a.name,
        content_disposition_type="inline" if a.kind == "预览" else "attachment",
    )
