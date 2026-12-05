import { resolveContextExplanation } from "./contextLookup";
import { safePersist } from "./storageHealth";
import { isReliableStudyTranslation } from "./vocabStudy";
import {
  applyReviewSchedule,
  normalizeReviewCard,
  normalizeReviewHistory,
  previewReviewSchedule,
  reviewSchedulerVersion,
  type LegacyReviewSnapshot,
  type ReviewCardSnapshot,
  type ReviewHistoryItem,
  type ReviewOutcome,
  type ReviewPreview
} from "./reviewScheduler";

export type SavedTerm = {
  id: string;
  bookId: string;
  bookTitle: string;
  contentVersion?: string;
  term: string;
  translation: string;
  dictionaryMeaning: string;
  entryKind: "word" | "phrase";
  partOfSpeech?: string;
  phonetic?: string;
  wordRoot?: string;
  wordForms?: string[];
  englishDefinition?: string;
  dictionaryExplanation?: string;
  chapter: number;
  chapterTitle: string;
  page: number;
  sectionId: string;
  blockId?: string;
  sourceText: string;
  sourceStart?: number;
  sourceEnd?: number;
  sourceOccurrence?: number;
  sourceTranslation?: string;
  contextMeaning?: string;
  contextExplanation?: string;
  contextCorrectionId?: string;
  exactSelection?: boolean;
  userMeaning?: string;
  aiSourceSentence?: string;
  exampleText?: string;
  exampleTranslation?: string;
  aiContextMeaning?: string;
  aiTranslation?: string;
  aiExplanation?: string;
  aiModel?: string;
  aiGeneratedAt?: string;
  savedAt: string;
  status: "new" | "learning" | "mastered";
  familiarity: number;
  reviewCount: number;
  lapseCount: number;
  correctStreak: number;
  lastReviewedAt?: string;
  nextReviewAt: string;
  intervalDays: number;
  easeFactor: number;
  schedulerVersion: string;
  reviewCard: ReviewCardSnapshot;
  reviewHistory: ReviewHistoryItem[];
  masteredAt?: string;
  sourceType: "manual" | "question";
  sourceBookId?: string;
  sourceQuestionId?: string;
  sourceExamId?: string;
  sourceDomain?: string;
  sourcePage?: number;
};

const storageKey = "six-sigma-study:vocab:v1";
const defaultBookId = "six-sigma-black-belt";
const defaultBookTitle = "六西格玛黑带教材";
const dayMs = 24 * 60 * 60 * 1000;
const minEaseFactor = 1.3;
const maxEaseFactor = 2.8;

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function toSafeNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function addDays(date: Date, days: number): string {
  return new Date(date.getTime() + days * dayMs).toISOString();
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeSourceType(value: unknown): "manual" | "question" {
  return value === "question" ? "question" : "manual";
}

function cleanSavedTerm(value: unknown): string {
  const term = typeof value === "string" ? value.trim() : "";
  if (!/[A-Za-z]/.test(term)) {
    return term;
  }
  return term.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "") || term;
}

function safeOffset(value: unknown, sourceText: string): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= sourceText.length
    ? value
    : undefined;
}

function inferredSourceStart(sourceText: string, term: string): number | undefined {
  const index = sourceText.toLocaleLowerCase().indexOf(term.toLocaleLowerCase());
  return index >= 0 ? index : undefined;
}

function inferredOccurrence(sourceText: string, term: string, sourceStart: number | undefined): number | undefined {
  if (sourceStart === undefined || !term) return undefined;
  const source = sourceText.toLocaleLowerCase();
  const target = term.toLocaleLowerCase();
  let count = 0;
  let cursor = 0;
  while (cursor < sourceStart) {
    const index = source.indexOf(target, cursor);
    if (index < 0 || index >= sourceStart) break;
    count += 1;
    cursor = index + Math.max(1, target.length);
  }
  return count;
}

function legacySnapshot(term: Pick<
  SavedTerm,
  "savedAt" | "lastReviewedAt" | "nextReviewAt" | "intervalDays" | "easeFactor" |
  "reviewCount" | "lapseCount" | "correctStreak"
>): LegacyReviewSnapshot {
  return {
    savedAt: term.savedAt,
    lastReviewedAt: term.lastReviewedAt,
    nextReviewAt: term.nextReviewAt,
    intervalDays: term.intervalDays,
    easeFactor: term.easeFactor,
    reviewCount: term.reviewCount,
    lapseCount: term.lapseCount,
    correctStreak: term.correctStreak
  };
}

