"""Paired descriptive statistics. Missing grades are not zero. Use one selected attempt per student."""

from collections import Counter, defaultdict
from math import sqrt
from statistics import mean, stdev

from .access import owner, role
from .db import DEMO, Defense, Member, Plan, Score, Task, User, check, digest, get
from .defense import locked


def stats(pairs):
    n = len(pairs)
    if not n:
        return {"有效配对数": 0, "状态": "暂无数据"}
    a, b = zip(*pairs)
    delta = [x - y for x, y in pairs]
    avg = mean(delta)
    mae = mean(map(abs, delta))
    rmse = sqrt(mean(v * v for v in delta))
    c = 2 * sum((x - mean(a)) * (y - mean(b)) for x, y in pairs)
    v1 = sum((x - mean(a)) ** 2 for x in a)
    v2 = sum((y - mean(b)) ** 2 for y in b)
    ccc = c / (v1 + v2 + n * avg**2) if n > 1 and v1 + v2 > 0 else None
    corr = c / (2 * sqrt(v1 * v2)) if n > 1 and v1 * v2 else None
    # McGraw-Wong two-way single measurement absolute agreement ICC(A,1)
    icc = lo = hi = None
    if n > 1:
        rowmeans = [(x + y) / 2 for x, y in pairs]
        grand = mean(rowmeans)
        msr = 2 * sum((m - grand) ** 2 for m in rowmeans) / (n - 1)
        msc = n * avg**2 / 2
        mse = stdev(delta) ** 2 / 2
        denom = msr + mse + 2 * (msc - mse) / n
        if denom > 1e-12 and v1 + v2 > 0:
            icc = (msr - mse) / denom
        lo = avg - 1.96 * stdev(delta)
        hi = avg + 1.96 * stdev(delta)
    result = {
        "有效配对数": n,
        "AI均分": mean(a),
        "教师均分": mean(b),
        "平均差": avg,
        "平均绝对差": mae,
        "均方根误差": rmse,
        "Pearson r": corr,
        "Lin CCC": ccc,
        "ICC(A,1)": icc,
        "一致性下限": lo,
        "一致性上限": hi,
        "绝对差≤5比例": sum(abs(v) <= 5 for v in delta) / n,
    }
    return {k: round(v, 5) if v != None else None for k, v in result.items()}


def mean_or_none(items):
    return round(mean(items), 2) if items else None


def analyze(s, u, t):
    role(u, "teacher")
    plans = s.query(Plan).filter_by(task=t.id).all()
    ds = s.query(Defense).filter_by(task=t.id).order_by(Defense.start.desc()).all()
    finished = [d for d in ds if d.state == "已完成"]
    members = s.query(Member).filter_by(group_id=t.group_id).count()
    rows = defaultdict(dict)
    for sc in (
        s.query(Score)
        .filter(Score.defense.in_([d.id for d in finished]))
        .order_by(Score.seq)
    ):
        rows[sc.defense][sc.kind] = sc
    rub = t.config["rubric"]
    pairs = []
    dims = defaultdict(list)
    types = defaultdict(list)
    points = defaultdict(list)
    dist = Counter()
    weak = Counter()
    concerns = []
    pair_rows = []
    for d in finished:
        keep = rows[d.id]
        own = keep.get("blind" if owner(s, t) == u.id else "second")
        if not own or own.author != u.id:
            continue
        a = keep.get("ai")
        b = keep.get("blind")
        final = keep.get("final")
        if final:
            for f in final.parts:
                points[f["name"]].append(f["points"])
        for q, detail in zip(d.turns, d.analysis):
            if detail["review"]["action"] in (
                "追问原理",
                "补充说明",
                "进行计算",
                "修正回答",
            ):
                weak[q["topic"]] += 1
        if (
            not a
            or a.total is None
            or any(v.get("review") for v in a.parts)
            or (b and b.total is not None and abs(a.total - b.total) > 5)
        ):
            concerns.append(dict(code=d.code, id=d.id))
        if not d.selected:
            continue
        row = {
            "匿名编号": d.code,
            "材料指纹": d.fingerprint,
            "量规版本": digest(rub),
            "环境": "虚构演示" if DEMO else "正式",
            "有效配对": False,
        }
        for k, label in [
            ("ai", "AI首次"),
            ("blind", "教师首次"),
            ("second", "第二教师"),
            ("repeat", "AI最近复评"),
            ("review", "教师最近复核"),
            ("final", "最终成绩"),
        ]:
            rec = keep.get(k)
            row[label] = rec.total if rec else None
            for j, r in enumerate(rub):
                row[label + "·" + r["name"]] = rec.parts[j]["points"] if rec else None
        pair_rows.append(row)
        if not (
            a
            and b
            and a.total != None
            and b.total != None
            and a.fingerprint == b.fingerprint == d.fingerprint
        ):
            continue
        x = a.total
        y = b.total
        gap = round(x - y, 4)
        row.update({"有效配对": True, "AI减教师": gap, "两者均值": (x + y) / 2})
        pairs.append((x, y))
        dist[
            "小于 −5"
            if gap < -5
            else "−5 至不足 0"
            if gap < 0
            else "相同"
            if gap == 0
            else "大于 0 至 5"
            if gap <= 5
            else "大于 5"
        ] += 1
        for av, bv in zip(a.parts, b.parts):
            dims[av["name"]].append((av["points"], bv["points"]))
            if av.get("turn"):
                stage = d.turns[av["turn"] - 1]["stage"]
                types[stage + " · " + av["name"]].append((av["points"], bv["points"]))
    pcount = Counter(p.student for p in plans)
    missing = Counter(
        f["name"]
        for p in plans
        for f in p.fields[:-1]
        if f["status"] in ("材料存在矛盾", "尚未提供", "无法识别")
    )
    return dict(
        environment="演示数据 · 禁止用于正式研究" if DEMO else "正式教学",
        counts={
            "班级人数": members,
            "提交人数": len(pcount),
            "方案份数（含版本）": len(plans),
            "参与人数": len({d.student for d in ds}),
            "答辩次数": len(ds),
            "完成人数": len({d.student for d in finished}),
            "完成次数": len(finished),
            "平均完成轮次": mean_or_none([len(d.turns) for d in finished]),
            "多版本人数": sum(v > 1 for v in pcount.values()),
            "已选答辩数": sum(d.selected for d in finished),
            "本人已盲评": sum(
                bool(rows[d.id].get("blind" if owner(s, t) == u.id else "second"))
                for d in finished
            ),
        },
        scenarios=Counter(t.scenarios[p.scenario]["title"] for p in plans),
        weak=dict(weak.most_common(10)),
        missing=dict(missing.most_common(10)),
        final={k: mean_or_none(v) for k, v in points.items()},
        attention=concerns,
        overall=stats(pairs),
        dimensions={k: stats(v) for k, v in dims.items()},
        question_types={k: stats(v) for k, v in types.items()},
        distribution=dist,
        pairs=pair_rows,
    )


