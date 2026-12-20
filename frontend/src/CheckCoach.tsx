import { currentProjectId } from "./projectMemory";
import React, { useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Bot,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Terminal,
  BookOpen,
  RotateCcw,
} from "lucide-react";
import { noteLearning, useStudentLearning } from "./studentLearning";
import { useGuideQuestion, useMapJump } from "./ProjectGuide";
import { CopyScope, Clipboard } from "./RepairActions";
import { useTrialProject, useTrialState, trialKit } from "./useRepairTrial";
import { findingRemedy, reviewQuestion, type FindingLike } from "./RemedyPanel";
import { verification } from "./repairCommands";
import type { Design, Trial, Sample } from "./designTrials";
import type { RepairChoice } from "./repairTypes";
import "./checkCoach.css";

type Finding = Omit<
  FindingLike,
  "design" | "rule" | "ref" | "devices" | "title" | "level"
> & {
  ref: string;
  title: string;
  rule: string;
  devices: string[];
  level: string;
  impact?: string;
  deviceKinds?: Record<string, string>;
  design?: {
    verdict: string;
    device: string;
    role: string;
    headline: string;
    trialIndexes: number[];
    observations?: string[];
    chosenTrial?: number;
    chosenMetric?: Sample["kind"];
    basis: string;
    impact: string;
    steps: string[];
    acceptance: string;
  };
};
type Lesson = {
  title: string;
  meaning: string;
  simple: string;
  look: string;
  verify: string;
  trial?: Trial;
  metric?: Sample;
};
type Props = {
  v: any;
  label: (s: string) => string;
  priorities: Finding[][];
  evidence: (f: Finding) => void;
  recheck: () => void;
};
const units = {
  gateway: "网关",
  internal: "内网服务器",
  external: "外网服务器",
  http: "网页",
  pat: "地址转换",
};
const shortPort = (s?: string) =>
  (s || "").replace(/FastEthernet/gi, "Fa").replace(/GigabitEthernet/gi, "Gi");
