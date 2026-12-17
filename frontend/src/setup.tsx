import React, { useEffect, useState, useRef } from "react";
import {
  ArrowRight,
  ChevronRight,
  Shuffle,
  Compass,
  FileText,
  FileUp,
  ImagePlus,
  Images,
  Network,
  Sparkles,
  Lightbulb,
  Maximize2,
  BookOpenCheck,
  SlidersHorizontal,
  X,
  Settings2,
  CheckCircle2,
  ShieldCheck,
  UploadCloud,
  Presentation,
  School,
  ClipboardPaste,
  TriangleAlert,
  LoaderCircle,
} from "lucide-react";
import { api, Btn, Field, Pill } from "./core";
import { ScopePicker } from "./courseScope";
export const initial = {
  scope: [] as string[],
  mode: "generate",
  topic: "",
  text: "",
  level: "引导练习",
  limit: 5,
  pictures: [],
  filename: "",
  count: 0,
  cut: false,
};
const choices = [
  { key: "generate", icon: Sparkles, name: "AI 出项目", desc: "从零开始设计" },
  {
    key: "document",
    icon: FileText,
    name: "方案答辩",
    desc: "上传文档或粘贴文字",
  },
  {
    key: "image",
    icon: Network,
    name: "拓扑图答辩",
    desc: "粘贴截图，先点评再提问",
  },
];
export function Setup({
  draft: d,
  edit,
  studio,
  start,
  busy,
  enlarge,
  settings,
  guides,
}: any) {
  const [waiting, loading] = useState(false),
    [hover, onHover] = useState(false),
    [error, tell] = useState("");
  const input = useRef<HTMLInputElement>(null),
    last = useRef<any>({}),
    locked = useRef(false);
  const pic = d.mode === "image",
    doc = d.mode === "document",
    gen = d.mode === "generate",
    config = studio.config,
    ready = config.configured;
  const provider = studio.presets[config.provider],
    selected = d.pictures.filter((p) => p.selected),
    valid =
      gen ||
      (doc && (d.text.trim() || selected.length)) ||
      (pic && selected.length);
  function set(x) {
    edit((v) => ({ ...v, ...x }));
    tell("");
  }
  function choose(mode) {
    if (waiting || mode === d.mode) return;
    last.current[d.mode] = d;
    edit({
      ...initial,
      ...last.current[mode],
      mode,
      level: d.level,
      limit: d.limit,
      scope: d.scope,
    });
    tell("");
  }
  async function attach(file: File, asPic = pic) {
    if (!file || locked.current) return;
    if (asPic && pic && d.pictures.length >= 3) {
      tell("已选择 3 张图，请先移除一张。");
      return;
    }
    const form = new FormData();
    form.append("file", file, file.name || "截图.png");
    form.append("mode", asPic ? "image" : "document");
    tell("");
    locked.current = true;
    loading(true);
    try {
      const data = await api((studio.prefix || "") + "material", form);
      if (asPic) {
        const pics = [
          ...(pic ? d.pictures : []),
          ...data.previews.map((v) => ({
            ...v,
            where: file.name || "拓扑图",
            selected: true,
          })),
        ];
        if (!pic) {
          last.current[d.mode] = d;
          edit({
            ...initial,
            mode: "image",
            level: d.level,
            limit: d.limit,
            scope: d.scope,
            pictures: pics,
          });
        } else set({ pictures: pics });
      } else {
        set({
          filename: file.name,
          text: data.text,
          cut: data.cut,
          count: data.count,
          pictures: data.previews.map((p, i) => ({
            ...p,
            selected: !data.text && i === 0,
          })),
        });
      }
    } catch (e: any) {
      tell(e.message);
    } finally {
      loading(false);
      locked.current = false;
      if (input.current) input.current.value = "";
    }
  }
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const file = Array.from(e.clipboardData?.files || []).find((f) =>
        f.type.startsWith("image/"),
      );
      if (file) {
        e.preventDefault();
        attach(file, true);
      }
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  });
  const guide = studio.guides.find((g) => g.title === d.topic);
  return (
    <>
      <div className="modeRow">
        {choices.map(({ key, icon: I, name, desc }) => (
          <button
            disabled={waiting || busy}
            key={key}
            className={d.mode === key ? "on" : ""}
            aria-pressed={key === d.mode}
            onClick={() => choose(key)}
          >
            <span className="modeIcon">
              <I />
            </span>
            <span>
              <b>{name}</b>
              <small>{desc}</small>
            </span>
            {d.mode === key ? <CheckCircle2 className="chosen" /> : <i />}
          </button>
        ))}
      </div>
      <div className="pgrid builder">
        <section className="paper pedit">
          <div className="spread">
            <h2>
              {gen
                ? "想练什么项目？"
                : doc
                  ? "你的网络规划方案"
                  : "你的网络拓扑图"}
            </h2>
            {gen ? (
              <Btn kind="text" onClick={guides}>
                项目指南 <ChevronRight />
              </Btn>
            ) : (
              <small>{pic ? "每次最多 3 张" : "单份不超过 25 MB"}</small>
            )}
          </div>
          {studio.prefix && !gen && (
            <p className="settingNote">
              上传或粘贴图片后，课程服务器会先读取文件。请提前遮盖敏感信息。开始
              AI 练习后才向服务商发送选定内容。
            </p>
          )}
          {gen ? (
            <>
              <p>可以让 AI 自由出题，也可以写一个自己的题目或场景。</p>
              <textarea
                className="topicBox"
                value={d.topic}
                aria-label="自拟题目"
                maxLength={180}
                onChange={(e) => set({ topic: e.target.value })}
                placeholder="例如：设计一个两栋楼共用的校园网，要求教学区与办公区隔离。留空由 AI 自由出题。"
              />
              <div className="tagTitle">试试这些方向</div>
              <div className="line tagRow">
                {[3, 4, 2, 1, 8, 7]
                  .map((i) => studio.guides[i].title)
                  .map((v) => (
                    <button
                      key={v}
                      className={d.topic === v ? "selected" : ""}
                      onClick={() => set({ topic: v })}
                    >
                      {v}
                    </button>
                  ))}
                <button
                  className={"random " + (!d.topic ? "selected" : "")}
                  onClick={() => set({ topic: "" })}
                >
                  <Shuffle />
                  自由出题
                </button>
              </div>
              <div className="method">
                <Lightbulb />
                <div>
                  <b>
                    {guide ? guide.title + " · 准备思路" : "AI 将怎样带你练习"}
                  </b>
                  <p>
                    {guide
                      ? guide.steps[0]
                      : "先生成项目委托和验收目标，再问你如何设计。回答不充分时，AI 会围绕刚才的说法继续追问。"}
                  </p>
                </div>
              </div>
            </>
          ) : (
            <>
              <input
                ref={input}
                type="file"
                hidden
                aria-label={pic ? "上传拓扑图" : "上传方案"}
                accept={
                  pic
                    ? ".png,.jpg,.jpeg,.webp"
                    : ".docx,.pdf,.pptx,.xlsx,.txt,.md,.markdown"
                }
                onChange={(e) => {
                  if (e.target.files?.[0]) attach(e.target.files[0]);
                }}
              />
              {(!doc || !d.filename) && (
                <button
                  className={
                    "dropPractice " +
                    (hover ? "over " : "") +
                    (pic && d.pictures.length ? "short" : "")
                  }
                  onDragOver={(e) => {
                    e.preventDefault();
                    onHover(true);
                  }}
                  onDragLeave={() => onHover(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    onHover(false);
                    if (e.dataTransfer.files[0])
                      attach(e.dataTransfer.files[0]);
                  }}
                  onClick={() => input.current?.click()}
                  disabled={waiting || (pic && d.pictures.length >= 3)}
                >
                  {waiting ? (
                    <>
                      <LoaderCircle className="spin" />
                      {studio.prefix
                        ? "正在由课程服务器读取…"
                        : "正在本机读取…"}
                    </>
                  ) : (
                    <>
                      {pic ? <ImagePlus /> : <FileUp />}
                      <b>
                        {pic
                          ? "按 Ctrl + V 粘贴截图，或点击上传"
                          : "点击上传方案，或把文档拖到这里"}
                      </b>
                      <small>
                        {pic
                          ? "PNG、JPG、WebP · 也可拖入图片"
                          : "PDF、Word、PPT、Excel、TXT、Markdown"}
                      </small>
                    </>
                  )}
                </button>
              )}
              {doc && d.filename && (
                <div className="filebar spread">
                  <span>
                    <FileText /> {d.filename}
                  </span>
                  <Btn
                    kind="text"
                    onClick={() =>
                      set({
                        text: "",
                        filename: "",
                        pictures: [],
                        cut: false,
                        count: 0,
                      })
                    }
                  >
                    移除
                  </Btn>
                </div>
              )}
              {d.pictures.length > 0 && (
                <>
                  <div className="tagTitle">
                    {pic
                      ? "图像预览 · 点击放大"
                      : "可选图页 · 只发送勾选的图片，最多 3 张"}
                    {doc && d.count > d.pictures.length && "（显示前 10 张）"}
                  </div>
                  <div className={"thumbnails " + (pic ? "topology" : "")}>
                    {d.pictures.map((p, i) => (
                      <div
                        className={p.selected ? "thumb checked" : "thumb"}
                        key={i}
                      >
                        <button
                          className="previewPic"
                          title="放大查看"
                          onClick={() => enlarge(p.url)}
                        >
                          <img src={p.url} alt={"预览图 " + (i + 1)} />
                          <Maximize2 />
                        </button>
                        {pic ? (
                          <div className="spread">
                            <b>图 {i + 1}</b>
                            <Btn
                              kind="icon"
                              aria-label={"移除图 " + (i + 1)}
                              onClick={() =>
                                set({
                                  pictures: d.pictures.filter(
                                    (_, j) => i !== j,
                                  ),
                                })
                              }
                            >
                              <X />
                            </Btn>
                          </div>
                        ) : (
                          <Field
                            check
                            label={p.where}
                            value={p.selected}
                            disabled={!p.selected && selected.length >= 3}
                            onChange={(v) =>
                              set({
                                pictures: d.pictures.map((x, j) =>
                                  i === j ? { ...x, selected: v } : x,
                                ),
                              })
                            }
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
              {d.cut && (
                <div className="notice">
                  已提取前 32000
                  字，后续内容未包含。请在下方替换为本次答辩所需段落。
                </div>
              )}
              <label className="tagTitle">
                {doc ? "方案正文 · 可以直接编辑或粘贴" : "补充说明（可选）"}
                <textarea
                  className="inputNotes"
                  value={d.text}
                  rows={doc ? 5 : 2}
                  maxLength={32000}
                  onChange={(e) => set({ text: e.target.value })}
                  placeholder={
                    doc
                      ? "如不上传文件，可直接写下你的业务需求、设计选择和验证情况。"
                      : "例如：上方是核心层，左右两侧分别是教学楼和办公楼。请重点看上联设计。"
                  }
                />
              </label>
              {pic && (
                <div className="method">
                  <ScanLineIcon />
                  <div>
                    <b>先看设计是否合理，再模拟答辩</b>
                    <p>
                      会先识别设备分层、关键路径和潜在故障点，标出看不清的地方，再对照图中连接逐轮提问。请遮住姓名、真实地址和账号信息。
                    </p>
                  </div>
                </div>
              )}
            </>
          )}
          {error && (
            <div className="notice line">
              <TriangleAlert />
              {error}
            </div>
          )}
        </section>
        <section className="paper options">
          <h2>
            <SlidersHorizontal /> 练习设置
          </h2>
          <h3>答辩方式</h3>
          <div className="seg">
            {["引导练习", "教室模拟"].map((v) => (
              <button
                key={v}
                onClick={() => set({ level: v })}
                className={d.level === v ? "on" : ""}
              >
                {v}
              </button>
            ))}
          </div>
          <p className="settingNote">
            {d.level === "引导练习"
              ? "逐题反馈，可随时看提示，适合边学边练。"
              : "像课堂一样连续回答，结束后集中看反馈。"}
          </p>
          <ScopePicker
            curriculum={studio.curriculum}
            scope={d.scope}
            locked={!!studio.locked}
            set={(scope) => set({ scope })}
          />
          <h3>提问轮数{studio.locked ? " · 教师指定" : ""}</h3>
          <div className="roundChoices">
            {[3, 5, 8, 10].map((n) => (
              <button
                key={n}
                className={n === d.limit ? "on" : ""}
                disabled={!!studio.locked}
                onClick={() => set({ limit: n })}
              >
                {n} 轮
              </button>
            ))}
          </div>
          <button className="keyentry" onClick={settings}>
            <span className="line">
              <Settings2 />
              <b>AI 设置</b>
            </span>
            <span>
              {ready ? provider.name : "填写 API Key"} <ChevronRight />
            </span>
          </button>
          <div className="actionArea">
            <small>
              {ready
                ? "开始即同意向 " +
                  provider.name +
                  " 发送本次脱敏材料和回答" +
                  (selected.length
                    ? "（含 " + selected.length + " 张图）"
                    : "") +
                  "，可能产生费用。"
                : "默认使用 DeepSeek，选择服务商后只需填写自己的 API Key。"}
            </small>
            <Btn
              kind="primary"
              disabled={waiting || busy || !valid}
              onClick={() => start(true)}
            >
              {ready
                ? pic
                  ? "点评拓扑并开始答辩"
                  : gen
                    ? "生成项目并开始答辩"
                    : "开始 AI 答辩"
                : "配置 API Key 开始答辩"}{" "}
              <ArrowRight />
            </Btn>
            {!pic && (!studio.locked || studio.demo) && (
              <Btn
                kind="text"
                disabled={busy || waiting || !(gen || d.text.trim())}
                onClick={() => start(false)}
              >
                免密钥体验示例流程
              </Btn>
            )}
            {pic && !valid && (
              <small>请先粘贴一张拓扑图。识图需要外部视觉服务。</small>
            )}
          </div>
        </section>
      </div>
      <div className="privacy line">
        <ShieldCheck />{" "}
        {studio.prefix
          ? "练习保存在个人账户。只有主动提交教师任务时，任课教师才能看到所交内容。"
          : "个人练习仅保存在本机，不计入课程成绩。正式答辩在教室进行。"}
      </div>
    </>
  );
}
function ScanLineIcon() {
  return <Network />;
}
