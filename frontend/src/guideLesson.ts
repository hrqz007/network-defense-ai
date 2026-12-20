import { networkLesson } from "./networkLesson";
import type { TopologyProject } from "./topologyEvidence";

// Follow-up references are scoped to the active packet, selection, cable and
// conversation. A freshly selected device is authoritative over older turns.
export function lessonFocus(
  project: TopologyProject,
  selected: string[],
  text: string,
  previous?: string,
) {
  const p = project.packet;
  if (!p || selected.length !== 1) return selected;
  const known = (id: string) => p.devices.some((d) => d.id === id);
  const named = [
    ...new Set(
      (
        text
          .toUpperCase()
          .match(/\b(?:SW|R|FW|AP|SRV|PC|WAN|DEV)[1-9]\d{0,2}\b/g) || []
      ).filter(known),
    ),
  ];
  const explicitOverview =
    /(?:讲解|介绍|概览|解读|梳理|回到|看一下|总结).{0,8}(?:全网|整网|整个网络|整个工程|这个网络|拓扑)/.test(
      text,
    );
  if (!named.length && explicitOverview) return ["*"];
  // A peer mentioned as part of a link question does not replace the selection.
  if (
    selected[0] !== "*" &&
    /这台|本机|对端|两端|之间|它和|它与|到达|上联|下联|连到|连着|连通|链路|接口|邻居/.test(
      text,
    )
  )
    return selected;
  if (named.length) return named.slice(0, 4);
  if (
    previous &&
    known(previous) &&
    /它|这台|该设备|这项|刚才|上面|这个配置|直接说|直接告诉|说简单|说人话|讲明白|为什么|为啥|那如果|做对|配对|影响|再解释/.test(
      text,
    )
  )
    return [previous];
  return selected;
}

// Projected prose is built exclusively from typed packet evidence. Never
// spread a Lesson here: device names, excerpts and port tables are local.
export function guideLesson(project: TopologyProject, ids: string[]) {
  if (
    !project.packet ||
    ids.length !== 1 ||
    (ids[0] !== "*" && !project.packet.devices.some((d) => d.id === ids[0]))
  )
    return "";
  const d = networkLesson(project, ids[0] === "*" ? undefined : ids[0]);
  const clean = (s: string) =>
    typeof s === "string" &&
    !/(?:\b\d{1,3}\.){3}\d{1,3}\b|[\r\n<>@]|(?:password|secret|pre-shared|username|aaa-server|community)\b/i.test(
      s,
    )
      ? s.slice(0, 240)
      : "";
  const out = {
    title: clean(d.title),
    role: clean(d.role),
    facts: d.facts.map(clean).filter(Boolean).slice(0, 8),
    why: clean(d.why),
    impact: clean(d.impact),
    checks: d.checks.map(clean).filter(Boolean).slice(0, 4),
  };
  while (
    JSON.stringify(out).length > 2390 &&
    (out.facts.length > 1 || out.checks.length)
  ) {
    if (out.facts.length > 3 || !out.checks.length) out.facts.pop();
    else out.checks.pop();
  }
  return JSON.stringify(out);
}
