import { safePersist } from "./storageHealth";
import type { PassageQuote, PassageSegment } from "./readerPassage";

export type SavedFavorite = {
  id: string;
  bookId: string;
  bookTitle: string;
  chapter: number;
  chapterId?: string;
  chapterTitle: string;
  page: number;
  sectionId: string;
  blockId?: string;
  language?: "en" | "zh";
  quote?: PassageQuote;
  title: string;
  note?: string;
  savedAt: string;
  updatedAt: string;
};

const storageKey = "six-sigma-study:favorites:v1";
const defaultBookId = "six-sigma-black-belt";
const defaultBookTitle = "六西格玛黑带教材";

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function isPassageSegment(value: unknown): value is PassageSegment {
  if (!value || typeof value !== "object") return false;
  const part = value as Partial<PassageSegment>;
  return typeof part.sectionId === "string" && typeof part.blockId === "string" &&
    typeof part.exact === "string" && part.exact.length > 0 && typeof part.before === "string" && typeof part.after === "string" &&
    Number.isSafeInteger(part.start) && part.start! >= 0 && part.end === part.start! + part.exact.length &&
    (part.cell === undefined || Number.isSafeInteger(part.cell) && part.cell >= 0);
}

function normalizeFavorite(item: Partial<SavedFavorite>): SavedFavorite {
  const savedAt = isIsoDate(item.savedAt) ? item.savedAt : new Date().toISOString();
  return {
    id: item.id ?? `favorite-${Date.now()}`,
    bookId: item.bookId || defaultBookId,
    bookTitle: item.bookTitle || defaultBookTitle,
    chapter: item.chapter ?? 1,
    chapterId: typeof item.chapterId === "string" ? item.chapterId : undefined,
    chapterTitle: item.chapterTitle ?? "Chapter 1: What is Six Sigma?",
    page: item.page ?? 1,
    sectionId: item.sectionId ?? "",
    blockId: item.blockId,
    language: item.language === "en" || item.language === "zh" ? item.language : undefined,
    quote: item.quote && typeof item.quote.text === "string" && Array.isArray(item.quote.segments) &&
      item.quote.segments.length && item.quote.segments.every(isPassageSegment) ? item.quote : undefined,
    title: item.title || item.chapterTitle || "收藏位置",
    note: item.note,
    savedAt,
    updatedAt: isIsoDate(item.updatedAt) ? item.updatedAt : savedAt
  };
}

export function loadSavedFavorites(): SavedFavorite[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.flatMap((item): SavedFavorite[] =>
      item && typeof item === "object" && !Array.isArray(item)
        ? [normalizeFavorite(item as Partial<SavedFavorite>)]
        : []
    );
  } catch {
    return [];
  }
}

export function persistSavedFavorites(favorites: SavedFavorite[]): boolean {
  return safePersist(() => {
    window.localStorage.setItem(storageKey, JSON.stringify(favorites));
  }, "收藏保存失败，当前修改尚未保存。请备份后重试。");
}