function normalizeSavedTerm(item: Partial<SavedTerm>): SavedTerm {
  const savedAt = isIsoDate(item.savedAt) ? item.savedAt : new Date().toISOString();
  const status = item.status === "learning" || item.status === "mastered" ? item.status : "new";
  const correctStreak = toSafeNumber(item.correctStreak, status === "mastered" ? 3 : 0);
  const sourceType = normalizeSourceType(item.sourceType);
  const term = cleanSavedTerm(item.term);
  const dictionaryMeaning = item.dictionaryMeaning || item.translation || "待完善";
  const translation = dictionaryMeaning;
  const sourceText = item.sourceText ?? "";
  const exampleText = item.exampleText || sourceText;
  const storedExampleTranslation = item.exampleTranslation || item.sourceTranslation;
  const exampleTranslation = item.contextCorrectionId || sourceType === "question"
    ? storedExampleTranslation
    : isReliableStudyTranslation(exampleText, storedExampleTranslation)
      ? storedExampleTranslation
      : undefined;
  const storedSourceStart = safeOffset(item.sourceStart, sourceText);
  const storedSourceMatches = storedSourceStart !== undefined
    && sourceText.slice(storedSourceStart, storedSourceStart + term.length).toLocaleLowerCase() === term.toLocaleLowerCase();
  const sourceStart = storedSourceMatches ? storedSourceStart : inferredSourceStart(sourceText, term);
  const storedSourceEnd = safeOffset(item.sourceEnd, sourceText);
  const sourceEnd = storedSourceEnd !== undefined && sourceStart !== undefined && storedSourceEnd >= sourceStart
    ? storedSourceEnd
    : sourceStart === undefined ? undefined : Math.min(sourceText.length, sourceStart + term.length);
  const sourceOccurrence = sourceStart === undefined
    ? undefined
    : toSafeNumber(item.sourceOccurrence, inferredOccurrence(sourceText, term, sourceStart) ?? 0);
  const context = resolveContextExplanation({
    query: term,
    dictionaryTranslation: translation,
    sourceText,
    sourceTranslation: item.bookId?.startsWith("personal-") ? undefined : item.sourceTranslation,
    personal: item.bookId?.startsWith("personal-")
  });
  const contextMeaning = !item.contextMeaning || item.contextMeaning === translation
    ? context.meaning
    : item.contextMeaning;
  const reviewCount = toSafeNumber(item.reviewCount);
  const lapseCount = toSafeNumber(item.lapseCount);
  const lastReviewedAt = isIsoDate(item.lastReviewedAt) ? item.lastReviewedAt : undefined;
  const nextReviewAt = isIsoDate(item.nextReviewAt) ? item.nextReviewAt : savedAt;
  const intervalDays = Math.max(0, toSafeNumber(item.intervalDays));
  const easeFactor = clamp(toSafeNumber(item.easeFactor, 2.1), minEaseFactor, maxEaseFactor);
  const reviewLegacy: LegacyReviewSnapshot = {
    savedAt,
    lastReviewedAt,
    nextReviewAt,
    intervalDays,
    easeFactor,
    reviewCount,
    lapseCount,
    correctStreak
  };
  return {
    id: item.id ?? `term-${Date.now()}`,
    bookId: item.bookId || defaultBookId,
    bookTitle: item.bookTitle || defaultBookTitle,
    contentVersion: item.contentVersion,
    term,
    translation,
    dictionaryMeaning,
    entryKind: item.entryKind === "phrase" || term.trim().includes(" ") ? "phrase" : "word",
    partOfSpeech: item.partOfSpeech,
    phonetic: item.phonetic,
    wordRoot: item.wordRoot,
    wordForms: Array.isArray(item.wordForms) ? item.wordForms.filter((value): value is string => typeof value === "string") : undefined,
    englishDefinition: item.englishDefinition,
    dictionaryExplanation: item.dictionaryExplanation,
    chapter: item.chapter ?? 1,
    chapterTitle: item.chapterTitle ?? "Chapter 1: What is Six Sigma?",
    page: item.page ?? 1,
    sectionId: item.sectionId ?? "",
    blockId: item.blockId,
    sourceText,
    sourceStart,
    sourceEnd,
    sourceOccurrence,
    sourceTranslation: item.sourceTranslation,
    contextMeaning,
    contextExplanation: item.contextExplanation || context.explanation,
    contextCorrectionId: item.contextCorrectionId,
    userMeaning: typeof item.userMeaning === "string" ? item.userMeaning.trim() || undefined : undefined,
    exampleText,
    exampleTranslation,
    exactSelection: item.exactSelection === true || undefined,
    aiSourceSentence: typeof item.aiSourceSentence === "string" ? item.aiSourceSentence : undefined,
    aiContextMeaning: item.aiContextMeaning,
    aiTranslation: item.aiTranslation,
    aiExplanation: item.aiExplanation,
    aiModel: item.aiModel,
    aiGeneratedAt: isIsoDate(item.aiGeneratedAt) ? item.aiGeneratedAt : undefined,
    savedAt,
    status,
    familiarity: clamp(toSafeNumber(item.familiarity, status === "mastered" ? 85 : correctStreak * 18), 0, 100),
    reviewCount,
    lapseCount,
    correctStreak,
    lastReviewedAt,
    nextReviewAt,
    intervalDays,
    easeFactor,
    schedulerVersion: item.schedulerVersion || reviewSchedulerVersion,
    reviewCard: normalizeReviewCard(item.reviewCard, reviewLegacy),
    reviewHistory: normalizeReviewHistory(item.reviewHistory),
    masteredAt: isIsoDate(item.masteredAt) ? item.masteredAt : undefined,
    sourceType,
    sourceBookId: item.sourceBookId || (sourceType === "manual" ? item.bookId || defaultBookId : undefined),
    sourceQuestionId: item.sourceQuestionId,
    sourceExamId: item.sourceExamId,
    sourceDomain: item.sourceDomain,
    sourcePage: toSafeNumber(item.sourcePage, item.page)
  };
}

