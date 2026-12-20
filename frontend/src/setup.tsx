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
import { openPacket, PacketSummary } from "./packetView";
import { TopologyWorkspace } from "./TopologyWorkspace";
import { ScopePicker } from "./courseScope";
import { AuditPreview } from "./auditPractice";
export const difficultyNotes = {
  入门: "先讲一个作用。例如，交换机怎样帮电脑打印？",
  基础应用: "说理由或做验证。例如，怎样确认打印成功？",
  提高: "只改变一个条件。例如，交换机断电会影响什么？",
};
const topologyDifficultyNotes = {
  入门: "根据相连的设备判断层级，或说一处接入用途。",
  基础应用: "说出判断层级或选择接入位置的一个理由。",
  提高: "假设一条上联断开，说明可能受影响的通信。",
};
export const initial = {
  difficulty: "入门",
  scope: [] as string[],
  mode: "generate",
  topic: "",
  text: "",
  level: "引导练习",
  limit: 5,
  pictures: [],
  packet: undefined,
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
    desc: "上传项目报告或粘贴方案",
  },
  {
    key: "image",
    icon: Network,
    name: "拓扑图答辩",
    desc: "导入 .pkt 工程或粘贴截图",
  },
];
export function reportPages(draft: any, online: boolean) {
  if (!online || draft.mode !== "document") return [];
  const locations = draft.pictures
    .filter((p) => p.selected)
    .map((p) => p.where);
  return locations.every((v) =>
    /^(?:第 \d+ (?:段|页)|表 \d+|幻灯片 \d+)(?: · (?:图|对象) \d+)*$/.test(v),
  )
    ? locations
    : [];
}
// A linked practice is resolved from its owner's saved audit by the server.
// Never mix a previous draft's text, image, or packet into this request.
export function practiceMaterials(draft, online: boolean) {
  if (draft.audit) return { audit_id: draft.audit.id };
  return {
    topic: draft.topic,
    text: draft.text,
    packet: draft.packet,
    figure_locations: reportPages(draft, online),
    images:
      online || draft.mode === "image"
        ? draft.pictures.filter((p) => p.selected).map((p) => p.url)
        : [],
  };
}