function trialLesson(f: Finding, study?: Design): Lesson | undefined {
  const d = f.design;
  if (!d || !study) return;
  const host = d.device;
  if (d.verdict === "设计取舍")
    return {
      title: d.headline,
      meaning: d.impact,
      simple:
        "交换机有合适的空闲接口时，也可以直接接终端。能否正常使用，还要看地址和访问权限。",
      look: d.steps[0],
      verify: d.acceptance,
    };
  const cases = d.trialIndexes
    .map((i) => study.trials[i])
    .filter(
      (t) =>
        t?.state !== "unsupported" &&
        t?.metrics?.length &&
        t.device === host &&
        !(t.state === "partial" && t.reason?.startsWith("未观察到基线")),
    );
  // Keep a whole-device outage separate from losing one cable.
  const options = cases.flatMap((t) =>
    t.metrics
      .filter((m) => m.total > 0 && m.total > m.down)
      .map((m) => ({ t, m })),
  );
  // Older reports record their chosen sample in the first observation.
  const preferred = d.observations?.[0] || d.headline;
  const metricNames = {
    internal: "内网",
    external: "外网",
    gateway: "网关",
    http: "HTTP",
    pat: "PAT",
  };
  const weight = ({ t, m }: { t: Trial; m: Sample }) =>
    (d.chosenTrial != null && study.trials[d.chosenTrial] === t ? 512 : 0) +
    (d.chosenMetric === m.kind ? 256 : 0) +
    ((
      t.peer
        ? preferred.includes(t.device + "—" + t.peer + " ") ||
          preferred.endsWith(t.device + "—" + t.peer)
        : /整台|整机/.test(preferred)
    )
      ? 128
      : 0) +
    (preferred.includes(metricNames[m.kind]) ? 64 : 0) +
    (preferred.includes("通过 " + m.down + "/" + m.total + "，") ? 32 : 0) +
    (t.state === "tested" ? 16 : 0) +
    (["internal", "external"].includes(m.kind) ? 8 : 0) +
    (m.total - m.down) / m.total;
  const item = options.sort((a, b) => weight(b) - weight(a))[0];
  if (!item)
    return {
      title: d.headline,
      meaning: d.basis.split("。")[0] + "。",
      simple: "图上能找到第二条路，数据也得真的能从那条路到达对方并返回。",
      look: d.steps[0] || f.advice || "在拓扑上确认两端设备。",
      verify: d.acceptance,
    };
  const { t, m } = item;
  const lost = m.total - m.down;
  const what =
    m.kind === "http"
      ? lost + " 条网页访问测试没通过"
      : m.kind === "pat"
        ? lost + " 个地址转换测试没通过"
        : lost + " 台设备没能稳定联系到" + units[m.kind];
  const event = t.peer
    ? "断开 " + host + " 和 " + t.peer + " 之间的一根线"
    : "断开 " + host + " 的全部连线";
  const gateway = t.metrics.find((x) => x.kind === "gateway");
  const summary =
    d.verdict === "目标冲突"
      ? "这与报告承诺的故障切换目标有冲突。"
      : d.basis.includes("未提取到针对") && !t.peer
        ? "报告没有明确要求这台设备停机后也能继续提供服务。"
        : "这是仿真里的现象，还要在工程副本上核实。";
  const why =
    gateway?.total &&
    gateway.total === gateway.down &&
    ["external", "internal"].includes(m.kind)
      ? "网关就像本地网络的出口。测试时能到出口，仍有设备到不了服务器。"
      : "一根线断了，还可能从别的线绕行。整台设备停了，接在它上面的线就都用不上了。";
  return {
    title: event + "，" + what,
    meaning: summary + (t.state === "partial" ? "这次只模拟了部分情形。" : ""),
    simple: why,
    look: d.steps[0] || "在图上查看这条路径经过哪些设备。",
    verify: d.acceptance,
    trial: t,
    metric: m,
  };
}
export function describeCheck(f: Finding, study?: Design): Lesson {
  const observation = trialLesson(f, study);
  if (observation) return observation;
  const [id = "这台设备", peer] = f.devices;
  const printer = f.deviceKinds?.[id] === "打印机" || /^打印机/.test(f.title);
  const base: Lesson = {
    title: f.title,
    meaning: f.impact || f.advice || "这项结果还要对照实际工程。",
    simple: "先看受影响的是谁，再比较修改前后它能不能正常完成原来的任务。",
    look: f.advice || "打开原材料，找到这项记录。",
    verify: f.verify || "用同一台设备再试一次，比较修改前后的结果。",
  };
  const match = (re: RegExp) => re.test(f.rule + " " + f.title);
  if (f.rule === "IP-03")
    return {
      ...base,
      title: printer ? id + " 的网络地址需要调整" : id + " 的地址和网关对不上",
      meaning: printer
        ? "其他部门的电脑可能用不了这台打印机。"
        : "它可能可以联系附近的设备，却访问不了其他网段。",
      simple:
        "默认网关是离开本地网络的出口。设备要先能找到这个出口，才能联系其他网段。只改网关，可能还不够。",
      look: "对照地址规划表，找到这台设备的 IP 地址、子网掩码和默认网关。",
      verify: printer
        ? "在允许使用这台打印机的另一网段选一台电脑，先测试能否到达打印机。真实打印效果还要另外测试。"
        : "先确认这台设备能到自己的网关，再试着访问另一网段的设备。",
    };
  if (f.rule === "RT-07" && peer)
    return {
      ...base,
      title: id + " 和 " + peer + " 可能把数据来回转发",
      meaning: "遇到不知道怎么走的目的地址，两台设备可能都交给对方。",
      simple:
        "就像两个人互相让你去问对方。只有两台设备查完去同一地点的路线，都选中了对方，才会出现这种情况。",
      look: "选同一个目的地址，在两台设备的路由表中分别看它下一站交给谁。",
      verify:
        "用相同的目的地址再查两台设备，确认不再反复交给对方。再访问原先能打开的服务器，确认仍然可用。",
    };
  if (f.rule === "RT-09" && peer)
    return {
      ...base,
      title: id + " 和 " + peer + " 两端的接口地址不在同一网段",
      meaning: "线虽然连着，两端也可能无法直接交换数据。",
      simple:
        "一根线直接连接两个路由接口时，两头通常要属于同一个小网络，地址又不能完全一样。",
      look: "先在图上找到这根线，再对照它两端的接口地址和子网掩码。",
      verify:
        "分别从两端测试对面接口的地址，两个方向都要收到应答。再复测受影响的业务。",
    };
  const uplink = f.trial as { replies?: number[] } | undefined;
  if (
    f.rule === "FAULT-UPLINK" &&
    uplink?.replies &&
    uplink.replies[0] > uplink.replies[1]
  )
    return {
      ...base,
      title: id + " 的一条线断开后，到网关的应答变少了",
      meaning: "这段时间里，部分设备访问其他网段可能会受影响。",
      simple:
        "图上多接一根线，不能保证它会自动接替原来的线路。数据还得能沿备用线路来回传送。",
      look: "在拓扑上找到要测试的主线和备用线。先别拔线。",
      verify:
        "在副本里只断开被测的主线，用原来那几台设备再访问网关。接回后再测一次。",
    };
  if (f.rule === "GRAPH-cut")
    return {
      ...base,
      title: id + " 如果停机，哪些设备可能受影响？",
      meaning: "从图上看，有些设备可能只能经过它。要实际测试后才能确认。",
      simple: "假设这台设备的线全断了，看看电脑还有没有别的路可以通往服务器。",
    };
  if (f.rule === "JOINT-DIFF")
    return {
      ...base,
      meaning: "设计报告和工程里的设置对不上。先和组员确认最终用哪一版。",
      simple:
        "报告写的是计划，工程保存的是实际设置。两者有差异时，也可能是报告还没更新。",
    };
  if (match(/DHCP|helper|地址池|中继/i))
    return {
      ...base,
      simple:
        "DHCP 负责自动给电脑分配地址。服务器和电脑不在同一网段时，通常要有人把请求转给服务器，这叫中继。",
    };
  if (match(/HSRP|虚拟网关|standby/i))
    return {
      ...base,
      simple:
        "两台设备可以轮流负责同一个网关。电脑填的是它们共用的地址，这样换人接手时，电脑不用改设置。",
    };
  if (match(/Trunk|放行.*VLAN/i))
    return {
      ...base,
      simple:
        "Trunk 让多个分组共用一条线。某一组的数据要想通过，两端都得允许这一组。",
    };
  if (match(/聚合|LACP|EtherChannel/i))
    return {
      ...base,
      simple:
        "几根网线可以组成一条逻辑链路。光接上线还不够，两端都得把选好的线加入同一条通道。",
    };
  if (match(/出口|EGRESS|地址转换|NAT/i))
    return {
      ...base,
      simple:
        "内网电脑用私有地址上网时，出口通常要把它换成外网能用的地址。看得到外网连线，不代表已经完成了地址转换。",
    };
  if (match(/路由|ROUTE|OSPF|RIP/i))
    return {
      ...base,
      simple:
        "路由表记录去不同地方该走哪条路。写了路由协议的命令，还得看有没有学到目标网络的路线。",
    };
  return base;
}

