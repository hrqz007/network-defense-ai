import React, { useState, useEffect, useRef } from "react";
import { Btn, Modal, api } from "./core";
import { labelDevices } from "./packetView";
import {
  BookOpen,
  Check,
  ChevronRight,
  Send,
  Sparkles,
  LoaderCircle,
  MessagesSquare,
} from "lucide-react";
import "./courseScope.css";

export function ScopePicker({
  curriculum: c,
  scope = [],
  set,
  required = false,
  locked = false,
}: any) {
  const [open, show] = useState(false),
    [pending, choose] = useState<string[]>(scope),
    [filter, search] = useState(""),
    [group, pick] = useState("全部");
  if (!c) return null;
  const selected = c.catalog.filter((k) => scope.includes(k.id));
  const list = c.catalog.filter(
    (k) =>
      (group === "全部" || group === k.group) &&
      [k.id, k.name, k.group, ...k.tags]
        .join(" ")
        .toLowerCase()
        .includes(filter.toLowerCase().trim()),
  );
  function toggle(id) {
    choose(
      pending.includes(id) ? pending.filter((k) => k !== id) : [...pending, id],
    );
  }
  return (
    <div className="syllabus">
      <button
        type="button"
        className="scopeBtn"
        onClick={() => {
          choose(scope);
          show(true);
        }}
      >
        <BookOpen size={17} />
        <b>{locked ? "教师指定范围" : "考察范围"}</b>
        <span>
          {scope.length
            ? scope.length + " 项"
            : required
              ? "请选择"
              : "按项目匹配"}
        </span>
        <ChevronRight size={15} />
      </button>
      {scope.length > 0 && (
        <small>
          {selected
            .slice(0, 4)
            .map((v) => v.name)
            .join(" · ")}
          {scope.length > 4 ? " 等" : ""}
        </small>
      )}
      {open && (
        <Modal
          title={locked ? "教师指定范围" : "选择考察范围"}
          wide
          close={() => show(false)}
        >
          {locked ? (
            <div className="sourceList">
              {selected.map((v) => (
                <div key={v.id}>
                  <b>
                    {v.id}　{v.name}
                  </b>
                  <small>{v.source}</small>
                </div>
              ))}
            </div>
          ) : (
            <>
              <p className="muted">
                {required
                  ? "只在所选范围出题。发布后锁定，便于全班按相同要求练习。"
                  : "不选时按项目匹配课程内容。拓展专题需要主动选择。"}
              </p>
              <div className="packs">
                {c.presets.map((v) => (
                  <button
                    type="button"
                    key={v.name}
                    onClick={() => {
                      choose(v.keys);
                      search("");
                      pick("全部");
                    }}
                  >
                    {v.name}
                  </button>
                ))}
              </div>
              <div className="scopeFilters">
                <input
                  placeholder="搜索实验7、VLAN、DHCP…"
                  aria-label="搜索知识点"
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
                <select
                  aria-label="按章节筛选"
                  value={group}
                  onChange={(e) => pick(e.target.value)}
                >
                  {[
                    "全部",
                    ...new Set<string>(c.catalog.map((v) => v.group)),
                  ].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </div>
              <div className="catalogList">
                {list.map((v) => (
                  <label
                    key={v.id}
                    className={pending.includes(v.id) ? "picked" : ""}
                  >
                    <input
                      type="checkbox"
                      checked={pending.includes(v.id)}
                      onChange={() => toggle(v.id)}
                    />
                    <span>
                      <b>
                        {v.id}　{v.name}
                      </b>
                      <small>{v.source}</small>
                    </span>
                  </label>
                ))}
                {!list.length && <p>没有匹配的知识点，请调整搜索词或章节。</p>}
              </div>
              <div className="scopeFoot">
                <b>已选 {pending.length} 项</b>
                <Btn kind="text" onClick={() => choose([])}>
                  清空
                </Btn>
                <Btn
                  onClick={() =>
                    choose([
                      ...new Set<string>([
                        ...pending,
                        ...list.map((k) => k.id),
                      ]),
                    ])
                  }
                >
                  全选当前
                </Btn>
                <Btn
                  kind="primary"
                  disabled={required && !pending.length}
                  onClick={() => {
                    set(pending);
                    show(false);
                  }}
                >
                  <Check />
                  确定范围
                </Btn>
              </div>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}

export function Reference({ value: v, names }: any) {
  const label = (text: string) => labelDevices(text, names);
  const info = [
    ["本题参考回答", v?.example],
    ["验证方法", v?.verify],
    ["课程原理", v?.principle],
    ["常见误区", v?.pitfall],
    ["延伸追问", v?.followup],
  ].filter(
    ([, text], index, rows) =>
      text?.trim() && rows.findIndex(([, value]) => value === text) === index,
  );
  if (!info.length && !v?.worked && !v?.source) return null;
  return (
    <details className="courseRef">
      <summary>
        参考回答与验证{(v.id || v.name) && "　·　"}
        {v.id} {v.name}
      </summary>
      {info.map(([name, text]) => (
        <p key={name}>
          <b>{name}</b>　{label(text)}
        </p>
      ))}
      {v.worked && (
        <details className="courseExample">
          <summary>同类例题{v.question && "　·　" + v.question}</summary>
          <p>{v.worked}</p>
          <small>示例中的条件只用于演示答题方法，请换成自己作品的证据。</small>
        </details>
      )}
      <small>{v.source && v.source + "　·　"}请以自己的测试结果为准。</small>
    </details>
  );
}

export function Discussion({
  initial,
  turn,
  route,
  auth,
  manual = false,
  material,
  offline = false,
  busy = false,
  names,
  onSaved,
}: any) {
  const [memory, remember] = useState<any>(initial || {}),
    [question, setQ] = useState(""),
    [working, wait] = useState(manual),
    [error, warn] = useState(""),
    [quote, edit] = useState(""),
    [picture, setPic] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  useEffect(() => {
    if (!manual) return;
    let ok = true;
    api(route)
      .then((v) => {
        if (ok) remember(v);
      })
      .catch((e) => {
        if (ok) warn(e.message);
      })
      .finally(() => {
        if (ok) wait(false);
      });
    return () => {
      ok = false;
    };
  }, [manual, route]);
  useEffect(() => {
    if (end.current) end.current.scrollTop = end.current.scrollHeight;
  }, [memory.count]);
  async function send(clear = false) {
    if (pending.current || working || busy) return;
    if (clear && !confirm("清空本题讨论和记忆摘要？已写的回答会保留。")) return;
    if (!clear && !question.trim()) return;
    if (!clear && !offline && auth && !auth.key) {
      auth.configure();
      return;
    }
    pending.current = true;
    wait(true);
    warn("");
    try {
      const msg = {
        text: question.trim(),
        count: memory.count || 0,
        turn,
        quote,
        picture,
      };
      const next = clear
        ? await api(manual ? route : route + "/" + turn, undefined, "DELETE")
        : await api(
            route,
            auth ? { ...(offline ? {} : auth.payload()), message: msg } : msg,
          );
      remember(next);
      onSaved?.(next);
      setQ("");
      setPic("");
      edit("");
    } catch (e: any) {
      warn(e.message);
    } finally {
      pending.current = false;
      wait(false);
    }
  }
  const blocks = material?.blocks || [];
  return (
    <div className="mind">
      <div className="row">
        <h3>
          <Sparkles size={18} />
          {offline ? "课程提示" : "AI 讨论"}
        </h3>
        <small>讨论不随回答提交给教师</small>
      </div>
      {!!memory.count && (
        <details className="courseRef">
          <summary>本题记忆 · {memory.count} 轮</summary>
          <p>{labelDevices(memory.summary, names)}</p>
          {memory.issue && <p>待验证　{labelDevices(memory.issue, names)}</p>}
          {!!memory.sources?.length && (
            <p>本轮参考　{memory.sources.join("、")}</p>
          )}
          <Btn kind="text" disabled={working} onClick={() => send(true)}>
            清空本题记忆
          </Btn>
        </details>
      )}
      <div className="chatWindow" role="log" aria-label="本题讨论" ref={end}>
        {(memory.recent || []).map((v) => (
          <div key={v.n}>
            <p className="mine">{v.student}</p>
            <p>{labelDevices(v.coach, names)}</p>
          </div>
        ))}
        {!memory.count && !working && (
          <p>
            {offline
              ? "当前是免密钥示例，提供对应课程的验证提示。"
              : "说说你卡在哪一步。用“更正”开头可以重置本题讨论。"}
          </p>
        )}
      </div>
      {manual && (
        <details className="quotePick">
          <summary>
            {quote.trim() || picture
              ? "本轮将附带" +
                [quote.trim() && "文字", picture && "截图"]
                  .filter(Boolean)
                  .join("和") +
                "，请确认已脱敏"
              : "选择本次讨论附带的作品片段（可选）"}
          </summary>
          {blocks.filter((b) => b.text).length > 0 && (
            <select
              aria-label="插入作品原文"
              value=""
              disabled={working || busy}
              onChange={(e) => edit(e.target.value)}
            >
              <option value="">选择一段文字…</option>
              {blocks
                .filter((b) => b.text)
                .map((b) => (
                  <option key={b.id} value={b.text.slice(0, 2400)}>
                    {b.loc}　{b.text.slice(0, 45)}
                  </option>
                ))}
            </select>
          )}
          <textarea
            value={quote}
            disabled={working || busy}
            maxLength={2400}
            placeholder="确认脱敏后再发送文字"
            onChange={(e) => edit(e.target.value)}
          />
          {blocks.some((b) => b.img) && (
            <>
              <select
                aria-label="选择作品截图"
                value={picture}
                disabled={working || busy}
                onChange={(e) => setPic(e.target.value)}
              >
                <option value="">不发送图片</option>
                {blocks
                  .filter((b) => b.img)
                  .map((b) => (
                    <option key={b.id} value={b.img}>
                      材料 {b.id}　{b.loc}
                    </option>
                  ))}
              </select>
              {picture && (
                <img
                  alt="即将发送的预览图"
                  src={"/api/" + route.split("/talk")[0] + "/files/" + picture}
                />
              )}
            </>
          )}
        </details>
      )}
      <div className="chatInput">
        <input
          aria-label="向 AI 提问"
          placeholder={offline ? "输入疑问，查看课程提示…" : "向 AI 提问…"}
          maxLength={900}
          value={question}
          disabled={working || busy}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key !== "Enter" ||
              e.nativeEvent.isComposing ||
              e.keyCode === 229
            )
              return;
            e.preventDefault();
            if (!e.repeat) send();
          }}
        />
        <Btn
          kind="primary"
          aria-label="发送讨论"
          disabled={busy || working || !question.trim()}
          onClick={() => send()}
        >
          {working ? <LoaderCircle className="spin" /> : <Send />}
        </Btn>
      </div>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {!offline && (
        <small>
          发送将使用个人 API 额度，包含本题、
          {manual ? "所选片段" : "题目引用和你的作答"}与近期讨论摘要。
        </small>
      )}
    </div>
  );
}

export function TalkButton({ s, i, studio, busy, names }: any) {
  const [open, show] = useState(false);
  const [memory, save] = useState(s.discussions?.[i + 1]);
  const t = s.turns[i];
  if (!t.lesson || (!s.online && !s.scope?.length && s.level !== "引导练习"))
    return null;
  return (
    <>
      <Btn kind="text" disabled={busy} onClick={() => show(true)}>
        <MessagesSquare />
        {s.online ? "讨论本题" : "课程提示"}
      </Btn>
      {open && (
        <Modal
          title={"第 " + (i + 1) + " 题 · " + labelDevices(t.topic, names)}
          close={() => show(false)}
        >
          <p>{labelDevices(t.question, names)}</p>
          {s.overview?.paths?.[0]?.path?.length > 1 && (
            <small>
              可按工程代号追问，例如「{s.overview.paths[0].path[0]} 到{" "}
              {s.overview.paths[0].path.at(-1)} 经过哪些设备？」
            </small>
          )}
          <Discussion
            initial={memory}
            names={names}
            turn={i + 1}
            route={(studio?.prefix || "") + "runs/" + s.id + "/talk"}
            auth={studio?.auth}
            offline={!s.online}
            onSaved={save}
          />
        </Modal>
      )}
    </>
  );
}
