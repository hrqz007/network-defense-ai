import React, { useState, useEffect, useRef } from "react";
import {
  useApp,
  api,
  Btn,
  Field,
  Heading,
  Empty,
  Bar,
  Downloads,
  Pill,
} from "./core";
import { init, use } from "echarts/core";
import { ScatterChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
use([
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
  ScatterChart,
  CanvasRenderer,
]);
function Plot({ a }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const chart = init(ref.current);
    chart.setOption({
      grid: { left: 56, top: 20, right: 60, bottom: 60 },
      tooltip: { trigger: "item", renderMode: "richText" },
      xAxis: {
        type: "value",
        scale: true,
        name: "两者均值",
        nameLocation: "middle",
        nameGap: 32,
      },
      yAxis: {
        type: "value",
        scale: true,
        name: "AI 减教师",
        nameLocation: "middle",
        nameGap: 30,
      },
      series: [
        {
          type: "scatter",
          color: "#087f78",
          symbolSize: 10,
          data: a.pairs
            .filter((v) => v.有效配对)
            .map((v) => ({
              name: v.匿名编号,
              value: [v.两者均值, v.AI减教师],
            })),
          markLine: {
            symbol: "none",
            data: ["平均差", "一致性下限", "一致性上限"]
              .filter((k) => a.overall[k] != null)
              .map((k) => ({ name: k, yAxis: a.overall[k] })),
          },
        },
      ],
    });
    const o = new ResizeObserver(() => chart.resize());
    o.observe(ref.current);
    return () => {
      o.disconnect();
      chart.dispose();
    };
  }, [a]);
  return (
    <div
      ref={ref}
      role="img"
      aria-label={
        "AI 与教师评分差异散点图，共 " +
        a.pairs.filter((v) => v.有效配对).length +
        " 组有效配对，横轴为两者均值，纵轴为 AI 减教师。"
      }
      style={{ height: 300 }}
    />
  );
}
function Bars({ obj, title }: any) {
  const max = Math.max(1, ...(Object.values(obj) as number[]));
  return (
    <section className="panel">
      <h2>{title}</h2>
      {Object.keys(obj).length ? (
        Object.entries(obj).map(([k, v]) => (
          <Bar key={k} label={k} value={v} total={max} />
        ))
      ) : (
        <Empty />
      )}
    </section>
  );
}
function Numbers({ obj }) {
  return (
    <div className="numbers">
      {Object.entries(obj).map(([k, n]: any) => (
        <div key={k}>
          <small>{k}</small>
          <strong>{n ?? "—"}</strong>
        </div>
      ))}
    </div>
  );
}
export default function Analysis() {
  const { h, t, run, go } = useApp(),
    [a, set] = useState<any>();
  useEffect(() => {
    if (t)
      run(async () => set(await api("tasks/" + t.id + "/analysis")), "", false);
  }, [t?.id]);
  if (!a) return <Empty>{t ? "读取分析数据中…" : "暂无任务"}</Empty>;
  return (
    <>
      <Heading title="教学分析" sub={t.name + " · " + a.environment}>
        <Downloads
          title="教学分析"
          path={"tasks/" + t.id + "/export/analysis"}
        />
        <Downloads
          title="匿名配对"
          path={"tasks/" + t.id + "/export/research"}
        />
      </Heading>
      <section className="panel">
        <h2>班级进度</h2>
        <Numbers obj={a.counts} />
      </section>
      <div className="two">
        <Bars title="建设场景 · 按方案版本" obj={a.scenarios} />
        <Bars title="缺项与矛盾 · 方案数" obj={a.missing} />
        <Bars title="需追问的知识点 · 轮数" obj={a.weak} />
        <section className="panel">
          <h2>最终成绩 · 分项均值</h2>
          {Object.keys(a.final).length ? (
            t.config.rubric.map((r) => (
              <Bar
                key={r.name}
                label={r.name}
                value={a.final[r.name]}
                total={r.max}
              />
            ))
          ) : (
            <Empty>暂无已确认成绩</Empty>
          )}
        </section>
      </div>
      <section className="panel">
        <h2>重点复核</h2>
        <p>
          本人盲评锁定后，列出有待核事项、评分缺失或总分相差超过 5 分的答辩。
        </p>
        <div className="row">
          {a.attention.length ? (
            a.attention.map((d) => (
              <Btn
                key={d.id}
                onClick={() =>
                  go(3, {
                    p: h.defenses.find((x) => x.id === d.id).plan,
                    d: d.id,
                  })
                }
              >
                {d.code}
              </Btn>
            ))
          ) : (
            <small>暂无记录</small>
          )}
        </div>
      </section>
      <section className="panel">
        <h2>AI 与教师评分一致性</h2>
        <p>
          仅配对已选中、本人已完成盲评且首次评分完整的同一次答辩。差值统一为 AI
          首次评分减教师首次盲评。未配对与缺失数据不按零分处理。
        </p>
        {a.overall.有效配对数 ? (
          <>
            <Numbers obj={a.overall} />
            <h3>Bland–Altman 一致性图</h3>
            <Plot a={a} />
            <small>
              虚线为平均差和平均差 ± 1.96
              倍差值样本标准差。样本不足或方差为零时部分统计量无定义。小样本只供核对。
            </small>
            <div className="row">
              {Object.entries(a.distribution).map(([k, v]: any) => (
                <Pill key={k}>
                  {k}　{v} 份
                </Pill>
              ))}
            </div>
            {["dimensions", "question_types"].map((k, i) => (
              <div key={k}>
                <h3>
                  {i ? "按 AI 引用轮次所属题型分组（分项对照）" : "分项差异"}
                </h3>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "维度",
                          "有效配对数",
                          "AI均分",
                          "教师均分",
                          "平均差",
                          "平均绝对差",
                          "均方根误差",
                        ].map((v) => (
                          <th key={v}>{v}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(a[k]).map(([key, v]: any) => (
                        <tr key={key}>
                          <td>{key}</td>
                          {Object.values(v)
                            .slice(0, 6)
                            .map((n: any, j) => (
                              <td key={j}>{n}</td>
                            ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </>
        ) : (
          <Empty>暂无有效配对数据</Empty>
        )}
      </section>
    </>
  );
}