export function studentChecks(
  rows: Finding[],
  priorities: Finding[][],
  limited: boolean,
) {
  const primary = priorities.flatMap((g) => g.slice(0, 1));
  if (limited) return primary;
  const unique = new Map<string, Finding>();
  const add = (f: Finding) => {
    if (!unique.has(f.ref)) unique.set(f.ref, f);
  };
  for (const f of primary.filter((f) => f.level === "问题")) add(f);
  for (const f of rows.filter((f) => f.design?.verdict === "目标冲突")) add(f);
  for (const f of primary.filter((f) => f.level === "风险")) add(f);
  for (const f of rows.filter(
    (f) => ["问题", "风险"].includes(f.level) || f.design,
  ))
    add(f);
  if (!unique.size) primary.forEach(add);
  return [...unique.values()];
}
function Numbers({ f, lesson }: { f: Finding; lesson: Lesson }) {
  const m = lesson.metric;
  const link = f.trial as
    | { kind?: string; total?: number; replies?: number[]; primary?: string }
    | undefined;
  const numbers = m
    ? [m.total, m.down, m.restored]
    : link?.kind === "uplink"
      ? link.replies
      : undefined;
  if (!numbers || numbers.length !== 3) return null;
  const title = m
    ? units[m.kind] +
      (m.target ? " " + m.target : "") +
      " · " +
      (m.kind === "http" || m.kind === "pat" ? "通过次数" : "测试通过的设备数")
    : "断开 " + shortPort(link?.primary) + " · 网关应答次数";
  return (
    <div className="ccNumbers">
      <small>工程副本仿真　{title}</small>
      <div>
        {["原来", "断开后", "接回后"].map((s, i) => (
          <span key={s}>
            {s}{" "}
            <strong className={numbers[i] < numbers[0] ? "ccLoss" : ""}>
              {numbers[i]}
            </strong>
          </span>
        ))}
      </div>
    </div>
  );
}
function Verified({
  choice,
  label,
  index,
  printer,
}: {
  choice: RepairChoice;
  label: Props["label"];
  index: number;
  printer: boolean;
}) {
  const host = choice.probe?.kind === "host" ? choice.probe : undefined;
  const block = choice.blocks[index];
  if (!host && !block) return null;
  return (
    <CopyScope>
      <div className="ccVerified remedyBox">
        {host ? (
          <div className="rmFields">
            <strong>
              {label(host.device)} ·{" "}
              {printer
                ? "在 Config 的网络接口里填地址和掩码，在全局设置里填网关。"
                : "打开 Desktop → IP Configuration，选 Static。"}
            </strong>
            {[
              ["IP 地址", host.ip],
              ["子网掩码", host.mask],
              ["默认网关", host.gateway],
            ].map(([field, value]) => (
              <div key={field}>
                <span>{field}</span>
                <Clipboard name={"复制 " + field} value={value}>
                  <code>{value}</code>
                </Clipboard>
              </div>
            ))}
            <small>
              先和小组的地址表确认没有占用或预留，再把三项一起填好。
            </small>
          </div>
        ) : (
          <div className="rmCode">
            <div className="rmCodeHead">
              <strong>
                <Terminal />
                {label(block.device)}
                {choice.blocks.length > 1
                  ? " · 第 " +
                    (index + 1) +
                    " / " +
                    choice.blocks.length +
                    " 台"
                  : ""}
              </strong>
              <Clipboard
                className="rmCopyConfig"
                name={"复制配置 " + label(block.device)}
                value={block.commands.join("\n") + "\n"}
              >
                复制配置
              </Clipboard>
            </div>
            <small>
              在工程副本双击这台设备，打开 CLI。看到 &gt; 后粘贴，若显示
              #，可跳过开头的 enable。遇到密码提示时请手动输入。
            </small>
            <pre>
              <code>{block.commands.join("\n")}</code>
            </pre>
          </div>
        )}
      </div>
    </CopyScope>
  );
}
function Walkthrough({
  v,
  label,
  recheck,
  evidence,
  f,
  lesson,
  next,
  last,
  index,
  total,
  level,
}: Omit<Props, "priorities"> & {
  f: Finding;
  lesson: Lesson;
  next: () => void;
  last: boolean;
  index: number;
  total: number;
  level: string;
}) {
  const [stage, setStage] = useState(0);
  const [deviceNo, setDeviceNo] = useState(0);
  const [simple, setSimple] = useState(false);
  const [selection, pick] = useState("");
  const [stuck, help] = useState(false);
  const locate = useMapJump(v.id),
    ask = useGuideQuestion(v.id);
  const source = useTrialProject(v);
  const plan = useMemo(
    () => findingRemedy({ ...v, packet: source.packet }, f),
    [v, source.packet, f],
  );
  const kit = useMemo(
    () => (plan ? trialKit(source, plan, selection) : undefined),
    [plan, source, selection],
  );
  const run = useTrialState(kit?.job, kit?.missing);
  const busy = run?.state === "running";
  const choice = run?.state === "passed" ? run.choice : undefined;
  const measured = run?.result?.metrics.find((m) => m.before !== m.after);
  const printer =
    f.deviceKinds?.[f.devices[0]] === "打印机" || /^打印机/.test(f.title);
  const checks =
    source.packet && plan ? verification(source.packet, plan, choice) : [];
  const selectionPending = kit?.choose && !selection;
  const wantCopy =
    !!choice && (choice.probe?.kind === "host" || choice.blocks.length > 0);
  const line = lesson.trial;
  const here = choice?.blocks[deviceNo]?.device;
  const defaultIds = line
    ? [line.device, ...(line.peer ? [line.peer] : [])]
    : f.devices;
  const available = new Set(source.packet?.devices?.map((d) => d.id));
  const ids = (stage === 2 && here ? [here] : defaultIds)
    .filter((x) => available.has(x))
    .slice(0, 5);
  const labelRef = useRef<HTMLHeadingElement>(null);
  const note = (action: "help" | "seen" | "guided") => {
    if (
      !v.project_id ||
      !currentProjectId() ||
      v.project_id === currentProjectId()
    )
      noteLearning(
        [f.design ? "备用线路" : "", f.title, f.evidence, f.advice].join(" "),
        action,
        [v.id, f.ref, stage].join("/"),
      );
  };
  const jump = (where: number, n = 0) => {
    setStage(where);
    setDeviceNo(n);
    help(false);
    requestAnimationFrame(() => {
      labelRef.current?.focus({ preventScroll: true });
      labelRef.current?.scrollIntoView({ block: "center" });
    });
  };
  const goBack = () => {
    if (stage === 2 && deviceNo > 0) jump(2, deviceNo - 1);
    else
      jump(
        stage - 1,
        stage === 3 ? Math.max(0, (choice?.blocks.length || 1) - 1) : 0,
      );
  };
  const question = (needHelp: boolean) => {
    if (!ask) return;
    note("help");
    const fquestion = reviewQuestion(f, defaultIds);
    ask(
      ids[0] || defaultIds[0],
      fquestion +
        (needHelp ? "我在第 " + stage + " 步卡住了。" : "") +
        "请说得简单一点，先带我做一个小操作。",
    );
  };
  const initial = level === "提高" ? f.title : lesson.title;
  const fail = run?.state === "blocked";
  const trialMessage =
    choice && measured
      ? "副本已试过这组改法。" +
        measured.label +
        "从 " +
        measured.before +
        "/" +
        measured.total +
        " 变为 " +
        measured.after +
        "/" +
        measured.total +
        "。原文件未改动。"
      : undefined;
  // Preserve local addresses in the explanation, without treating a device name as an IP.
  const supplied = f.evidence || "";
  const present =
    f.rule === "IP-03"
      ? supplied.match(
          /使用\s*(IP\d+|[\d.]+)\s*(?:N\d+|[\d.]+)\/(\d+)，网关\s*(IP\d+|[\d.]+)/,
        )
      : null;
  const currentAddress = present && label(present[1]);
  const currentGateway = present && label(present[3]);
  const where = shortPort(lesson.look);
  const goal = shortPort(lesson.verify);
  const title =
    stage === 0
      ? label(initial)
      : stage === 1
        ? source.packet
          ? "先找到要检查的位置"
          : "先找到报告里的这段话"
        : stage === 2
          ? busy
            ? "正在副本中试改"
            : wantCopy
              ? "把试过的改法用到副本里"
              : selectionPending
                ? "选择符合你们设计的方案"
                : "先核对，暂时别改配置"
          : "怎么知道问题解决了？";
  const finalDevice = !choice || deviceNo >= choice.blocks.length - 1;
  return (
    <section data-ref={f.ref} className="ccWalk" aria-label="一步一步检查工程">
      <div className="ccSide">
        <div className="ccKicker">
          {stage
            ? "第 " + stage + " 步 / 共 3 步"
            : index === 0
              ? "先看这一项"
              : "第 " + (index + 1) + " 项"}
          <span>
            {f.level === "待验证" ? "还不能判错" : f.design?.verdict || f.level}
          </span>
        </div>
        <h3 tabIndex={-1} ref={labelRef}>
          {title}
        </h3>
        <div aria-live="polite">
          {stage === 0 && (
            <>
              <p>{label(lesson.meaning)}</p>
              <Numbers {...{ f, lesson }} />
              {level !== "入门" && f.evidence && (
                <details open={level === "提高"}>
                  <summary>工程里的依据</summary>
                  <p>{label(f.evidence)}</p>
                </details>
              )}
            </>
          )}
          {stage === 1 && (
            <>
              {source.packet && (
                <p>在 Packet Tracer 里把工程另存一份。接下来只操作副本。</p>
              )}
              {line && (
                <p>
                  {line.peer
                    ? "找到 " +
                      label(line.device) +
                      " 的 " +
                      shortPort(line.port) +
                      " 接口，看看它是不是接到 " +
                      label(line.peer) +
                      "。"
                    : "在图上选中 " +
                      label(line.device) +
                      "，看它连接了哪些设备。"}{" "}
                  这一步不用拔线。
                </p>
              )}
              {line && !!lesson.metric?.path?.length && (
                <details>
                  <summary>断开前，数据经过哪些设备？</summary>
                  <p>{lesson.metric.path.map(label).join(" → ")}</p>
                  {locate && (
                    <button
                      type="button"
                      onClick={() => locate(lesson.metric!.path)}
                    >
                      在图上看这条路
                    </button>
                  )}
                </details>
              )}
              {!line && <p>{label(where)}</p>}
              {["RT-09", "RT-07", "JOINT-DIFF"].includes(f.rule) &&
                supplied && (
                  <p>
                    工程记录　{label(shortPort(supplied.split("。")[0]))}
                    {f.rule === "JOINT-DIFF" && (
                      <>
                        。
                        {label(
                          shortPort(supplied.split("。").slice(1).join("。")),
                        )}
                      </>
                    )}
                  </p>
                )}
              {present &&
                currentAddress?.includes(".") &&
                currentGateway?.includes(".") && (
                  <p>
                    工程里保存的地址是 {currentAddress}/{present[2]}，网关是{" "}
                    {currentGateway}
                    。请看配置窗口里的值，设备名称里的数字可能已经过时。
                  </p>
                )}

              {source.packet && f.rule === "IP-03" && (
                <p>
                  双击 {label(f.devices[0])}，
                  {printer
                    ? "打开 Config。在接口和全局设置中找到这三项。"
                    : "打开 Desktop → IP Configuration，看看现在填了什么。"}
                </p>
              )}
            </>
          )}
          {stage === 2 && (
            <>
              {kit?.choose && (
                <label className="ccSelect">
                  你们准备采用哪种设计？
                  <select
                    value={selection}
                    onChange={(e) => {
                      pick(e.target.value);
                      setDeviceNo(0);
                    }}
                  >
                    <option value="">先选择，再验证</option>
                    {kit.choices.map((c) => (
                      <option value={c.label} key={c.label}>
                        {label(c.label)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {selectionPending && (
                <p>请先对照小组方案。拿不准就先做检查，不要照抄修改。</p>
              )}
              {busy && (
                <p>
                  我会先在本机副本中执行，再测试原来的问题是否解决。请稍候。
                </p>
              )}
              {wantCopy && choice && (
                <>
                  {trialMessage && <p>{label(trialMessage)}</p>}
                  {!!choice.condition && (
                    <small>{label(choice.condition)}</small>
                  )}
                  <Verified
                    choice={choice}
                    label={label}
                    printer={printer}
                    index={deviceNo}
                  />
                </>
              )}
              {!wantCopy && !busy && !selectionPending && (
                <>
                  {source.packet && (
                    <small>
                      {fail
                        ? run.result?.reason || "还没验证这套改法。"
                        : "还没有通过验证的修改命令。"}
                    </small>
                  )}
                  <p>
                    {label(
                      line
                        ? where
                        : f.design?.steps?.[1] ||
                            f.advice ||
                            f.verify ||
                            "比较报告原文和工程中相应的设置。",
                    )}
                  </p>
                  {line && f.design?.steps?.[1] && (
                    <details>
                      <summary>下一处要核对哪里？</summary>
                      <p>{label(f.design.steps[1])}</p>
                    </details>
                  )}
                </>
              )}
            </>
          )}
          {stage === 3 && (
            <>
              <p>{label(goal)}</p>
              {choice?.probe?.kind === "host" && printer && (
                <div className="ccVerified remedyBox">
                  <CopyScope>
                    <div className="rmCommands">
                      <small>
                        在测试电脑打开 Desktop → Command
                        Prompt。收到打印机地址的正常应答才算能到达。超时或显示
                        unreachable 时请再检查。
                      </small>
                      <Clipboard
                        name="复制打印机连通性测试"
                        value={"ping " + choice.probe.ip + "\n"}
                      >
                        <code>ping {choice.probe.ip}</code>
                      </Clipboard>
                    </div>
                  </CopyScope>
                </div>
              )}
              <p>
                改完先保存副本，再选「修改后复查」上传新文件，比较两次结果。
              </p>
            </>
          )}
        </div>
        {(stage === 3 || (stage === 2 && !busy && !wantCopy)) &&
          !!checks.length && (
            <details>
              <summary>查看只读检查命令</summary>
              <div className="ccVerified remedyBox">
                <CopyScope>
                  <div className="rmCommands">
                    <small>
                      在对应设备的 CLI 中看到 # 后逐条执行。这里只查看，不修改。
                    </small>
                    {checks.map((x) => (
                      <div key={x.device}>
                        <b>{label(x.device)}</b>
                        {x.commands.map((c) => (
                          <Clipboard
                            key={c}
                            value={c + "\n"}
                            name={"复制只读命令 " + c + " · " + x.device}
                          >
                            <code>{c}</code>
                          </Clipboard>
                        ))}
                      </div>
                    ))}
                  </div>
                </CopyScope>
              </div>
            </details>
          )}
        {simple && <p className="ccHelp">{lesson.simple}</p>}
        {stuck && (
          <div className="ccHelp">
            先停在这一步。
            {ask && ids.length
              ? "把卡住的界面截个图，打开「问 AI」后粘贴进去。请先遮住账号等个人信息。"
              : "看下方工程依据，确认选中的是同一处配置。"}
            <button type="button" onClick={() => evidence(f)}>
              查看工程依据
            </button>
          </div>
        )}
      </div>
      <div className="ccSteps">
        {stage > 0 && (
          <button type="button" onClick={goBack}>
            <ChevronLeft />
            上一步
          </button>
        )}
        {stage === 0 ? (
          <button
            type="button"
            className="ccPrimary"
            onClick={() => {
              note("seen");
              jump(1);
            }}
          >
            {wantCopy || kit?.choices.length
              ? "带我一步一步改"
              : "带我一步一步查"}
            <ArrowRight />
          </button>
        ) : stage === 3 ? (
          <button type="button" className="ccPrimary" onClick={recheck}>
            <RotateCcw />
            修改后复查
          </button>
        ) : (
          <button
            type="button"
            className="ccPrimary"
            disabled={stage === 2 && busy}
            onClick={() => {
              if (stage === 2 && !finalDevice) jump(2, deviceNo + 1);
              else {
                if (stage === 2 && wantCopy) note("guided");
                jump(stage + 1);
              }
            }}
          >
            {stage === 1
              ? "下一步"
              : !finalDevice
                ? "下一台设备"
                : selectionPending
                  ? "先看验证方法"
                  : "怎么验证"}
            <ArrowRight />
          </button>
        )}
        {stage > 0 && (
          <button
            type="button"
            aria-pressed={stuck}
            onClick={() => {
              if (!stuck) note("help");
              help(!stuck);
            }}
          >
            我卡住了
          </button>
        )}
        {total > 1 && (stage === 3 || stage === 0) && (
          <button type="button" onClick={next}>
            {last ? "回到第一项" : "看下一项"}
            <ChevronRight />
          </button>
        )}
      </div>
      <div className="ccTools">
        <button
          type="button"
          aria-expanded={simple}
          onClick={() => {
            if (!simple) note("help");
            setSimple(!simple);
          }}
        >
          <BookOpen />
          {simple ? "收起解释" : "说简单一点"}
        </button>
        {!!ids.length && locate && (
          <button type="button" onClick={() => locate(ids)}>
            <MapPin />
            在图上看
          </button>
        )}
        {!!ids.length && ask && (
          <button type="button" onClick={() => question(stuck)}>
            <Bot />问 AI
          </button>
        )}
        <button type="button" onClick={() => evidence(f)}>
          看依据
        </button>
      </div>
    </section>
  );
}

export function CheckCoach(props: Props) {
  const { v, priorities } = props;
  const { level } = useStudentLearning();
  const choices = useMemo(
    () => studentChecks(v.findings, priorities, !!v.focus?.length),
    [v, priorities],
  );
  const [ref, select] = useState("");
  const wrap = useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const show = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (
        !v.id ||
        detail?.id !== v.id ||
        !choices.some((f) => f.ref === detail.ref)
      )
        return;
      select(detail.ref);
      requestAnimationFrame(() =>
        wrap.current?.scrollIntoView({ block: "center" }),
      );
    };
    window.addEventListener("nda-check-guide", show);
    return () => window.removeEventListener("nda-check-guide", show);
  }, [v.id, choices]);
  const index = Math.max(
    0,
    choices.findIndex((f) => f.ref === ref),
  );
  const current = choices[index];
  if (!current)
    return (
      <div className="ccEmpty">
        当前范围内没有找到需要优先处理的项目。请再用实际设备验证你们最重要的一项业务。
      </div>
    );
  return (
    <div className="ccCoach" ref={wrap}>
      {choices.length > 1 && (
        <label className="ccPicker">
          换个问题
          <select
            aria-label="选择要检查的问题"
            value={current.ref}
            onChange={(e) => select(e.target.value)}
          >
            {choices.map((f, i) => (
              <option value={f.ref} key={f.ref}>
                {i + 1}. {props.label(describeCheck(f, v.design).title)}
              </option>
            ))}
          </select>
        </label>
      )}
      <Walkthrough
        key={v.id + "/" + current.ref}
        {...props}
        level={level}
        f={current}
        index={index}
        total={choices.length}
        last={index === choices.length - 1}
        lesson={describeCheck(current, v.design)}
        next={() => select(choices[(index + 1) % choices.length].ref)}
      />
    </div>
  );
}
