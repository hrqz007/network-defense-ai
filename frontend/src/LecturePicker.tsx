import React, { useState, useEffect } from "react";
import { BookOpen, Check, ChevronRight } from "lucide-react";
import { Btn, Modal } from "./core";

export function LecturePicker({ catalog, value, set }: any) {
  const [open, show] = useState(false),
    [pending, choose] = useState<string[]>([]),
    [chapter, select] = useState("1"),
    [text, filter] = useState("");
  useEffect(() => {
    if (!open) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") show(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [open]);
  if (!catalog) return <p>正在读取课件目录…</p>;
  const items = catalog.items;
  const list = items.filter((c) =>
    text.trim()
      ? [c.lecture, c.name, c.topic, c.section, ...c.tags]
          .join(" ")
          .toLowerCase()
          .includes(text.trim().toLowerCase())
      : c.lecture.startsWith(chapter),
  );
  const selected = items.filter((c) => value.includes(c.id));
  function add(ids: string[], remove = false) {
    choose((old) =>
      remove
        ? old.filter((id) => !ids.includes(id))
        : Array.from(new Set([...old, ...ids])),
    );
  }
  return (
    <div className="engLecture">
      <div className="line">
        <BookOpen />
        <strong>课堂重点</strong>
        <Btn
          onClick={() => {
            choose(value);
            filter("");
            select(value[0]?.[0] || "1");
            show(true);
          }}
        >
          选择课件考点
          <ChevronRight />
        </Btn>
        <span>
          {selected.length
            ? "已选 " + selected.length + " 个考点"
            : "根据作品自动匹配"}
        </span>
        {selected.length > 0 && (
          <Btn kind="text" onClick={() => set([])}>
            恢复自动匹配
          </Btn>
        )}
      </div>
      <p>
        {selected.length
          ? selected
              .slice(0, 5)
              .map((c) => c.topic)
              .join(" · ") +
            (selected.length > 5 ? " 等" : "") +
            "。AI 重点点评和课堂练习限于所选内容，完整的工程检查仍可查看。"
          : "覆盖 6 章 27 讲和 10 讲拓展内容。系统根据项目匹配相关考点，也可以按授课进度自选。"}
      </p>
      {open && (
        <Modal title="按课件选择课堂重点" wide close={() => show(false)}>
          <div className="engPicker">
            <input
              aria-label="搜索课件考点"
              placeholder="搜索知识点、技术名或课件编号"
              value={text}
              onChange={(e) => filter(e.target.value)}
            />
            <div className="engChapters">
              {Object.entries(catalog.chapters).map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={!text && chapter === id}
                  onClick={() => {
                    filter("");
                    select(id);
                  }}
                >
                  {id === "X" ? "" : id + " "}
                  {String(name)}
                </button>
              ))}
            </div>
            <div className="engQuestions" key={chapter + text}>
              {Array.from(new Set<string>(list.map((c) => c.lecture))).map(
                (k) => {
                  const subset = list.filter((c) => c.lecture === k),
                    ids = subset.map((c) => c.id);
                  const all = ids.every((id) => pending.includes(id));
                  return (
                    <div key={k}>
                      <div className="spread">
                        <b>
                          {k}　{subset[0].name}
                        </b>
                        <Btn kind="text" onClick={() => add(ids, all)}>
                          {all ? "取消本组" : "选择本组"}
                        </Btn>
                      </div>
                      <div className="engPicks">
                        {subset.map((c) => (
                          <label key={c.id} title={c.section}>
                            <input
                              type="checkbox"
                              checked={pending.includes(c.id)}
                              onChange={(e) => add([c.id], !e.target.checked)}
                            />
                            {c.topic}
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                },
              )}
              {!list.length && (
                <p>没有找到相应内容，请尝试课件标题或技术名称。</p>
              )}
            </div>
            <div className="spread">
              <small>已选 {pending.length} 项 · 留空则按作品匹配</small>
              <div className="line">
                <Btn kind="text" onClick={() => choose([])}>
                  清空
                </Btn>
                <Btn
                  kind="primary"
                  onClick={() => {
                    set(pending);
                    show(false);
                  }}
                >
                  <Check />
                  确定范围
                </Btn>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function CommandCard({ row }: any) {
  return (
    <details className="engSource engCommand">
      <summary>
        {row.syntax[0]}　·　{row.mode}
      </summary>
      <div className="engCodes">
        {row.syntax.map((t) => (
          <code key={t}>{t}</code>
        ))}
      </div>
      <p>{row.why}</p>
      <p>
        <b>验证</b>　{row.verify}
      </p>
      <small>{row.source}</small>
    </details>
  );
}
export function CommandIndex({ catalog }: any) {
  const [open, show] = useState(false),
    [text, search] = useState("");
  useEffect(() => {
    if (!open) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") show(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [open]);
  if (!catalog) return null;
  const query = text.toLowerCase().trim();
  const rows = catalog.commands.filter((r) =>
    [
      r.mode,
      r.why,
      r.source,
      r.verify,
      ...r.syntax,
      ...catalog.items
        .filter((i) => r.keys.includes(i.id))
        .map((i) => [i.lecture, i.name, i.topic, ...i.tags].join(" ")),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query),
  );
  return (
    <>
      <Btn onClick={() => show(true)}>
        <BookOpen />
        课件命令
      </Btn>
      {open && (
        <Modal title="课件命令与验证" close={() => show(false)} wide>
          <div className="engPicker">
            <input
              placeholder="搜索命令、用途或章节，如 ip helper-address"
              aria-label="搜索课件命令"
              value={text}
              onChange={(e) => search(e.target.value)}
            />
            <small>
              找到 {rows.length}{" "}
              组。尖括号内为参数，分行可能对应不同模式和不同方案。请在实验副本中按需验证。
            </small>
            <div className="engQuestions" key={query}>
              {rows.map((r) => (
                <CommandCard key={r.id} row={r} />
              ))}
              {!rows.length && (
                <p>未收录这条命令。请检查设备平台与命令拼写。</p>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