export function loadSavedTerms(): SavedTerm[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.flatMap((item): SavedTerm[] =>
      item && typeof item === "object" && !Array.isArray(item)
        ? [normalizeSavedTerm(item as Partial<SavedTerm>)]
        : []
    );
  } catch {
    return [];
  }
}

export function persistSavedTerms(terms: SavedTerm[]): boolean {
  return safePersist(() => {
    window.localStorage.setItem(storageKey, JSON.stringify(terms));
  }, "词本或复习记录保存失败，当前修改尚未保存。请备份后重试。");
}

export function isTermDue(term: SavedTerm, now = new Date()): boolean {
  return Date.parse(term.nextReviewAt) <= now.getTime();
}

export function createInitialTermReview(now = new Date()): Pick<
  SavedTerm,
  "schedulerVersion" | "reviewCard" | "reviewHistory"
> {
  const timestamp = now.toISOString();
  return {
    schedulerVersion: reviewSchedulerVersion,
    reviewCard: normalizeReviewCard(undefined, {
      savedAt: timestamp,
      nextReviewAt: timestamp,
      intervalDays: 0,
      easeFactor: 2.1,
      reviewCount: 0,
      lapseCount: 0,
      correctStreak: 0
    }),
    reviewHistory: []
  };
}

export function scheduleTermReview(
  term: SavedTerm,
  outcome: ReviewOutcome,
  now = new Date()
): SavedTerm {
  const scheduled = applyReviewSchedule(term.reviewCard, legacySnapshot(term), outcome, now);
  const intervalDays = Math.max(0, scheduled.card.scheduledDays);
  const easeFactor = clamp(1.3 + ((10 - scheduled.card.difficulty) / 9) * 1.5, minEaseFactor, maxEaseFactor);
  const reviewHistory = [...term.reviewHistory, scheduled.history].slice(-100);

  if (outcome === "again") {
    return {
      ...term,
      status: "learning",
      familiarity: clamp(term.familiarity - 18, 0, 100),
      reviewCount: term.reviewCount + 1,
      lapseCount: term.lapseCount + 1,
      correctStreak: 0,
      lastReviewedAt: now.toISOString(),
      intervalDays,
      easeFactor,
      nextReviewAt: scheduled.card.due,
      schedulerVersion: reviewSchedulerVersion,
      reviewCard: scheduled.card,
      reviewHistory
    };
  }

  if (outcome === "fuzzy") {
    return {
      ...term,
      status: "learning",
      familiarity: clamp(term.familiarity + 8, 0, 100),
      reviewCount: term.reviewCount + 1,
      correctStreak: Math.max(0, term.correctStreak),
      lastReviewedAt: now.toISOString(),
      intervalDays,
      easeFactor,
      nextReviewAt: scheduled.card.due,
      schedulerVersion: reviewSchedulerVersion,
      reviewCard: scheduled.card,
      reviewHistory
    };
  }

  const correctStreak = term.correctStreak + 1;
  const status = correctStreak >= 3 && scheduled.card.stability >= 7 ? "mastered" : "learning";
  return {
    ...term,
    status,
    familiarity: clamp(term.familiarity + (correctStreak >= 3 ? 16 : 14), 0, 100),
    reviewCount: term.reviewCount + 1,
    correctStreak,
    lastReviewedAt: now.toISOString(),
    intervalDays,
    easeFactor,
    nextReviewAt: scheduled.card.due,
    schedulerVersion: reviewSchedulerVersion,
    reviewCard: scheduled.card,
    reviewHistory,
    masteredAt: status === "mastered" ? term.masteredAt ?? now.toISOString() : term.masteredAt
  };
}

