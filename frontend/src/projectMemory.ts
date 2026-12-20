import { useEffect, useSyncExternalStore } from "react";
import { api } from "./core";

export type Activity = {
  key: string;
  kind: "audit" | "run" | "guide" | "note";
  summary: string;
  at: number;
  next?: string;
  source?: string;
  tags: string[];
  issues?: string[];
  topics?: string[];
  proofs?: number;
  done?: boolean;
  canPractice?: boolean;
  mode?: string;
  comparison?: { added: number; continued: number; missing: number };
};
export type StudyRow = {
  status:
    | "seen"
    | "help"
    | "new"
    | "guided"
    | "independent"
    | "understand"
    | "practice";
  at: number;
  helps: number;
  wins: number;
};
export type StudyLevel = "入门" | "基础应用" | "提高";
export type Folder = {
  learning?: {
    level: StudyLevel;
    entries: Record<string, StudyRow>;
    recent: string[];
  };
  studyEpoch?: number;
  id: string;
  epoch?: number;
  title: string;
  goal: string;
  updated: number;
  events: Activity[];
  earlier: string[];
};
type Book = {
  guestLevel?: StudyLevel;
  active: string;
  projects: Folder[];
  revision: number;
  error?: string;
};
const empty: Book = { active: "", projects: [], revision: -1 };
let pending = Promise.resolve();
let refreshing = Promise.resolve();
let book = empty,
  base = "",
  generation = 0;
const listeners = new Set<() => void>();
function publish(next: Book) {
  book = next;
  for (const fn of listeners) fn();
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function setGuestLevel(level: StudyLevel) {
  if (!book.active) publish({ ...book, guestLevel: level });
}
export function saveLearning(change: Record<string, string>) {
  const current = currentFolder(),
    ticket = generation;
  if (!current || !base) return Promise.resolve();
  const matches = () =>
    generation === ticket &&
    book.active === current.id &&
    currentFolder()?.epoch === current.epoch &&
    currentFolder()?.studyEpoch === current.studyEpoch;
  const persist = async () => {
    // A guide reply, audit or graded turn commits a new book revision.
    // Wait for that refresh before writing progress for the same action.
    await refreshing;
    for (let i = 0; i < 2 && matches(); i++) {
      if (
        change.token &&
        currentFolder()?.learning?.recent.includes(change.token)
      )
        return;
      if (
        change.result === "seen" &&
        currentFolder()?.learning?.entries[change.topic]
      )
        return;
      try {
        const next = await api(base, {
          op: "learn",
          id: current.id,
          revision: book.revision,
          learning: change,
        });
        if (matches() && next.revision >= book.revision) publish(next);
        return;
      } catch {
        if (!matches()) return;
        if (i === 0) await refreshBook();
        else publish({ ...book, error: "学习记录暂时没能保存，可继续练习。" });
      }
    }
  };
  pending = pending.then(persist, persist);
  return pending;
}
export function currentProjectId() {
  return book.active;
}
export function useProjectBook() {
  return useSyncExternalStore(subscribe, () => book, () => empty);
}
export function currentFolder(b: Book = book) {
  return b.projects.find((p) => p.id === b.active);
}
export function sourceProject(source?: string) {
  return source
    ? book.projects.find((p) => p.events.some((e) => e.source === source))?.id
    : undefined;
}
export function useProjects(owner: string, online: boolean) {
  useEffect(() => {
    const n = ++generation;
    base = online ? "prep/projects" : "projects";
    publish(empty);
    if (owner) void refreshBook(true);
    return () => {
      if (n === generation) {
        ++generation;
        base = "";
        publish(empty);
      }
    };
  }, [owner, online]);
}
export function refreshBook(initialize = false) {
  refreshing = fetchBook(initialize);
  return refreshing;
}
async function fetchBook(initialize: boolean) {
  if (!base) return;
  const ticket = generation;
  try {
    let next: Book = await api(base);
    if (ticket !== generation) return;
    if (initialize && next.revision === 0) {
      try {
        next = await api(base, {
          op: "create",
          revision: 0,
          title: "我的课程设计",
        });
      } catch {
        if (ticket !== generation) return;
        next = await api(base);
        if (!next.revision) throw Error("项目档案未创建，请刷新后重试。");
      }
    }
    if (ticket === generation && next.revision >= book.revision)
      publish(
        !next.active && !book.active
          ? { ...next, guestLevel: book.guestLevel }
          : next,
      );
  } catch (e: any) {
    if (ticket === generation)
      publish({ ...book, error: e.message || "项目档案暂时无法读取" });
  }
}
export function recordAudit(v: any) {
  if (v?.project_id) void refreshBook();
}
export async function changeBook(
  op: string,
  data: Record<string, string> = {},
) {
  const ticket = generation;
  await pending;
  if (ticket !== generation) return;
  if (!base || book.revision < 0) throw Error("档案尚未就绪，请刷新后重试。");
  try {
    const result = await api(base, {
      op,
      revision: book.revision,
      id: book.active,
      ...data,
    });
    if (ticket === generation && result.revision >= book.revision)
      publish(result);
  } catch (e) {
    if (ticket === generation) await refreshBook();
    throw e;
  }
}
