import React, { useState } from "react";
import {
  GraduationCap,
  ChevronDown,
  BookOpenCheck,
  ArrowRight,
} from "lucide-react";
import { chooseLevel, topics, useStudentLearning } from "./studentLearning";
import { saveLearning, type StudyLevel } from "./projectMemory";
import { Modal } from "./core";
const labels = {
  new: "刚接触",
  help: "还需要讲解",
  practice: "想再练习",
  seen: "看过",
  guided: "跟着提示做过",
  independent: "独立答对过",
  understand: "自己已弄懂",
};
const levels: StudyLevel[] = ["入门", "基础应用", "提高"];
export function LearningPanel({ ask }: { ask: (topic: string) => void }) {
  const { entries, level, persistent } = useStudentLearning();
  const [open, show] = useState(false);
  const [topic, pick] = useState("VLAN");
  const [pending, set] = useState(false);
  const change = async (x: Record<string, string>) => {
    const box=document.activeElement?.closest<HTMLElement>('[role="dialog"]');
    if(box)box.focus({preventScroll:true});
    set(true);
    try {
      await saveLearning(x);
    } finally {
      set(false);
    }
  };
  return (
    <>
      <div className="studyBar">
        <label>
          <GraduationCap size={18} />
          讲解难度
          <select
            aria-label="讲解难度"
            value={level}
            onChange={(e) => chooseLevel(e.target.value as StudyLevel)}
          >
            {levels.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <span className="studyNote">
          {level === "入门"
            ? "从现象讲起，每次做一步"
            : level === "基础应用"
              ? "结合设备讲原因和操作"
              : "比较方案，练习独立排错"}
        </span>
        {persistent && (
          <button type="button" onClick={() => show(true)}>
            <BookOpenCheck size={17} />
            我的学习记录{entries.length ? " · " + entries.length : ""}
            <ChevronDown size={15} />
          </button>
        )}
      </div>
      {open && persistent && (
        <Modal title="我的学习记录" close={() => show(false)}>
          <div className="studyLedger">
            <p>
              这里只记录这个项目里练过的知识点和求助情况。你可以自己调整，老师不会收到这份记录。
            </p>
            <div className="studyAdd">
              <select
                aria-label="我想再练的知识点"
                value={topic}
                onChange={(e) => pick(e.target.value)}
              >
                {topics.map(([k]) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={pending}
                onClick={() => change({ topic, result: "practice" })}
              >
                加入练习
              </button>
            </div>
            {!entries.length && (
              <p>还没有学习记录。选一个想学的知识点，或者先去问老师。</p>
            )}
            {entries.map(([k, v]) => (
              <div key={k} className="studyRow">
                <b>{k}</b>
                <span>{labels[v.status]}</span>
                <select
                  disabled={pending}
                  aria-label={"调整" + k}
                  value=""
                  onChange={(e) => change({ topic: k, result: e.target.value })}
                >
                  <option value="" disabled>
                    调整
                  </option>
                  <option value="practice">想再练习</option>
                  <option value="understand">我已弄懂</option>
                  <option value="clear">移除记录</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    show(false);
                    ask(k);
                  }}
                >
                  讲给我听
                  <ArrowRight size={14} />
                </button>
              </div>
            ))}
            {!!entries.length && (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (
                    confirm(
                      "清空本项目的知识点记录并恢复入门难度？工程、讨论和答辩会保留。",
                    )
                  )
                    void change({ result: "reset" });
                }}
              >
                清空学习记录
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
