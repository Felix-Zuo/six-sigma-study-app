import type { ReviewOutcome } from "./reviewScheduler";
import { safePersist } from "./storageHealth";

export const reviewSessionKey = "six-sigma-study:review-session:v1";

export type ReviewSession = {
  ids: string[];
  index: number;
  size: number;
  stage: "quiz" | "answer" | "complete";
  outcomes: Record<string, ReviewOutcome>;
  requeues: Record<string, number>;
  goal: number;
  selection: string;
  showOptions: boolean;
  pendingRating?: ReviewOutcome;
};

export function newReviewSession(ids: string[] = [], goal = 0): ReviewSession {
  return { ids, goal, index: 0, size: ids.length, stage: "quiz", outcomes: {}, requeues: {}, selection: "", showOptions: false };
}

function isRating(value: unknown): value is ReviewOutcome {
  return value === "again" || value === "fuzzy" || value === "remembered";
}

export function readReviewSession(validIds: Set<string>): ReviewSession {
  try {
    const raw = localStorage.getItem(reviewSessionKey);
    if (!raw) return newReviewSession();
    const s = JSON.parse(raw);
    if (!Array.isArray(s.ids) || !Number.isInteger(s.index) || s.index < 0 || s.index >= s.ids.length ||
      (s.stage !== "answer" && s.stage !== "quiz")) return newReviewSession();
    const valid = (id: unknown): id is string => typeof id === "string" && validIds.has(id);
    const remaining = s.ids.slice(s.index).filter(valid) as string[];
    if (!remaining.length) return newReviewSession();
    const seen = s.ids.slice(0, s.index).filter(valid) as string[];
    const ids = [...seen, ...remaining];
    const resumed = newReviewSession(ids, Number(s.goal) || 0);
    const currentUnchanged = remaining[0] === s.ids[s.index];
    resumed.size = new Set(ids).size;
    resumed.index = seen.length;
    resumed.outcomes = Object.fromEntries(Object.entries(s.outcomes || {}).filter(([id, value]) => valid(id) && isRating(value))) as Record<string, ReviewOutcome>;
    resumed.requeues = Object.fromEntries(Object.entries(s.requeues || {}).filter(([id, value]) => valid(id) && (value === 1 || value === 2))) as Record<string, number>;
    if (currentUnchanged) {
      resumed.stage = s.stage;
      resumed.selection = typeof s.selection === "string" ? s.selection : "";
      resumed.showOptions = s.showOptions === true;
      if (s.stage === "answer" && isRating(s.pendingRating)) resumed.pendingRating = s.pendingRating;
    }
    return resumed;
  } catch {
    return newReviewSession();
  }
}

export function persistReviewSession(s: ReviewSession) {
  return safePersist(() => {
    if (!s.ids.length || s.stage === "complete") localStorage.removeItem(reviewSessionKey);
    else localStorage.setItem(reviewSessionKey, JSON.stringify(s));
  }, "本轮复习进度未能保存，请保持页面打开并检查设备空间。");
}

export function nextReviewCard(session: ReviewSession, outcome: ReviewOutcome): ReviewSession {
  const id = session.ids[session.index];
  const repeat = Object.hasOwn(session.outcomes, id);
  const requeues = { ...session.requeues };
  const ids = [...session.ids];
  if ((!repeat && outcome !== "remembered") || (repeat && outcome === "again" && (requeues[id] || 0) < 2)) {
    ids.push(id);
    requeues[id] = (requeues[id] || 0) + 1;
  }
  const index = session.index + 1;
  return {
    ...session, ids, requeues, index, stage: index < ids.length ? "quiz" : "complete", pendingRating: undefined,
    outcomes: repeat ? session.outcomes : { ...session.outcomes, [id]: outcome }, selection: "", showOptions: false
  };
}