def gradebook(s, u, t):
    role(u, "teacher")
    ds = s.query(Defense).filter_by(task=t.id, state="已完成").all()
    rows = []
    for d in ds:
        if not locked(s, u, d, t):
            continue
        st = get(s, User, d.student)
        labels = {
            "blind": "独立盲评",
            "second": "第二教师",
            "ai": "AI首次",
            "repeat": "AI重复",
            "review": "教师复核",
            "final": "最终成绩",
        }
        for sc in (
            s.query(Score).filter_by(defense=d.id).order_by(Score.created, Score.seq)
        ):
            rows.append(
                {
                    "学号": st.login,
                    "姓名": st.name,
                    "答辩编号": d.code,
                    "类型": labels[sc.kind],
                    "序号": sc.seq,
                    "总分": sc.total,
                    **{f["name"]: f["points"] for f in sc.parts},
                    "意见": sc.note,
                    "材料指纹": d.fingerprint,
                }
            )
    return rows


def learning(s, u, d):
    t = get(s, Task, d.task)
    p = get(s, Plan, d.plan)
    st = get(s, User, d.student)
    check(d.state != "进行中", "答辩结束后方可下载")
    report = {
        "项目": t.name,
        "场景": t.scenarios[p.scenario]["title"],
        "学生": st.name if u.role == "student" else d.code,
        "答辩编号": d.code,
        "方案版本": p.version,
        "状态": d.state,
        "材料指纹": d.fingerprint,
        "方案摘要": [
            {
                "项目": v["name"],
                "说明": v["value"] or v["status"],
                "证据编号": v["refs"],
                "状态": v["status"],
            }
            for v in p.fields
        ],
        "答辩记录": [
            {
                "轮次": v["n"],
                "阶段": v["stage"],
                "角色": v["role"],
                "模拟变更": v["change"],
                "对应位置": p.blocks[v["ref"] - 1]["loc"],
                "问题": v["question"],
                "回答": v.get("answer", "未作答"),
            }
            for v in d.turns
        ],
    }
    if (u.role == "student" and d.published) or (
        u.role == "teacher" and locked(s, u, d, t)
    ):
        f = d.feedback or {}
        if f:
            for k, z in zip(
                [
                    "mastered",
                    "improve",
                    "issues",
                    "change",
                    "verify",
                    "ability",
                    "next_step",
                ],
                [
                    "已掌握知识",
                    "待改进知识",
                    "方案问题",
                    "变更应对",
                    "验证建议",
                    "能力评价",
                    "下一步学习",
                ],
            ):
                report[z] = f[k]
            report["原理实验室"] = f["resources"]
        sc = (
            s.query(Score)
            .filter_by(defense=d.id, kind="final")
            .order_by(Score.seq.desc())
            .first()
        )
        if sc:
            report.update(
                {
                    "最终成绩": sc.total,
                    "教师意见": sc.note,
                    "分项评价": [
                        {
                            "项目": x["name"],
                            "得分": x["points"],
                            "上限": t.config["rubric"][j]["max"],
                            "依据": x["reason"],
                        }
                        for j, x in enumerate(sc.parts)
                    ],
                }
            )
    else:
        report["反馈"] = "教师尚未公开反馈"
    return report