export function Setup({
  draft: d,
  edit,
  studio,
  start,
  busy,
  enlarge,
  settings,
  guides,
  changeAudit,
}: any) {
  const [waiting, loading] = useState(false),
    [hover, onHover] = useState(false),
    [error, tell] = useState("");
  const [expanded, expand] = useState(false);
  const setup = useRef<HTMLElement>(null);
  const builder = useRef<HTMLDivElement>(null);
  function showSetup() {
    setup.current?.scrollIntoView({ block: "start" });
    setup.current?.focus({ preventScroll: true });
  }
  function showTopology() {
    const map =
      builder.current?.parentElement?.querySelector<HTMLElement>(".tw");
    map?.scrollIntoView({ block: "start" });
    map
      ?.querySelector<HTMLButtonElement>(".twTop button")
      ?.focus({ preventScroll: true });
  }
  const input = useRef<HTMLInputElement>(null),
    last = useRef<any>({}),
    locked = useRef(false),
    mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const pic = d.mode === "image",
    doc = d.mode === "document",
    gen = d.mode === "generate",
    config = studio.config,
    ready = config.configured;
  const provider = studio.presets[config.provider],
    selected = d.pictures.filter((p) => p.selected),
    valid =
      !!d.audit?.id ||
      gen ||
      (doc && (d.text.trim() || selected.length)) ||
      (pic && (d.packet?.cables.length || selected.length));
  function set(x) {
    edit((v) => ({ ...v, ...x }));
    tell("");
  }
  function choose(mode) {
    if (waiting || busy) return;
    // Bring the material and the start control together after choosing a mode.
    const area = builder.current;
    (
      area?.closest(".webPractice")?.querySelector(".modeRow") ??
      document.getElementById("practiceSetup")
    )?.scrollIntoView({ block: "start" });
    if (mode === d.mode) return;
    last.current[d.mode] = d;
    edit({
      ...initial,
      ...last.current[mode],
      mode,
      level: d.level,
      difficulty: d.difficulty,
      limit: d.limit,
      scope: d.scope,
    });
    tell("");
  }
  async function attach(file: File, asPic = pic) {
    if (!file || locked.current) return;
    const isPacket = /\.pkt$/i.test(file.name);
    if (isPacket && !pic) {
      tell("请在「拓扑图答辩」中选择 .pkt 工程。");
      return;
    }
    if (/\.(pka|pkz|zip|rar)$/i.test(file.name)) {
      tell("请直接选择普通 .pkt 网络工程，不支持活动文件或压缩包。");
      return;
    }
    if (pic && (d.packet || (isPacket && d.pictures.length))) {
      tell("工程与截图请分开练习。先移除当前材料，再选择新文件。");
      return;
    }
    if (asPic && pic && d.pictures.length >= 3) {
      tell("已选择 3 张图，请先移除一张。");
      return;
    }
    tell("");
    locked.current = true;
    loading(true);
    try {
      if (isPacket) {
        if (d.text.length > 400)
          throw Error("工程说明最多 400 字，请精简后再导入。");
        const { packet, names, local, layout, auditMap } =
          await openPacket(file);
        if (!mounted.current) return;
        set({
          packet,
          auditMap,
          names,
          localConfig: local,
          layout,
          keepDeviceNames: false,
          filename: file.name,
        });
        return;
      }
      const form = new FormData();
      form.append("file", file, file.name || "截图.png");
      form.append("mode", asPic ? "image" : "document");
      const data = await api((studio.prefix || "") + "material", form);
      if (!mounted.current) return;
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
            difficulty: d.difficulty,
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
      if (e.defaultPrevented || d.audit || busy) return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest(".pgHome, .projectGuide, dialog")
      )
        return;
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
      {!d.audit && (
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
      )}
      <div className="pgrid builder" ref={builder}>
        {d.audit ? (
          <AuditPreview
            audit={d.audit}
            onRetain={(checked: boolean) =>
              set({ audit: { ...d.audit, keepDeviceNames: checked } })
            }
            busy={busy}
            change={changeAudit}
            reset={() =>
              edit({
                ...initial,
                difficulty: d.difficulty,
                level: d.level,
                limit: d.limit,
                scope: d.scope,
              })
            }
          />
        ) : (
          <section className="paper pedit">
            <div className="spread">
              <h2>
                {gen
                  ? "想练什么项目？"
                  : doc
                    ? "你的网络规划方案"
                    : "你的网络拓扑"}
              </h2>
              {gen ? (
                <Btn kind="text" onClick={guides}>
                  项目指南 <ChevronRight />
                </Btn>
              ) : (
                <small>
                  {pic ? "1 个工程或最多 3 张图" : "单份不超过 25 MB"}
                </small>
              )}
            </div>
            {studio.prefix && doc && (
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
                      {guide
                        ? guide.title + " · 准备思路"
                        : "AI 将怎样带你练习"}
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
                  aria-label={pic ? "选择 .pkt 工程或拓扑图" : "上传方案"}
                  accept={
                    pic
                      ? ".pkt,.png,.jpg,.jpeg,.webp"
                      : ".docx,.pdf,.pptx,.xlsx,.txt,.md,.markdown"
                  }
                  onChange={(e) => {
                    if (e.target.files?.[0]) attach(e.target.files[0]);
                  }}
                />
                {!d.filename && (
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
                        正在读取材料…
                      </>
                    ) : (
                      <>
                        {pic ? <ImagePlus /> : <FileUp />}
                        <b>
                          {pic
                            ? "选择或拖入 Packet Tracer 工程（.pkt）"
                            : "点击上传方案，或把文档拖到这里"}
                        </b>
                        <small>
                          {pic
                            ? "工程最大 8 MB · 也可上传 PNG、JPG、WebP 或按 Ctrl + V 粘贴截图"
                            : "PDF、Word、PPT、Excel、TXT、Markdown"}
                        </small>
                      </>
                    )}
                  </button>
                )}
                {pic && !d.packet && (
                  <p className="settingNote">
                    .pkt
                    由本机浏览器读取，原文件不上传。设备名、地址以代号参与分析。
                    {studio.prefix
                      ? "图片由课程服务器读取，请先脱敏。"
                      : "截图请先遮住个人信息。"}
                  </p>
                )}
                {d.filename && (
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
                          packet: undefined,
                          auditMap: undefined,
                          names: undefined,
                          layout: undefined,
                          keepDeviceNames: false,
                          localConfig: undefined,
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
                {doc && (
                  <div className="method">
                    <ScanLineIcon />
                    <div>
                      <b>从报告里的设计和测试出题</b>
                      <p>
                        系统会核对正文和地址表，区分设计计划与测试记录。请先检查姓名、学号和密码。要一起分析拓扑，请勾选已脱敏的总图。未勾选的图片不会发送给
                        AI。
                      </p>
                    </div>
                  </div>
                )}
                {d.pictures.length > 0 && (
                  <>
                    <div className="tagTitle">
                      {pic
                        ? "图像预览 · 点击放大"
                        : "可选图页 · 只发送勾选的图片，最多 3 张"}
                      {doc &&
                        d.count > d.pictures.length &&
                        "（共 " +
                          d.count +
                          " 张，优先展示 " +
                          d.pictures.length +
                          " 张）"}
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
                              label={p.tag ? p.tag + " · " + p.where : p.where}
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
                  <div className="notice">材料超过 22 万字，请分拆后上传。</div>
                )}
                {d.packet && (
                  <>
                    <div className="spread filePreview">
                      <b role="status">
                        {d.packet.devices.length} 台设备 ·{" "}
                        {d.packet.cables.length} 条线缆
                      </b>
                      <Btn onClick={showTopology}>
                        <Network /> 查看拓扑
                      </Btn>
                    </div>
                    <details className="packetSetupDetails">
                      <summary>工程摘要、设备名称与接线</summary>
                      <PacketSummary
                        packet={d.packet}
                        names={d.names}
                        local={d.localConfig}
                        keepDeviceNames={d.keepDeviceNames}
                        onRetain={(checked) =>
                          set({ keepDeviceNames: checked })
                        }
                      />
                    </details>
                  </>
                )}
                <label className="tagTitle">
                  {doc ? "方案正文 · 可以直接编辑或粘贴" : "补充说明（可选）"}
                  <textarea
                    className="inputNotes"
                    value={d.text}
                    rows={doc ? 5 : 2}
                    maxLength={d.packet ? 400 : doc ? 220000 : 32000}
                    onChange={(e) => set({ text: e.target.value })}
                    placeholder={
                      doc
                        ? "如不上传文件，可直接写下你的业务需求、设计选择和验证情况。"
                        : d.packet
                          ? "可补充业务用途，例如 PC1 用于门诊挂号。请勿输入姓名、账号或密码。"
                          : "例如，门诊电脑 — SW1 — SW2。请用不同编号区分设备。"
                    }
                  />
                </label>
                {pic && !d.packet && (
                  <div className="method">
                    <ScanLineIcon />
                    <div>
                      <b>先看设计是否合理，再模拟答辩</b>
                      <p>
                        沿着连线判断接入、汇聚和核心设备，再讨论设备接在哪里更合适。小网络可以合并层级。请遮住姓名、真实地址和账号信息。
                      </p>
                    </div>
                  </div>
                )}
              </>
            )}
            {error && (
              <div className="notice line" role="alert">
                <TriangleAlert />
                {error}
              </div>
            )}
            <button type="button" className="setupShortcut" onClick={showSetup}>
              <SlidersHorizontal />
              返回上方确认设置 <ChevronRight />
            </button>
          </section>
        )}
        <section
          className="paper options"
          aria-label="练习设置"
          tabIndex={-1}
          ref={setup}
        >
          <div className="spread setupHeading">
            <h2>
              <SlidersHorizontal /> 练习设置
            </h2>
            <button type="button" className="keyentry" onClick={settings}>
              <Settings2 /> AI 设置 <ChevronRight />
            </button>
          </div>
          <button
            type="button"
            className="setupToggle"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            <span>
              {d.difficulty} · {d.level} · {d.limit} 轮
              {studio.locked
                ? " · 教师指定"
                : d.scope.length
                  ? " · 自选范围"
                  : ""}
            </span>
            <b>
              {expanded ? "收起" : "调整"} <ChevronRight />
            </b>
          </button>
          <div className="actionArea">
            {d.packet && (
              <details className="packetSetupDetails">
                <summary>
                  {studio.prefix
                    ? "课程服务器保存工程摘要"
                    : "工程摘要保存在本机"}
                  ，不含原文件
                </summary>
                <small>
                  摘要含版本、设备代号及类型、线缆端口、配置要点、仿真结果和你的说明。原名和布局不会随摘要发送，默认仅保留在本标签页。复盘时可重选原工程。
                </small>
              </details>
            )}
            <small role="status">
              {waiting
                ? "正在读取材料…"
                : !valid
                  ? doc
                    ? "请先上传方案或粘贴正文。"
                    : d.packet
                      ? "没有可核对的有线连接，请换一个工程或用「方案答辩」说明无线设计。"
                      : "请先选择 .pkt 工程或上传拓扑图。"
                  : ready
                    ? "开始即同意向 " +
                      provider.name +
                      " 发送本次脱敏材料和回答" +
                      (selected.length
                        ? "（含 " + selected.length + " 张图）"
                        : "") +
                      (selected.length
                        ? "，密集图会附自动生成的局部索引，按服务商用量计费。"
                        : "，可能产生费用。")
                    : "AI 答辩需先配置个人 API Key。"}
            </small>
            <Btn
              kind="primary"
              disabled={waiting || busy || (ready && !valid)}
              onClick={() => start(true)}
            >
              {ready
                ? d.audit
                  ? "开始 AI 答辩"
                  : pic
                    ? "点评拓扑并开始答辩"
                    : gen
                      ? "生成项目并开始答辩"
                      : "开始 AI 答辩"
                : "配置 API Key"}{" "}
              <ArrowRight />
            </Btn>
            {d.audit && !studio.locked && (
              <Btn
                kind="text"
                disabled={busy || waiting || !valid}
                onClick={() => start(false)}
              >
                按点评自练（免密钥）
              </Btn>
            )}
            {!d.audit && !pic && (!studio.locked || studio.demo) && (
              <Btn
                kind="text"
                disabled={busy || waiting || !(gen || d.text.trim())}
                onClick={() => start(false)}
              >
                免密钥体验示例流程
              </Btn>
            )}
            {d.packet && (!studio.locked || studio.demo) && (
              <Btn
                kind="text"
                disabled={busy || waiting || !valid}
                onClick={() => start(false)}
              >
                按工程自练（免密钥）
              </Btn>
            )}
            {!d.audit &&
              pic &&
              !d.packet &&
              (!studio.locked || studio.demo) && (
                <>
                  <Btn
                    kind="text"
                    disabled={busy || waiting || !valid || !d.text.trim()}
                    onClick={() => start(false)}
                  >
                    看图自练（免密钥）
                  </Btn>
                  {valid && (
                    <small>
                      免密钥时只按文字练习。请在补充说明中每行写一条连接，如“门诊电脑
                      — SW1 — SW2”。
                    </small>
                  )}
                </>
              )}
          </div>
          <div
            className={
              expanded ? "setupPreferences expanded" : "setupPreferences"
            }
          >
            <div className="preferenceRow">
              <h3>问题难度</h3>
              <div
                className="seg difficultyChoices"
                role="group"
                aria-label="问题难度"
              >
                {Object.keys(difficultyNotes).map((v) => (
                  <button
                    key={v}
                    type="button"
                    disabled={waiting || busy}
                    aria-pressed={d.difficulty === v}
                    onClick={() => set({ difficulty: v })}
                    className={d.difficulty === v ? "on" : ""}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <p className="settingNote" aria-live="polite">
              {d.audit
                ? {
                    入门: "从自己的设计出发，说明一项技术有什么作用。",
                    基础应用: "解释一处设计理由，或说明怎样验证。",
                    提高: "结合多台设备，分析一个变化可能带来的影响。",
                  }[d.difficulty]
                : (pic ? topologyDifficultyNotes : difficultyNotes)[
                    d.difficulty
                  ]}
            </p>
            <div className="preferenceRow">
              <h3>答辩方式</h3>
              <div className="seg" role="group" aria-label="答辩方式">
                {["引导练习", "教室模拟"].map((v) => (
                  <button
                    key={v}
                    aria-pressed={d.level === v}
                    disabled={waiting || busy}
                    onClick={() => set({ level: v })}
                    className={d.level === v ? "on" : ""}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <p className="settingNote">
              {d.level === "引导练习"
                ? "每轮有反馈，可看提示或换个简单问法。"
                : "连续作答，结束后统一看反馈。"}
            </p>
            <ScopePicker
              curriculum={studio.curriculum}
              scope={d.scope}
              locked={!!studio.locked}
              set={(scope) => set({ scope })}
            />
            <div className="preferenceRow rounds">
              <h3>提问轮数</h3>
              {studio.locked ? (
                <div className="assignedRounds">教师指定 · {d.limit} 轮</div>
              ) : (
                <div
                  className="roundChoices"
                  role="group"
                  aria-label="提问轮数"
                >
                  {[3, 5, 8, 10].map((n) => (
                    <button
                      key={n}
                      aria-pressed={d.limit === n}
                      disabled={waiting || busy}
                      className={n === d.limit ? "on" : ""}
                      onClick={() => set({ limit: n })}
                    >
                      {n} 轮
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
      {d.packet && <TopologyWorkspace project={d} next="练习设置" />}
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