export function previewTermReview(term: SavedTerm, now = new Date()): Record<ReviewOutcome, ReviewPreview> {
  return previewReviewSchedule(term.reviewCard, legacySnapshot(term), now);
}

export function setTermStatus(term: SavedTerm, status: SavedTerm["status"], now = new Date()): SavedTerm {
  if (status === "mastered") {
    const nextReviewAt = addDays(now, 30);
    return {
      ...term,
      status,
      familiarity: Math.max(term.familiarity, 90),
      correctStreak: Math.max(term.correctStreak, 3),
      intervalDays: 30,
      nextReviewAt,
      reviewCard: {
        ...term.reviewCard,
        due: nextReviewAt,
        stability: Math.max(30, term.reviewCard.stability),
        scheduledDays: 30,
        state: 2,
        lastReview: now.toISOString()
      },
      masteredAt: term.masteredAt ?? now.toISOString()
    };
  }

  const nextReviewAt = now.toISOString();
  return {
    ...term,
    status,
    familiarity: status === "new" ? Math.min(term.familiarity, 20) : term.familiarity,
    correctStreak: status === "new" ? 0 : term.correctStreak,
    intervalDays: status === "new" ? 0 : term.intervalDays,
    nextReviewAt,
    reviewCard: status === "new" ? normalizeReviewCard(undefined, {
      savedAt: now.toISOString(),
      nextReviewAt,
      intervalDays: 0,
      easeFactor: 2.1,
      reviewCount: 0,
      lapseCount: 0,
      correctStreak: 0
    }) : term.reviewCard,
    masteredAt: status === "new" ? undefined : term.masteredAt
  };
}

function csvCell(value: string | number | undefined): string {
  const text = value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function savedTermsToCsv(terms: SavedTerm[]): string {
  const headers = [
    "term",
    "bookId",
    "bookTitle",
    "contentVersion",
    "translation",
    "dictionaryMeaning",
    "entryKind",
    "partOfSpeech",
    "phonetic",
    "wordRoot",
    "wordForms",
    "englishDefinition",
    "dictionaryExplanation",
    "status",
    "familiarity",
    "reviewCount",
    "lapseCount",
    "correctStreak",
    "intervalDays",
    "easeFactor",
    "schedulerVersion",
    "reviewStability",
    "reviewDifficulty",
    "reviewState",
    "reviewHistory",
    "nextReviewAt",
    "lastReviewedAt",
    "savedAt",
    "sourceType",
    "sourceBookId",
    "sourceQuestionId",
    "sourceExamId",
    "sourceDomain",
    "sourcePage",
    "chapter",
    "chapterTitle",
    "page",
    "sectionId",
    "blockId",
    "sourceText",
    "sourceStart",
    "sourceEnd",
    "sourceOccurrence",
    "sourceTranslation",
    "contextMeaning",
    "contextExplanation",
    "contextCorrectionId",
    "exampleText",
    "exampleTranslation",
    "userMeaning",
    "aiContextMeaning",
    "aiTranslation",
    "aiExplanation",
    "aiModel",
    "aiGeneratedAt"
  ];
  const rows = terms.map((term) => [
    term.term,
    term.bookId,
    term.bookTitle,
    term.contentVersion,
    term.translation,
    term.dictionaryMeaning,
    term.entryKind,
    term.partOfSpeech,
    term.phonetic,
    term.wordRoot,
    term.wordForms?.join("；"),
    term.englishDefinition,
    term.dictionaryExplanation,
    term.status,
    term.familiarity,
    term.reviewCount,
    term.lapseCount,
    term.correctStreak,
    term.intervalDays,
    term.easeFactor,
    term.schedulerVersion,
    term.reviewCard.stability,
    term.reviewCard.difficulty,
    term.reviewCard.state,
    JSON.stringify(term.reviewHistory),
    term.nextReviewAt,
    term.lastReviewedAt,
    term.savedAt,
    term.sourceType,
    term.sourceBookId,
    term.sourceQuestionId,
    term.sourceExamId,
    term.sourceDomain,
    term.sourcePage,
    term.chapter,
    term.chapterTitle,
    term.page,
    term.sectionId,
    term.blockId,
    term.sourceText,
    term.sourceStart,
    term.sourceEnd,
    term.sourceOccurrence,
    term.sourceTranslation,
    term.contextMeaning,
    term.contextExplanation,
    term.contextCorrectionId,
    term.exampleText,
    term.exampleTranslation,
    term.userMeaning,
    term.aiContextMeaning,
    term.aiTranslation,
    term.aiExplanation,
    term.aiModel,
    term.aiGeneratedAt
  ]);
  return [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}
