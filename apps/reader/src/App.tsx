import { useStudyConversation } from "./components/useStudyConversation";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { App as CapacitorApp } from "@capacitor/app";
import { MessageCircle, Library, Search } from "lucide-react";
import { WebPushSettings } from "./components/WebPushSettings";
import { completePushHandoff } from "./lib/pushHandoff";
import { getSavedConnection } from "./lib/appUpdates";
import { StudyHome, StudyChat, PersonalLibraryView, MemoryManager, type LibraryBrowseState } from "./components/PersonalWorkspace";
import { personalReadingParts, personalReadingLabel, personalReadingOutline } from "./lib/personalReading";
import "./components/ReaderExperience.css";
import { ReaderInkTool, cancelReaderInk } from "./components/ReaderInkTool";
import { DailyLearning, dailyLearningCancelOpenEvent, type DailyLearningRequest } from "./components/DailyLearning";
import { parseDailyReminderLink } from "./lib/dailyReminders";
import { parseBackgroundDeliveryLink } from "./lib/nativeBackgroundSync";
import { CloudLibraryPanel } from "./components/CloudLibraryPanel";
import { UpdateCenter } from "./components/UpdateCenter";
import { DailyReminderSettings } from "./components/DailyReminderSettings";
import { LearningActivityPanel } from "./components/LearningActivityPanel";
import { SERVICE_URL, startPersonalLibraryAutoSync } from "./lib/personalSync";
import { captureLearningVocabulary, reportLearningActivityError, startReadingContactTracker, vocabularyStorageReadable } from "./lib/learningActivity";
import { startLearningActivitySync } from "./lib/learningActivitySync";
import { startDailyLearningAutoSync } from "./lib/dailyLearningSync";
import { bundledAppVersion, getAvailableAppUpdate } from "./lib/appUpdates";
import { listPersonalMaterials, materialToBookManifest, materialToManual, personalLibraryChangedEvent, type PersonalMaterial } from "./lib/personalLibrary";
import { findPhraseCardAtRange, findPhraseCardRanges, type PhraseCardRange } from "./lib/phraseCards";
import { usePassageUnderlines } from "./lib/usePassageUnderlines";
import { PhraseUsage } from "./components/PhraseUsage";
import {
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  Check,
  ClipboardCheck,
  Download,
  Eye,
  Home,
  KeyRound,
  Languages,
  ListTree,
  ListChecks,
  NotebookPen,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Target,
  Timer,
  UserRound,
  Volume2
} from "lucide-react";
import { normalizeLookup, tokenizeEnglish, type Token } from "./lib/tokenize";
import {
  sentenceAtOffset,
  compactStudyExample,
  compactStudyTranslation,
  isReliableStudyTranslation,
  resolveDictionaryTarget,
  type StudyExample
} from "./lib/vocabStudy";
import {
  resolveContextExplanation,
  type ContextBlockGloss,
  type ContextExplanation
} from "./lib/contextLookup";
import {
  createInitialTermReview,
  isTermDue,
  loadSavedTerms,
  persistSavedTerms,
  previewTermReview,
  savedTermsToCsv,
  scheduleTermReview,
  type SavedTerm
} from "./lib/vocabStore";
import { sentenceOccurrence, contextWithSavedMeaning, findSavedTerm, matchesSavedContext, savedAiMeaning, savedPhraseAtOffset } from "./lib/savedMeaning";
import { type ReviewOutcome } from "./lib/reviewScheduler";
import { newReviewSession, nextReviewCard, persistReviewSession, readReviewSession, reviewSessionKey } from "./lib/reviewSession";
import "./components/ReviewSession.css";
import { loadReaderPosition, loadReaderPositions, persistReaderPosition, type ReaderPosition, type ReaderPositionMap } from "./lib/readerPositionStore";
import { loadSavedNotes, persistSavedNotes, type SavedNote } from "./lib/noteStore";
import { capturePassage, expandPassage, resolvePassageRanges, samePassage, type PassageQuote } from "./lib/readerPassage";
import "./components/PassageActions.css";
import "./components/LookupPaper.css";
import { MeaningEditor } from "./components/MeaningEditor";
import { excerptContext, readRevision, readingRevisionId, sameExcerpt, writeRevision } from "./lib/translationScope";
import { loadSavedFavorites, persistSavedFavorites, type SavedFavorite } from "./lib/favoriteStore";
import {
  loadDailyStats,
  normalizeDailyStats,
  persistDailyStats,
  recordDailyReviewCompletion,
  updateDailyBaseGoal,
  type DailyStudyStats
} from "./lib/streakStore";
import {
  loadExamResults,
  loadQuestionProgress,
  loadUserQuestionBank,
  markQuestionSeen,
  normalizeQuestionBank,
  persistExamResults,
  persistQuestionProgress,
  persistUserQuestionBank,
  progressForQuestion,
  recordQuestionAnswer,
  toggleQuestionFavorite,
  type ExamResult,
  type QuestionBankPayload,
  type QuestionDifficulty,
  type QuestionItem,
  type QuestionProgress
} from "./lib/questionBank";
import { publicQuestionBank } from "./data/publicQuestionBank";
import { speakEnglish } from "./lib/nativeTts";
import {
  acceptedCorrectionExport,
  clearContextCorrectionBundle,
  contextFromCorrection,
  createProposedCorrection,
  findAcceptedCorrection,
  findSimilarCorrection,
  loadContextCorrectionBundle,
  persistContextCorrectionBundle,
  setCorrectionStatus,
  upsertCorrection,
  type ContextCorrectionBundle,
  type ContextCorrectionRecord
} from "./lib/contextCorrectionStore";
import {
  analyzeContextWithDeepSeek,
  clearDeepSeekApiKey,
  deepSeekPromptVersion,
  explainQuestionWithDeepSeek,
  explainReadingWithDeepSeek,
  getDeepSeekKeyStatus,
  saveDeepSeekApiKey,
  testDeepSeekConnection,
  type DeepSeekKeyStatus,
  type DeepSeekQuestionInput,
  type DeepSeekReadingInput,
  type QuestionAssistResult,
  type ReadingAssistResult
} from "./lib/deepSeekAssistant";
import {
  chapterProgressStorageKey,
  isChapterCompleted,
  loadChapterProgress,
  persistChapterProgress,
  setChapterCompleted,
  type ChapterProgressMap
} from "./lib/chapterProgressStore";
import {
  aiStudyCacheStorageKey,
  clearAiStudyCache,
  createAiStudyCacheId,
  findAiStudyCache,
  persistAiStudyCache
} from "./lib/aiStudyCache";
type Language = "en" | "zh";
type ThemeMode = "light" | "dark";
type TextScale = "standard" | "large" | "xlarge";
type AppView = "splash" | "home" | "library" | "chat" | "reader" | "vocab" | "questions" | "notes" | "favorites" | "settings";
const mainNavOrder: readonly AppView[] = ["home", "library", "chat", "vocab", "settings"];
type LocalizedText = Record<Language, string>;
type QuestionMode = "home" | "browse" | "practice" | "wrong" | "favorite" | "exam";
type QuestionFilter = "all" | string;
type DifficultyFilter = "all" | QuestionDifficulty;

type ContentBlock = {
  id: string;
  kind: "paragraph" | "listItem" | "table" | "termNote" | "heading" | "image";
  page?: number;
  text?: string;
  rows?: string[][];
  assetId?: string;
  src?: string;
  width?: number;
  height?: number;
  alt?: string;
};

type LessonSection = {
  id: string;
  level: number;
  page: number;
  title: LocalizedText;
  content: Record<Language, ContentBlock[]>;
};

type Lesson = {
  id: string;
  chapter: number;
  pageStart: number;
  pageEnd: number;
  title: LocalizedText;
  sections: LessonSection[];
  assets?: {
    id: string;
    type: "figure" | "table-image" | "formula-image";
    path: string;
    page: number;
    width?: number;
    height?: number;
  }[];
};

type TermEntry = {
  term: string;
  translation: string;
  partOfSpeech?: string;
  phonetic?: string;
  wordRoot?: string;
  wordForms?: string[];
  englishDefinition?: string;
  explanation: string;
  lookupKeys: string[];
  isSixSigmaTerm?: boolean;
};

type BookManifest = {
  bookId: string;
  title: LocalizedText;
  subtitle?: LocalizedText;
  languagePair: Language[];
  cover?: string;
  coverImage?: string;
  domainLabel?: string;
  contentPath: string;
  pageCount: number;
  chapterCount: number;
  assetCount: number;
  source: string;
  licenseNotice: LocalizedText;
};

type CatalogData = {
  version: string;
  defaultBookId: string;
  books: BookManifest[];
};

type ManualData = {
  manual: string;
  bookId?: string;
  title?: LocalizedText;
  subtitle?: LocalizedText;
  domainLabel?: string;
  source?: string;
  licenseNotice?: LocalizedText;
  version: string;
  pageCount: number;
  chapters: Lesson[];
  dictionary: TermEntry[];
  contextGlossesVersion?: string;
  contextGlosses?: Record<string, ContextBlockGloss>;
};

type ActiveLookup = {
  userMeaning?: string;
  exactSelection?: boolean;
  phraseCard?: PersonalMaterial["terms"][number];
  query: string;
  entry: TermEntry;
  entryKind: "word" | "phrase";
  page: number;
  sectionId: string;
  blockId?: string;
  sourceText: string;
  sourceStart?: number;
  sourceEnd?: number;
  sourceOccurrence?: number;
  sourceTranslation?: string;
  context: ContextExplanation;
  baseContext: ContextExplanation;
  questionSource?: {
    questionId: string;
    examId: string;
    domain: string;
    chapterId: string;
    page: number;
    sourceRef: string;
  };
};

type AiLookupState = {
  lookupId: string;
  status: "idle" | "checking" | "ready" | "accepted" | "error";
  correction?: ContextCorrectionRecord;
  similar?: { correction: ContextCorrectionRecord; similarity: number };
  message?: string;
  usage?: { promptTokens: number; completionTokens: number };
};

type AiAssistBase = {
  cacheId: string;
  sourceLabel: string;
  status: "needs-key" | "loading" | "ready" | "error" | "available";
  message?: string;
  model?: string;
  fromCache?: boolean;
  usage?: { promptTokens: number; completionTokens: number };
};

type ActiveAiAssist =
  | (AiAssistBase & {
      kind: "reading";
      input: DeepSeekReadingInput;
      excerpt: string;
      supplied?: string;
      userTranslation?: string;
      revisionId: string;
      moreTranslationExists: boolean;
      result?: ReadingAssistResult;
    })
  | (AiAssistBase & {
      kind: "question";
      input: DeepSeekQuestionInput;
      questionId: string;
      correctAnswer: string[];
      result?: QuestionAssistResult;
    });

type ReadingAiAssist = Extract<ActiveAiAssist, { kind: "reading" }>;
type QuestionAiAssist = Extract<ActiveAiAssist, { kind: "question" }>;

type SelectedPhrase = {
  quote: PassageQuote;
  text: string;
  page: number;
  sectionId: string;
  blockId?: string;
  sourceText: string;
  sourceStart?: number;
  sourceEnd?: number;
  canLookup: boolean;
};

type OverlayName = "lookup" | "ai" | "toc" | "vocab" | "notes";
type VocabFilter = "due" | "all";
type BookFilter = "all" | string;
type VocabSort = "recent" | "due" | "page";
type VocabPageMode = "plan" | "library";
type VocabCollectionFilter = "all" | "manual" | "question" | "mastered";

type FlashAiStatus = "idle" | "loading" | "ready" | "error";
type FlashQuizOption = {
  value: string;
  label: string;
};
type NotesSort = "updated" | "page";
type FavoritesSort = "recent" | "page";
type SourceAnchor = {
  quote?: PassageQuote;
  bookId: string;
  chapterId?: string;
  page: number;
  sectionId: string;
  blockId?: string;
  language?: Language;
  sourceStart?: number;
  sourceEnd?: number;
};
type ReaderDestination = { bookId: string; position: ReaderPosition; source?: SourceAnchor; contents?: boolean };
type LookupTextHandler = (
  text: string,
  page: number,
  sectionId: string,
  blockId: string | undefined,
  sourceText: string,
  sourceStart?: number,
  sourceEnd?: number
) => void;
type TocSearchResult =
  | { kind: "chapter"; chapter: Lesson }
  | { kind: "section"; chapter: Lesson; section: LessonSection }
  | { kind: "page"; chapter: Lesson; section: LessonSection; page: number; blockId: string };
type PendingLanguageScroll = {
  sectionId: string;
  blockId?: string;
  page?: number;
  blockIndex: number;
  sourceBlockCount: number;
  blockOffsetRatio: number;
  sectionOffsetRatio: number;
};
type PageGroup = {
  page: number;
  sectionId: string;
  blockId?: string;
  count: number;
};

const defaultBookId = "six-sigma-black-belt";
const defaultBookTitle = "六西格玛黑带教材";
const productVersionLabel = "Beta " + bundledAppVersion.version.split("-")[0];
const productVersionId = bundledAppVersion.version;
const githubProfileUrl = "https://github.com/Felix-Zuo";
const catalogPath = "content/catalog.json";
const bundledQuestionBankPath = "content/private/question-bank.private.json";
const bundledQuestionDictionaryPath = "content/private/question-dictionary.private.json";
const noticeAcceptedKey = "six-sigma-study:notice-accepted:v1";
const activeBookKey = "six-sigma-study:active-book:v1";
const readerPreferencesKey = "six-sigma-study:reader-preferences:v1";
const textScaleOrder: TextScale[] = ["standard", "large", "xlarge"];

const fallbackCatalog: CatalogData = {
  version: "0.2.0",
  defaultBookId,
  books: [
    {
      bookId: defaultBookId,
      title: {
        en: "Six Sigma Black Belt Training Manual",
        zh: "六西格玛黑带培训教材"
      },
      subtitle: {
        en: "Bilingual study edition",
        zh: "中英对照学习版"
      },
      languagePair: ["en", "zh"],
      domainLabel: "六西格玛术语",
      contentPath: "content/manual.json",
      pageCount: 449,
      chapterCount: 33,
      assetCount: 475,
      source: "The Council for Six Sigma Certification training-materials page lists the Lean Six Sigma Black Belt Certification Training Manual as a free PDF download: https://www.sixsigmacouncil.org/six-sigma-training-material/",
      licenseNotice: {
        zh: "本教材来源于 CSSC 官网训练材料页面列出的免费 PDF。本 App 仅用于个人学习、中文翻译整理和对照阅读，禁止任何商业化使用；本项目不代表 CSSC 官方产品，原版权归原权利方所有。",
        en: "The source manual is listed as a free PDF on the CSSC training-materials page. This app is for personal study, Chinese translation, and bilingual reference only. Commercial use is prohibited. This project is not an official CSSC product; all original rights remain with their respective owner."
      }
    }
  ]
};

function loadReaderPreferences(): { theme: ThemeMode; textScale: TextScale } {
  try {
    const raw = window.localStorage.getItem(readerPreferencesKey);
    if (!raw) {
      return { theme: "light", textScale: "standard" };
    }
    const parsed = JSON.parse(raw);
    return {
      theme: parsed.theme === "dark" ? "dark" : "light",
      textScale: textScaleOrder.includes(parsed.textScale) ? parsed.textScale : "standard"
    };
  } catch {
    return { theme: "light", textScale: "standard" };
  }
}

function persistReaderPreferences(theme: ThemeMode, textScale: TextScale): void {
  try {
    window.localStorage.setItem(readerPreferencesKey, JSON.stringify({ theme, textScale }));
  } catch {
    // Preferences are useful but should not make the app unusable.
  }
}

function loadInitialView(): AppView {
  return "splash";
}

function loadInitialBookId(positionBookId?: string): string {
  try {
    return positionBookId || window.localStorage.getItem(activeBookKey) || defaultBookId;
  } catch {
    return positionBookId || defaultBookId;
  }
}

function getBookTitle(book?: BookManifest | null, language: Language = "zh"): string {
  return book?.title?.[language] || book?.title?.zh || defaultBookTitle;
}

function enrichManualData(data: ManualData, book: BookManifest): ManualData {
  return {
    ...data,
    bookId: data.bookId ?? book.bookId,
    title: data.title ?? book.title,
    subtitle: data.subtitle ?? book.subtitle,
    domainLabel: data.domainLabel ?? book.domainLabel,
    source: data.source ?? book.source,
    licenseNotice: data.licenseNotice ?? book.licenseNotice,
    pageCount: data.pageCount || book.pageCount
  };
}

function blockPage(block: ContentBlock, section: LessonSection): number {
  return block.page ?? section.page;
}

function buildPageGroups(sections: LessonSection[]): PageGroup[] {
  const groups: PageGroup[] = [];
  const seen = new Map<number, PageGroup>();
  for (const section of sections) {
    for (const block of section.content.en) {
      const page = blockPage(block, section);
      const existing = seen.get(page);
      if (existing) {
        existing.count += 1;
        continue;
      }
      const group: PageGroup = {
        page,
        sectionId: section.id,
        blockId: block.id,
        count: 1
      };
      seen.set(page, group);
      groups.push(group);
    }
  }
  return groups.sort((a, b) => a.page - b.page);
}

function formatExamCountdown(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatExamElapsed(minutes: number): string {
  if (minutes < 1) {
    return "少于 1 分钟";
  }
  return `${Number.isInteger(minutes) ? minutes : minutes.toFixed(1)} 分钟`;
}

function formatNextReview(term: SavedTerm): string {
  if (isTermDue(term)) {
    return "今天待复习";
  }
  const date = new Date(term.nextReviewAt);
  return `下次 ${new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(date)}`;
}

function savedTermDictionaryMeaning(term: SavedTerm, liveDictionaryMeaning?: string): string {
  return term.userMeaning || savedAiMeaning(term) || (term.contextMeaning && term.contextMeaning !== "暂无可靠语境义" ? term.contextMeaning : "") || liveDictionaryMeaning || term.dictionaryMeaning || term.translation;
}

function quizMeaningParts(value: string): string[] {
  return value
    .replace(/\[[^\]]+\]/g, "")
    .split(/[；;，,、/]/)
    .map((part) => part.replace(/^(?:prep|conj|pron|adj|adv|aux|art|num|vt|vi|n|v)\.?\s*/i, "").trim())
    .filter((part, index, items) => part.length > 0 && items.indexOf(part) === index);
}

function compactQuizMeaning(value: string): string {
  const parts = quizMeaningParts(value);
  const selected: string[] = [];
  for (const part of parts) {
    const next = [...selected, part].join("；");
    if (selected.length >= 3 || (selected.length >= 2 && next.length > 30)) break;
    selected.push(part);
  }
  const label = selected.join("；") || value.trim();
  return label.length > 34 ? `${label.slice(0, 33).trim()}…` : label;
}

function quizMeaningsOverlap(answer: string, candidate: string): boolean {
  const answerParts = new Set(quizMeaningParts(answer).map((part) => part.replace(/\s+/g, "")));
  return quizMeaningParts(candidate).some((part) => answerParts.has(part.replace(/\s+/g, "")));
}

function partOfSpeechFamily(value?: string): string {
  const text = (value || "").toLocaleLowerCase();
  if (/\b(?:noun|n\.)\b/.test(text)) return "noun";
  if (/\b(?:verb|vt\.|vi\.|v\.)\b/.test(text)) return "verb";
  if (/\b(?:adjective|adj\.)\b/.test(text)) return "adjective";
  if (/\b(?:adverb|adv\.)\b/.test(text)) return "adverb";
  if (/\b(?:preposition|prep\.)\b/.test(text)) return "preposition";
  return "other";
}

function stableTextRank(seed: string, value: string): number {
  let hash = 2166136261;
  for (const char of `${seed}:${value}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function renderStudyExample(example: StudyExample): ReactNode {
  if (example.targetStart < 0 || example.targetEnd <= example.targetStart) {
    return example.text;
  }
  return (
    <>
      {example.text.slice(0, example.targetStart)}
      <u className="studyTargetTerm">{example.text.slice(example.targetStart, example.targetEnd)}</u>
      {example.text.slice(example.targetEnd)}
    </>
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function boundedAiText(value: string, maxLength: number): string {
  const text = value.trim();
  return text.length > maxLength ? `${text.slice(0, maxLength).trim()}...` : text;
}

function readerAnchorOffset(): number {
  const chromeHeight = document.querySelector(".readerChrome")?.getBoundingClientRect().height ?? 120;
  return chromeHeight + 10;
}

function visiblePersonalPart(reader: HTMLElement, anchor: number) {
  const parts = reader.querySelector(".personalReadingBody")?.children;
  if (!parts?.length || parts[0].getBoundingClientRect().top > anchor) return {};
  if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
    return { partStart: Number((parts[parts.length - 1] as HTMLElement).dataset.readingPart), partRatio: 1 };
  }
  let first = 0;
  let last = parts.length - 1;
  while (first < last) {
    const middle = Math.ceil((first + last) / 2);
    if (parts[middle].getBoundingClientRect().top <= anchor + 1) first = middle;
    else last = middle - 1;
  }
  const part = parts[first] as HTMLElement;
  const rect = part.getBoundingClientRect();
  return { partStart: Number(part.dataset.readingPart), partRatio: clamp((anchor - rect.top) / Math.max(1, rect.height), 0, 1) };
}

function normalizeTocQuery(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function titleMatches(title: LocalizedText, query: string): boolean {
  return (
    title.en.toLocaleLowerCase().includes(query) ||
    title.zh.toLocaleLowerCase().includes(query)
  );
}

function buildTocSearchResults(manual: ManualData | null, queryText: string): TocSearchResult[] {
  if (!manual) {
    return [];
  }

  const query = normalizeTocQuery(queryText);
  if (!query) {
    return manual.chapters.map((chapter) => ({ kind: "chapter", chapter }));
  }

  const numericQuery = /^\d+$/.test(query) ? Number(query) : null;
  const results: TocSearchResult[] = [];
  for (const chapter of manual.chapters) {
    const chapterMatches =
      titleMatches(chapter.title, query) ||
      numericQuery === chapter.chapter ||
      (numericQuery !== null && numericQuery >= chapter.pageStart && numericQuery <= chapter.pageEnd);

    if (chapterMatches) {
      results.push({ kind: "chapter", chapter });
    }

    for (const section of chapter.sections) {
      const sectionMatches =
        titleMatches(section.title, query) ||
        (numericQuery !== null && numericQuery === section.page);

      if (sectionMatches) {
        results.push({ kind: "section", chapter, section });
      }

      if (numericQuery !== null) {
        const pageBlocks = section.content.en.filter((block) => blockPage(block, section) === numericQuery);
        if (pageBlocks.length > 0) {
          results.push({
            kind: "page",
            chapter,
            section,
            page: numericQuery,
            blockId: pageBlocks[0].id
          });
        }
      }
    }
  }

  return results.slice(0, 80);
}

function buildTermIndex(entries: TermEntry[]) {
  const index = new Map<string, TermEntry>();
  for (const entry of entries) {
    const key = normalizeLookup(entry.term);
    if (!index.has(key)) {
      index.set(key, entry);
    }
  }
  for (const entry of entries) {
    for (const key of entry.lookupKeys) {
      const normalized = normalizeLookup(key);
      if (!index.has(normalized)) {
        index.set(normalized, entry);
      }
    }
  }
  return index;
}

function authoredContext(card: PersonalMaterial["terms"][number]): ContextExplanation {
  const sourceText = card.sourceSentence || "";
  return {
    meaning: card.contextMeaning || card.meaningZh,
    explanation: card.usageTip || "",
    confidence: "curated", evidence: "curated", needsVerification: false,
    sourceText, exampleText: sourceText
  };
}

function lookupFallback(term: string): TermEntry {
  return {
    term,
    translation: "待完善",
    partOfSpeech: "词典暂未收录",
    wordRoot: normalizeLookup(term),
    wordForms: [],
    englishDefinition: "",
    lookupKeys: [term],
    explanation: "该词或短语还没有进入本地词库。后续会接入更完整的离线词典和六西格玛术语库。"
  };
}

function lookupCandidates(text: string): string[] {
  const normalized = normalizeLookup(text);
  const keys = normalized ? [normalized] : [];
  const parts = normalized.split(" ").filter(Boolean);
  if (parts.length > 1) {
    keys.push(...parts);
  }
  return [...new Set(keys)];
}

function readableBlockText(block: ContentBlock | undefined): string {
  if (!block) {
    return "";
  }
  if (block.text) {
    return block.text;
  }
  return block.rows?.flat().join(" ") ?? "";
}

function alignedBlockTranslation(
  section: LessonSection | undefined,
  blockId: string | undefined,
  _page: number,
  contextGlosses?: Record<string, ContextBlockGloss>,
  sourceText?: string
): string | undefined {
  const block = section?.content.en.find(item => item.id === blockId);
  const gloss = blockId && contextGlosses?.[blockId];
  if (gloss) {
    const aligned = gloss.sentences?.find(item => item.confidence !== "low" && sameExcerpt(sourceText, item.source));
    if (aligned?.translation) return aligned.translation;
    if (sameExcerpt(sourceText, block?.text)) return gloss.translation?.trim() || undefined;
  }
  // Personal imports contain two full texts. A shorter range has no implied alignment.
  if (section?.content.en.length === 1 && section.content.zh.length === 1 &&
    sameExcerpt(sourceText, block?.text)) return section.content.zh[0].text?.trim() || undefined;
  return undefined;
}

function focusWordToken(target: HTMLElement) {
  const scope = target.closest(".questionCard, .readerPanel") ?? document;
  scope.querySelectorAll<HTMLElement>('.wordToken[role="button"]').forEach((item) => {
    item.tabIndex = item === target ? 0 : -1;
  });
  target.focus({ preventScroll: true });
}

function handleWordTokenKeyDown(event: KeyboardEvent<HTMLSpanElement>, activate: () => void) {
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    event.stopPropagation();
    activate();
    return;
  }
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const scope = event.currentTarget.closest(".questionCard, .readerPanel") ?? document;
  const words = Array.from(scope.querySelectorAll<HTMLElement>('.wordToken[role="button"]'));
  const currentIndex = Math.max(0, words.indexOf(event.currentTarget));
  const nextIndex = event.key === "Home"
    ? 0
    : event.key === "End"
      ? words.length - 1
      : event.key === "ArrowLeft"
        ? Math.max(0, currentIndex - 1)
        : Math.min(words.length - 1, currentIndex + 1);
  const next = words[nextIndex];
  if (next) {
    focusWordToken(next);
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function InlineReaderText({
  phraseRanges,
  text,
  sourceText = text,
  sourceOffset = 0,
  page,
  sectionId,
  blockId,
  language,
  keyboardEntry = false,
  onLookup
}: {
  phraseRanges?: readonly PhraseCardRange[];
  text: string;
  sourceText?: string;
  sourceOffset?: number;
  page: number;
  sectionId: string;
  blockId?: string;
  language: Language;
  keyboardEntry?: boolean;
  onLookup: LookupTextHandler;
}) {
  const runs = useMemo(() => {
    type Run = Token | { kind: "phrase"; text: string; start: number; end: number; tokens: Token[] };
    const result: Run[] = [];
    if (language !== "en") return result;
    let cursor = 0;
    function appendPlain(end: number) {
      for (const token of tokenizeEnglish(text.slice(cursor, end))) {
        result.push({ ...token, start: sourceOffset + cursor + token.start, end: sourceOffset + cursor + token.end });
      }
    }
    for (const range of phraseRanges ?? []) {
      const start = range.start - sourceOffset;
      const end = range.end - sourceOffset;
      if (start >= text.length) break;
      if (start < cursor || end > text.length) continue;
      appendPlain(start);
      const phrase = text.slice(start, end);
      result.push({ kind: "phrase", text: phrase, start: range.start, end: range.end, tokens: tokenizeEnglish(phrase) });
      cursor = end;
    }
    appendPlain(text.length);
    return result;
  }, [language, phraseRanges, sourceOffset, text]);

  if (language !== "en") return <>{text}</>;

  const firstAction = runs.find(run => run.kind === "word" || run.kind === "phrase");
  return <span>{runs.map(run => {
    if (run.kind !== "word" && run.kind !== "phrase") return run.text;
    const phrase = run.kind === "phrase";
    const activate = () => onLookup(run.text, page, sectionId, blockId, sourceText, run.start, run.end);
    return <span key={run.start} className={phrase ? "wordToken fv-phrase-mark" : "wordToken"}
      role="button" tabIndex={keyboardEntry && run === firstAction ? 0 : -1}
      aria-label={phrase ? `查看表达 ${run.text} 的用法` : `查询 ${run.text} 的释义`}
      data-phrase-start={phrase ? run.start : undefined}
      data-source-start={phrase ? undefined : run.start} data-source-end={phrase ? undefined : run.end}
      onClick={event => {
        const selection = window.getSelection();
        if (selection?.rangeCount && !selection.isCollapsed && selection.containsNode(event.currentTarget, true)) return;
        focusWordToken(event.currentTarget);
        // A saved expression may be nested inside an authored one. Keep the
        // actual word hit for resolution; spaces and keyboard select the whole.
        const hit = phrase && event.target instanceof Element ? event.target.closest<HTMLElement>("[data-source-start]") : null;
        if (hit && event.currentTarget.contains(hit)) {
          onLookup(hit.textContent ?? run.text, page, sectionId, blockId, sourceText,
            Number(hit.dataset.sourceStart), Number(hit.dataset.sourceEnd));
        } else activate();
      }}
      onKeyDown={event => handleWordTokenKeyDown(event, activate)}>
      {run.kind === "phrase" ? run.tokens.map(token => token.kind === "word"
        ? <span key={token.start} className="wordToken" data-source-start={run.start + token.start}
            data-source-end={run.start + token.end}>{token.text}</span>
        : token.text) : run.text}
    </span>;
  })}</span>;
}

function InlineQuestionText({
  text,
  language,
  keyboardEntry = false,
  onLookup
}: {
  text: string;
  language: Language;
  keyboardEntry?: boolean;
  onLookup: (text: string, sourceText: string, sourceStart?: number, sourceEnd?: number) => void;
}) {
  const displayText = text || "";
  const tokens = useMemo(() => (language === "en" ? tokenizeEnglish(displayText) : []), [displayText, language]);

  if (language !== "en") {
    return <>{displayText}</>;
  }

  const firstWordIndex = tokens.findIndex((token) => token.kind === "word");

  return (
    <>
      {tokens.map((token, index) =>
        token.kind === "word" ? (
          <span
            key={token.id}
            className="wordToken questionWordToken"
            role="button"
            tabIndex={keyboardEntry && index === firstWordIndex ? 0 : -1}
            aria-label={`查询 ${token.text} 的释义`}
            onClick={(event) => {
              event.stopPropagation();
              focusWordToken(event.currentTarget);
              onLookup(token.text, displayText, token.start, token.end);
            }}
            onKeyDown={(event) => handleWordTokenKeyDown(event, () =>
              onLookup(token.text, displayText, token.start, token.end)
            )}
          >
            {token.text}
          </span>
        ) : (
          <span key={token.id}>{token.text}</span>
        )
      )}
    </>
  );
}

export function App() {
  const [personalMaterials, setPersonalMaterials] = useState<PersonalMaterial[]>([]);
  const [personalReady, setPersonalReady] = useState(false);
  const [sharedDictionary,setSharedDictionary] = useState<TermEntry[]>([]);
  const [storageWarning, setStorageWarning] = useState("");
  const [pairingCode, setPairingCode] = useState("");
  const [dailyRequest, setDailyRequest] = useState<DailyLearningRequest | null>(null);
  const dailyRequestSequence = useRef(0);
  const incomingAppUrl = useRef<(url: string) => void>(() => undefined);
  const [updateAvailable, setUpdateAvailable] = useState("");
  const [browserNotice, setBrowserNotice] = useState("");
  const [pushSetupMessage, setPushSetupMessage] = useState("");
  const [settingsSection, setSettingsSection] = useState("");
  const assistantSettingsFromChat = useRef(false);
  const [searchLibrary, setSearchLibrary] = useState(false);
  const refreshPersonal = () => { void listPersonalMaterials().then(setPersonalMaterials).catch(error => setStorageWarning(error.message)).finally(() => setPersonalReady(true)); };
  useEffect(() => {
    refreshPersonal();
    void fetch("content/dictionary.json").then(r=>r.ok?r.json():[]).then(entries=>setSharedDictionary(Array.isArray(entries)?entries:[])).catch(()=>undefined);
    const onStorageError = (event: Event) => setStorageWarning((event as CustomEvent<{message:string}>).detail.message);
    const stopSync = startPersonalLibraryAutoSync(refreshPersonal);
    window.addEventListener(personalLibraryChangedEvent, refreshPersonal);
    window.addEventListener("fly-view-storage-error", onStorageError);
    let disposed = false;
    let lastUpdateCheck = 0;
    const refreshRelease = () => {
      if (document.visibilityState === "hidden" || Date.now() - lastUpdateCheck < 15 * 60_000) return;
      lastUpdateCheck = Date.now();
      void getAvailableAppUpdate(SERVICE_URL).then(version => {
        if (!disposed) setUpdateAvailable(version);
      }).catch(() => { lastUpdateCheck = 0; });
    };
    refreshRelease();
    document.addEventListener("visibilitychange", refreshRelease);
    window.addEventListener("online", refreshRelease);
    const landing = new URL(window.location.href);
    const materialId = landing.searchParams.get("pushMaterial");
    if (materialId && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,179}$/.test(materialId)) {
      void getSavedConnection().then(connection => {
        if (disposed) return;
        landing.searchParams.delete("pushMaterial");
        history.replaceState(history.state, "", landing.pathname + landing.search + landing.hash);
        if (connection) incomingAppUrl.current("flyview://material?id=" + encodeURIComponent(materialId));
        else setBrowserNotice(materialId);
      }).catch(() => { if (!disposed) setBrowserNotice(materialId); });
    }
    const listener = CapacitorApp.addListener("appUrlOpen", ({url}) => { if (!disposed) incomingAppUrl.current(url); }).catch(() => null);
    void CapacitorApp.getLaunchUrl().then(result => { if (!disposed && result?.url) incomingAppUrl.current(result.url); }).catch(() => undefined);
    return () => { disposed = true;document.removeEventListener("visibilitychange", refreshRelease);window.removeEventListener("online", refreshRelease);stopSync();window.removeEventListener(personalLibraryChangedEvent,refreshPersonal);window.removeEventListener("fly-view-storage-error",onStorageError);void listener.then(handle=>handle?.remove()); };
  }, []);
  const initialPositionRef = useRef(loadReaderPosition());
  const [readerPositions, setReaderPositions] = useState<ReaderPositionMap>(() => loadReaderPositions());
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [activeBookId, setActiveBookId] = useState(() => loadInitialBookId(initialPositionRef.current.bookId));
  const [view, setView] = useState<AppView>(() => loadInitialView());
  const studyConversation = useStudyConversation(view === "chat");
  useEffect(() => {
    if (view === "library" && searchLibrary) {
      const field = document.querySelector<HTMLInputElement>('input[aria-label="搜索学习材料"]');
      field?.focus({ preventScroll: true });
      setSearchLibrary(false);
    }
    if (view !== "settings" || !settingsSection) return;
    const target = document.getElementById(settingsSection);
    if (!target) return;
    if (target instanceof HTMLDetailsElement) target.open = true;
    target.scrollIntoView({ block: "start", behavior: "instant" });
    (target.matches("h3,summary") ? target : target.querySelector<HTMLElement>("summary"))?.focus({ preventScroll: true });
    setSettingsSection("");
  }, [view, settingsSection, searchLibrary]);
  const [manual, setManual] = useState<ManualData | null>(null);
  const [manualLoading, setManualLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [language, setLanguage] = useState<Language>(() =>
    initialPositionRef.current.language === "zh" ? "zh" : "en"
  );
  const [readerPreferences, setReaderPreferences] = useState(() => loadReaderPreferences());
  const [activeChapterId, setActiveChapterId] = useState("");
  const [activeSectionId, setActiveSectionId] = useState("");
  const [activeLookup, setActiveLookup] = useState<ActiveLookup | null>(null);
  const [aiLookupState, setAiLookupState] = useState<AiLookupState>({ lookupId: "", status: "idle" });
  const [activeAiAssist, setActiveAiAssist] = useState<ActiveAiAssist | null>(null);
  const [deepSeekKeyStatus, setDeepSeekKeyStatus] = useState<DeepSeekKeyStatus>({ configured: false, storage: "session-only" });
  const [deepSeekKeyDraft, setDeepSeekKeyDraft] = useState("");
  const [aiSettingsMessage, setAiSettingsMessage] = useState("");
  const [autoAiLookup,setAutoAiLookup] = useState(false);
  const [contextCorrectionBundle, setContextCorrectionBundle] = useState<ContextCorrectionBundle>(() =>
    loadContextCorrectionBundle(defaultBookId, "0.2.0")
  );
  const [passageMessage, setPassageMessage] = useState("");
  useEffect(() => {
    if (!passageMessage) return;
    const timer = window.setTimeout(() => setPassageMessage(""), 3200);
    return () => window.clearTimeout(timer);
  }, [passageMessage]);
  const [selectedPhrase, setSelectedPhrase] = useState<SelectedPhrase | null>(null);
  const [savedTerms, setSavedTerms] = useState<SavedTerm[]>(() => loadSavedTerms());
  const [savedNotes, setSavedNotes] = useState<SavedNote[]>(() => loadSavedNotes());
  const [savedFavorites, setSavedFavorites] = useState<SavedFavorite[]>(() => loadSavedFavorites());
  const [chapterProgressMap, setChapterProgressMap] = useState<ChapterProgressMap>(() => loadChapterProgress());
  const [dailyStats, setDailyStats] = useState<DailyStudyStats>(() => loadDailyStats());
  const [bundledQuestionBank, setBundledQuestionBank] = useState<QuestionBankPayload | null>(null);
  const [bundledQuestionDictionary, setBundledQuestionDictionary] = useState<TermEntry[]>([]);
  const [userQuestionBank, setUserQuestionBank] = useState<QuestionBankPayload | null>(() => loadUserQuestionBank());
  const [questionProgress, setQuestionProgress] = useState<Record<string, QuestionProgress>>(() => loadQuestionProgress());
  const [examResults, setExamResults] = useState<ExamResult[]>(() => loadExamResults());
  const [showToc, setShowToc] = useState(false);
  const [showVocab, setShowVocab] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [tocQuery, setTocQuery] = useState("");
  const [tocScope, setTocScope] = useState<"book" | "chapter">("book");
  const [readingPartStart, setReadingPartStart] = useState(0);
  const [vocabFilter, setVocabFilter] = useState<VocabFilter>("due");
  const [studyBookFilter, setStudyBookFilter] = useState<BookFilter>("all");
  const [vocabQuery, setVocabQuery] = useState("");
  const [vocabSort, setVocabSort] = useState<VocabSort>("recent");
  const [vocabPageMode, setVocabPageMode] = useState<VocabPageMode>("plan");
  const [vocabCollectionFilter, setVocabCollectionFilter] = useState<VocabCollectionFilter>("all");
  const [expandedVocabTermId, setExpandedVocabTermId] = useState("");
  const [notesQuery, setNotesQuery] = useState("");
  const [notesSort, setNotesSort] = useState<NotesSort>("updated");
  const [favoritesQuery, setFavoritesQuery] = useState("");
  const [favoritesSort, setFavoritesSort] = useState<FavoritesSort>("recent");
  const [vocabExportMessage, setVocabExportMessage] = useState("");
  const [flashReviewActive, setFlashReviewActive] = useState(false);
  const [flashSession, setFlashSession] = useState(() => readReviewSession(new Set(savedTerms.map(term => term.id))));
  const { index: flashReviewIndex, stage: flashReviewStage, ids: flashSessionIds, size: flashSessionSize,
    outcomes: flashSessionOutcomes, selection: flashQuizSelection } = flashSession;
  const flashSessionReviewed = Object.keys(flashSessionOutcomes).length;
  const hasPausedReview = flashSessionSize > 0 && flashReviewStage !== "complete";
  const ratingLock = useRef(false);
  const [flashAiStatus, setFlashAiStatus] = useState<FlashAiStatus>("idle");
  const [flashAiMessage, setFlashAiMessage] = useState("");
  const [pronunciationMessage, setPronunciationMessage] = useState("");
  const [questionMode, setQuestionMode] = useState<QuestionMode>("home");
  const [questionLanguage, setQuestionLanguage] = useState<Language>("zh");
  const [questionDomainFilter, setQuestionDomainFilter] = useState<QuestionFilter>("all");
  const [questionChapterFilter, setQuestionChapterFilter] = useState<QuestionFilter>("all");
  const [questionDifficultyFilter, setQuestionDifficultyFilter] = useState<DifficultyFilter>("all");
  const [questionIndex, setQuestionIndex] = useState(0);
  const [questionSessionIds, setQuestionSessionIds] = useState<string[]>([]);
  const [questionSessionAnswers, setQuestionSessionAnswers] = useState<Record<string, string[]>>({});
  const [submittedQuestionIds, setSubmittedQuestionIds] = useState<string[]>([]);
  const [selectedQuestionAnswers, setSelectedQuestionAnswers] = useState<string[]>([]);
  const [revealedQuestionId, setRevealedQuestionId] = useState<string | null>(null);
  const [questionImportMessage, setQuestionImportMessage] = useState("");
  const [examQuestionCount, setExamQuestionCount] = useState(20);
  const [examMinutes, setExamMinutes] = useState(30);
  const [examQuestionIds, setExamQuestionIds] = useState<string[]>([]);
  const [examStartedAt, setExamStartedAt] = useState("");
  const [examRemainingSeconds, setExamRemainingSeconds] = useState(0);
  const [examAnswers, setExamAnswers] = useState<Record<string, string[]>>({});
  const [examFinishedResult, setExamFinishedResult] = useState<ExamResult | null>(null);
  const [isImmersive, setIsImmersive] = useState(false);
  const [readerMenuOpen, setReaderMenuOpen] = useState(false);
  const [libraryBrowseState, setLibraryBrowseState] = useState<LibraryBrowseState>();
  const readerOriginRef = useRef<{ view: AppView; scrollY: number; focusSelector?: string }>({ view: "library", scrollY: 0 });
  const [sheetHeightVh, setSheetHeightVh] = useState(52);
  const [currentPage, setCurrentPage] = useState(() => initialPositionRef.current.page ?? 1);
  const [activeBlockId, setActiveBlockId] = useState(initialPositionRef.current.blockId ?? "");
  const [highlightBlockId, setHighlightBlockId] = useState("");
  const [reviewClock, setReviewClock] = useState(() => Date.now());
  const readerRef = useRef<HTMLElement | null>(null);
  const overlayRef = useRef<OverlayName | null>(null);
  const overlayHistoryRef = useRef(false);
  const readerJumpFrameRef = useRef(0);
  const pendingReaderDestination = useRef<ReaderDestination | null>(null);
  const pendingLanguageScrollRef = useRef<PendingLanguageScroll | null>(null);
  const savedScrollLockRef = useRef(0);
  const sheetDragRef = useRef<{ startY: number; startHeight: number; currentHeight: number } | null>(null);
  const aiRequestRef = useRef(0);
  const lookupAbort = useRef<AbortController | null>(null);
  const readingAbort = useRef<AbortController | null>(null);
  const aiStudyRequestRef = useRef(0);
  const examSubmissionRef = useRef(false);
  const transitionOwnerRef = useRef(0);
  const transitionCleanupRef = useRef<(() => void) | null>(null);
  const transitionOriginViewRef = useRef<AppView | null>(null);
  const nativeBackHandlerRef = useRef<(canGoBack: boolean) => void>(() => undefined);
  const saveReadingPositionRef = useRef<() => void>(() => {});
  const overlayPanelRef = useRef<HTMLElement | null>(null);
  const overlayReturnFocusRef = useRef<HTMLElement | null>(null);
  const chapterRailRef = useRef<HTMLElement | null>(null);
  const skipNextCorrectionPersistenceRef = useRef(false);
  const persistenceSnapshotsRef = useRef({
    terms: JSON.stringify(savedTerms),
    notes: JSON.stringify(savedNotes),
    favorites: JSON.stringify(savedFavorites),
    daily: JSON.stringify(dailyStats),
    questionBank: JSON.stringify(userQuestionBank),
    questionProgress: JSON.stringify(questionProgress),
    examResults: JSON.stringify(examResults),
    contextCorrections: JSON.stringify(contextCorrectionBundle),
    chapterProgress: JSON.stringify(chapterProgressMap)
  });

  const studyBooks = useMemo<BookManifest[]>(() => [...personalMaterials.map(materialToBookManifest), ...(catalog ?? fallbackCatalog).books], [catalog,personalMaterials]);
  const activeBook = useMemo(() => studyBooks.find((book) => book.bookId === activeBookId) ?? studyBooks.find(book=>book.bookId===defaultBookId) ?? studyBooks[0], [activeBookId,studyBooks]);
  const currentBookId = activeBook?.bookId ?? defaultBookId;
  const personalBook = personalMaterials.find(item => `personal-${item.id}` === currentBookId);
  const phraseRanges = useMemo(() => personalBook
    ? findPhraseCardRanges(personalBook.textEn, personalBook.terms.filter(t => t.sourceSentence && t.contextMeaning && t.usageTip))
    : [], [personalBook]);
  const currentBookTitleZh = getBookTitle(activeBook, "zh");
  const lesson = manual?.chapters.find((chapter) => chapter.id === activeChapterId) ?? manual?.chapters[0];
  usePassageUnderlines(readerRef, view === "reader" && !manualLoading, savedFavorites, currentBookId, lesson?.chapter, language);
  const activeSection = lesson?.sections.find((section) => section.id === activeSectionId) ?? lesson?.sections[0];
  const personalParts = useMemo(() => personalBook
    ? personalReadingParts(language === "en" ? personalBook.textEn : personalBook.textZh, personalBook.title)
    : [], [personalBook, language]);
  const personalOutline = useMemo(() => personalReadingOutline(personalParts), [personalParts]);
  const termIndex = useMemo(() => {
    // A gloss written for a specific sentence must not define the phrase everywhere else.
    const generalEntries = personalBook
      ? personalBook.terms.filter(term => !term.sourceSentence).map(term => ({
          term: term.term, translation: term.meaningZh, lookupKeys: [normalizeLookup(term.term)],
          explanation: term.exampleEn || term.meaningZh
        }))
      : manual?.dictionary ?? [];
    return buildTermIndex([...sharedDictionary, ...bundledQuestionDictionary, ...generalEntries]);
  }, [bundledQuestionDictionary, manual, personalBook, sharedDictionary]);
  useEffect(() => {
    if (termIndex.size === 0) return;
    setActiveLookup((lookup) => {
      if (!lookup || lookup.exactSelection || lookup.entry.translation !== "待完善") return lookup;
      const target = resolveDictionaryTarget(
        lookup.query,
        lookup.sourceText,
        lookup.sourceStart,
        lookup.sourceEnd,
        (key) => termIndex.get(key)
      );
      const entry = target?.entry
        ?? lookupCandidates(lookup.query).map((key) => termIndex.get(key)).find(Boolean);
      if (!entry) return lookup;
      const baseContext = resolveContextExplanation({
        query: target?.query || lookup.query,
        personal: Boolean(personalBook),
        dictionaryTranslation: entry.translation,
        partOfSpeech: entry.partOfSpeech,
        sourceText: sentenceAtOffset(lookup.sourceText, lookup.sourceStart, lookup.sourceEnd),
        sourceTranslation: lookup.sourceTranslation
      });
      return {
        ...lookup,
        query: target?.query || lookup.query,
        entry,
        entryKind: target?.entryKind ?? lookup.entryKind,
        sourceStart: target?.sourceStart ?? lookup.sourceStart,
        sourceEnd: target?.sourceEnd ?? lookup.sourceEnd,
        sourceOccurrence: target?.sourceOccurrence ?? lookup.sourceOccurrence,
        baseContext,
        context: lookup.context === lookup.baseContext ? baseContext : lookup.context
      };
    });
  }, [termIndex]);
  const tocResults = useMemo<TocSearchResult[]>(() => tocScope === "chapter" && !tocQuery.trim() && lesson
    ? lesson.sections.map(section => ({ kind: "section", chapter: lesson, section }))
    : buildTocSearchResults(manual, tocQuery), [manual, lesson, tocQuery, tocScope]);
  const bookSavedTerms = useMemo(
    () => savedTerms.filter((item) => item.bookId === currentBookId),
    [savedTerms, currentBookId]
  );
  const bookSavedNotes = useMemo(
    () => savedNotes.filter((item) => item.bookId === currentBookId),
    [savedNotes, currentBookId]
  );
  const bookSavedFavorites = useMemo(
    () => savedFavorites.filter((item) => item.bookId === currentBookId),
    [savedFavorites, currentBookId]
  );
  const dueTerms = useMemo(() => {
    const now = new Date(reviewClock);
    return bookSavedTerms.filter((item) => isTermDue(item, now));
  }, [bookSavedTerms, reviewClock]);
  const allDueTerms = useMemo(() => {
    const now = new Date(reviewClock);
    return savedTerms.filter((item) => isTermDue(item, now));
  }, [reviewClock, savedTerms]);
  const visibleSavedTerms = useMemo(() => {
    const source = vocabFilter === "due" ? dueTerms : bookSavedTerms;
    return [...source].sort((a, b) => Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt));
  }, [bookSavedTerms, dueTerms, vocabFilter]);
  const studyScopeTerms = useMemo(
    () => savedTerms.filter((item) => studyBookFilter === "all" || item.bookId === studyBookFilter),
    [savedTerms, studyBookFilter]
  );
  const recentStudyTerms = useMemo(
    () => [...studyScopeTerms].sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt)),
    [studyScopeTerms]
  );
  const filteredStudyTerms = useMemo(() => {
    const query = normalizeLookup(vocabQuery);
    const source = studyScopeTerms.filter((item) => {
      if (vocabCollectionFilter === "manual") return item.sourceType === "manual";
      if (vocabCollectionFilter === "question") return item.sourceType === "question";
      if (vocabCollectionFilter === "mastered") return item.status === "mastered";
      return true;
    });
    const searched = query
      ? source.filter((item) =>
          normalizeLookup(
            `${item.term} ${item.translation} ${item.userMeaning ?? ""} ${item.aiContextMeaning ?? ""} ${item.contextMeaning ?? ""} ${item.contextExplanation ?? ""} ` +
            `${item.sourceText} ${item.sourceTranslation ?? ""} ${item.chapterTitle} ${item.sourceDomain ?? ""}`
          ).includes(query)
        )
      : source;
    return [...searched].sort((a, b) => {
      if (vocabSort === "page") {
        return a.bookId.localeCompare(b.bookId) || a.chapter - b.chapter || a.page - b.page;
      }
      if (vocabSort === "due") {
        return Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt);
      }
      return Date.parse(b.savedAt) - Date.parse(a.savedAt);
    });
  }, [studyScopeTerms, vocabCollectionFilter, vocabQuery, vocabSort]);
  const filteredStudyNotes = useMemo(() => {
    const query = normalizeLookup(notesQuery);
    const source = savedNotes.filter((item) => studyBookFilter === "all" || item.bookId === studyBookFilter);
    const searched = query
      ? source.filter((item) =>
          normalizeLookup(`${item.text} ${item.note} ${item.chapterTitle} ${item.sectionId}`).includes(query)
        )
      : source;
    return [...searched].sort((a, b) => {
      if (notesSort === "page") {
        return a.bookId.localeCompare(b.bookId) || a.chapter - b.chapter || a.page - b.page;
      }
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    });
  }, [savedNotes, studyBookFilter, notesQuery, notesSort]);
  const filteredFavorites = useMemo(() => {
    const query = favoritesQuery.trim().normalize("NFKC").toLocaleLowerCase();
    const source = savedFavorites.filter((item) => studyBookFilter === "all" || item.bookId === studyBookFilter);
    const searched = query
      ? source.filter((item) =>
          `${item.title} ${item.note ?? ""} ${item.chapterTitle} ${item.bookTitle}`.normalize("NFKC").toLocaleLowerCase().includes(query)
        )
      : source;
    return [...searched].sort((a, b) => {
      if (favoritesSort === "page") {
        return a.bookId.localeCompare(b.bookId) || a.chapter - b.chapter || a.page - b.page;
      }
      return Date.parse(b.savedAt) - Date.parse(a.savedAt);
    });
  }, [savedFavorites, studyBookFilter, favoritesQuery, favoritesSort]);
  const learningCount = bookSavedTerms.filter((item) => item.status === "learning").length;
  const masteredCount = bookSavedTerms.filter((item) => item.status === "mastered").length;
  const savedForLookup = activeLookup ? findSavedTerm(bookSavedTerms, activeLookup.query, lookupAnchor(activeLookup)) : undefined;
  const allQuestions = useMemo(() => {
    const byId = new Map<string, QuestionItem>();
    for (const question of [
      ...publicQuestionBank.questions,
      ...(bundledQuestionBank?.questions ?? []),
      ...(userQuestionBank?.questions ?? [])
    ]) {
      if (!byId.has(question.questionId)) {
        byId.set(question.questionId, question);
      }
    }
    return [...byId.values()];
  }, [bundledQuestionBank, userQuestionBank]);
  const questionDomains = useMemo(
    () => [...new Set(allQuestions.map((question) => question.domain))].sort((a, b) => a.localeCompare(b)),
    [allQuestions]
  );
  const questionChapters = useMemo(
    () => [...new Set(allQuestions.map((question) => question.chapterId))].sort((a, b) => a.localeCompare(b)),
    [allQuestions]
  );
  const filteredQuestions = useMemo(() => {
    return allQuestions.filter(
      (question) =>
        (questionDomainFilter === "all" || question.domain === questionDomainFilter) &&
        (questionChapterFilter === "all" || question.chapterId === questionChapterFilter) &&
        (questionDifficultyFilter === "all" || question.difficulty === questionDifficultyFilter)
    );
  }, [allQuestions, questionChapterFilter, questionDifficultyFilter, questionDomainFilter]);
  const wrongQuestions = useMemo(() => {
    return allQuestions
      .filter((question) => {
        const progress = progressForQuestion(questionProgress, question.questionId);
        return progress.wrongPriority > 0 && !progress.mastered;
      })
      .sort(
        (a, b) =>
          progressForQuestion(questionProgress, b.questionId).wrongPriority -
          progressForQuestion(questionProgress, a.questionId).wrongPriority
      );
  }, [allQuestions, questionProgress]);
  const favoriteQuestions = useMemo(
    () => allQuestions.filter((question) => progressForQuestion(questionProgress, question.questionId).favorite),
    [allQuestions, questionProgress]
  );
  const weakDomains = useMemo(() => {
    const byDomain = new Map<string, { domain: string; wrong: number; total: number }>();
    for (const question of allQuestions) {
      const progress = progressForQuestion(questionProgress, question.questionId);
      const current = byDomain.get(question.domain) ?? { domain: question.domain, wrong: 0, total: 0 };
      current.wrong += progress.wrongCount + progress.unknownCount;
      current.total += progress.correctCount + progress.wrongCount + progress.unknownCount;
      byDomain.set(question.domain, current);
    }
    return [...byDomain.values()]
      .filter((item) => item.total > 0 && item.wrong > 0)
      .sort((a, b) => b.wrong / b.total - a.wrong / a.total)
      .slice(0, 4);
  }, [allQuestions, questionProgress]);
  const questionSummary = useMemo(() => {
    const records = allQuestions.map((question) => progressForQuestion(questionProgress, question.questionId));
    const answered = records.filter((item) => item.correctCount + item.wrongCount + item.unknownCount > 0).length;
    const correct = records.reduce((sum, item) => sum + item.correctCount, 0);
    const attempts = records.reduce((sum, item) => sum + item.correctCount + item.wrongCount + item.unknownCount, 0);
    return {
      answered,
      correct,
      attempts,
      accuracy: attempts > 0 ? Math.round((correct / attempts) * 100) : 0
    };
  }, [allQuestions, questionProgress]);
  const currentQuestionList = useMemo(() => {
    if (questionMode === "home" || questionMode === "exam") {
      return [];
    }
    return questionSessionIds
      .map((questionId) => allQuestions.find((question) => question.questionId === questionId))
      .filter((question): question is QuestionItem => Boolean(question));
  }, [allQuestions, questionMode, questionSessionIds]);
  const currentQuestion =
    currentQuestionList.length > 0 ? currentQuestionList[Math.min(questionIndex, currentQuestionList.length - 1)] : undefined;
  const flashReviewTerms = useMemo(() => {
    const now = new Date(reviewClock);
    return studyScopeTerms
      .filter((item) => isTermDue(item, now))
      .sort((a, b) =>
        Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt) ||
        b.lapseCount - a.lapseCount ||
        b.reviewCard.difficulty - a.reviewCard.difficulty
      );
  }, [reviewClock, studyScopeTerms]);
  const remainingDailyGoal = Math.max(0, dailyStats.goal - dailyStats.completed);
  const plannedFlashCount = dailyStats.checkedInToday
    ? Math.min(dailyStats.baseGoal, flashReviewTerms.length)
    : Math.min(remainingDailyGoal, flashReviewTerms.length);
  const plannedDailyGoal = plannedFlashCount > 0
    ? Math.min(dailyStats.goal, dailyStats.completed + plannedFlashCount)
    : dailyStats.goal;
  const currentFlashTermId = flashSessionIds[Math.min(flashReviewIndex, Math.max(0, flashSessionIds.length - 1))];
  const currentFlashTerm = savedTerms.find((item) => item.id === currentFlashTermId);
  const flashCard = currentFlashTerm && personalMaterials.find(m => `personal-${m.id}` === currentFlashTerm.bookId)
    ?.terms.find(t => t.sourceSentence && t.contextMeaning && t.usageTip &&
      t.sourceSentence === currentFlashTerm.exampleText && normalizeLookup(t.term) === normalizeLookup(currentFlashTerm.term));
  const currentFlashIsReinforcement = Boolean(
    currentFlashTermId && Object.hasOwn(flashSessionOutcomes, currentFlashTermId)
  );
  const currentFlashEntry = currentFlashTerm && (currentFlashTerm.bookId === manual?.bookId || currentFlashTerm.sourceType === "question")
    ? normalizeLookup(currentFlashTerm.term).includes(" ")
      ? termIndex.get(normalizeLookup(currentFlashTerm.term))
      : lookupCandidates(currentFlashTerm.term).map((key) => termIndex.get(key)).find(Boolean)
    : undefined;
  const currentFlashDictionaryMeaning = currentFlashTerm
    ? flashCard?.meaningZh || currentFlashEntry?.translation || currentFlashTerm.dictionaryMeaning || currentFlashTerm.translation
    : "";
  const currentFlashContext = useMemo(() => {
    if (!currentFlashTerm) return undefined;
    if (flashCard) return contextWithSavedMeaning(authoredContext(flashCard), currentFlashTerm);
    const sourceText = currentFlashTerm.aiSourceSentence || currentFlashTerm.exampleText || currentFlashTerm.sourceText;
    const section = currentFlashTerm.sourceType === "manual" && manual?.bookId === currentFlashTerm.bookId
      ? manual.chapters.flatMap((chapter) => chapter.sections).find((item) => item.id === currentFlashTerm.sectionId)
      : undefined;
    const sourceTranslation = alignedBlockTranslation(
      section,
      currentFlashTerm.blockId,
      currentFlashTerm.page,
      manual?.contextGlosses,
      sourceText
    ) || currentFlashTerm.sourceTranslation;
    return contextWithSavedMeaning(resolveContextExplanation({
      query: currentFlashTerm.term,
      dictionaryTranslation: currentFlashDictionaryMeaning,
      partOfSpeech: currentFlashEntry?.partOfSpeech || currentFlashTerm.partOfSpeech,
      sourceText,
      sourceTranslation,
      personal: currentFlashTerm.bookId.startsWith("personal-"),
      contextGloss: section && currentFlashTerm.blockId ? manual?.contextGlosses?.[currentFlashTerm.blockId] : undefined
    }), currentFlashTerm);
  }, [currentFlashDictionaryMeaning, currentFlashEntry, currentFlashTerm, flashCard, manual]);
  const currentFlashExample = useMemo(() => compactStudyExample(
    currentFlashContext?.exampleText || currentFlashTerm?.exampleText || currentFlashTerm?.sourceText || "",
    currentFlashTerm?.term || "",
    currentFlashContext?.exampleText === currentFlashTerm?.sourceText ? currentFlashTerm?.sourceStart : undefined,
    104
  ), [currentFlashContext, currentFlashTerm]);
  const contextRecallAnswer = currentFlashContext && !currentFlashContext.needsVerification &&
    ["accepted-correction", "curated", "high"].includes(currentFlashContext.evidence) ? currentFlashContext.meaning : undefined;
  const flashAnswerMeaning = (currentFlashTerm && savedAiMeaning(currentFlashTerm)) || contextRecallAnswer || currentFlashDictionaryMeaning;
  const recallSource = currentFlashTerm ? compactStudyExample(
    sentenceAtOffset(currentFlashTerm.sourceText, currentFlashTerm.sourceStart, currentFlashTerm.sourceEnd),
    currentFlashTerm.term, undefined, 210
  ) : undefined;
  const currentFlashExampleTranslation = useMemo(() => {
    if (!currentFlashTerm) return undefined;
    const contextTranslation = currentFlashContext?.exampleTranslation;
    if (
      contextTranslation &&
      ["curated", "high", "accepted-correction"].includes(currentFlashContext.evidence) &&
      isReliableStudyTranslation(currentFlashExample.text, contextTranslation)
    ) {
      return compactStudyTranslation(contextTranslation);
    }
    const storedTranslation = currentFlashTerm.exampleTranslation || currentFlashTerm.sourceTranslation;
    if (
      (currentFlashTerm.contextCorrectionId || currentFlashTerm.sourceType === "question") &&
      isReliableStudyTranslation(currentFlashExample.text, storedTranslation)
    ) {
      return compactStudyTranslation(storedTranslation);
    }
    return undefined;
  }, [currentFlashContext, currentFlashExample.text, currentFlashTerm]);
  const flashReviewPreviews = useMemo(
    () => currentFlashTerm && !currentFlashIsReinforcement
      ? previewTermReview(currentFlashTerm, new Date(reviewClock))
      : undefined,
    [currentFlashIsReinforcement, currentFlashTerm, reviewClock]
  );
  const flashQuizOptions = useMemo(() => {
    if (!currentFlashTerm) {
      return [];
    }
    const answer = flashAnswerMeaning;
    const answerLabel = compactQuizMeaning(answer);
    const targetFamily = partOfSpeechFamily(currentFlashEntry?.partOfSpeech || currentFlashTerm.partOfSpeech);
    const targetKind = currentFlashTerm.entryKind;
    const rawCandidates = [
      ...Array.from(termIndex.values()).map((entry) => ({
        value: entry.translation,
        family: partOfSpeechFamily(entry.partOfSpeech),
        kind: normalizeLookup(entry.term).includes(" ") ? "phrase" : "word"
      })),
      ...savedTerms.map((item) => ({
        value: savedTermDictionaryMeaning(item),
        family: partOfSpeechFamily(item.partOfSpeech),
        kind: item.entryKind
      })),
      { value: "流程能力；过程表现", family: "noun", kind: "phrase" },
      { value: "样本数量；抽样规模", family: "noun", kind: "phrase" },
      { value: "控制要求；管控条件", family: "noun", kind: "phrase" },
      { value: "客户需求；用户期望", family: "noun", kind: "phrase" }
    ];
    const uniqueCandidates = new Map<string, { value: string; label: string; family: string; kind: string }>();
    for (const candidate of rawCandidates) {
      const label = compactQuizMeaning(candidate.value);
      if (
        !candidate.value ||
        candidate.value === answer ||
        label === answerLabel ||
        quizMeaningsOverlap(answer, candidate.value) ||
        uniqueCandidates.has(label)
      ) continue;
      uniqueCandidates.set(label, { ...candidate, label });
    }
    const candidates = [...uniqueCandidates.values()].sort((a, b) => {
      const kindDelta = Number(b.kind === targetKind) - Number(a.kind === targetKind);
      if (kindDelta !== 0) return kindDelta;
      const familyDelta = Number(b.family === targetFamily) - Number(a.family === targetFamily);
      if (familyDelta !== 0) return familyDelta;
      const lengthDelta = Math.abs(a.label.length - answerLabel.length) - Math.abs(b.label.length - answerLabel.length);
      return lengthDelta || stableTextRank(currentFlashTerm.term, a.label) - stableTextRank(currentFlashTerm.term, b.label);
    });
    const options: FlashQuizOption[] = [
      { value: answer, label: answerLabel },
      ...candidates.slice(0, 3).map(({ value, label }) => ({ value, label }))
    ];
    const offset = stableTextRank(currentFlashTerm.term, answerLabel) % options.length;
    return [...options.slice(offset), ...options.slice(0, offset)];
  }, [flashAnswerMeaning, currentFlashEntry, currentFlashTerm, savedTerms, termIndex]);
  const textScaleIndex = textScaleOrder.indexOf(readerPreferences.textScale);
  const pageGroups = useMemo(() => buildPageGroups(lesson?.sections ?? []), [lesson]);
  const keyboardLookupBlockId = useMemo(() => {
    if (language !== "en" || !lesson) {
      return "";
    }
    for (const section of lesson.sections) {
      const block = section.content.en.find((item) => item.kind !== "image" && Boolean(readableBlockText(item)));
      if (block) {
        return block.id;
      }
    }
    return "";
  }, [language, lesson]);
  const chapterProgress = lesson
    ? Math.round(
        ((Math.max(lesson.pageStart, Math.min(currentPage, lesson.pageEnd)) - lesson.pageStart + 1) /
          Math.max(1, lesson.pageEnd - lesson.pageStart + 1)) *
          100
      )
    : 0;
  const currentLessonIndex = lesson && manual ? manual.chapters.findIndex((chapter) => chapter.id === lesson.id) : -1;
  const nextLesson = manual && currentLessonIndex >= 0 ? manual.chapters[currentLessonIndex + 1] : undefined;
  const currentChapterCompleted = lesson ? isChapterCompleted(chapterProgressMap, currentBookId, lesson.id) : false;
  const completedChapterCount = manual
    ? manual.chapters.filter((chapter) => isChapterCompleted(chapterProgressMap, currentBookId, chapter.id)).length
    : 0;
  const isOverlayOpen = Boolean(activeLookup || activeAiAssist || showToc || showVocab || showNotes);

  useEffect(() => {
    fetch(catalogPath)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`catalog load failed: ${response.status}`);
        }
        return response.json() as Promise<CatalogData>;
      })
      .then((data) => {
        setCatalog(data);
        const savedBookId = loadInitialBookId(initialPositionRef.current.bookId);
        const nextBook = data.books.find((book) => book.bookId === savedBookId) ?? data.books[0];
        setActiveBookId(current => current.startsWith("personal-") ? current : savedBookId.startsWith("personal-") ? savedBookId : nextBook.bookId);
      })
      .catch(() => {
        setCatalog(fallbackCatalog);
        setActiveBookId(current => current.startsWith("personal-") ? current : fallbackCatalog.defaultBookId);
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(bundledQuestionBankPath, { cache: "no-store" })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`bundled question bank unavailable: ${response.status}`);
        }
        return response.json() as Promise<Partial<QuestionBankPayload>>;
      })
      .then((payload) => {
        if (!cancelled) {
          const bank = normalizeQuestionBank({ ...payload, sourceType: "user-private" }, "bundled-private-bank");
          setBundledQuestionBank(bank);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBundledQuestionBank(null);
        }
      });
    fetch(bundledQuestionDictionaryPath, { cache: "no-store" })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`bundled question dictionary unavailable: ${response.status}`);
        }
        return response.json() as Promise<TermEntry[]>;
      })
      .then((entries) => {
        if (!cancelled) {
          setBundledQuestionDictionary(Array.isArray(entries) ? entries : []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBundledQuestionDictionary([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!manual || manual.bookId !== currentBookId || termIndex.size === 0) {
      return;
    }
    setSavedTerms((items) => {
      let changed = false;
      const next = items.map((item) => {
        if (item.bookId !== currentBookId) {
          return item;
        }
        // A saved authored sentence must not be reinterpreted using a generic dictionary entry.
        if (item.exactSelection || savedAiMeaning(item)) return item;
        if (phraseRanges.some(({card}) => card.sourceSentence === item.exampleText &&
          normalizeLookup(card.term) === normalizeLookup(item.term))) return item;
        const target = resolveDictionaryTarget(
          item.term,
          item.sourceText,
          item.sourceStart,
          item.sourceEnd,
          (key) => termIndex.get(key)
        );
        const storedSourceMatches = item.sourceStart !== undefined
          && item.sourceEnd !== undefined
          && item.sourceStart >= 0
          && item.sourceEnd >= item.sourceStart
          && item.sourceText.slice(item.sourceStart, item.sourceEnd).trim().toLocaleLowerCase() === item.term.trim().toLocaleLowerCase();
        const entry = target?.entry ?? (normalizeLookup(item.term).includes(" ")
          ? termIndex.get(normalizeLookup(item.term))
          : lookupCandidates(item.term).map((key) => termIndex.get(key)).find(Boolean));
        if (!entry || entry.translation === "待完善") {
          return item;
        }
        const resolvedTerm = target?.query || item.term;
        const savedSection = item.sourceType === "manual"
          ? manual.chapters.flatMap((chapter) => chapter.sections).find((section) => section.id === item.sectionId)
          : undefined;
        const contextSourceText = item.exampleText || item.sourceText;
        const alignedTranslation = alignedBlockTranslation(
          savedSection,
          item.blockId,
          item.page,
          manual.contextGlosses,
          contextSourceText
        )
          || (item.sourceType === "question" || !item.bookId.startsWith("personal-") ? item.exampleTranslation || item.sourceTranslation : undefined);
        const context = resolveContextExplanation({
          query: resolvedTerm,
          dictionaryTranslation: entry.translation,
          partOfSpeech: entry.partOfSpeech,
          sourceText: contextSourceText,
          sourceTranslation: alignedTranslation,
          personal: item.bookId.startsWith("personal-"),
          contextGloss: item.blockId ? manual.contextGlosses?.[item.blockId] : undefined
        });
        const shouldReplaceContext = !item.contextCorrectionId;
        const resolvedExampleText = context.exampleText || contextSourceText;
        const resolvedExampleTranslation = context.exampleTranslation &&
          ["curated", "high", "accepted-correction"].includes(context.evidence) &&
          isReliableStudyTranslation(resolvedExampleText, context.exampleTranslation)
          ? context.exampleTranslation
          : item.sourceType === "question" && isReliableStudyTranslation(resolvedExampleText, item.exampleTranslation)
            ? item.exampleTranslation
            : undefined;
        const updated: SavedTerm = {
          ...item,
          term: resolvedTerm,
          translation: entry.translation,
          dictionaryMeaning: entry.translation,
          entryKind: target?.entryKind ?? (normalizeLookup(resolvedTerm).includes(" ") ? "phrase" : "word"),
          partOfSpeech: entry.partOfSpeech || item.partOfSpeech,
          phonetic: entry.phonetic || item.phonetic,
          wordRoot: entry.wordRoot || item.wordRoot,
          wordForms: entry.wordForms?.length ? entry.wordForms : item.wordForms,
          englishDefinition: entry.englishDefinition || item.englishDefinition,
          dictionaryExplanation: entry.explanation || item.dictionaryExplanation,
          sourceStart: target?.sourceStart ?? (storedSourceMatches ? item.sourceStart : undefined),
          sourceEnd: target?.sourceEnd ?? (storedSourceMatches ? item.sourceEnd : undefined),
          sourceOccurrence: target?.sourceOccurrence ?? (storedSourceMatches ? item.sourceOccurrence : undefined),
          sourceTranslation: item.contextCorrectionId ? item.sourceTranslation : alignedTranslation || item.sourceTranslation,
          contextMeaning: shouldReplaceContext ? context.meaning : item.contextMeaning,
          contextExplanation: shouldReplaceContext ? context.explanation : item.contextExplanation || context.explanation,
          exampleText: item.contextCorrectionId ? item.exampleText : resolvedExampleText,
          exampleTranslation: item.contextCorrectionId ? item.exampleTranslation : resolvedExampleTranslation
        };
        const fields: (keyof SavedTerm)[] = [
          "term", "translation", "dictionaryMeaning", "entryKind", "partOfSpeech", "phonetic", "wordRoot", "wordForms", "englishDefinition",
          "dictionaryExplanation", "sourceStart", "sourceEnd", "sourceOccurrence", "sourceTranslation", "contextMeaning",
          "contextExplanation", "exampleText", "exampleTranslation"
        ];
        const differs = fields.some((field) => JSON.stringify(updated[field]) !== JSON.stringify(item[field]));
        if (differs) {
          changed = true;
          return updated;
        }
        return item;
      });
      return changed ? next : items;
    });
  }, [currentBookId, manual, termIndex, phraseRanges]);

  useEffect(() => {
    if (!activeBook || !personalReady) {
      return;
    }

    let cancelled = false;
    const requestedBookId = activeBook.bookId;
    if (view === "reader" && readerRef.current && manual?.bookId === requestedBookId && !pendingReaderDestination.current) {
      saveReadingPositionRef.current();
      pendingReaderDestination.current = { bookId: requestedBookId, position: loadReaderPosition(requestedBookId) };
    }
    setManualLoading(true);
    setLoadError("");
    try {
      window.localStorage.setItem(activeBookKey, activeBook.bookId);
    } catch {
      // Local storage can be unavailable in constrained WebView modes.
    }
    (activeBook.contentPath.startsWith("personal:")
      ? Promise.resolve(personalMaterials.find(m => `personal-${m.id}` === activeBook.bookId)).then(m => { if(!m) throw new Error("材料尚未同步，请在材料库重试。"); return materialToManual(m) as ManualData; })
      : fetch(activeBook.contentPath)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`manual load failed: ${response.status}`);
        }
        return response.json() as Promise<ManualData>;
      }))
      .then((data) => {
        if (cancelled || requestedBookId !== activeBook.bookId) {
          return;
        }
        const enriched = enrichManualData(data, activeBook);
        if (enriched.bookId !== requestedBookId) {
          throw new Error(`manual bookId mismatch: expected ${requestedBookId}, received ${enriched.bookId}`);
        }
        const savedPosition = loadReaderPosition(activeBook.bookId);
        const canRestore = (savedPosition.bookId ?? defaultBookId) === activeBook.bookId;
        const initialChapter =
          canRestore && savedPosition.sectionId
            ? enriched.chapters.find((chapter) =>
                chapter.id === savedPosition.chapterId ||
                chapter.sections.some((section) => section.id === savedPosition.sectionId)
              ) ?? enriched.chapters[0]
            : canRestore
              ? enriched.chapters.find((chapter) => chapter.id === savedPosition.chapterId) ?? enriched.chapters[0]
              : enriched.chapters[0];
        const initialSection =
          (canRestore
            ? initialChapter.sections.find((section) => section.id === savedPosition.sectionId)
            : undefined) ?? initialChapter.sections[0];
        setManual(enriched);
        setActiveChapterId(initialChapter.id);
        setActiveSectionId(initialSection.id);
        const desiredLanguage = canRestore && savedPosition.language ? savedPosition.language : language;
        const availableLanguage = initialSection.content[desiredLanguage].length ? desiredLanguage : desiredLanguage === "en" ? "zh" : "en";
        setLanguage(availableLanguage);
        const restoredPage = canRestore ? savedPosition.page ?? initialSection.page : initialSection.page;
        setCurrentPage(Math.min(enriched.pageCount, Math.max(1, restoredPage)));
        setActiveBlockId(canRestore ? savedPosition.blockId ?? "" : "");
        setManualLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        setManual(null);
        setManualLoading(false);
        setLoadError(error instanceof Error ? error.message : "manual load failed");
      });
    return () => {
      cancelled = true;
    };
  }, [activeBook?.bookId, activeBook?.contentPath, personalBook?.revision, personalBook?.updatedAt, personalReady]);

  useEffect(() => {
    const destination = pendingReaderDestination.current;
    if (view !== "reader" || manualLoading || !readerRef.current || manual?.bookId !== destination?.bookId || !destination) return;
    const frame = requestAnimationFrame(() => {
      if (destination !== pendingReaderDestination.current || !readerRef.current) return;
      placeReaderDestination(readerRef.current, destination);
      pendingReaderDestination.current = null;
      if (destination.contents) openToc();
    });
    return () => cancelAnimationFrame(frame);
  }, [view, manualLoading, currentBookId, manual]);

  useEffect(() => {
    const snapshot = JSON.stringify(savedTerms);
    if (snapshot === persistenceSnapshotsRef.current.terms) {
      return;
    }
    if (persistSavedTerms(savedTerms) !== false) persistenceSnapshotsRef.current.terms = snapshot;
  }, [savedTerms]);

  useEffect(() => startLearningActivitySync(), []);
  useEffect(() => startDailyLearningAutoSync(), []);

  useEffect(() => {
    const observe = () => {
      if (document.visibilityState !== "visible") return;
      const readable = vocabularyStorageReadable() && persistenceSnapshotsRef.current.terms === JSON.stringify(savedTerms);
      void captureLearningVocabulary(savedTerms, new Date(), readable).catch(reportLearningActivityError);
    };
    observe();
    const heartbeat = window.setInterval(observe, 60000);
    document.addEventListener("visibilitychange", observe);
    return () => { window.clearInterval(heartbeat); document.removeEventListener("visibilitychange", observe); };
  }, [savedTerms]);

  useEffect(() => {
    if (view !== "reader" || !manual || manual.bookId !== currentBookId) return;
    if (personalBook && personalBook.kind !== "article") return;
    return startReadingContactTracker({ bookId: currentBookId, version: manual.version, language });
  }, [view, currentBookId, manual?.bookId, manual?.version, language, personalBook?.kind]);

  useEffect(() => {
    setContextCorrectionBundle(loadContextCorrectionBundle(currentBookId, manual?.version ?? "0.2.0"));
  }, [currentBookId, manual?.version]);

  useEffect(() => {
    const snapshot = JSON.stringify(contextCorrectionBundle);
    if (skipNextCorrectionPersistenceRef.current) {
      skipNextCorrectionPersistenceRef.current = false;
      persistenceSnapshotsRef.current.contextCorrections = snapshot;
      return;
    }
    if (snapshot === persistenceSnapshotsRef.current.contextCorrections) {
      return;
    }
    if (persistContextCorrectionBundle(contextCorrectionBundle) !== false) persistenceSnapshotsRef.current.contextCorrections = snapshot;
  }, [contextCorrectionBundle]);

  useEffect(() => {
    getDeepSeekKeyStatus()
      .then(setDeepSeekKeyStatus)
      .catch(() => setDeepSeekKeyStatus({ configured: false, storage: "session-only" }));
  }, []);

  useEffect(() => {
    if (!activeLookup) {
      aiRequestRef.current += 1;
      lookupAbort.current?.abort();
      setAiLookupState({ lookupId: "", status: "idle" });
    }
  }, [activeLookup]);

  useEffect(() => {
    if (!activeAiAssist) {
      aiStudyRequestRef.current += 1;
      readingAbort.current?.abort();
    }
  }, [activeAiAssist]);

  useEffect(() => {
    const snapshot = JSON.stringify(savedNotes);
    if (snapshot === persistenceSnapshotsRef.current.notes) {
      return;
    }
    if (persistSavedNotes(savedNotes) !== false) persistenceSnapshotsRef.current.notes = snapshot;
  }, [savedNotes]);

  useEffect(() => {
    const snapshot = JSON.stringify(savedFavorites);
    if (snapshot === persistenceSnapshotsRef.current.favorites) {
      return;
    }
    if (persistSavedFavorites(savedFavorites) !== false) persistenceSnapshotsRef.current.favorites = snapshot;
  }, [savedFavorites]);

  useEffect(() => {
    const snapshot = JSON.stringify(chapterProgressMap);
    if (snapshot === persistenceSnapshotsRef.current.chapterProgress) {
      return;
    }
    if (persistChapterProgress(chapterProgressMap) !== false) persistenceSnapshotsRef.current.chapterProgress = snapshot;
  }, [chapterProgressMap]);

  useEffect(() => {
    const snapshot = JSON.stringify(dailyStats);
    if (snapshot === persistenceSnapshotsRef.current.daily) {
      return;
    }
    if (persistDailyStats(dailyStats) !== false) persistenceSnapshotsRef.current.daily = snapshot;
  }, [dailyStats]);

  useEffect(() => {
    const snapshot = JSON.stringify(userQuestionBank);
    if (snapshot === persistenceSnapshotsRef.current.questionBank) {
      return;
    }
    if (persistUserQuestionBank(userQuestionBank) !== false) persistenceSnapshotsRef.current.questionBank = snapshot;
  }, [userQuestionBank]);

  useEffect(() => {
    const snapshot = JSON.stringify(questionProgress);
    if (snapshot === persistenceSnapshotsRef.current.questionProgress) {
      return;
    }
    if (persistQuestionProgress(questionProgress) !== false) persistenceSnapshotsRef.current.questionProgress = snapshot;
  }, [questionProgress]);

  useEffect(() => {
    const snapshot = JSON.stringify(examResults);
    if (snapshot === persistenceSnapshotsRef.current.examResults) {
      return;
    }
    if (persistExamResults(examResults) !== false) persistenceSnapshotsRef.current.examResults = snapshot;
  }, [examResults]);

  useEffect(() => {
    persistReaderPreferences(readerPreferences.theme, readerPreferences.textScale);
  }, [readerPreferences]);

  useEffect(() => {
    document.documentElement.dataset.readerTheme = readerPreferences.theme;
  }, [readerPreferences.theme]);

  useEffect(() => {
    if (view !== "splash") {
      return;
    }
    let hasSeenSplash = false;
    try {
      hasSeenSplash = window.localStorage.getItem(noticeAcceptedKey) === "true";
    } catch {
      hasSeenSplash = false;
    }
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(noticeAcceptedKey, "true");
      } catch {
        // The opening can still finish when persistence is unavailable.
      }
      setView("home");
    }, reduceMotion ? 80 : hasSeenSplash ? 900 : 2600);
    return () => window.clearTimeout(timer);
  }, [view]);

  useEffect(() => {
    const timer = window.setInterval(() => setReviewClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setDailyStats((stats) => {
      const next = normalizeDailyStats(stats, new Date(reviewClock));
      return next.planVersion === stats.planVersion &&
        next.day === stats.day &&
        next.baseGoal === stats.baseGoal &&
        next.goal === stats.goal &&
        next.completed === stats.completed &&
        next.checkedInToday === stats.checkedInToday &&
        next.streak === stats.streak &&
        next.missedDays === stats.missedDays
        ? stats
        : next;
    });
  }, [reviewClock]);

  useEffect(() => {
    setQuestionIndex(0);
    setSelectedQuestionAnswers([]);
    setRevealedQuestionId(null);
  }, [questionChapterFilter, questionDifficultyFilter, questionDomainFilter]);

  useEffect(() => {
    if (questionMode !== "exam" || !examStartedAt || examFinishedResult || examQuestionIds.length === 0) {
      return;
    }

    const deadline = Date.parse(examStartedAt) + examMinutes * 60_000;
    function updateCountdown() {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setExamRemainingSeconds(remaining);
      if (remaining === 0 && !examSubmissionRef.current) {
        finishExam();
      }
    }

    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [allQuestions, examAnswers, examFinishedResult, examMinutes, examQuestionIds, examStartedAt, questionMode]);

  useEffect(() => {
    persistReviewSession(flashSession);
    ratingLock.current = false;
  }, [flashSession]);

  useEffect(() => {
    setFlashAiStatus("idle");
    setFlashAiMessage("");
  }, [currentFlashTermId]);

  useEffect(() => {
    if (!flashReviewActive) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      document.querySelector<HTMLElement>(flashReviewStage === "answer" ? ".flashDictionarySummary" :
        flashReviewStage === "complete" ? ".flashCompleteState h2" : "[data-review-word]")?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [flashReviewActive, flashReviewIndex, flashReviewStage]);

  useEffect(() => {
    const reader = readerRef.current;
    if (view !== "reader" || !reader || !activeChapterId || !activeSectionId || manual?.bookId !== currentBookId) return;
    let timer: number | undefined;
    function savePosition() {
      if (!reader?.isConnected || document.body.style.position === "fixed" || document.documentElement.dataset.transitionKind) return;
      const { partStart, partRatio } = personalBook ? visiblePersonalPart(reader, readerAnchorOffset()) : {};
      const nextPosition = {
        bookId: currentBookId, bookTitle: currentBookTitleZh,
        chapterId: activeChapterId, sectionId: activeSectionId, blockId: activeBlockId || undefined,
        page: currentPage, language, scrollY: window.scrollY, partStart, partRatio
      };
      if (personalBook) setReadingPartStart(partStart ?? 0);
      persistReaderPosition(nextPosition);
      setReaderPositions(positions => ({ ...positions, [currentBookId]: { ...nextPosition, updatedAt: new Date().toISOString() } }));
    }
    function scheduleSave() {
      window.clearTimeout(timer);
      timer = window.setTimeout(savePosition, 140);
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") savePosition();
    }
    saveReadingPositionRef.current = savePosition;
    scheduleSave();
    window.addEventListener("scroll", scheduleSave, { passive: true });
    window.addEventListener("pagehide", savePosition);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      saveReadingPositionRef.current = () => {};
      window.clearTimeout(timer);
      window.removeEventListener("scroll", scheduleSave);
      window.removeEventListener("pagehide", savePosition);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeBlockId, activeChapterId, activeSectionId, currentBookId, currentBookTitleZh, currentPage, language, manual?.bookId, personalBook, view]);

  useEffect(() => {
    overlayRef.current = activeLookup
      ? "lookup"
      : activeAiAssist
        ? "ai"
        : showToc
          ? "toc"
          : showVocab
            ? "vocab"
            : showNotes
              ? "notes"
              : null;
  }, [activeAiAssist, activeLookup, showToc, showVocab, showNotes]);

  useEffect(() => {
    if (!isOverlayOpen) {
      return;
    }
    const panel = overlayPanelRef.current;
    if (!panel) {
      return;
    }
    const activePanel = panel;
    overlayReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusableSelector = [
      "button:not([disabled])",
      "a[href]",
      "input:not([disabled])",
      "textarea:not([disabled])",
      "select:not([disabled])",
      '[tabindex]:not([tabindex="-1"])'
    ].join(",");
    const focusableItems = () => Array.from(activePanel.querySelectorAll<HTMLElement>(focusableSelector))
      .filter((item) => item.getClientRects().length > 0 && item.getAttribute("aria-hidden") !== "true");
    const focusFrame = window.requestAnimationFrame(() => {
      const closeButton = activePanel.querySelector<HTMLElement>(".closeButton");
      (closeButton ?? focusableItems()[0] ?? activePanel).focus({ preventScroll: true });
    });

    function handleOverlayKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeOverlayFromControl();
        return;
      }
      if (event.key !== "Tab") {
        return;
      }
      const items = focusableItems();
      if (items.length === 0) {
        event.preventDefault();
        activePanel.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !activePanel.contains(active))) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && (active === last || !activePanel.contains(active))) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    }

    document.addEventListener("keydown", handleOverlayKeyDown, true);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleOverlayKeyDown, true);
      const returnTarget = overlayReturnFocusRef.current;
      overlayReturnFocusRef.current = null;
      if (returnTarget?.isConnected) {
        window.requestAnimationFrame(() => returnTarget.focus({ preventScroll: true }));
      }
    };
  }, [isOverlayOpen]);

  useEffect(() => {
    if (!isOverlayOpen) {
      const lockedY = savedScrollLockRef.current;
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.left = "";
      document.body.style.right = "";
      document.body.style.width = "";
      if (lockedY > 0) {
        window.scrollTo({ top: lockedY });
      }
      savedScrollLockRef.current = 0;
      return;
    }

    savedScrollLockRef.current = window.scrollY;
    document.body.style.position = "fixed";
    document.body.style.top = `-${savedScrollLockRef.current}px`;
    document.body.style.left = "0";
    document.body.style.right = "0";
    document.body.style.width = "100%";

    return () => {
      const lockedY = savedScrollLockRef.current;
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.left = "";
      document.body.style.right = "";
      document.body.style.width = "";
      if (lockedY > 0) {
        window.scrollTo({ top: lockedY });
      }
      savedScrollLockRef.current = 0;
    };
  }, [isOverlayOpen]);

  useEffect(() => {
    function handlePopState() {
      if (!overlayHistoryRef.current && !overlayRef.current) {
        return;
      }
      overlayHistoryRef.current = false;
      closeOverlay();
    }

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  nativeBackHandlerRef.current = (canGoBack) => {
    if (view === "reader" && !window.dispatchEvent(new Event(cancelReaderInk, { cancelable: true }))) return;
    const editorClose = document.querySelector<HTMLButtonElement>('.fv-dialog [aria-label="关闭编辑"]');
    if (editorClose) { editorClose.click(); return; }
    if (view === "chat" && document.activeElement instanceof HTMLTextAreaElement) {
      document.activeElement.blur();
      return;
    }
    const transitionKind = document.documentElement.dataset.transitionKind;
    if (transitionKind) {
      const originView = transitionOriginViewRef.current;
      transitionCleanupRef.current?.();
      if (transitionKind === "navigation" && originView && originView !== view) {
        setView(originView);
      }
      return;
    }

    if (readerMenuOpen) {
      setReaderMenuOpen(false);
      return;
    }

    if (overlayRef.current) {
      closeOverlayFromNativeBack();
      return;
    }

    if (view === "reader" && selectedPhrase) { dismissPassage(); return; }

    if (isImmersive) {
      setImmersiveMode(false);
      return;
    }

    if (view === "reader") { returnFromReader(); return; }
    if (view === "settings" && assistantSettingsFromChat.current) {
      navigateTo("chat");
      return;
    }

    if (view === "vocab" && flashReviewActive) {
      setFlashReviewActive(false);
      return;
    }

    if (view === "questions" && questionMode !== "home") {
      returnToQuestionHome();
      return;
    }

    if (view === "home" && !window.dispatchEvent(new Event(dailyLearningCancelOpenEvent, { cancelable: true }))) return;

    if (view !== "home" && view !== "splash") {
      setView("home");
      return;
    }

    if (canGoBack) {
      window.history.back();
      return;
    }

    void CapacitorApp.exitApp();
  };

  useEffect(() => {
    let removed = false;
    let listener: { remove: () => Promise<void> } | undefined;

    // Some WebViews report a single physical press through both bridges.
    // Consume its matching second event, while allowing a second actual press.
    let pendingBack: { source: "document" | "plugin"; at: number } | undefined;
    const dispatchNativeBack = (canGoBack: boolean, source: "document" | "plugin") => {
      const now = performance.now();
      if (pendingBack && pendingBack.source !== source && now - pendingBack.at < 350) {
        pendingBack = undefined;
        return;
      }
      if (pendingBack?.source === source && now - pendingBack.at < 60) return;
      pendingBack = { source, at: now };
      nativeBackHandlerRef.current(canGoBack);
    };

    const handleDocumentBack = () => dispatchNativeBack(window.history.length > 1, "document");
    document.addEventListener("backbutton", handleDocumentBack);

    void CapacitorApp.toggleBackButtonHandler({ enabled: true }).catch(() => undefined);

    CapacitorApp.addListener("backButton", ({ canGoBack }) => {
      dispatchNativeBack(canGoBack, "plugin");
    }).then((handle) => {
      if (removed) {
        void handle.remove();
        return;
      }
      listener = handle;
    });

    return () => {
      removed = true;
      document.removeEventListener("backbutton", handleDocumentBack);
      void listener?.remove();
    };
  }, []);

  useEffect(() => {
    if (!readerMenuOpen) {
      return;
    }
    function closeReaderMenuWithEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      setReaderMenuOpen(false);
    }
    document.addEventListener("keydown", closeReaderMenuWithEscape, true);
    return () => document.removeEventListener("keydown", closeReaderMenuWithEscape, true);
  }, [readerMenuOpen]);

  useEffect(() => {
    const root = readerRef.current;
    if (view !== "reader" || !root || !lesson) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        const sectionId = visible?.target.getAttribute("data-section-id");
        if (sectionId) {
          setActiveSectionId(sectionId);
        }
      },
      { rootMargin: "-80px 0px -55% 0px", threshold: [0.2, 0.6] }
    );
    root.querySelectorAll("[data-section-id]").forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [lesson, view]);

  useEffect(() => {
    const root = readerRef.current;
    if (view !== "reader" || !root || !lesson) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => {
            const aDistance = Math.abs(a.boundingClientRect.top - readerAnchorOffset());
            const bDistance = Math.abs(b.boundingClientRect.top - readerAnchorOffset());
            return aDistance - bDistance;
          })[0];
        if (!visible) {
          return;
        }
        const blockNode = visible.target as HTMLElement;
        const page = Number(blockNode.dataset.page);
        const blockId = blockNode.dataset.blockId ?? "";
        const sectionId = blockNode.closest<HTMLElement>("[data-section-id]")?.dataset.sectionId;
        if (Number.isFinite(page)) {
          setCurrentPage(page);
        }
        if (blockId) {
          setActiveBlockId(blockId);
        }
        if (sectionId) {
          setActiveSectionId(sectionId);
        }
      },
      { rootMargin: "-110px 0px -65% 0px", threshold: [0.01, 0.25, 0.6] }
    );
    root.querySelectorAll("[data-block-id]").forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [language, lesson, view]);

  useEffect(() => {
    const pending = pendingLanguageScrollRef.current;
    if (!pending) {
      return;
    }
    const pendingScroll = pending;

    function restorePendingScroll(finalAttempt = false) {
      if (pendingLanguageScrollRef.current !== pendingScroll) return;
      const sectionNode = document.querySelector<HTMLElement>(`[data-section-id="${pendingScroll.sectionId}"]`);
      if (!sectionNode) {
        if (finalAttempt) {
          pendingLanguageScrollRef.current = null;
        }
        return;
      }

      const sectionTop = window.scrollY + sectionNode.getBoundingClientRect().top;
      const sectionFallbackTop =
        sectionTop + sectionNode.scrollHeight * pendingScroll.sectionOffsetRatio - readerAnchorOffset();
      const bodyNode = sectionNode.querySelector<HTMLElement>(".sectionBody");
      const stableTargetBlock = pendingScroll.blockId
        ? bodyNode?.querySelector<HTMLElement>(`[data-block-id="${pendingScroll.blockId}"]`)
        : undefined;
      if (stableTargetBlock) {
        const blockTop = window.scrollY + stableTargetBlock.getBoundingClientRect().top;
        const targetTop =
          blockTop + stableTargetBlock.scrollHeight * pendingScroll.blockOffsetRatio - readerAnchorOffset();
        window.scrollTo({ top: Math.max(0, targetTop) });
        if (finalAttempt) {
          pendingLanguageScrollRef.current = null;
        }
        return;
      }
      const targetBlockCount = bodyNode?.children.length ?? 0;
      const blockCountDifference = Math.abs(pendingScroll.sourceBlockCount - targetBlockCount);
      const blockCountDifferenceRatio =
        blockCountDifference / Math.max(1, pendingScroll.sourceBlockCount, targetBlockCount);
      const shouldUseSectionRatio =
        targetBlockCount <= pendingScroll.blockIndex || blockCountDifferenceRatio > 0.2;
      if (shouldUseSectionRatio) {
        window.scrollTo({ top: Math.max(0, sectionFallbackTop) });
        if (finalAttempt) {
          pendingLanguageScrollRef.current = null;
        }
        return;
      }
      const targetBlock = bodyNode?.children[pendingScroll.blockIndex] as HTMLElement | undefined;
      if (!targetBlock) {
        window.scrollTo({ top: Math.max(0, sectionFallbackTop) });
        if (finalAttempt) {
          pendingLanguageScrollRef.current = null;
        }
        return;
      }

      const blockTop = window.scrollY + targetBlock.getBoundingClientRect().top;
      const targetTop =
        blockTop + targetBlock.scrollHeight * pendingScroll.blockOffsetRatio - readerAnchorOffset();
      window.scrollTo({ top: Math.max(0, targetTop) });
      if (finalAttempt) {
        pendingLanguageScrollRef.current = null;
      }
    }

    // Font and image layout can settle late. Once a reader touches the text
    // or starts scrolling, their newly chosen position takes precedence.
    const gestures = new AbortController();
    const stopRestoring = () => {
      if (pendingLanguageScrollRef.current === pendingScroll) pendingLanguageScrollRef.current = null;
      gestures.abort();
    };
    const gestureOptions = { capture: true, passive: true, signal: gestures.signal };
    document.addEventListener("touchmove", stopRestoring, gestureOptions);
    document.addEventListener("wheel", stopRestoring, gestureOptions);
    document.addEventListener("pointerdown", event => {
      if (event.target instanceof Element && event.target.closest(".readerPanel")) stopRestoring();
    }, gestureOptions);
    document.addEventListener("keydown", event => {
      if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) stopRestoring();
    }, gestureOptions);
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => restorePendingScroll(false));
    });
    const timers = [80, 180, 300, 700].map((delay, index, values) =>
      window.setTimeout(() => restorePendingScroll(index === values.length - 1), delay)
    );
    return () => {
      gestures.abort();
      window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [isImmersive, language]);

  useEffect(() => {
    if (view !== "reader") {
      return;
    }
    const frame = window.requestAnimationFrame(centerActivePageInRail);
    return () => window.cancelAnimationFrame(frame);
  }, [currentPage, lesson?.id, view]);

  function centerActivePageInRail() {
    const rail = chapterRailRef.current;
    const current = rail?.querySelector<HTMLElement>(".sectionPill.active");
    if (!rail || !current || !rail.clientWidth) return;
    const offset = current.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    rail.scrollLeft += offset - (rail.clientWidth - current.offsetWidth) / 2;
  }

  useEffect(() => {
    if (view !== "reader") { setSelectedPhrase(null); return; }
    function handleSelectionChange() {
      const root = readerRef.current;
      const selection = window.getSelection();
      if (!root || !selection?.rangeCount || selection.isCollapsed) { setSelectedPhrase(null); return; }
      const quote = capturePassage(root, selection.getRangeAt(0));
      if (!quote) { setSelectedPhrase(null); return; }
      const first = quote.segments[0];
      const section = lesson?.sections.find(candidate => candidate.id === first.sectionId);
      const block = section?.content[language].find(candidate => candidate.id === first.blockId);
      if (!section || !block) { setSelectedPhrase(null); return; }
      const cell = first.cell === undefined ? null : Array.from(root.querySelectorAll<HTMLElement>(
        `[data-block-id="${CSS.escape(first.blockId)}"] td`))[first.cell];
      const sourceText = cell?.textContent ?? block.text ?? quote.text;
      const compact = normalizeLookup(quote.text).split(" ");
      const canLookup = language === "en" && quote.segments.length === 1 && /[A-Za-z]/.test(quote.text)
        && compact.length <= 12 && quote.text.length <= 140 && !/[.!?。！？](?:[”"’)]|\s|$)/u.test(quote.text);
      setSelectedPhrase({ quote, text: quote.text, page: block.page ?? section.page, sectionId: section.id,
        blockId: block.id, sourceText, sourceStart: first.start, sourceEnd: first.end, canLookup });
    }
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => document.removeEventListener("selectionchange", handleSelectionChange);
  }, [view, language, lesson]);

  function runSpatialTransition(
    kind: "navigation" | "language",
    update: () => void,
    options: {
      prepareDestination?: () => void | Promise<void>;
      direction?: number;
    } = {}
  ) {
    transitionCleanupRef.current?.();
    const root = document.documentElement;
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const owner = transitionOwnerRef.current + 1;
    transitionOwnerRef.current = owner;
    transitionOriginViewRef.current = kind === "navigation" ? view : null;
    let cleaned = false;

    const commit = () => {
      flushSync(update);
    };

    const prepareDestination = async () => {
      try {
        await options.prepareDestination?.();
      } catch {
        // Navigation must still complete if a destination takes too long to prepare.
      }
    };

    function clearTransitionState() {
      if (cleaned) return;
      cleaned = true;
      if (transitionOwnerRef.current === owner) {
        delete root.dataset.transitionKind;
        transitionOriginViewRef.current = null;
        if (document.querySelector('[data-app-view="reader"]')) requestAnimationFrame(() => saveReadingPositionRef.current());
      }
      if (transitionCleanupRef.current === clearTransitionState) {
        transitionCleanupRef.current = null;
      }
    }
    transitionCleanupRef.current = clearTransitionState;

    root.dataset.transitionKind = kind;

    if (prefersReducedMotion) {
      commit();
      void prepareDestination().finally(clearTransitionState);
      return;
    }

    if (kind === "language") {
      let languageCancelled = false;
      let fadeOut: Animation | undefined;
      let fadeIn: Animation | undefined;
      let sourceSurface = document.querySelector<HTMLElement>(".readerPanel");
      let targetSurface: HTMLElement | null = null;
      const cleanupLanguage = () => {
        if (languageCancelled) return;
        languageCancelled = true;
        fadeOut?.cancel();
        fadeIn?.cancel();
        if (transitionOwnerRef.current === owner) {
          sourceSurface?.style.removeProperty("opacity");
          targetSurface?.style.removeProperty("opacity");
        }
        if (transitionCleanupRef.current === cleanupLanguage) {
          transitionCleanupRef.current = null;
        }
        clearTransitionState();
      };
      transitionCleanupRef.current = cleanupLanguage;
      void (async () => {
        fadeOut = sourceSurface?.animate(
          [{ opacity: 1 }, { opacity: 0 }],
          { duration: 120, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" }
        );
        if (fadeOut) {
          await fadeOut.finished.catch(() => undefined);
        } else {
          await nextTransitionTask(120);
        }
        if (languageCancelled || transitionOwnerRef.current !== owner) return;
        commit();
        await prepareDestination();
        targetSurface = document.querySelector<HTMLElement>(".readerPanel");
        if (targetSurface) targetSurface.style.opacity = "0";
        fadeOut?.cancel();
        if (languageCancelled || transitionOwnerRef.current !== owner) return;
        await nextTransitionTask();
        fadeIn = targetSurface?.animate(
          [{ opacity: 0 }, { opacity: 1 }],
          { duration: 220, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "forwards" }
        );
        if (fadeIn) await fadeIn.finished.catch(() => undefined);
        if (!languageCancelled && transitionOwnerRef.current === owner) {
          targetSurface?.style.removeProperty("opacity");
        }
      })().catch(() => undefined).finally(cleanupLanguage);
      return;
    }

    if (kind === "navigation") {
      let cancelled = false;
      let targetFade: Animation | undefined;
      const cleanupNavigation = () => {
        if (cancelled) return;
        cancelled = true;
        targetFade?.cancel();
        if (transitionCleanupRef.current === cleanupNavigation) {
          transitionCleanupRef.current = null;
        }
        clearTransitionState();
      };
      transitionCleanupRef.current = cleanupNavigation;
      commit();
      void (async () => {
        await prepareDestination();
        if (cancelled || transitionOwnerRef.current !== owner) return;
        const content = document.querySelector<HTMLElement>(".appShell > .appPageContent, .appShell .readerPanel");
        const from = options.direction
          ? `translateX(${Math.sign(options.direction) * 14}px)`
          : "translateY(9px)";
        targetFade = content?.animate(
          [{ opacity: .58, transform: from }, { opacity: 1, transform: "none" }],
          { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
        if (targetFade) await targetFade.finished.catch(() => undefined);
      })().catch(() => undefined).finally(cleanupNavigation);
      return;
    }

    commit();
    void prepareDestination().finally(clearTransitionState);
  }

  function nextTransitionTask(delay = 0): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, delay));
  }

  async function awaitReaderDestination(destination: ReaderDestination) {
    // The transition may finish while a slow textbook loads. The mounted reader still applies its destination.
    const deadline = performance.now() + 2000;
    while (pendingReaderDestination.current === destination && performance.now() < deadline) await nextTransitionTask(16);
  }

  function placeReaderDestination(shell: HTMLElement, destination: ReaderDestination) {
    const { position: savedPosition, source } = destination;
    const part = savedPosition.partStart === undefined ? null
      : shell.querySelector<HTMLElement>(`[data-reading-part="${savedPosition.partStart}"]`);
    if (source?.quote) {
      const ranges = resolvePassageRanges(shell, source.quote.segments);
      if (ranges.length) {
        const top = ranges[0].getClientRects()[0]?.top;
        if (top !== undefined) window.scrollBy({ top: top - window.innerHeight * 0.33, behavior: "instant" });
        if (typeof Highlight !== "undefined" && CSS.highlights) {
          const highlight = new Highlight(...ranges);
          CSS.highlights.set("fly-quote-return", highlight);
          window.setTimeout(() => {
            if (CSS.highlights.get("fly-quote-return") === highlight) CSS.highlights.delete("fly-quote-return");
          }, 3000);
        }
        return;
      }
      setPassageMessage("原文已变动，收藏中仍保留当时的文字。");
    }
    if (source) {
      const section = shell.querySelector<HTMLElement>(`[data-section-id="${CSS.escape(source.sectionId)}"]`);
      const block = source.blockId ? section?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(source.blockId)}"]`) : null;
      const tokens = source.sourceStart === undefined || source.sourceEnd === undefined ? []
        : Array.from(block?.querySelectorAll<HTMLElement>(".wordToken[data-source-start]") ?? [])
          .filter(token => Number(token.dataset.sourceStart) < source.sourceEnd! && Number(token.dataset.sourceEnd) > source.sourceStart!);
      if (tokens.length) {
        tokens.forEach(token => token.classList.add("sourceTermHighlight"));
        tokens[0].scrollIntoView({ block: "center", inline: "nearest" });
        window.setTimeout(() => tokens.forEach(token => token.classList.remove("sourceTermHighlight")), 2600);
      } else if (block || section) {
        window.scrollTo({ top: window.scrollY + (block || section)!.getBoundingClientRect().top - readerAnchorOffset(), behavior: "instant" });
      }
    } else if (part) {
      const rect = part.getBoundingClientRect();
      window.scrollTo({ top: window.scrollY + rect.top + rect.height * (savedPosition.partRatio ?? 0) - readerAnchorOffset(), behavior: "instant" });
    } else if (typeof savedPosition.scrollY === "number") {
      window.scrollTo({ top: Math.max(0, savedPosition.scrollY), left: 0, behavior: "instant" });
    } else if (savedPosition.sectionId) {
      document.querySelector(`[data-section-id="${savedPosition.sectionId}"]`)?.scrollIntoView({ block: "start" });
    } else {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }

  function navigateTo(nextView: AppView, _source?: HTMLElement | null) {
    if (nextView !== "settings") assistantSettingsFromChat.current = false;
    if (nextView !== "home") setDailyRequest(null);
    setReaderMenuOpen(false);
    if (nextView === view) {
      window.scrollTo({ top: 0, left: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      return;
    }
    runSpatialTransition("navigation", () => {
      setView(nextView);
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }, { direction: mainNavOrder.includes(view) && mainNavOrder.includes(nextView)
      ? mainNavOrder.indexOf(nextView) - mainNavOrder.indexOf(view) : 0 });
  }

  function openVocabCollection(filter: VocabCollectionFilter, term?: SavedTerm) {
    setVocabCollectionFilter(filter);
    setVocabQuery(term?.term ?? "");
    setExpandedVocabTermId(term?.id ?? "");
    setVocabPageMode("library");
    window.requestAnimationFrame(() => window.scrollTo({ top: 0, left: 0, behavior: "auto" }));
  }

  function openBook(bookId: string, source?: HTMLElement | null, withContents = false) {
    rememberReaderOrigin(bookId, source);
    const savedPosition = loadReaderPosition(bookId);
    const destination = { bookId, position: savedPosition, contents: withContents };
    pendingReaderDestination.current = destination;
    setReadingPartStart(savedPosition.partStart ?? 0);
    runSpatialTransition("navigation", () => {
      setActiveBookId(bookId);
      setView("reader");
    }, {
      prepareDestination: () => awaitReaderDestination(destination)
    });
    setReaderMenuOpen(false);
  }

  function openBookContents(bookId: string, source?: HTMLElement | null) {
    openBook(bookId, source, true);
  }

  function rememberReaderOrigin(bookId: string, source?: HTMLElement | null) {
    if (view === "reader") return;
    const originAttribute = source?.dataset.bookContents === bookId ? "data-book-contents" : "data-open-book";
    readerOriginRef.current = { view, scrollY: window.scrollY,
      focusSelector: view === "library" ? `[${originAttribute}="${CSS.escape(bookId)}"]` : undefined };
  }

  function returnFromReader() {
    pendingLanguageScrollRef.current = null;
    const origin = readerOriginRef.current;
    cancelAnimationFrame(readerJumpFrameRef.current);
    saveReadingPositionRef.current();
    setReaderMenuOpen(false);
    setIsImmersive(false);
    runSpatialTransition("navigation", () => setView(origin.view), {
      prepareDestination: async () => {
        for (let attempt = 0; attempt < 60; attempt++) {
          if (document.querySelector(`[data-app-view="${origin.view}"]`)) break;
          await nextTransitionTask(16);
        }
        await nextTransitionTask();
        window.scrollTo({ top: origin.scrollY, left: 0, behavior: "instant" });
        if (origin.focusSelector) document.querySelector<HTMLElement>(origin.focusSelector)?.focus({ preventScroll: true });
      }
    });
  }

  function openStoredMaterial(material: PersonalMaterial) {
    if (material.deletedAt) return;
    // Install the exact loaded record before resolving a book; otherwise a cold
    // notification can briefly resolve the fallback textbook instead.
    flushSync(() => {
      setDailyRequest(null);
      setPersonalMaterials(current => [material, ...current.filter(item => item.id !== material.id)]);
      setPersonalReady(true);
      setLanguage(material.textEn.trim() ? "en" : "zh");
    });
    openBook(`personal-${material.id}`);
  }

  function openUpdateCenter() {
    setDailyRequest(null);
    setSettingsSection("update-center-heading");
    setView("settings");
  }
  incomingAppUrl.current = (url) => {
    const handoff = /^flyview:\/\/push-ready\?ticket=([A-Za-z0-9_-]{43})$/.exec(url);
    if (handoff) {
      setDailyRequest(null);
      setView("settings");
      setSettingsSection("web-push-heading");
      setPushSetupMessage("正在确认浏览器订阅…");
      void completePushHandoff(handoff[1]).then(setPushSetupMessage)
        .catch(reason => setPushSetupMessage(reason instanceof Error ? reason.message : "请重新打开通知设置。"));
      return;
    }
    if (url === "flyview://updates" || url === "flyview://updates/") {
      transitionCleanupRef.current?.();
      closeOverlay();
      openUpdateCenter();
      return;
    }
    if (url.startsWith("flyview://connect")) { setDailyRequest(null); setPairingCode(url); setView("settings"); return; }
    const delivery = parseBackgroundDeliveryLink(url);
    const target = delivery?.kind === "material" ? delivery : parseDailyReminderLink(url);
    if (!target) return;
    transitionCleanupRef.current?.();
    closeOverlay(); setReaderMenuOpen(false); setImmersiveMode(false);
    setDailyRequest({ ...target, requestId: ++dailyRequestSequence.current });
    setView("home");
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  };

  function openSourceAnchor(anchor: SourceAnchor) {
    pendingLanguageScrollRef.current = null;
    rememberReaderOrigin(anchor.bookId);
    const targetBookLoaded = anchor.bookId === currentBookId && manual?.bookId === anchor.bookId;
    const target: ReaderPosition = {
      bookId: anchor.bookId, chapterId: anchor.chapterId, sectionId: anchor.sectionId,
      blockId: anchor.blockId, page: anchor.page, language: anchor.language ?? language,
      scrollY: 0, partStart: undefined, partRatio: undefined
    };
    persistReaderPosition(target);
    setReaderPositions(loadReaderPositions());
    const destination = { bookId: anchor.bookId, position: target, source: anchor };
    pendingReaderDestination.current = destination;
    runSpatialTransition("navigation", () => {
      setActiveBookId(anchor.bookId);
      if (targetBookLoaded) {
        const chapterId = anchor.chapterId ?? manual?.chapters.find(chapter => chapter.sections.some(section => section.id === anchor.sectionId))?.id;
        if (chapterId) setActiveChapterId(chapterId);
        setActiveSectionId(anchor.sectionId);
        setActiveBlockId(anchor.blockId ?? "");
        setCurrentPage(anchor.page ?? 1);
        if (anchor.language) setLanguage(anchor.language);
      }
      setView("reader");
    }, {
      prepareDestination: () => awaitReaderDestination(destination)
    });
    setReaderMenuOpen(false);
  }

  function progressForBook(book: BookManifest): { page?: number; percent: number; label: string } {
    const position = readerPositions[book.bookId];
    if (!position?.page) {
      return { percent: 0, label: "尚未开始" };
    }
    const percent = Math.round((Math.max(1, position.page) / Math.max(1, book.pageCount)) * 100);
    return {
      page: position.page,
      percent,
      label: `p. ${position.page} · ${percent}%`
    };
  }



  function questionText(value: LocalizedText | { en: string; zh: string }): string {
    return (questionLanguage === "zh" ? value.zh || value.en : value.en || value.zh) || "";
  }

  function answerKey(values: string[]): string {
    return [...values].map((value) => value.trim().toUpperCase()).filter(Boolean).sort().join("|");
  }

  function isQuestionAnswerCorrect(question: QuestionItem, values: string[]): boolean {
    return answerKey(question.correctAnswer) === answerKey(values);
  }

  function updateQuestionProgress(questionId: string, updater: (progress: QuestionProgress) => QuestionProgress) {
    setQuestionProgress((items) => ({
      ...items,
      [questionId]: updater(progressForQuestion(items, questionId))
    }));
  }

  function markCurrentQuestionSeen(question: QuestionItem) {
    updateQuestionProgress(question.questionId, (progress) => markQuestionSeen(progress));
  }

  function toggleCurrentQuestionFavorite(question: QuestionItem) {
    updateQuestionProgress(question.questionId, (progress) => toggleQuestionFavorite(progress));
  }

  function selectQuestionOption(question: QuestionItem, optionId: string) {
    if (submittedQuestionIds.includes(question.questionId)) {
      return;
    }
    const next = question.questionType === "multiple"
        ? selectedQuestionAnswers.includes(optionId)
          ? selectedQuestionAnswers.filter((item) => item !== optionId)
          : [...selectedQuestionAnswers, optionId]
        : [optionId];
    setQuestionSessionAnswers((items) => ({ ...items, [question.questionId]: next }));
    setSelectedQuestionAnswers(next);
  }

  function moveToQuestion(targetIndex: number, list = currentQuestionList) {
    if (list.length === 0) {
      setQuestionIndex(0);
      setSelectedQuestionAnswers([]);
      setRevealedQuestionId(null);
      return;
    }
    const nextIndex = Math.max(0, Math.min(targetIndex, list.length - 1));
    const nextQuestion = list[nextIndex];
    setQuestionIndex(nextIndex);
    setSelectedQuestionAnswers(questionSessionAnswers[nextQuestion.questionId] ?? []);
    setRevealedQuestionId(submittedQuestionIds.includes(nextQuestion.questionId) ? nextQuestion.questionId : null);
  }

  function moveToNextQuestion(list = currentQuestionList) {
    moveToQuestion(questionIndex + 1, list);
  }

  function submitQuestionAnswer(question: QuestionItem) {
    if (selectedQuestionAnswers.length === 0 || submittedQuestionIds.includes(question.questionId)) {
      return;
    }
    const isCorrect = isQuestionAnswerCorrect(question, selectedQuestionAnswers);
    updateQuestionProgress(question.questionId, (progress) => recordQuestionAnswer(progress, isCorrect ? "correct" : "wrong"));
    setSubmittedQuestionIds((items) => [...items, question.questionId]);
    setRevealedQuestionId(question.questionId);
  }

  function markQuestionUnknown(question: QuestionItem) {
    if (submittedQuestionIds.includes(question.questionId)) {
      return;
    }
    updateQuestionProgress(question.questionId, (progress) => recordQuestionAnswer(progress, "unknown"));
    setQuestionSessionAnswers((items) => ({ ...items, [question.questionId]: [] }));
    setSelectedQuestionAnswers([]);
    setSubmittedQuestionIds((items) => [...items, question.questionId]);
    setRevealedQuestionId(question.questionId);
  }

  function markQuestionCorrectFromBrowse(question: QuestionItem) {
    if (submittedQuestionIds.includes(question.questionId)) {
      return;
    }
    updateQuestionProgress(question.questionId, (progress) => recordQuestionAnswer(progress, "correct"));
    setSubmittedQuestionIds((items) => [...items, question.questionId]);
  }

  function showAiAssist(state: ActiveAiAssist) {
    readingAbort.current?.abort();
    aiStudyRequestRef.current += 1;
    ensureOverlayHistory();
    setReaderMenuOpen(false);
    setActiveLookup(null);
    setShowToc(false);
    setShowVocab(false);
    setShowNotes(false);
    setSheetHeightVh(78);
    setActiveAiAssist(state);
  }

  async function requestReadingAiAssist(state: ReadingAiAssist) {
    if (!deepSeekKeyStatus.configured) {
      setActiveAiAssist((current) => current?.cacheId === state.cacheId
        ? { ...state, status: "needs-key", message: "配置个人 DeepSeek API Key 后即可使用。" }
        : current);
      return;
    }
    readingAbort.current?.abort();
    const controller = new AbortController();
    readingAbort.current = controller;
    const requestId = ++aiStudyRequestRef.current;
    setActiveAiAssist((current) => current?.cacheId === state.cacheId
      ? { ...state, status: "loading", message: undefined }
      : current);
    try {
      const analysis = await explainReadingWithDeepSeek(state.input, controller.signal);
      if (requestId !== aiStudyRequestRef.current) return;
      persistAiStudyCache({
        id: state.cacheId,
        kind: "reading",
        model: analysis.model,
        generatedAt: new Date().toISOString(),
        result: analysis.result,
        usage: analysis.usage
      });
      setActiveAiAssist((current) => current?.cacheId === state.cacheId
        ? { ...state, status: "ready", result: analysis.result, model: analysis.model, usage: analysis.usage, fromCache: false }
        : current);
    } catch (error) {
      if (requestId !== aiStudyRequestRef.current) return;
      setActiveAiAssist((current) => current?.cacheId === state.cacheId
        ? { ...state, status: "error", message: error instanceof Error ? error.message : "AI 阅读解释暂时不可用" }
        : current);
    }
  }

  async function requestQuestionAiAssist(state: QuestionAiAssist) {
    if (!deepSeekKeyStatus.configured) {
      setActiveAiAssist((current) => current?.cacheId === state.cacheId
        ? { ...state, status: "needs-key", message: "配置个人 DeepSeek API Key 后即可使用。" }
        : current);
      return;
    }
    const requestId = ++aiStudyRequestRef.current;
    setActiveAiAssist((current) => current?.cacheId === state.cacheId
      ? { ...state, status: "loading", message: undefined }
      : current);
    try {
      const analysis = await explainQuestionWithDeepSeek(state.input);
      if (requestId !== aiStudyRequestRef.current) return;
      persistAiStudyCache({
        id: state.cacheId,
        kind: "question",
        model: analysis.model,
        generatedAt: new Date().toISOString(),
        result: analysis.result,
        usage: analysis.usage
      });
      setActiveAiAssist((current) => current?.cacheId === state.cacheId
        ? { ...state, status: "ready", result: analysis.result, model: analysis.model, usage: analysis.usage, fromCache: false }
        : current);
    } catch (error) {
      if (requestId !== aiStudyRequestRef.current) return;
      setActiveAiAssist((current) => current?.cacheId === state.cacheId
        ? { ...state, status: "error", message: error instanceof Error ? error.message : "AI 题目精讲暂时不可用" }
        : current);
    }
  }

  function askAiAboutSelection() {
    if (!selectedPhrase || language !== "en" || !lesson) return;
    const section = lesson.sections.find((item) => item.id === selectedPhrase.sectionId);
    const block = section?.content.en.find((item) => item.id === selectedPhrase.blockId);
    const source = selectedPhrase.sourceText || readableBlockText(block);
    const selected = selectedPhrase.text;
    const contextEn = excerptContext(source, selectedPhrase.sourceStart, selectedPhrase.sourceEnd, selected);
    const supplied = alignedBlockTranslation(section, selectedPhrase.blockId, selectedPhrase.page, manual?.contextGlosses, selected);
    const contextZh = supplied || "";
    const revisionId = readingRevisionId(currentBookId, selectedPhrase.blockId || selectedPhrase.sectionId,
      contextEn, selected, selectedPhrase.sourceStart);
    const userTranslation = readRevision(revisionId);
    const input: DeepSeekReadingInput = {
      domain: activeBook?.domainLabel || "英语阅读",
      bookTitle: currentBookTitleZh,
      chapterTitle: lesson.title.en,
      page: selectedPhrase.page,
      selectionEn: selected,
      contextEn: boundedAiText(contextEn, 2400),
      contextZh: boundedAiText(contextZh, 1800)
    };
    const cacheId = createAiStudyCacheId(
      "reading",
      `${currentBookId}:${lesson.id}:${selectedPhrase.blockId || selectedPhrase.sectionId}`,
      JSON.stringify([input, selectedPhrase.quote.segments.map(part => [part.blockId, part.cell, part.start, part.end])])
    );
    const cached = findAiStudyCache(cacheId, "reading");
    const state: ReadingAiAssist = {
      kind: "reading",
      cacheId,
      sourceLabel: personalBook?.title || `第 ${lesson.chapter} 章 · p. ${selectedPhrase.page}`,
      supplied, userTranslation, revisionId, moreTranslationExists: Boolean(section?.content.zh.length),
      excerpt: input.selectionEn,
      input,
      status: cached ? "ready" : supplied || userTranslation || selected.length > 1600 ? "available" : deepSeekKeyStatus.configured ? "loading" : "needs-key",
      result: cached?.result,
      model: cached?.model,
      usage: cached?.usage,
      fromCache: Boolean(cached),
      message: !cached && !deepSeekKeyStatus.configured ? "配置个人 DeepSeek API Key 后即可使用。" : undefined
    };
    showAiAssist(state);
    setSelectedPhrase(null);
    window.getSelection()?.removeAllRanges();
    if (state.status === "loading") {
      void requestReadingAiAssist(state);
    }
  }

  function askAiAboutQuestion(question: QuestionItem, answerSelection: string[]) {
    const input: DeepSeekQuestionInput = {
      questionId: question.questionId,
      domain: question.domain,
      chapterId: question.chapterId,
      stemEn: boundedAiText(question.stem.en, 1800),
      stemZh: boundedAiText(question.stem.zh, 1800),
      options: question.options.map((option) => ({
        id: option.id,
        en: boundedAiText(option.en, 700),
        zh: boundedAiText(option.zh, 700)
      })),
      correctAnswer: [...question.correctAnswer],
      userAnswer: [...answerSelection],
      existingExplanationEn: boundedAiText(question.explanation.en, 1400),
      existingExplanationZh: boundedAiText(question.explanation.zh, 1400)
    };
    const cacheId = createAiStudyCacheId("question", question.questionId, JSON.stringify(input));
    const cached = findAiStudyCache(cacheId, "question");
    const state: QuestionAiAssist = {
      kind: "question",
      cacheId,
      sourceLabel: `${question.domain} · ${question.chapterId}`,
      questionId: question.questionId,
      correctAnswer: [...question.correctAnswer],
      input,
      status: cached ? "ready" : deepSeekKeyStatus.configured ? "loading" : "needs-key",
      result: cached?.result,
      model: cached?.model,
      usage: cached?.usage,
      fromCache: Boolean(cached),
      message: !cached && !deepSeekKeyStatus.configured ? "配置个人 DeepSeek API Key 后即可使用。" : undefined
    };
    showAiAssist(state);
    if (!cached && deepSeekKeyStatus.configured) {
      void requestQuestionAiAssist(state);
    }
  }

  function retryAiAssist() {
    if (!activeAiAssist) return;
    if (activeAiAssist.kind === "reading") {
      void requestReadingAiAssist(activeAiAssist);
    } else {
      void requestQuestionAiAssist(activeAiAssist);
    }
  }

  function activeLookupId(lookup: Pick<ActiveLookup, "query" | "blockId" | "sourceText" | "sourceStart" | "questionSource">): string {
    return [
      lookup.questionSource ? "question" : "manual",
      lookup.blockId ?? "",
      normalizeLookup(lookup.query),
      lookup.sourceStart ?? "",
      lookup.sourceText
    ].join("|");
  }

  function lookupAnchor(lookup: Pick<ActiveLookup, "blockId" | "sourceText" | "sourceStart" | "sourceEnd" | "questionSource">) {
    return { bookId: currentBookId, blockId: lookup.blockId, questionId: lookup.questionSource?.questionId,
      sourceText: lookup.sourceText, sourceStart: lookup.sourceStart, sourceEnd: lookup.sourceEnd };
  }

  function wordRevision(lookup: Pick<ActiveLookup,"blockId"|"sourceStart"|"sourceEnd"|"sourceText"|"query">, bookId = currentBookId) {
    const sentence = sentenceAtOffset(lookup.sourceText, lookup.sourceStart, lookup.sourceEnd);
    const sentenceStart = lookup.sourceStart === undefined ? -1 : lookup.sourceText.lastIndexOf(sentence, lookup.sourceStart);
    return readingRevisionId(bookId, lookup.blockId || "", sentence, normalizeLookup(lookup.query),
      sentenceStart >= 0 && lookup.sourceStart !== undefined ? lookup.sourceStart - sentenceStart : undefined);
  }

  function changeWordMeaning(lookup: ActiveLookup | SavedTerm, value: string) {
    const isSaved = "id" in lookup;
    const query = isSaved ? lookup.term : lookup.query;
    const bookId = isSaved ? lookup.bookId : currentBookId;
    const key = wordRevision({ ...lookup, query }, bookId);
    if (!writeRevision(key, value)) return false;
    setSavedTerms(items => items.map(item => item.bookId === bookId && wordRevision({...item, query: item.term}, item.bookId) === key
      ? { ...item, userMeaning: value || undefined } : item));
    if (!isSaved) setActiveLookup(current => current && wordRevision(current) === key ? {...current, userMeaning: value || undefined} : current);
    return true;
  }

  function openLookup(base: Omit<ActiveLookup, "baseContext">, intent?: "inspect-selection" | "save-selection" | "ai-selection") {
    aiRequestRef.current += 1;
    lookupAbort.current?.abort();
    const sourceType = base.questionSource ? "question" : "manual";
    const correctionInput = {
      bookId: currentBookId,
      sourceType,
      blockId: base.blockId,
      surface: base.query,
      partOfSpeech: base.entry.partOfSpeech,
      sourceText: base.context.exampleText,
      occurrence: sentenceOccurrence(base.query, base.sourceText, base.sourceStart, base.sourceEnd)
    } as const;
    const term = findSavedTerm(bookSavedTerms, base.query, lookupAnchor(base));
    let correction = findAcceptedCorrection(contextCorrectionBundle, correctionInput);
    // Older builds recorded the entire block as the example. Only recover that
    // correction where the original block identifies one unambiguous occurrence.
    if (!correction && base.sourceText !== correctionInput.sourceText) {
      const block = base.sourceText.toLowerCase();
      const surface = base.query.toLowerCase();
      const first = block.indexOf(surface);
      if (surface && first >= 0 && first === block.lastIndexOf(surface)) {
        correction = findAcceptedCorrection(contextCorrectionBundle, { ...correctionInput, sourceText: base.sourceText });
      }
    }
    const savedMeaning = term && savedAiMeaning(term);
    const newerSupplement = savedMeaning && term.aiGeneratedAt && correction?.review.acceptedAt &&
      Date.parse(term.aiGeneratedAt) > Date.parse(correction.review.acceptedAt);
    const accepted = newerSupplement ? undefined : correction;
    const lookup: ActiveLookup = {
      ...base,
      userMeaning: readRevision(wordRevision(base)) || term?.userMeaning,
      baseContext: base.context,
      context: accepted ? contextFromCorrection(base.context, accepted) : term ? contextWithSavedMeaning(base.context, {...term, userMeaning: undefined}) : base.context
    };
    const lookupId = activeLookupId(lookup);
    setActiveLookup(lookup);
    if (intent === "save-selection") saveLookupTerm(lookup, accepted);
    if (accepted) {
      setAiLookupState({ lookupId, status: "accepted", correction: accepted });
      return;
    }
    const pending = findAcceptedCorrection(contextCorrectionBundle, correctionInput, "proposed");
    if (pending) {
      setAiLookupState({lookupId, status: "ready", correction: pending});
      return;
    }
    const similar = findSimilarCorrection(contextCorrectionBundle, correctionInput);
    setAiLookupState({ lookupId, status: "idle", similar });
    if (intent === "ai-selection" && !savedMeaning && !lookup.userMeaning && !lookup.phraseCard) {
      void verifyLookupWithAi(lookup);
    } else if (autoAiLookup && lookup.context.needsVerification && !lookup.userMeaning && deepSeekKeyStatus.configured) {
      void verifyLookupWithAi(lookup, true);
    }
  }

  function deepSeekContextForLookup(lookup: ActiveLookup) {
    const gloss = lookup.blockId ? manual?.contextGlosses?.[lookup.blockId] : undefined;
    const sentences = gloss?.sentences ?? [];
    const sentenceIndex = sentences.findIndex((item) => item.source === lookup.baseContext.exampleText);
    const previous = sentenceIndex > 0 ? sentences[sentenceIndex - 1] : undefined;
    const next = sentenceIndex >= 0 && sentenceIndex + 1 < sentences.length ? sentences[sentenceIndex + 1] : undefined;
    return {
      sentenceIndex: sentenceIndex >= 0 ? sentenceIndex : undefined,
      input: {
        surface: lookup.query,
        dictionarySensesZh: lookup.entry.translation,
        dictionaryPartOfSpeech: lookup.entry.partOfSpeech || "unknown",
        domain: lookup.questionSource?.domain || activeBook?.domainLabel || "Six Sigma",
        currentSentenceEn: lookup.baseContext.exampleText.length > 1400
          ? boundedAiText(excerptContext(lookup.sourceText, lookup.sourceStart, lookup.sourceEnd, lookup.query), 1400)
          : lookup.baseContext.exampleText,
        currentSentenceZh: boundedAiText(lookup.baseContext.exampleTranslation || "", 900),
        previousSentenceEn: boundedAiText(previous?.source || "", 400),
        previousSentenceZh: boundedAiText(previous?.translation || "", 300),
        nextSentenceEn: boundedAiText(next?.source || "", 400),
        nextSentenceZh: boundedAiText(next?.translation || "", 300)
      }
    };
  }

  async function verifyLookupWithAi(lookup: ActiveLookup, automatic = false) {
    const lookupId = activeLookupId(lookup);
    if (!deepSeekKeyStatus.configured) {
      if (!automatic) {
        setAiLookupState({ lookupId, status: "error", message: "请先在“我的”中配置 DeepSeek API Key。" });
      }
      return;
    }
    lookupAbort.current?.abort();
    const controller = new AbortController();
    lookupAbort.current = controller;
    const requestId = ++aiRequestRef.current;
    const currentWindow = deepSeekContextForLookup(lookup);
    setAiLookupState((state) => ({ ...state, lookupId, status: "checking", message: undefined }));
    try {
      const analysis = await analyzeContextWithDeepSeek(currentWindow.input, controller.signal);
      const proposed = await createProposedCorrection({
        bookId: currentBookId,
        contentVersion: manual?.version ?? "0.2.0",
        sourceType: lookup.questionSource ? "question" : "manual",
        chapterId: lookup.questionSource?.chapterId || lesson?.id,
        sectionId: lookup.sectionId,
        blockId: lookup.blockId,
        page: lookup.page,
        sentenceIndex: currentWindow.sentenceIndex,
        occurrence: sentenceOccurrence(lookup.query, lookup.sourceText, lookup.sourceStart, lookup.sourceEnd),
        sourceText: lookup.baseContext.exampleText,
        surface: lookup.query,
        partOfSpeech: lookup.entry.partOfSpeech,
        currentMeaning: lookup.baseContext.meaning,
        currentTranslation: lookup.baseContext.exampleTranslation || lookup.sourceTranslation
      }, analysis.result, {
        provider: "deepseek",
        model: analysis.model,
        promptVersion: deepSeekPromptVersion,
        appVersion: productVersionId,
        responseSha256: analysis.responseSha256
      });
      if (requestId !== aiRequestRef.current) {
        return;
      }
      const similar = findSimilarCorrection(contextCorrectionBundle, {
        bookId: currentBookId,
        sourceType: lookup.questionSource ? "question" : "manual",
        blockId: lookup.blockId,
        surface: proposed.lexical.lemma,
        partOfSpeech: proposed.lexical.partOfSpeech,
        sourceText: proposed.source.sourceText
      }, proposed.id);
      // Keep an accepted result intact while its replacement is only being compared.
      setContextCorrectionBundle(bundle => bundle.corrections.some(item => item.id === proposed.id && item.status === "accepted")
        ? bundle : upsertCorrection(bundle, proposed));
      setAiLookupState({
        lookupId,
        status: "ready",
        correction: proposed,
        similar,
        usage: analysis.usage
      });
    } catch (error) {
      if (requestId !== aiRequestRef.current) {
        return;
      }
      setAiLookupState({
        lookupId,
        status: "error",
        message: error instanceof Error ? error.message : "DeepSeek 核验失败"
      });
    }
  }

  function acceptAiCorrection(useSimilar = false) {
    if (!activeLookup || !aiLookupState.correction) {
      return;
    }
    const now = new Date().toISOString();
    const source = aiLookupState.correction;
    const accepted: ContextCorrectionRecord = {
      ...source,
      status: "accepted",
      after: useSimilar && aiLookupState.similar ? { ...source.after, contextMeaningZh: aiLookupState.similar.correction.after.contextMeaningZh } : source.after,
      review: { acceptedBy: "user", acceptedAt: now },
      provenance: useSimilar && aiLookupState.similar ? {
        ...source.provenance,
        provider: "human",
        model: "accepted-similar-correction",
        responseSha256: aiLookupState.similar.correction.provenance.responseSha256
      } : source.provenance
    };
    setContextCorrectionBundle((bundle) => upsertCorrection(bundle, accepted));
    setActiveLookup((lookup) => lookup && activeLookupId(lookup) === aiLookupState.lookupId
      ? { ...lookup, context: contextFromCorrection(lookup.baseContext, accepted) }
      : lookup);
    setSavedTerms((items) => items.map((item) => {
      const sameTerm = normalizeLookup(item.term) === normalizeLookup(activeLookup.query);
      return sameTerm && matchesSavedContext(item, lookupAnchor(activeLookup)) ? {
        ...item,
        aiSourceSentence: activeLookup.baseContext.exampleText,
        contextMeaning: accepted.after.contextMeaningZh,
        contextExplanation: accepted.after.explanationZh,
        sourceTranslation: accepted.after.sentenceTranslationZh,
        exampleTranslation: accepted.after.sentenceTranslationZh,
        contextCorrectionId: accepted.id,
        aiContextMeaning: accepted.after.contextMeaningZh,
        aiTranslation: accepted.after.sentenceTranslationZh,
        aiExplanation: accepted.after.explanationZh,
        aiModel: accepted.provenance.model,
        aiGeneratedAt: now
      } : item;
    }));
    setAiLookupState({ lookupId: aiLookupState.lookupId, status: "accepted", correction: accepted });
  }

  function rejectAiCorrection() {
    if (!aiLookupState.correction) {
      return;
    }
    setContextCorrectionBundle(bundle => bundle.corrections.some(item => item.id === aiLookupState.correction?.id && item.status === "accepted")
      ? bundle : setCorrectionStatus(bundle, aiLookupState.correction?.id ?? "", "rejected"));
    setAiLookupState({ lookupId: aiLookupState.lookupId, status: "idle", message: "已保留原释义。" });
  }

  function revokeAcceptedCorrection() {
    if (!activeLookup || !aiLookupState.correction) {
      return;
    }
    setContextCorrectionBundle((bundle) => setCorrectionStatus(bundle, aiLookupState.correction?.id ?? "", "revoked"));
    setSavedTerms(items => items.map(item => item.contextCorrectionId === aiLookupState.correction?.id && item.bookId === currentBookId ? {
      ...item, contextCorrectionId: undefined, aiContextMeaning: undefined, aiExplanation: undefined,
      aiSourceSentence: undefined, aiTranslation: undefined, aiGeneratedAt: undefined, aiModel: undefined,
      contextMeaning: activeLookup.baseContext.meaning, contextExplanation: activeLookup.baseContext.explanation,
      sourceTranslation: activeLookup.sourceTranslation, exampleTranslation: activeLookup.baseContext.exampleTranslation
    } : item));
    setActiveLookup({ ...activeLookup, context: activeLookup.baseContext });
    setAiLookupState({ lookupId: aiLookupState.lookupId, status: "idle", message: "已撤销本处修订。" });
  }

  function lookupQuestionText(
    text: string,
    question: QuestionItem,
    sourceText: string,
    sourceTranslation?: string,
    sourceStart?: number,
    sourceEnd?: number
  ) {
    const target = resolveDictionaryTarget(text, sourceText, sourceStart, sourceEnd, (key) => termIndex.get(key));
    const query = target?.query || text.trim();
    const phraseInput = normalizeLookup(text).includes(" ");
    const entry = target?.entry
      ?? (phraseInput
        ? termIndex.get(normalizeLookup(text))
        : lookupCandidates(text).map((key) => termIndex.get(key)).find(Boolean))
      ?? lookupFallback(query);
    ensureOverlayHistory();
    setShowToc(false);
    setShowVocab(false);
    setShowNotes(false);
    setSheetHeightVh(52);
    const context = resolveContextExplanation({
      query,
      personal: Boolean(personalBook),
      dictionaryTranslation: entry.translation,
      partOfSpeech: entry.partOfSpeech,
      sourceText,
      sourceTranslation
    });
    openLookup({
      query,
      entry,
      entryKind: target?.entryKind ?? (normalizeLookup(query).includes(" ") ? "phrase" : "word"),
      page: question.page,
      sectionId: "__question__",
      blockId: question.questionId,
      sourceText,
      sourceStart: target?.sourceStart ?? sourceStart,
      sourceEnd: target?.sourceEnd ?? sourceEnd,
      sourceOccurrence: target?.sourceOccurrence,
      sourceTranslation,
      context,
      questionSource: {
        questionId: question.questionId,
        examId: question.examId,
        domain: question.domain,
        chapterId: question.chapterId,
        page: question.page,
        sourceRef: question.sourceRef
      }
    });
  }

  function renderQuestionText(text: string, question: QuestionItem, sourceTranslation?: string, keyboardEntry = false) {
    return (
      <InlineQuestionText
        text={text}
        language={questionLanguage}
        keyboardEntry={keyboardEntry}
        onLookup={(token, sourceText, sourceStart, sourceEnd) =>
          lookupQuestionText(token, question, sourceText, sourceTranslation, sourceStart, sourceEnd)}
      />
    );
  }

  async function importPrivateQuestionBank(file: File | undefined) {
    if (!file) {
      return;
    }
    try {
      const parsed = JSON.parse(await file.text());
      const bank = normalizeQuestionBank({ ...parsed, sourceType: "user-private" }, "user-private-bank");
      if (bank.questions.length === 0) {
        throw new Error("没有读到题目");
      }
      const reservedIds = new Set([
        ...publicQuestionBank.questions.map((question) => question.questionId),
        ...(bundledQuestionBank?.questions ?? []).map((question) => question.questionId)
      ]);
      const importedIds = new Set<string>();
      const conflicts: string[] = [];
      for (const question of bank.questions) {
        if (reservedIds.has(question.questionId) || importedIds.has(question.questionId)) {
          conflicts.push(question.questionId);
        }
        importedIds.add(question.questionId);
      }
      if (conflicts.length > 0) {
        throw new Error(`题目 ID 冲突：${[...new Set(conflicts)].slice(0, 3).join("、")}`);
      }
      setUserQuestionBank(bank);
      setQuestionImportMessage(`已导入 ${bank.questions.length} 道私有题。`);
    } catch (error) {
      setQuestionImportMessage(error instanceof Error ? `导入失败：${error.message}` : "导入失败。");
    }
  }

  function startPractice(mode: QuestionMode, resume = false) {
    if (mode === "exam") {
      setExamQuestionIds([]);
      setExamStartedAt("");
      setExamRemainingSeconds(0);
      setExamAnswers({});
      setExamFinishedResult(null);
      examSubmissionRef.current = false;
      setQuestionIndex(0);
      setQuestionMode("exam");
      return;
    }
    const list = mode === "wrong" ? wrongQuestions : mode === "favorite" ? favoriteQuestions : filteredQuestions;
    const resumeIndex = resume
      ? list.findIndex((question) => !progressForQuestion(questionProgress, question.questionId).lastAnsweredAt)
      : -1;
    setQuestionSessionIds(list.map((question) => question.questionId));
    setQuestionSessionAnswers({});
    setSubmittedQuestionIds([]);
    setQuestionMode(mode);
    setQuestionIndex(resumeIndex >= 0 ? resumeIndex : 0);
    setSelectedQuestionAnswers([]);
    setRevealedQuestionId(null);
  }

  function returnToQuestionHome() {
    const runningExam = questionMode === "exam" && examQuestionIds.length > 0 && Boolean(examStartedAt) && !examFinishedResult;
    if (runningExam && !window.confirm("模拟考试仍在进行，确定退出本次考试吗？")) {
      return;
    }
    setQuestionMode("home");
  }

  function openQuestionAnchor(questionId?: string) {
    if (activeLookup || activeAiAssist) {
      closeOverlayForJump();
    }
    if (!questionId) {
      setQuestionMode("home");
      navigateTo("questions");
      return;
    }
    const index = allQuestions.findIndex((question) => question.questionId === questionId);
    setQuestionDomainFilter("all");
    setQuestionChapterFilter("all");
    setQuestionDifficultyFilter("all");
    setQuestionSessionIds(allQuestions.map((question) => question.questionId));
    setQuestionSessionAnswers({});
    setSubmittedQuestionIds([]);
    setQuestionMode("browse");
    setQuestionIndex(index >= 0 ? index : 0);
    setRevealedQuestionId(questionId);
    navigateTo("questions");
    window.setTimeout(() => setQuestionIndex(index >= 0 ? index : 0), 0);
  }

  function startExam() {
    const pool = [...filteredQuestions];
    const shuffled = pool
      .map((question) => ({ question, rank: Math.random() }))
      .sort((a, b) => a.rank - b.rank)
      .slice(0, Math.min(examQuestionCount, pool.length))
      .map((item) => item.question.questionId);
    setExamQuestionIds(shuffled);
    setExamStartedAt(new Date().toISOString());
    setExamRemainingSeconds(examMinutes * 60);
    setExamAnswers({});
    setExamFinishedResult(null);
    examSubmissionRef.current = false;
    setQuestionIndex(0);
    setQuestionMode("exam");
  }

  function finishExam() {
    if (examSubmissionRef.current) {
      return;
    }
    examSubmissionRef.current = true;
    const questions = examQuestionIds
      .map((questionId) => allQuestions.find((question) => question.questionId === questionId))
      .filter((question): question is QuestionItem => Boolean(question));
    const wrongQuestionIds: string[] = [];
    let correct = 0;
    for (const question of questions) {
      const answers = examAnswers[question.questionId] ?? [];
      const isCorrect = isQuestionAnswerCorrect(question, answers);
      if (isCorrect) {
        correct += 1;
      } else {
        wrongQuestionIds.push(question.questionId);
      }
      updateQuestionProgress(question.questionId, (progress) => recordQuestionAnswer(progress, isCorrect ? "correct" : "wrong"));
    }
    const domainMap = new Map<string, { domain: string; wrong: number; total: number }>();
    for (const question of questions) {
      const current = domainMap.get(question.domain) ?? { domain: question.domain, wrong: 0, total: 0 };
      current.total += 1;
      if (wrongQuestionIds.includes(question.questionId)) {
        current.wrong += 1;
      }
      domainMap.set(question.domain, current);
    }
    const finishedAt = new Date().toISOString();
    const startedAt = examStartedAt || finishedAt;
    const elapsedMinutes = Math.max(0, Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 60) / 1000);
    const result: ExamResult = {
      id: `exam-${Date.now()}`,
      startedAt,
      finishedAt,
      total: questions.length,
      correct,
      accuracy: questions.length > 0 ? Math.round((correct / questions.length) * 100) : 0,
      minutes: elapsedMinutes,
      questionIds: questions.map((question) => question.questionId),
      wrongQuestionIds,
      weakDomains: [...domainMap.values()].filter((item) => item.wrong > 0).sort((a, b) => b.wrong - a.wrong),
      answers: Object.fromEntries(questions.map((question) => [question.questionId, [...(examAnswers[question.questionId] ?? [])]]))
    };
    setExamFinishedResult(result);
    setExamRemainingSeconds(0);
    setExamResults((items) => [result, ...items].slice(0, 20));
  }

  function clearLocalLearningData() {
    const storageKeys = [
      "six-sigma-study:vocab:v1",
      "six-sigma-study:notes:v1",
      "six-sigma-study:favorites:v1",
      "six-sigma-study:reader-position:v1",
      "six-sigma-study:daily-streak:v1",
      reviewSessionKey,
      "six-sigma-study:question-bank:v1",
      "six-sigma-study:question-progress:v1",
      "six-sigma-study:exam-results:v1",
      chapterProgressStorageKey,
      aiStudyCacheStorageKey
    ];
    for (const key of storageKeys) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // In-memory state is still reset when WebView storage is unavailable.
      }
    }
    try {
      const correctionKeys = Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.key(index))
        .filter((key): key is string => Boolean(key?.startsWith("six-sigma-study:context-corrections:v1:") || key?.startsWith("six-sigma-study:reader-revision:v1:")));
      correctionKeys.forEach((key) => window.localStorage.removeItem(key));
    } catch {
      clearContextCorrectionBundle(currentBookId);
    }
    setSavedTerms([]);
    setSavedNotes([]);
    setSavedFavorites([]);
    setChapterProgressMap({});
    setReaderPositions({});
    setQuestionProgress({});
    setExamResults([]);
    setUserQuestionBank(null);
    setQuestionMode("home");
    setQuestionSessionIds([]);
    setQuestionSessionAnswers({});
    setSubmittedQuestionIds([]);
    setExamQuestionIds([]);
    setExamStartedAt("");
    setExamRemainingSeconds(0);
    setExamAnswers({});
    setExamFinishedResult(null);
    examSubmissionRef.current = false;
    setFlashReviewActive(false);
    setFlashSession(newReviewSession());
    setDailyStats(normalizeDailyStats(undefined));
    setActiveAiAssist(null);
    clearAiStudyCache();
    skipNextCorrectionPersistenceRef.current = true;
    setContextCorrectionBundle(loadContextCorrectionBundle(currentBookId, manual?.version ?? "0.2.0"));
  }

  function renderBookFilter(value: BookFilter, onChange: (bookId: BookFilter) => void) {
    return (
      <select value={value} onChange={(event) => onChange(event.target.value)} aria-label="按教材筛选">
        <option value="all">全部教材</option>
        {studyBooks.map((book) => (
          <option key={book.bookId} value={book.bookId}>
            {book.title.zh}
          </option>
        ))}
      </select>
    );
  }

  function studyShell(
    title: string,
    subtitle: string,
    body: ReactNode,
    options: { hideNav?: boolean; session?: boolean; hideHeader?: boolean } = {}
  ) {
    return (
      <main
        className={`appShell appFrame spatialStage page-${view}${activeLookup || activeAiAssist ? " panelOpen" : ""}${options.session ? " studySessionShell" : ""}${options.hideHeader ? " headerlessSession" : ""}`}
        data-app-view={view}
        data-book-id={currentBookId}
        data-theme={readerPreferences.theme}
        data-text-scale={readerPreferences.textScale}
      >
        {!options.hideHeader && (
          <header className="appPageHeader">
            <div>
              <span className="fly-wordmark-small" aria-label="FLY view"><img src="/icons/icon.svg" alt=""/>FLY view</span>
              <h1>{title}</h1>
              {subtitle && <p>{subtitle}</p>}
            </div>
          </header>
        )}
        {storageWarning && <div className="fv-error fv-storage-warning" role="alert"><span>{storageWarning}。请先备份学习数据后重试。</span><button onClick={() => { setStorageWarning(""); navigateTo("settings"); }}>打开数据管理</button></div>}
        <div className="appPageContent">{body}</div>
        {!activeLookup && !activeAiAssist && !options.hideNav && renderMainNav()}
        {(activeLookup || activeAiAssist) && <div className="overlayBackdrop" aria-hidden="true" onClick={closeOverlayFromControl} />}
        {renderLookupSheet()}
        {renderAiAssistSheet()}
      </main>
    );
  }

  function renderLookupSheet() {
    if (!activeLookup) {
      return null;
    }
    const lookupState = aiLookupState.lookupId === activeLookupId(activeLookup)
      ? aiLookupState
      : { lookupId: activeLookupId(activeLookup), status: "idle" as const };
    const known = activeLookup.context.confidence !== "unavailable";
    const source = activeLookup.userMeaning ? "我的修订" : activeLookup.context.evidence === "accepted-correction" ? "AI 生成 · 已保存"
      : activeLookup.phraseCard || ["high", "medium"].includes(activeLookup.context.evidence) ? "自带词汇注释"
      : known ? "离线语境释义" : "词典参考";
    const lead = activeLookup.userMeaning || (known ? activeLookup.context.meaning : activeLookup.entry.translation === "待完善" ? "这处表达还没有释义" : activeLookup.entry.translation);
    const style = { "--sheet-height": `${sheetHeightVh}vh` } as CSSProperties;
    return (
      <section
        ref={overlayPanelRef}
        className="bottomSheet draggableSheet lookup-paper"
        style={style}
        role="dialog"
        aria-modal="true"
        aria-label="单词释义"
        tabIndex={-1}
      >
        <div className="sheetChrome">
          {sheetHandle()}
          <div className="sheetHeader">
            <div>
              <p className="eyebrow">
                {activeLookup.entryKind === "phrase" ? "短语" : "单词"}{activeLookup.questionSource ? ` · ${activeLookup.questionSource.domain}` : !personalBook ? ` · 第 ${activeLookup.page} 页` : ""}
              </p>
              <h2>{activeLookup.query}</h2>
            </div>
            <div className="sheetHeaderActions">
              <button
                className="saveButton compact"
                aria-label={savedForLookup ? "已加入词本" : "加入词本"}
                title={savedForLookup ? "已加入词本" : "加入词本"}
                onClick={() => saveLookupTerm(activeLookup, lookupState.status === "accepted" ? lookupState.correction : undefined)}
              >
                {savedForLookup
                  ? <BookmarkCheck size={20} />
                  : <BookmarkPlus size={20} />}
              </button>
              <button className="closeButton" onClick={closeOverlayFromControl}>关闭</button>
            </div>
          </div>
        </div>
        <div className="sheetScrollBody" data-sheet-scroll-body>
          <section className="dictionaryCard" aria-label="词典释义">
          <div className="dictionaryTitleRow">
            <div>
              <span>{source}</span>
              <div className="dictionaryMetaLine">
                {activeLookup.entry.phonetic && <strong className="phonetic">/{activeLookup.entry.phonetic}/</strong>}
                {activeLookup.entry.partOfSpeech && <span className="partOfSpeech">{activeLookup.entry.partOfSpeech}</span>}
              </div>
            </div>
            <button
              className="iconAction pronounceIconButton"
              aria-label={`播放 ${activeLookup.query} 的英语发音`}
              title="播放英语发音"
              onClick={() => speakTerm(activeLookup.query)}
            >
              <Volume2 size={20} />
            </button>
          </div>
          <p className="dictionaryTranslation">{lead}</p>
          {!known && !activeLookup.userMeaning && <p className="lookup-source-note">这句话还没有对应的词义注释，可按需查询 AI。</p>}
          <MeaningEditor key={activeLookupId(activeLookup)} value={activeLookup.userMeaning || ""} suggestion={known ? activeLookup.context.meaning : ""}
            label="修订本句词义" onSave={value => changeWordMeaning(activeLookup, value)}/>
          {known && activeLookup.entry.translation !== "待完善" && activeLookup.entry.translation !== lead &&
            <details className="lexical-structure"><summary>其他词典释义</summary><p>{activeLookup.entry.translation}</p></details>}
          {(activeLookup.entry.wordRoot && normalizeLookup(activeLookup.entry.wordRoot) !== normalizeLookup(activeLookup.query) || Boolean(activeLookup.entry.wordForms?.length)) && (
            <details className="lexical-structure"><summary>词形与词根</summary><dl className="wordStructure">
              {activeLookup.entry.wordRoot && <><dt>原形 / 词根</dt><dd>{activeLookup.entry.wordRoot}</dd></>}
              {activeLookup.entry.wordForms?.length ? <><dt>常见词形</dt><dd>{activeLookup.entry.wordForms.join("；")}</dd></> : null}
            </dl></details>
          )}
          {activeLookup.entry.englishDefinition && (
            <details className="englishDefinition">
              <summary>查看英文释义</summary>
              <p lang="en">{activeLookup.entry.englishDefinition}</p>
            </details>
          )}
        </section>
          {pronunciationMessage && <p className="pronunciationMessage" role="status">{pronunciationMessage}</p>}
        {activeLookup.phraseCard ? <>
          <section className="fv-phrase-context">
            <h3>在这句话里</h3>
            <p>{activeLookup.userMeaning || activeLookup.context.meaning}</p>
            <blockquote lang="en">{activeLookup.phraseCard.sourceSentence}</blockquote>
          </section>
          <PhraseUsage card={activeLookup.phraseCard} onSpeak={speakTerm} />
        </> : <section className="contextMeaningCard">
          <span>本句中的意思</span>
          <strong>{activeLookup.userMeaning || activeLookup.context.meaning}</strong>
          <p>{activeLookup.context.explanation}</p>
        </section>}
        {lookupState.status === "accepted" && lookupState.correction && (
          <section className="aiCorrectionCard accepted" aria-label="已采用的语境修订">
            <div className="aiCorrectionHeading">
              <span><ShieldCheck size={17} /> 已确认修订</span>
              <button onClick={() => void verifyLookupWithAi(activeLookup)}>重新生成</button>
              <button onClick={revokeAcceptedCorrection}><RotateCcw size={16} />撤销</button>
            </div>
            <strong>{lookupState.correction.lexical.phrase}</strong>
            <p>{lookupState.correction.after.sentenceTranslationZh}</p>
          </section>
        )}
        {lookupState.status === "checking" && (
          <section className="aiCorrectionCard checking" role="status">
            <div className="aiCorrectionHeading"><span><Sparkles size={17} /> DeepSeek 正在核验语境</span></div>
            <p>只分析当前句及必要的相邻句。</p>
            <button onClick={() => { aiRequestRef.current++; lookupAbort.current?.abort(); setAiLookupState({ lookupId: lookupState.lookupId, status: "idle", message: "本次查询已取消" }); }}>取消查询</button>
          </section>
        )}
        {lookupState.status === "ready" && lookupState.correction && (
          <section className="aiCorrectionCard" aria-label="AI 语境修订建议">
            <div className="aiCorrectionHeading">
              <span><Sparkles size={17} /> AI 核验建议</span>
              <small>{lookupState.correction.provenance.model}</small>
            </div>
            <p className="aiPhrase" lang="en">{lookupState.correction.lexical.phrase}</p>
            <strong>{lookupState.correction.after.contextMeaningZh}</strong>
            <p>{lookupState.correction.after.sentenceTranslationZh}</p>
            <details>
              <summary>为什么这样理解</summary>
              <p>{lookupState.correction.after.explanationZh}</p>
              {lookupState.correction.after.alternativesZh.length > 0 && (
                <p className="aiAlternatives">备选：{lookupState.correction.after.alternativesZh.join("；")}</p>
              )}
            </details>
            {lookupState.similar && (
              <div className="similarCorrection">
                <span>相似已确认语境 · {Math.round(lookupState.similar.similarity * 100)}%</span>
                <strong>{lookupState.similar.correction.after.contextMeaningZh}</strong>
                <button onClick={() => acceptAiCorrection(true)}>采用已有译法</button>
              </div>
            )}
            <div className="aiCorrectionActions">
              <button onClick={() => void verifyLookupWithAi(activeLookup)}>重新生成</button>
              <button className="primary" onClick={() => acceptAiCorrection(false)}>采用本次修订</button>
              <button onClick={rejectAiCorrection}>保留原释义</button>
            </div>
            {lookupState.usage && (
              <small className="aiUsage">本次 {lookupState.usage.promptTokens + lookupState.usage.completionTokens} tokens</small>
            )}
          </section>
        )}
        {lookupState.status === "error" && (
          <section className="aiCorrectionCard error" role="alert">
            <p>{lookupState.message}</p>
            {deepSeekKeyStatus.configured ? <button onClick={() => void verifyLookupWithAi(activeLookup)}>重试核验</button>
              : <button onClick={() => { closeOverlayForJump(); navigateTo("settings"); }}>前往“我的”配置</button>}
          </section>
        )}
        {lookupState.status === "idle" && (
          <div className="aiLookupAction">
            {lookupState.message && <span>{lookupState.message}</span>}
            <button onClick={() => void verifyLookupWithAi(activeLookup)}>
              <Sparkles size={17} />
              {deepSeekKeyStatus.configured ? "AI 核验当前语境" : "配置 DeepSeek 后核验"}
            </button>
          </div>
        )}
        {activeLookup.entry.isSixSigmaTerm && <span className="termBadge">{activeBook?.domainLabel ?? "教材术语"}</span>}
        {activeLookup.questionSource && <span className="termBadge">题目来源 · {activeLookup.questionSource.chapterId}</span>}
        {!activeLookup.phraseCard && <div className="exampleBox">
          <strong>{activeLookup.questionSource ? "题目例句" : "教材例句"}</strong>
          <p lang="en">{activeLookup.context.exampleText}</p>
          <p className={activeLookup.context.exampleTranslation ? "" : "translationUnavailable"}>
            {activeLookup.context.exampleTranslation || "这句原文暂无对应译文。"}
          </p>
        </div>}
          {activeLookup.questionSource ? (
          <button
            className="sourceButton"
            onClick={() => view === "questions" && questionMode !== "home"
              ? closeOverlayFromControl()
              : openQuestionAnchor(activeLookup.questionSource?.questionId)}
          >
            回到题目
          </button>
        ) : (
          <button className="sourceButton" onClick={() => selectSource(activeLookup.sectionId, activeLookup.blockId, activeLookup.page)}>
            回到原文位置
          </button>
          )}
        </div>
      </section>
    );
  }

  function renderAiAssistSheet() {
    if (!activeAiAssist) return null;
    const style = { "--sheet-height": `${sheetHeightVh}vh` } as CSSProperties;
    const title = activeAiAssist.kind === "reading" ? "AI 阅读简释" : "AI 题目精讲";
    return (
      <section
        ref={overlayPanelRef}
        className="bottomSheet draggableSheet aiAssistSheet"
        style={style}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <div className="sheetChrome">
          {sheetHandle()}
          <div className="sheetHeader">
            <div>
              <p className="eyebrow">{activeAiAssist.sourceLabel}</p>
              <h2>{activeAiAssist.kind === "reading" ? "选段翻译" : title}</h2>
            </div>
            <button className="closeButton" onClick={closeOverlayFromControl}>关闭</button>
          </div>
        </div>
        <div className="sheetScrollBody aiAssistBody" data-sheet-scroll-body>
          {activeAiAssist.kind === "reading" && (
            <blockquote className="aiSourceExcerpt" lang="en">{activeAiAssist.excerpt}</blockquote>
          )}
          {activeAiAssist.kind === "reading" && <section className="supplied-translation" aria-label="选段译文">
            {activeAiAssist.userTranslation && <div><span>我的修订</span><p>{activeAiAssist.userTranslation}</p></div>}
            {activeAiAssist.supplied && <div><span>自带译文</span><p>{activeAiAssist.supplied}</p></div>}
            {!activeAiAssist.supplied && activeAiAssist.moreTranslationExists && <p className="lookup-source-note">材料附有中文内容，当前选段没有可确认的对应译文。</p>}
            <MeaningEditor key={activeAiAssist.revisionId} label="修订选段译文" value={activeAiAssist.userTranslation || ""}
              suggestion={activeAiAssist.supplied || activeAiAssist.result?.translationZh} onSave={value => {
                if (!writeRevision(activeAiAssist.revisionId, value)) return false;
                setActiveAiAssist(current => current?.kind === "reading" && current.revisionId === activeAiAssist.revisionId ? {...current, userTranslation: value} : current);
                return true;
              }}/>
            {activeAiAssist.status === "available" && (activeAiAssist.excerpt.length > 1600
              ? <p>这次选文超过 1,600 个字符。可分段选择后查询 AI。</p>
              : <button onClick={retryAiAssist}>{activeAiAssist.supplied || activeAiAssist.userTranslation ? "对比 AI 译文" : "获取 AI 翻译"}</button>)}
          </section>}
          <p className="aiPrivacyNote">
            <ShieldCheck size={16} /> 仅在你主动请求时发送当前选文或当前题目；结果只缓存在本机。
          </p>
          {activeAiAssist.status === "loading" && (
            <section className="aiAssistStatus" role="status">
              <Sparkles size={22} />
              <strong>{activeAiAssist.kind === "reading" ? "正在梳理语境与术语" : "正在整理考点与选项"}</strong>
              {activeAiAssist.kind === "reading" && <button onClick={() => {
                aiStudyRequestRef.current++; readingAbort.current?.abort();
                setActiveAiAssist({...activeAiAssist, status: activeAiAssist.result ? "ready" : "available"});
              }}>取消查询</button>}
            </section>
          )}
          {activeAiAssist.status === "needs-key" && (
            <section className="aiAssistStatus" role="status">
              <KeyRound size={22} />
              <strong>需要个人 DeepSeek API Key</strong>
              <span>{activeAiAssist.message}</span>
              <button className="primary" onClick={() => {
                closeOverlayForJump();
                navigateTo("settings");
              }}>前往“我的”配置</button>
            </section>
          )}
          {activeAiAssist.status === "error" && (
            <section className="aiAssistStatus error" role="alert">
              <strong>本次解释未完成</strong>
              <span>{activeAiAssist.message}</span>
              <button onClick={retryAiAssist}>重试</button>
            </section>
          )}
          {activeAiAssist.kind === "reading" && activeAiAssist.result && (
            <div className="aiAssistResult">
              <section className="aiAnswerLead">
                <span>AI 生成 · 语境翻译</span>
                <strong>{activeAiAssist.result.translationZh}</strong>
                <p>{activeAiAssist.result.explanationZh}</p>
              </section>
              <section>
                <h3>Simple English</h3>
                <p lang="en">{activeAiAssist.result.plainEnglish}</p>
              </section>
              {activeAiAssist.result.terms.length > 0 && (
                <section>
                  <h3>关键术语</h3>
                  <div className="aiTermList">
                    {activeAiAssist.result.terms.map((term) => (
                      <article key={`${term.term}-${term.meaningZh}`}>
                        <strong lang="en">{term.term}</strong>
                        <span>{term.meaningZh}</span>
                        <p>{term.noteZh}</p>
                      </article>
                    ))}
                  </div>
                </section>
              )}
              {activeAiAssist.result.grammarZh !== "无" && (
                <section>
                  <h3>句法提示</h3>
                  <p>{activeAiAssist.result.grammarZh}</p>
                </section>
              )}
            </div>
          )}
          {activeAiAssist.status === "ready" && activeAiAssist.kind === "question" && activeAiAssist.result && (
            <div className="aiAssistResult questionAiResult">
              <section className="aiAnswerLead">
                <span>题库答案</span>
                <strong>{activeAiAssist.correctAnswer.join(", ") || "待复核"}</strong>
                <p><b>{activeAiAssist.result.conceptZh}</b>：{activeAiAssist.result.explanationZh}</p>
              </section>
              <section>
                <h3>选项辨析</h3>
                <div className="aiOptionNotes">
                  {activeAiAssist.result.optionNotes.map((note) => (
                    <article key={`${note.optionId}-${note.verdict}`} data-verdict={note.verdict}>
                      <strong>{note.optionId}</strong>
                      <span>{note.verdict === "correct" ? "正确" : note.verdict === "partial" ? "不完整" : "错误"}</span>
                      <p>{note.noteZh}</p>
                    </article>
                  ))}
                </div>
              </section>
              <section className="aiStudyTips">
                <p><strong>易错点</strong>{activeAiAssist.result.pitfallZh}</p>
                <p><strong>复习提示</strong>{activeAiAssist.result.reviewTipZh}</p>
              </section>
            </div>
          )}
          {activeAiAssist.status === "ready" && (
            <div className="aiAssistFooter">
              <span>
                {activeAiAssist.fromCache ? "本机缓存" : activeAiAssist.model || "DeepSeek"}
                {activeAiAssist.usage
                  ? ` · ${activeAiAssist.usage.promptTokens + activeAiAssist.usage.completionTokens} tokens`
                  : ""}
              </span>
              <button onClick={retryAiAssist} disabled={!deepSeekKeyStatus.configured}>重新生成</button>
            </div>
          )}
        </div>
      </section>
    );
  }

  function renderMainNav() {
    const items: { view: AppView; label: string; detail?: string; icon: ReactNode }[] = [
      { view: "home", label: "学习", icon: <Home size={21} /> },
      { view: "library", label: "材料", icon: <Library size={21} /> },
      { view: "chat", label: "助教", icon: <MessageCircle size={21} /> },
      { view: "vocab", label: "复习", detail: `${allDueTerms.length}`, icon: <BookOpen size={21} /> },
      { view: "settings", label: "我的", icon: <UserRound size={21} /> }
    ];
    return (
      <nav className="mainNav" aria-label="主导航">
        {mainNavOrder.includes(view) && <div aria-hidden="true" className="mainNavTrack">
          <span style={{ transform: `translateX(${mainNavOrder.indexOf(view) * 100}%)` }} />
        </div>}
        {items.map((item) => (
          <button
            key={item.view}
            className={view === item.view ? "mainNavItem active" : "mainNavItem"}
            onClick={(event) => navigateTo(item.view, event.currentTarget)}
            aria-label={item.detail ? `${item.label}，${item.detail}` : item.label}
            aria-current={view === item.view ? "page" : undefined}
          >
            {item.icon}
            <strong>{item.label}</strong>
          </button>
        ))}
      </nav>
    );
  }

  if (view === "splash") {
    return (
      <main
        className="appShell splashShell spatialStage"
        data-app-view="splash"
        data-theme={readerPreferences.theme}
        data-text-scale={readerPreferences.textScale}
      >
        <section className="splashPanel" aria-label="启动画面">
          <div className="appLogo cinematic splashMark" aria-hidden="true">
            <img src="/icons/icon.svg" alt="" />
          </div>
          <div className="splashCopy">

            <h1>FLY view</h1>
            <p className="splashLead">仅供学习与翻译研究，禁止商业使用。</p>
            <p className="splashLead" lang="en">For study and translation reference only. Non-commercial use.</p>
          </div>
        </section>
      </main>
    );
  }

  function addMaterialTerms(material: PersonalMaterial) {
    const bookId = `personal-${material.id}`;
    const current = new Set(savedTerms.map(term => `${term.bookId}:${normalizeLookup(term.term)}`));
    const timestamp = new Date().toISOString();
    const terms: SavedTerm[] = material.terms.filter(term => {
      const key = `${bookId}:${normalizeLookup(term.term)}`;
      if (current.has(key)) return false;
      current.add(key);
      return true;
    }).map(term => ({
      id: `${bookId}:${normalizeLookup(term.term)}`, bookId, bookTitle: material.title, contentVersion: `personal-${material.revision}`,
      term: term.term, translation: term.meaningZh, dictionaryMeaning: term.meaningZh, entryKind: term.term.trim().includes(" ") ? "phrase" : "word",
      chapter: 1, chapterTitle: material.title, page: 1, sectionId: `${bookId}-ch01-s01`, blockId: `${bookId}-ch01-s01-en-body`,
      sourceText: term.sourceSentence || material.textEn || material.textZh, exampleText: term.sourceSentence || term.exampleEn,
      contextMeaning: term.contextMeaning, contextExplanation: term.usageTip, savedAt: timestamp,
      status: "new", familiarity: 0, reviewCount: 0, lapseCount: 0, correctStreak: 0, nextReviewAt: timestamp,
      intervalDays: 0, easeFactor: 2.1, sourceType: "manual", ...createInitialTermReview()
    }));
    const next = [...terms, ...savedTerms];
    if (!persistSavedTerms(next)) return;
    setSavedTerms(next);
  }

  if (view === "home") {
    const positions = loadReaderPositions();
    const recentBook = studyBooks.filter(book => positions[book.bookId]?.updatedAt)
      .sort((a, b) => (positions[b.bookId].updatedAt ?? "").localeCompare(positions[a.bookId].updatedAt ?? ""))[0] ?? activeBook;
    const recentPosition = recentBook ? positions[recentBook.bookId] : undefined;
    const hasPosition = Boolean(recentPosition?.updatedAt);
    const personal = recentBook?.bookId.startsWith("personal-");
    const lastPage = !personal && recentPosition?.page ? `第 ${recentPosition.page} 页` : "";
    return studyShell("学习空间", "", <>
      <header className="fly-masthead">
        <h1><img src="/icons/icon.svg" width="41" height="41" alt=""/><span>FLY <i>view</i></span></h1>
        <button type="button" className="masthead-library" onClick={() => { setLibraryBrowseState(undefined); setSearchLibrary(true); navigateTo("library"); }} aria-label="在材料库中查找"><Search size={21}/></button>
      </header>
      {browserNotice && <div className="fly-arrival" role="status">
        <span>个人空间有一份新材料。</span>
        <a href={"flyview://material?id=" + encodeURIComponent(browserNotice)}>用 FLY view 打开</a>
        <button type="button" onClick={() => setBrowserNotice("")} aria-label="关闭材料通知">×</button>
      </div>}
      {updateAvailable && <button className="fv-status" onClick={openUpdateCenter}>新版本 {updateAvailable} 已就绪，点击查看更新 →</button>}
      <DailyLearning materials={personalMaterials} request={dailyRequest} onRequestHandled={requestId => setDailyRequest(current => current?.requestId === requestId ? null : current)} onOpen={openStoredMaterial} onSettings={() => navigateTo("settings")}>
      <StudyHome due={allDueTerms.length} completed={dailyStats.completed} goal={dailyStats.goal} bookTitle={recentBook?.title.zh ?? defaultBookTitle} pageLabel={lastPage} hasPosition={hasPosition} onContinue={() => openBook(recentBook?.bookId ?? defaultBookId)} onNavigate={navigateTo}/>
      </DailyLearning>
    </>, {hideHeader:true});
  }
  if (view === "library") {
    return studyShell("材料库", "", <PersonalLibraryView onReadSaved={openStoredMaterial} materials={personalMaterials} positions={readerPositions} onCollect={()=>navigateTo('chat')} onOpen={openBook} onChanged={refreshPersonal} onTerms={addMaterialTerms} browseState={libraryBrowseState} onBrowseStateChange={setLibraryBrowseState}>
      <section className="fv-book-section" aria-label="教材书目">
        {(catalog ?? fallbackCatalog).books.map(book => <article className="fv-bound-book" key={book.bookId}>
          <button className="fv-book-row" data-open-book={book.bookId} onClick={() => openBook(book.bookId)}>
            <span className="fv-book-jacket" aria-hidden="true"><BookOpen size={25}/></span>
            <span className="fv-book-info"><small>{book.chapterCount} 章 · 双语教材</small><strong>{book.title.zh}</strong>
              {book.title.en && <em lang="en">{book.title.en}</em>}
              {readerPositions[book.bookId]?.page && <small>接着读 · 第 {readerPositions[book.bookId].page} 页</small>}
            </span><ArrowRight size={18}/>
          </button>
          <button className="fv-book-contents" data-book-contents={book.bookId} aria-label={book.title.zh+'章节目录'} onClick={event => openBookContents(book.bookId, event.currentTarget)}>章节目录 <ArrowRight size={14}/></button>
        </article>)}
      </section>
    </PersonalLibraryView>);
  }
  if (view === "chat") return studyShell("学习助教", "", <StudyChat conversation={studyConversation} materials={personalMaterials} onChanged={refreshPersonal} onOpen={openBook} onTerms={addMaterialTerms} onSettings={() => {
    assistantSettingsFromChat.current = true;
    setSettingsSection("assistant-settings");
    navigateTo("settings");
  }}/>);

  if (view === "vocab") {
    if (flashReviewActive) {
      return studyShell(
        "单词学习",
        "主动回忆，智能安排下一次出现。",
        <section className="flashReviewPanel" aria-label="单词复习">
          {flashReviewStage === "complete" ? (
            <section className="flashCompleteState">

              <h2 tabIndex={-1}>本轮完成</h2>
              <strong>{flashSessionSize} 个词</strong>
              <div className="flashSessionResultGrid" aria-label="本轮记忆结果">
                <span><strong>{Object.values(flashSessionOutcomes).filter((item) => item === "remembered").length}</strong>记得</span>
                <span><strong>{Object.values(flashSessionOutcomes).filter((item) => item === "fuzzy").length}</strong>模糊</span>
                <span><strong>{Object.values(flashSessionOutcomes).filter((item) => item === "again").length}</strong>忘记</span>
              </div>
              <button className="primaryAction" onClick={() => setFlashReviewActive(false)}>返回单词主页</button>
            </section>
          ) : !currentFlashTerm ? (
            <div className="emptyState">
              <strong>当前没有可复习词条</strong>
              <span>阅读或刷题时加入单词后，会进入这里复习。</span>
              <button className="readerControlButton" onClick={() => setFlashReviewActive(false)}>返回单词本</button>
            </div>
          ) : (
            <>
              <div className="studySessionBar">
                <button className="closeButton" onClick={() => setFlashReviewActive(false)}>暂停</button>
                <div className="sessionProgressTrack" role="progressbar" aria-label="复习进度" aria-valuemin={0} aria-valuenow={flashSessionReviewed} aria-valuemax={flashSessionSize}>
                  <span style={{ width: `${Math.round((flashSessionReviewed / Math.max(1, flashSessionSize)) * 100)}%` }} />
                </div>
                <strong>{currentFlashIsReinforcement ? "巩固" : `${Math.min(flashSessionReviewed + 1, flashSessionSize)}/${flashSessionSize}`}</strong>
              </div>
              <div className="flashReviewScroller" data-flash-review-scroll>
                <article key={`${currentFlashTerm.id}:${flashReviewStage}`} className={`flashCard flashCard--${flashReviewStage}`}>
                  <p className="eyebrow">
                    {currentFlashTerm.sourceType === "question" ? "题目来源词语" : currentFlashTerm.bookTitle}
                    {currentFlashIsReinforcement && <span className="reinforcementBadge">巩固轮</span>}
                  </p>
                  <h2 lang="en" tabIndex={-1} data-review-word>{currentFlashTerm.term}</h2>
                  <div className="flashTermMeta">
                    {(currentFlashEntry?.phonetic || currentFlashTerm.phonetic) && (
                      <span className="phonetic">/{currentFlashEntry?.phonetic || currentFlashTerm.phonetic}/</span>
                    )}
                    {(currentFlashEntry?.partOfSpeech || currentFlashTerm.partOfSpeech) && (currentFlashEntry?.partOfSpeech || currentFlashTerm.partOfSpeech) !== "词" && (
                      <span>{currentFlashEntry?.partOfSpeech || currentFlashTerm.partOfSpeech}</span>
                    )}
                    {currentFlashTerm.entryKind === "phrase" && <span className="phraseBadge">短语</span>}
                    <button
                      className="iconAction pronounceIconButton"
                      aria-label={`播放 ${currentFlashTerm.term} 的英语发音`}
                      title="播放英语发音"
                      onClick={() => speakTerm(currentFlashTerm.term)}
                    >
                      <Volume2 size={20} />
                    </button>
                  </div>
                  {pronunciationMessage && <p className="pronunciationMessage" role="status">{pronunciationMessage}</p>}
                  {flashReviewStage === "quiz" && (
                    <div className="flashQuiz">
                      <p>{flashSession.showOptions ? "选择词义" : contextRecallAnswer ? "回想它在这句话里的意思" : "回想这个表达的常用词义"}</p>
                      {!flashSession.showOptions && recallSource?.text && !/[\u3400-\u9fff]/.test(recallSource.text) &&
                        <blockquote className="flashRecallContext" lang="en">{renderStudyExample(recallSource)}</blockquote>}
                      {flashSession.showOptions && flashQuizOptions.map((option) => (
                        <button
                          key={option.value}
                          onClick={() => {
                            setFlashSession(s => ({ ...s, selection: option.value, stage: "answer" }));
                          }}
                        >
                          {option.label}
                        </button>
                      ))}
                      <button className="flashUnknownAction" onClick={() => setFlashSession(s => ({ ...s, selection: "", stage: "answer" }))}>揭示答案</button>
                      {!flashSession.showOptions && <button className="flashOptionHint" onClick={() => setFlashSession(s => ({ ...s, showOptions: true }))}>用选项提示</button>}
                    </div>
                  )}
                  {flashReviewStage === "answer" && (
                    <div className="flashAnswer">
                      <div className={`flashAnswerStatus ${
                        flashQuizSelection === flashAnswerMeaning ? "correct" : "wrong"
                      }`} role="status">
                        {flashQuizSelection === flashAnswerMeaning ? <Check size={15} /> : <Eye size={15} />}
                        <span>{flashQuizSelection ? (flashQuizSelection === flashAnswerMeaning ? "选对了" : "核对词义") : currentFlashTerm.userMeaning ? "我的修订" : contextRecallAnswer ? "这句话里的意思" : "常用词义"}</span>
                      </div>
                      <section className="flashDictionarySummary" tabIndex={-1} aria-label="答案">
                        <p className="dictionaryTranslation">{flashAnswerMeaning}</p>
                      </section>
                      <div className="flashExample">
                        <strong>例句</strong>
                        <p lang="en">{renderStudyExample(currentFlashExample)}</p>
                        <p className={currentFlashExampleTranslation ? "" : "translationUnavailable"}>
                          {currentFlashExampleTranslation || "该来源暂未附可靠中文译文。"}
                        </p>
                      </div>
                      <details className="flashMoreDetails">
                        <summary>更多</summary>
                        <div className="flashMoreDetailsBody">
                        {contextRecallAnswer && currentFlashDictionaryMeaning !== contextRecallAnswer &&
                          <small className="flashGlossFallback">词典义 · {currentFlashDictionaryMeaning}</small>}
                          {flashCard && <PhraseUsage card={flashCard} onSpeak={speakTerm} />}
                          {(currentFlashEntry?.wordRoot || currentFlashTerm.wordRoot || currentFlashEntry?.wordForms?.length || currentFlashTerm.wordForms?.length) && (
                            <section className="flashLexicalDetails">
                              <strong>词根与词形</strong>
                              {(currentFlashEntry?.wordRoot || currentFlashTerm.wordRoot) && (
                                <p className="wordRootLine">原形 / 词根：{currentFlashEntry?.wordRoot || currentFlashTerm.wordRoot}</p>
                              )}
                              {(currentFlashEntry?.wordForms?.length || currentFlashTerm.wordForms?.length) ? (
                                <p className="wordRootLine">词形：{(currentFlashEntry?.wordForms || currentFlashTerm.wordForms)?.join("；")}</p>
                              ) : null}
                            </section>
                          )}
                          {currentFlashContext?.meaning && currentFlashContext.meaning !== "暂无可靠语境义" && (
                            <section className="contextMeaningCard compact">
                              <span>本句中的意思</span>
                              <p className="translation">{currentFlashContext.meaning}</p>
                              <p>{currentFlashContext.explanation}</p>
                            </section>
                          )}
                          <section className="flashAiSupplement" aria-label="AI 语境补充">
                            <div>
                              <span><Sparkles size={16} /> AI 语境补充</span>
                              <button
                                onClick={() => void requestFlashAiSupplement(
                                  currentFlashTerm,
                                  currentFlashExample.text,
                                  currentFlashExampleTranslation
                                )}
                                disabled={flashAiStatus === "loading"}
                              >
                                {currentFlashTerm.aiTranslation ? "重新核验" : flashAiStatus === "loading" ? "核验中" : "生成"}
                              </button>
                            </div>
                            {currentFlashTerm.aiContextMeaning && <strong>{currentFlashTerm.aiContextMeaning}</strong>}
                            {currentFlashTerm.aiTranslation && <p>{currentFlashTerm.aiTranslation}</p>}
                            {currentFlashTerm.aiExplanation && <p>{currentFlashTerm.aiExplanation}</p>}
                            {flashAiMessage && <small className={flashAiStatus === "error" ? "error" : ""}>{flashAiMessage}</small>}
                          </section>
                          <div className="sourceLine">
                            {currentFlashTerm.sourceType === "question" ? "题目" : currentFlashTerm.chapterTitle}
                            {` · p. ${currentFlashTerm.sourcePage ?? currentFlashTerm.page}`}
                            {currentFlashTerm.sourceOccurrence !== undefined ? ` · 第 ${currentFlashTerm.sourceOccurrence + 1} 处` : ""}
                          </div>
                        </div>
                      </details>
                      <button className="flashReturnSource" onClick={() => openReviewedSource(currentFlashTerm)}>
                        {currentFlashTerm.sourceType === "question" ? "回到题目" : "回到原文"} <ArrowRight size={15} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </article>
              </div>
              {flashReviewStage === "answer" && (
                <div className="flashRatingDock">
                  <div className={`flashRatingActions${currentFlashIsReinforcement ? " reinforcement" : ""}`} aria-label={currentFlashIsReinforcement ? "巩固结果" : "本次记忆程度"}>
                    {(["again", "fuzzy", "remembered"] as const).filter(outcome => !currentFlashIsReinforcement || outcome !== "fuzzy").map(outcome => (
                      <button key={outcome} aria-pressed={flashSession.pendingRating === outcome}
                        onClick={() => setFlashSession(s => ({ ...s, pendingRating: s.pendingRating === outcome ? undefined : outcome }))}>
                        <strong>{{ again: "忘记", fuzzy: "模糊", remembered: "记得" }[outcome]}</strong>
                        {flashReviewPreviews && <small>{flashReviewPreviews[outcome].intervalLabel}</small>}
                      </button>
                    ))}
                  </div>
                  {flashSession.pendingRating && <button className="primaryAction flashConfirmRating"
                    onClick={() => reviewSavedTerm(currentFlashTerm.id, flashSession.pendingRating!)}>
                    确认评分并继续
                  </button>}
                </div>
              )}
            </>
          )}
        </section>,
        { hideNav: true, session: true, hideHeader: true }
      );
    }

    return studyShell(
      "单词本",
      "",
      <>
        <div className="vocabModeTabs" role="tablist" aria-label="单词页面">
          <button className={vocabPageMode === "plan" ? "active" : ""} onClick={() => setVocabPageMode("plan")}>学习</button>
          <button className={vocabPageMode === "library" ? "active" : ""} onClick={() => openVocabCollection("all")}>词库</button>
        </div>
        {vocabPageMode === "plan" ? (
          <>
            <section className="vocabPlanHero" aria-label="今日学习状态">
              <div>

                <h2><strong>{flashReviewTerms.length}</strong> 个待复习</h2>
                <p>{hasPausedReview ? `上次已完成 ${flashSessionReviewed} / ${flashSessionSize} 个`
                  : flashReviewTerms.length > plannedFlashCount ? `本轮先学 ${plannedFlashCount} 个，其余保留到下次`
                  : dailyStats.checkedInToday ? "今日计划已完成" : `连续学习 ${dailyStats.streak} 天`}</p>
                <label className="dailyGoalControl">
                  <span>每日</span>
                  <select
                    aria-label="每日学习数量"
                    value={dailyStats.baseGoal}
                    onChange={(event) => setDailyStats((stats) => updateDailyBaseGoal(stats, Number(event.target.value)))}
                  >
                    {[5, 10, 20, 30, 40].map((goal) => <option key={goal} value={goal}>{goal}</option>)}
                  </select>
                  <span>词</span>
                </label>
              </div>
              <div className="planProgressRing" role="progressbar" aria-label="今日已复习" aria-valuemin={0} aria-valuenow={Math.min(dailyStats.completed, plannedDailyGoal)} aria-valuemax={plannedDailyGoal} style={{ "--progress": `${Math.min(100, Math.round((dailyStats.completed / Math.max(1, plannedDailyGoal)) * 100))}%` } as CSSProperties}>
                <span className="plan-progress-label">今日已复习</span><strong>{dailyStats.completed}<small> / {plannedDailyGoal}</small></strong>
              </div>
            </section>
            <button
              className="primaryAction vocabStartButton"
              onClick={startFlashReview}
              disabled={!hasPausedReview && plannedFlashCount === 0}
            >
              {hasPausedReview ? "继续上次复习" : plannedFlashCount === 0 ? "暂无到期复习"
                : dailyStats.checkedInToday ? "继续巩固" : "开始今日学习"}
            </button>
            <section className="vocabSourceSummary" aria-label="词库分类">
              <button type="button" onClick={() => openVocabCollection("manual")} aria-label={`查看 ${studyScopeTerms.filter((item) => item.sourceType === "manual").length} 个教材词语`}>
                <BookOpen size={18} strokeWidth={1.8} aria-hidden="true" />
                <span className="vocabSummaryCopy"><strong>{studyScopeTerms.filter((item) => item.sourceType === "manual").length}</strong><span>教材词语</span></span>
                <ArrowRight size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => openVocabCollection("question")} aria-label={`查看 ${studyScopeTerms.filter((item) => item.sourceType === "question").length} 个题目词语`}>
                <ClipboardCheck size={18} strokeWidth={1.8} aria-hidden="true" />
                <span className="vocabSummaryCopy"><strong>{studyScopeTerms.filter((item) => item.sourceType === "question").length}</strong><span>题目词语</span></span>
                <ArrowRight size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => openVocabCollection("mastered")} aria-label={`查看 ${studyScopeTerms.filter((item) => item.status === "mastered").length} 个较稳定词语`}>
                <BookmarkCheck size={18} strokeWidth={1.8} aria-hidden="true" />
                <span className="vocabSummaryCopy"><strong>{studyScopeTerms.filter((item) => item.status === "mastered").length}</strong><span>较稳定</span></span>
                <ArrowRight size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </section>
            <section className="recentTerms">
              <div className="sectionHeaderRow"><h2>最近加入</h2><button onClick={() => openVocabCollection("all")}>查看全部</button></div>
              {recentStudyTerms.length === 0 ? (
                <p className="emptyState compact">还没有加入单词。</p>
              ) : (
                recentStudyTerms.slice(0, 4).map((item) => (
                  <button className="recentTermButton" type="button" key={item.id} onClick={() => openVocabCollection("all", item)}>
                    <span className="recentTermCopy"><strong>{item.term}</strong><span>{savedTermDictionaryMeaning(item)}</span></span>
                    <small>{item.sourceType === "question" ? "题目" : item.chapterTitle}</small>
                    <ArrowRight size={16} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                ))
              )}
            </section>
          </>
        ) : (
          <>
            <section className="vocabCollectionHeader" aria-live="polite">
              <div>
                <p className="eyebrow">分类词库</p>
                <h2>{vocabCollectionFilter === "manual" ? "教材词语" : vocabCollectionFilter === "question" ? "题目词语" : vocabCollectionFilter === "mastered" ? "较稳定" : "全部词语"}</h2>
              </div>
              <strong>{filteredStudyTerms.length}</strong>
            </section>
            <div className="vocabCollectionTabs" role="tablist" aria-label="词库分类">
              {([
                ["all", "全部", studyScopeTerms.length],
                ["manual", "教材", studyScopeTerms.filter((item) => item.sourceType === "manual").length],
                ["question", "题目", studyScopeTerms.filter((item) => item.sourceType === "question").length],
                ["mastered", "较稳定", studyScopeTerms.filter((item) => item.status === "mastered").length]
              ] as const).map(([filter, label, count]) => (
                <button
                  type="button"
                  role="tab"
                  key={filter}
                  className={vocabCollectionFilter === filter ? "active" : ""}
                  aria-selected={vocabCollectionFilter === filter}
                  onClick={() => openVocabCollection(filter)}
                >
                  <span>{label}</span><small>{count}</small>
                </button>
              ))}
            </div>
            <section className="studyToolbar">
              {renderBookFilter(studyBookFilter, setStudyBookFilter)}
              <input
                type="search"
                value={vocabQuery}
                onChange={(event) => setVocabQuery(event.target.value)}
                placeholder="搜索单词、语境义或原句"
              />
              <select value={vocabSort} onChange={(event) => setVocabSort(event.target.value as VocabSort)}>
                <option value="recent">最近保存</option>
                <option value="due">复习时间</option>
                <option value="page">教材页码</option>
              </select>
            </section>
            <section className="studyList vocabLibraryList">
              {filteredStudyTerms.length === 0 ? (
                <div className="emptyState">
                  <strong>还没有可复习的词条</strong>
                  <span>英文阅读或刷题时点击词语即可加入。</span>
                  <button className="readerControlButton" onClick={() => openBook(studyBookFilter === "all" ? defaultBookId : studyBookFilter)}>去阅读</button>
                </div>
              ) : filteredStudyTerms.map((item) => {
                const expanded = expandedVocabTermId === item.id;
                return (
                  <article key={item.id} className={`studyItem vocabLibraryItem${expanded ? " expanded" : ""}`}>
                    <button
                      type="button"
                      className="vocabLibraryToggle"
                      aria-expanded={expanded}
                      onClick={() => setExpandedVocabTermId(expanded ? "" : item.id)}
                    >
                      <span className="vocabLibraryCopy">
                        <span className="eyebrow">{item.sourceType === "question" ? `题目 · ${item.sourceDomain ?? "综合"}` : `${item.bookTitle} · p. ${item.page}`}</span>
                        <strong>{item.term}</strong>
                        <span>{savedTermDictionaryMeaning(item)}</span>
                      </span>
                      <ArrowRight className="vocabLibraryChevron" size={18} strokeWidth={1.8} aria-hidden="true" />
                    </button>
                    {expanded && (
                      <div className="vocabLibraryDetails">
                        <h3>{item.userMeaning ? "我的修订" : "语境与来源"}</h3>
                        {item.userMeaning && <p>{item.userMeaning}</p>}
                        <MeaningEditor key={item.id} label="修订本句词义" value={item.userMeaning || ""} suggestion={savedTermDictionaryMeaning(item)} onSave={value => changeWordMeaning(item, value)}/>
                        <p>{item.aiExplanation || item.contextExplanation}</p>
                        <blockquote lang="en">
                          {renderStudyExample(compactStudyExample(item.exampleText || item.sourceText, item.term))}
                        </blockquote>
                        {(item.exampleTranslation || item.sourceTranslation) && (
                          <blockquote>{compactStudyTranslation(item.exampleTranslation || item.sourceTranslation)}</blockquote>
                        )}
                        {item.aiTranslation && (
                          <div className="vocabAiSummary">
                            <strong><Sparkles size={15} /> AI 语境补充</strong>
                            {item.aiContextMeaning && <span>{item.aiContextMeaning}</span>}
                            <p>{item.aiTranslation}</p>
                            {item.aiExplanation && <p>{item.aiExplanation}</p>}
                          </div>
                        )}
                        <div className="studyItemActions">
                          <button onClick={() => openReviewedSource(item)}>
                            {item.sourceType === "question" ? "回到题目" : "回到原文"}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          </>
        )}
      </>
    );
  }

  if (view === "questions") {
    const renderedQuestion = currentQuestion;
    const examQuestions = examQuestionIds
      .map((questionId) => allQuestions.find((question) => question.questionId === questionId))
      .filter((question): question is QuestionItem => Boolean(question));
    const currentExamQuestion = examQuestions[Math.min(questionIndex, Math.max(0, examQuestions.length - 1))];

    function renderQuestionFilters() {
      return (
        <section className="questionFilters" aria-label="题目筛选">
          <select value={questionDomainFilter} onChange={(event) => setQuestionDomainFilter(event.target.value)}>
            <option value="all">全部知识域</option>
            {questionDomains.map((domain) => (
              <option key={domain} value={domain}>{domain}</option>
            ))}
          </select>
          <select value={questionChapterFilter} onChange={(event) => setQuestionChapterFilter(event.target.value)}>
            <option value="all">全部章节</option>
            {questionChapters.map((chapter) => (
              <option key={chapter} value={chapter}>{chapter}</option>
            ))}
          </select>
          <select value={questionDifficultyFilter} onChange={(event) => setQuestionDifficultyFilter(event.target.value as DifficultyFilter)}>
            <option value="all">全部难度</option>
            <option value="easy">easy</option>
            <option value="medium">medium</option>
            <option value="hard">hard</option>
          </select>
        </section>
      );
    }

    function renderQuestionCard(
      question: QuestionItem,
      variant: "browse" | "practice" | "exam-result",
      answerSelection = selectedQuestionAnswers
    ) {
      const progress = progressForQuestion(questionProgress, question.questionId);
      const submitted = submittedQuestionIds.includes(question.questionId);
      const showAnswer = variant === "browse" || variant === "exam-result" || revealedQuestionId === question.questionId;
      return (
        <article className="questionCard" data-question-id={question.questionId}>
          <div className="questionMeta">
            <span>{question.domain}</span>
            <span>{question.chapterId}</span>
            <span>{question.difficulty}</span>
            <span>{question.sourceType === "user-private" ? "私有" : "样例"}</span>
          </div>
          <h2>{renderQuestionText(questionText(question.stem), question, question.stem.zh, true)}</h2>
          <div className="questionOptions">
            {question.options.map((option) => {
              const selected = answerSelection.includes(option.id);
              const correct = question.correctAnswer.includes(option.id);
              const className = [
                "questionOption",
                selected ? "selected" : "",
                showAnswer && correct ? "correct" : "",
                showAnswer && selected && !correct ? "wrong" : ""
              ].filter(Boolean).join(" ");
              return (
                <div
                  key={option.id}
                  className={className}
                  role="button"
                  tabIndex={variant === "browse" || variant === "exam-result" || submitted ? -1 : 0}
                  aria-disabled={variant === "browse" || variant === "exam-result" || submitted}
                  onClick={() => {
                    if (variant !== "browse" && variant !== "exam-result" && !submitted) {
                      selectQuestionOption(question, option.id);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (variant !== "browse" && variant !== "exam-result" && !submitted && (event.key === "Enter" || event.key === " ")) {
                      event.preventDefault();
                      selectQuestionOption(question, option.id);
                    }
                  }}
                >
                  <strong>{option.id}</strong>
                  <span>{renderQuestionText(questionLanguage === "zh" ? option.zh || option.en : option.en || option.zh, question, option.zh)}</span>
                </div>
              );
            })}
          </div>
          {variant !== "exam-result" && (
            <div className="questionActions">
              <button onClick={() => toggleCurrentQuestionFavorite(question)}>
                {progress.favorite ? "已收藏" : "收藏"}
              </button>
              <button className="aiHelpButton" onClick={() => askAiAboutQuestion(question, answerSelection)}>
                <Sparkles size={17} /> AI 精讲
              </button>
              {variant === "browse" ? (
                <>
                  <button onClick={() => markCurrentQuestionSeen(question)}>标记已看</button>
                  <button className="primary" disabled={submitted} onClick={() => markQuestionCorrectFromBrowse(question)}>
                    {submitted ? "已记录" : "确认答对"}
                  </button>
                </>
              ) : (
                <>
                  <button disabled={submitted} onClick={() => markQuestionUnknown(question)}>不会</button>
                  <button className="primary" disabled={answerSelection.length === 0 || submitted} onClick={() => submitQuestionAnswer(question)}>
                    {submitted ? "已提交" : "提交"}
                  </button>
                </>
              )}
            </div>
          )}
          {showAnswer && (
            <section className="answerPanel">
              {variant !== "browse" && (
                <p><strong>你的答案：</strong>{answerSelection.join(", ") || "未作答"}</p>
              )}
              <p><strong>答案：</strong>{question.correctAnswer.join(", ") || "待复核"}</p>
              <p>{renderQuestionText(questionText(question.explanation) || "待补充精讲", question, question.explanation.zh)}</p>
              <small>{question.sourceRef}</small>
            </section>
          )}
        </article>
      );
    }

    function renderQuestionRunner() {
      const listLabel = questionMode === "wrong"
        ? `${currentQuestionList.length} 道错题`
        : questionMode === "favorite"
          ? `${currentQuestionList.length} 道收藏题`
          : `${currentQuestionList.length} 道题`;
      if (!renderedQuestion) {
        return (
          <div className="emptyState">
            <strong>当前没有匹配题目</strong>
            <span>调整筛选条件，或导入本机私有题库 JSON。</span>
          </div>
        );
      }
      return (
        <>
          <div className="questionProgressLine">
            <span>{listLabel}</span>
            <span>{Math.min(questionIndex + 1, currentQuestionList.length)} / {currentQuestionList.length}</span>
          </div>
          {renderQuestionCard(renderedQuestion, questionMode === "browse" ? "browse" : "practice")}
          <div className="questionPager">
            <button onClick={() => moveToQuestion(questionIndex - 1)} disabled={questionIndex <= 0}>上一题</button>
            {questionIndex >= currentQuestionList.length - 1 ? (
              <button className="primary" onClick={() => setQuestionMode("home")}>完成本轮</button>
            ) : (
              <button onClick={() => moveToNextQuestion()}>下一题</button>
            )}
          </div>
        </>
      );
    }

    function renderExamMode() {
      if (examFinishedResult) {
        return (
          <section className="examResult">
            <div className="scoreBlock">
              <strong>{examFinishedResult.accuracy}%</strong>
              <span>{examFinishedResult.correct}/{examFinishedResult.total} 正确</span>
              <small>用时 {formatExamElapsed(examFinishedResult.minutes)}</small>
            </div>
            <div className="weakDomainList">
              {examFinishedResult.weakDomains.length === 0 ? (
                <span>本次没有明显薄弱知识域。</span>
              ) : (
                examFinishedResult.weakDomains.map((item) => (
                  <span key={item.domain}>{item.domain}: {item.wrong}/{item.total}</span>
                ))
              )}
            </div>
            <div className="questionStack">
              {examQuestions.map((question) =>
                renderQuestionCard(question, "exam-result", examFinishedResult.answers?.[question.questionId] ?? [])
              )}
            </div>
            <div className="examResultActions">
              <button className="primary" onClick={() => startPractice("exam")}>再考一次</button>
              <button onClick={() => setQuestionMode("home")}>返回题库</button>
            </div>
          </section>
        );
      }

      if (examQuestionIds.length === 0) {
        return (
          <section className="examSetup">
            <label>
              题量
              <input
                type="number"
                min={1}
                max={Math.max(1, filteredQuestions.length)}
                value={examQuestionCount}
                onChange={(event) => setExamQuestionCount(Number(event.target.value))}
              />
            </label>
            <label>
              时间（分钟）
              <input
                type="number"
                min={5}
                max={240}
                value={examMinutes}
                onChange={(event) => setExamMinutes(Number(event.target.value))}
              />
            </label>
            <button className="primaryAction" onClick={startExam} disabled={filteredQuestions.length === 0}>开始模拟考试</button>
          </section>
        );
      }

      if (!currentExamQuestion) {
        return <p className="emptyState">本次考试题目为空。</p>;
      }

      const currentAnswer = examAnswers[currentExamQuestion.questionId] ?? [];
      return (
        <section className="examSession">
          <div className="questionProgressLine">
            <span className={examRemainingSeconds <= 60 ? "examCountdown urgent" : "examCountdown"} aria-live="polite">
              剩余 {formatExamCountdown(examRemainingSeconds)}
            </span>
            <span>{questionIndex + 1} / {examQuestions.length}</span>
          </div>
          <article className="questionCard" data-question-id={currentExamQuestion.questionId}>
            <div className="questionMeta">
              <span>{currentExamQuestion.domain}</span>
              <span>{currentExamQuestion.difficulty}</span>
              <span>{questionLanguage === "zh" ? "中文" : "EN"}</span>
            </div>
            <h2>{renderQuestionText(questionText(currentExamQuestion.stem), currentExamQuestion, currentExamQuestion.stem.zh, true)}</h2>
            <div className="questionOptions">
              {currentExamQuestion.options.map((option) => {
                const selected = currentAnswer.includes(option.id);
                return (
                  <div
                    key={option.id}
                    className={selected ? "questionOption selected" : "questionOption"}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setExamAnswers((answers) => {
                        const existing = answers[currentExamQuestion.questionId] ?? [];
                        const next =
                          currentExamQuestion.questionType === "multiple"
                            ? existing.includes(option.id)
                              ? existing.filter((item) => item !== option.id)
                              : [...existing, option.id]
                            : [option.id];
                        return { ...answers, [currentExamQuestion.questionId]: next };
                      });
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setExamAnswers((answers) => {
                          const existing = answers[currentExamQuestion.questionId] ?? [];
                          const next = currentExamQuestion.questionType === "multiple"
                            ? existing.includes(option.id)
                              ? existing.filter((item) => item !== option.id)
                              : [...existing, option.id]
                            : [option.id];
                          return { ...answers, [currentExamQuestion.questionId]: next };
                        });
                      }
                    }}
                  >
                    <strong>{option.id}</strong>
                    <span>{renderQuestionText(questionLanguage === "zh" ? option.zh || option.en : option.en || option.zh, currentExamQuestion, option.zh)}</span>
                  </div>
                );
              })}
            </div>
          </article>
          <div className="questionPager">
            <button onClick={() => setQuestionIndex((index) => Math.max(0, index - 1))} disabled={questionIndex <= 0}>上一题</button>
            {questionIndex >= examQuestions.length - 1 ? (
              <button className="primary" onClick={finishExam}>交卷</button>
            ) : (
              <button onClick={() => setQuestionIndex((index) => index + 1)}>下一题</button>
            )}
          </div>
        </section>
      );
    }

    if (questionMode === "home") {
      return studyShell(
        "题库训练",
        "按进度练习、复盘错题和模拟考试",
        <>
          <section className="questionDashboardHero">
            <div>
              <p className="eyebrow">Question training</p>
              <h2>{questionSummary.answered}/{allQuestions.length}</h2>
              <p>已练题目 · 正确率 {questionSummary.accuracy}%</p>
            </div>
            <div className="questionProgressRing" style={{ "--progress": `${Math.round((questionSummary.answered / Math.max(1, allQuestions.length)) * 100)}%` } as CSSProperties}>
              <Target size={24} />
            </div>
          </section>

          <button className="primaryAction questionContinueButton" onClick={() => startPractice("practice", true)}>
            <Play size={19} fill="currentColor" />
            {questionSummary.answered > 0 ? "继续练习" : "开始练习"}
          </button>

          <section className="questionModeCards" aria-label="刷题模式">
            <button onClick={() => startPractice("browse")}>
              <Eye size={22} /><span><strong>看题</strong><small>答案与精讲</small></span>
            </button>
            <button onClick={() => startPractice("practice")}>
              <ListChecks size={22} /><span><strong>顺序练习</strong><small>{filteredQuestions.length} 道</small></span>
            </button>
            <button onClick={() => startPractice("wrong")}>
              <RotateCcw size={22} /><span><strong>错题复习</strong><small>{wrongQuestions.length} 道</small></span>
            </button>
            <button onClick={() => startPractice("favorite")}>
              <BookmarkCheck size={22} /><span><strong>收藏题</strong><small>{favoriteQuestions.length} 道</small></span>
            </button>
            <button onClick={() => startPractice("exam")}>
              <Timer size={22} /><span><strong>模拟考试</strong><small>{examResults.length} 次记录</small></span>
            </button>
          </section>

          <section className="questionSpecialPanel">
            <div className="sectionHeaderRow"><h2>专项练习</h2><span>{filteredQuestions.length} 道</span></div>
            {renderQuestionFilters()}
          </section>

          <section className="weakPanel">
            <h2>薄弱知识点</h2>
            {weakDomains.length === 0 ? <p>完成练习后会显示需要加强的知识域。</p> : (
              weakDomains.map((item) => <span key={item.domain}>{item.domain} · {item.wrong}/{item.total}</span>)
            )}
          </section>

          <details className="questionBankManager">
            <summary>本机题库管理</summary>
            <p>
              {bundledQuestionBank
                ? `本机内置 ${bundledQuestionBank.questions.length} 道题`
                : userQuestionBank
                  ? `已导入私有题库 ${userQuestionBank.questions.length} 道`
                  : `当前可用 ${allQuestions.length} 道题`}
            </p>
            <label>
              导入本机 JSON
              <input type="file" accept="application/json,.json" onChange={(event) => void importPrivateQuestionBank(event.currentTarget.files?.[0])} />
            </label>
            {questionImportMessage && <small>{questionImportMessage}</small>}
          </details>
        </>
      );
    }

    const sessionTitle = questionMode === "browse"
      ? "看题"
      : questionMode === "wrong"
        ? "错题复习"
        : questionMode === "favorite"
          ? "收藏题"
          : questionMode === "exam"
            ? "模拟考试"
            : "顺序练习";
    return studyShell(
      sessionTitle,
      "",
      <section className="questionSession">
        <div className="questionSessionTopbar">
          <button aria-label="返回题库主页" onClick={returnToQuestionHome}><ArrowLeft size={21} /></button>
          <strong>{sessionTitle}</strong>
          <button
            aria-label="切换题目语言"
            onClick={() => runSpatialTransition("language", () => setQuestionLanguage(questionLanguage === "zh" ? "en" : "zh"))}
          >
            <Languages size={20} /><span>{questionLanguage === "zh" ? "EN" : "中"}</span>
          </button>
        </div>
        {questionMode === "exam" ? renderExamMode() : renderQuestionRunner()}
      </section>,
      { hideNav: true, session: true }
    );
  }

  if (view === "notes") {
    return studyShell(
      "笔记",
      "整理摘录、复习疑问，并回到对应段落。",
      <>
        <section className="studyToolbar">
          {renderBookFilter(studyBookFilter, setStudyBookFilter)}
          <input
            type="search"
            value={notesQuery}
            onChange={(event) => setNotesQuery(event.target.value)}
            placeholder="搜索摘录、笔记、章节"
          />
          <select value={notesSort} onChange={(event) => setNotesSort(event.target.value as NotesSort)}>
            <option value="updated">最近更新</option>
            <option value="page">教材页码</option>
          </select>
        </section>
        <section className="studyList">
          {filteredStudyNotes.length === 0 ? (
            <div className="emptyState">
              <strong>还没有笔记</strong>
              <span>阅读时选中文本并点击摘录，可以把疑问和理解保存到这里。</span>
              <button className="readerControlButton" onClick={() => openBook(studyBookFilter === "all" ? defaultBookId : studyBookFilter)}>
                去阅读
              </button>
            </div>
          ) : (
            filteredStudyNotes.map((item) => (
              <article key={item.id} className="studyItem noteStudyItem">
                <div>
                  <p className="eyebrow">{item.bookTitle} · p. {item.page}</p>
                  <blockquote>{item.text}</blockquote>
                  <textarea
                    value={item.note}
                    onChange={(event) => updateSavedNote(item.id, event.target.value)}
                    placeholder="写下理解、疑问或复习提示"
                  />
                </div>
                <div className="studyItemActions">
                  <button onClick={() => openSourceAnchor(item)}>原文</button>
                  <button onClick={() => deleteSavedNote(item.id)}>删除</button>
                </div>
              </article>
            ))
          )}
        </section>
      </>
    );
  }

  if (view === "favorites") {
    return studyShell(
      "收藏",
      "",
      <>
        <section className="studyToolbar favorites-toolbar">
          <label className="favorites-search"><Search size={18} aria-hidden="true"/><input
            type="search"
            value={favoritesQuery}
            onChange={(event) => setFavoritesQuery(event.target.value)}
            placeholder="搜索原文、书名或章节" aria-label="搜索收藏原文、书名或章节"
          /></label>
          {renderBookFilter(studyBookFilter, setStudyBookFilter)}
          <select aria-label="收藏排序" value={favoritesSort} onChange={(event) => setFavoritesSort(event.target.value as FavoritesSort)}>
            <option value="recent">最近收藏</option>
            <option value="page">教材页码</option>
          </select>
        </section>
        <section className="studyList favorites-leaves" aria-label="收藏列表">
          {filteredFavorites.length === 0 ? (
            <div className="emptyState">
              <strong>{savedFavorites.length ? "没有匹配的收藏" : "还没有收藏"}</strong>
              <span>{savedFavorites.length ? "可以换个关键词，或查看全部教材。" : "在阅读页圈选或长按一句话，再点「收藏原文」。"}</span>
              {savedFavorites.length ? <button className="readerControlButton" onClick={() => { setFavoritesQuery(""); setStudyBookFilter("all"); }}>查看全部收藏</button> : <button className="readerControlButton" onClick={() => openBook(studyBookFilter === "all" ? defaultBookId : studyBookFilter)}>
                去阅读
              </button>}
            </div>
          ) : (
            filteredFavorites.map((item) => (
              <article key={item.id} className={`studyItem ${item.quote ? "passage-card" : ""}`}>
                <div>
                  <p className="favorite-source"><span>{item.bookTitle}</span>{!item.bookId.startsWith("personal-") && <small>第 {item.page} 页</small>}</p>
                  {item.quote ? <blockquote lang={item.language}>{item.quote.text}</blockquote> : <><h2>{item.title}</h2><p>{item.chapterTitle}</p></>}
                </div>
                <div className="studyItemActions">
                  <button className="favorite-return" onClick={() => openSourceAnchor(item)}>回到原文 <ArrowRight size={15}/></button>
                  <button className="favorite-remove" onClick={() => deleteFavorite(item.id)}>取消收藏</button>
                </div>
              </article>
            ))
          )}
        </section>
      </>
    );
  }

  if (view === "settings") {
    return studyShell(
      "我的",
      "",
      <>
        <CloudLibraryPanel onChanged={refreshPersonal} initialPairingCode={pairingCode}/>
        <DailyReminderSettings/>
        <WebPushSettings/>
        {pushSetupMessage && <p className="fv-status" role="status">{pushSetupMessage}</p>}
        <details className="fly-settings-disclosure">
          <summary>学习记录同步</summary><LearningActivityPanel/>
        </details>
        <UpdateCenter endpoint={SERVICE_URL}/>

        <section className="settingsPanel">
          <h2>显示</h2>
          <div className="settingsRow">
            <span>主题</span>
            <button onClick={toggleTheme}>{readerPreferences.theme === "dark" ? "亮色" : "深色"}</button>
          </div>
          <div className="settingsRow">
            <span>字号</span>
            <div className="inlineActions">
              <button onClick={() => updateTextScale(-1)} disabled={textScaleIndex === 0}>A-</button>
              <button onClick={() => updateTextScale(1)} disabled={textScaleIndex === textScaleOrder.length - 1}>A+</button>
            </div>
          </div>
        </section>
        <details className="fly-settings-disclosure" id="assistant-settings"><summary>助教与学习记忆</summary>
          {assistantSettingsFromChat.current && <button type="button" className="fv-return-chat" onClick={() => navigateTo("chat")}><ArrowLeft size={16}/>返回学习对话</button>}
          <MemoryManager/><section className="settingsPanel aiSettingsPanel">
          <div className="settingsTitleRow">
            <div>
              <h2>AI 学习助教</h2>
              <span>{deepSeekKeyStatus.configured ? "已配置" : "未配置"}</span>
            </div>
            <KeyRound size={20} />
          </div>
          <p>用于查词核验、选文简释和题目精讲。点击助教或 AI 功能时发送相关片段与已启用记忆。查词自动核验可在下方单独开启。</p>
          <label className="settingsRow"><span>自动核验不确定的词义（消耗 AI 用量）</span><input type="checkbox" checked={autoAiLookup} onChange={e=>setAutoAiLookup(e.target.checked)}/></label>
          <label className="apiKeyField">
            <span>DeepSeek API Key</span>
            <input
              type="password"
              value={deepSeekKeyDraft}
              onChange={(event) => setDeepSeekKeyDraft(event.target.value)}
              placeholder={deepSeekKeyStatus.configured ? "输入新 Key 可替换" : "sk-…"}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <div className="inlineActions aiSettingsActions">
            <button onClick={() => void saveDeepSeekKeyFromSettings()} disabled={!deepSeekKeyDraft.trim()}>安全保存</button>
            <button onClick={() => void testDeepSeekFromSettings()} disabled={!deepSeekKeyStatus.configured}>测试连接</button>
            <button onClick={() => void clearDeepSeekFromSettings()} disabled={!deepSeekKeyStatus.configured}>清除</button>
          </div>
          <p className="securityNote">
            <ShieldCheck size={15} />
            {deepSeekKeyStatus.storage === "android-keystore" ? "Android Keystore 加密存储" : "浏览器仅保留本次会话"}
          </p>
          <div className="settingsRow correctionExportRow">
            <span>已确认修订 {contextCorrectionBundle.corrections.filter((item) => item.status === "accepted").length}</span>
            <button onClick={() => void exportAcceptedCorrections()}>
              <Download size={16} />导出 JSON
            </button>
          </div>
          {aiSettingsMessage && <p className="settingsMessage" role="status">{aiSettingsMessage}</p>}
        </section>
        </details>
        <details className="fly-settings-disclosure"><summary>关于 FLY view 与本机数据</summary>
        <section className="settingsPanel">
          <h2>关于 FLY view</h2>
          <p>版本 {productVersionLabel}</p>
          <p>{activeBook?.licenseNotice.zh ?? fallbackCatalog.books[0].licenseNotice.zh}</p>
          <p lang="en">{activeBook?.licenseNotice.en ?? fallbackCatalog.books[0].licenseNotice.en}</p>
          <a href={githubProfileUrl} target="_blank" rel="noreferrer">GitHub: Felix-Zuo</a>
        </section>
        <section className="settingsPanel">
          <h2>本地数据</h2>
          <p>词本、笔记、收藏、章节进度、AI 结果缓存和阅读位置保存在本机。个人材料可通过上方的个人空间同步；其他学习记录可完整备份与恢复。</p>
          <button
            className="dangerButton"
            onClick={() => {
              if (!window.confirm("清除本机词本、笔记、收藏、章节进度、AI 缓存和阅读位置？")) {
                return;
              }
              clearLocalLearningData();
            }}
          >
            清除本地学习数据
          </button>
        </section></details>
      </>
    );
  }

  if (loadError) {
    return (
      <main
        className="appShell"
        data-theme={readerPreferences.theme}
        data-text-scale={readerPreferences.textScale}
      >
        <section className="sectionBlock">
          <h1>教材加载失败</h1>
          <p className="readerText">{loadError}</p>
        </section>
      </main>
    );
  }

  if (manualLoading || !manual || manual.bookId !== currentBookId || !lesson || !activeSection) {
    return (
      <main
        className="appShell"
        data-theme={readerPreferences.theme}
        data-text-scale={readerPreferences.textScale}
      >
        <section className="sectionBlock">
          <h1>FLY view</h1>
          <p className="readerText">正在加载教材...</p>
        </section>
      </main>
    );
  }

  const currentManual = manual;
  const currentLesson = lesson;
  const currentSection = activeSection;
  const sheetStyle = { "--sheet-height": `${sheetHeightVh}vh` } as CSSProperties;

  function snapSheetHeight(value: number) {
    const snapPoints = [46, 72, 92];
    const nearest = snapPoints.reduce((best, point) =>
      Math.abs(point - value) < Math.abs(best - value) ? point : best
    );
    setSheetHeightVh(nearest);
  }

  function beginSheetDrag(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic CDP PointerEvents do not always have an active pointer capture target.
    }
    sheetDragRef.current = {
      startY: event.clientY,
      startHeight: sheetHeightVh,
      currentHeight: sheetHeightVh
    };
  }

  function moveSheetDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = sheetDragRef.current;
    if (!drag) {
      return;
    }
    event.preventDefault();
    const deltaVh = ((drag.startY - event.clientY) / Math.max(1, window.innerHeight)) * 100;
    const nextHeight = clamp(drag.startHeight + deltaVh, 34, 94);
    sheetDragRef.current = { ...drag, currentHeight: nextHeight };
    setSheetHeightVh(nextHeight);
  }

  function endSheetDrag() {
    const drag = sheetDragRef.current;
    if (!drag) {
      return;
    }
    sheetDragRef.current = null;
    if (drag.currentHeight < 38) {
      closeOverlayFromControl();
      return;
    }
    snapSheetHeight(drag.currentHeight);
  }

  function handleSheetHandleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const snapPoints = [46, 72, 92];
    let nextHeight: number | undefined;
    if (event.key === "Home") {
      nextHeight = snapPoints[0];
    } else if (event.key === "End") {
      nextHeight = snapPoints[snapPoints.length - 1];
    } else if (event.key === "ArrowUp") {
      nextHeight = snapPoints.find((point) => point > sheetHeightVh) ?? snapPoints[snapPoints.length - 1];
    } else if (event.key === "ArrowDown") {
      nextHeight = [...snapPoints].reverse().find((point) => point < sheetHeightVh) ?? snapPoints[0];
    }
    if (nextHeight === undefined) {
      return;
    }
    event.preventDefault();
    setSheetHeightVh(nextHeight);
  }

  function sheetHandle() {
    return (
      <div
        className="sheetHandle"
        role="separator"
        tabIndex={0}
        aria-label="调整面板高度"
        aria-orientation="horizontal"
        aria-valuemin={46}
        aria-valuemax={92}
        aria-valuenow={Math.round(sheetHeightVh)}
        aria-valuetext={`面板高度 ${Math.round(sheetHeightVh)}%`}
        onPointerDown={beginSheetDrag}
        onPointerMove={moveSheetDrag}
        onPointerUp={endSheetDrag}
        onPointerCancel={endSheetDrag}
        onKeyDown={handleSheetHandleKeyDown}
      />
    );
  }

  function closeOverlay() {
    setActiveLookup(null);
    setActiveAiAssist(null);
    setShowToc(false);
    setShowVocab(false);
    setShowNotes(false);
    setSelectedPhrase(null);
  }

  function ensureOverlayHistory() {
    if (!overlayHistoryRef.current && !overlayRef.current) {
      // Closing a sheet restores its own scroll lock; browser restoration races a contents jump.
      window.history.scrollRestoration = "manual";
      window.history.pushState({ sixSigmaOverlay: true }, "", window.location.href);
      overlayHistoryRef.current = true;
    }
  }

  function closeOverlayFromControl() {
    if (overlayHistoryRef.current) {
      window.history.back();
      return;
    }
    closeOverlay();
  }

  function closeOverlayFromNativeBack() {
    closeOverlay();
    if (overlayHistoryRef.current) {
      overlayHistoryRef.current = false;
      window.history.back();
    }
  }

  function closeOverlayForJump() {
    closeOverlay();
    if (overlayHistoryRef.current) {
      overlayHistoryRef.current = false;
      window.history.back();
    }
  }

  function openToc() {
    pendingLanguageScrollRef.current = null;
    setReaderMenuOpen(false);
    setTocQuery("");
    setTocScope("book");
    ensureOverlayHistory();
    setActiveLookup(null);
    setActiveAiAssist(null);
    setShowVocab(false);
    setShowNotes(false);
    setSheetHeightVh(78);
    setShowToc(true);
  }

  function goToReadingPart(start: number) {
    closeOverlayForJump();
    requestAnimationFrame(() => {
      const part = readerRef.current?.querySelector<HTMLElement>(`[data-reading-part="${start}"]`);
      if (!part) return;
      window.scrollTo({ top: window.scrollY + part.getBoundingClientRect().top - readerAnchorOffset(), behavior: "instant" });
      part.focus({ preventScroll: true });
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        part.animate([{ backgroundColor: "var(--accent-soft)" }, { backgroundColor: "transparent" }], { duration: 640 });
      }
      saveReadingPositionRef.current();
    });
  }

  function openVocab() {
    setReaderMenuOpen(false);
    ensureOverlayHistory();
    setActiveLookup(null);
    setActiveAiAssist(null);
    setShowToc(false);
    setShowNotes(false);
    setSheetHeightVh(72);
    setShowVocab(true);
  }

  function openNotes() {
    setReaderMenuOpen(false);
    ensureOverlayHistory();
    setActiveLookup(null);
    setActiveAiAssist(null);
    setShowToc(false);
    setShowVocab(false);
    setSheetHeightVh(72);
    setShowNotes(true);
  }

  function selectChapter(chapterId: string) {
    const nextLesson = currentManual.chapters.find((chapter) => chapter.id === chapterId);
    if (!nextLesson) {
      return;
    }
    selectChapterSection(nextLesson.id, nextLesson.sections[0].id);
  }

  function toggleCurrentChapterCompleted() {
    if (!lesson) return;
    setChapterProgressMap((progress) => setChapterCompleted(
      progress,
      currentBookId,
      lesson.id,
      !isChapterCompleted(progress, currentBookId, lesson.id)
    ));
  }

  function continueAfterChapter() {
    if (nextLesson) {
      selectChapter(nextLesson.id);
      return;
    }
    navigateTo("home");
  }

  function selectChapterSection(chapterId: string, sectionId: string) {
    const nextLesson = currentManual.chapters.find((chapter) => chapter.id === chapterId);
    const nextSection = nextLesson?.sections.find((section) => section.id === sectionId);
    if (!nextLesson || !nextSection) {
      return;
    }
    setActiveChapterId(nextLesson.id);
    setActiveSectionId(nextSection.id);
    setCurrentPage(nextSection.page);
    closeOverlayForJump();
    scrollToBlock(nextSection.id);
  }

  function scrollToBlock(sectionId: string, blockId?: string, page?: number) {
    cancelAnimationFrame(readerJumpFrameRef.current);
    function locate() {
      const section = readerRef.current?.querySelector<HTMLElement>(`[data-section-id="${CSS.escape(sectionId)}"]`);
      if (!section) return;
      const block = blockId ? section.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"]`) : null;
      const target = block ?? (page ? section.querySelector<HTMLElement>(`[data-page="${page}"]`) : null) ?? section;
      window.scrollTo({ top: Math.max(0, window.scrollY + target.getBoundingClientRect().top - readerAnchorOffset()), behavior: "instant" });
      if (block) {
        setHighlightBlockId(blockId!);
        window.setTimeout(() => setHighlightBlockId(current => current === blockId ? "" : current), 1500);
      }
    }
    // After the chapter commits and the contents sheet releases the page lock.
    readerJumpFrameRef.current = requestAnimationFrame(() => {
      readerJumpFrameRef.current = requestAnimationFrame(locate);
    });
  }

  function selectSource(sectionId: string, blockId?: string, page?: number) {
    const nextLesson = currentManual.chapters.find((chapter) =>
      chapter.sections.some((section) => section.id === sectionId)
    );
    const nextSection = nextLesson?.sections.find((section) => section.id === sectionId);
    if (!nextLesson || !nextSection) {
      return;
    }
    setActiveChapterId(nextLesson.id);
    setActiveSectionId(sectionId);
    setCurrentPage(page ?? nextSection.page);
    closeOverlayForJump();
    scrollToBlock(sectionId, blockId, page);
  }

  function updateTextScale(direction: -1 | 1) {
    setReaderPreferences((current) => {
      const nextIndex = Math.max(
        0,
        Math.min(textScaleOrder.length - 1, textScaleOrder.indexOf(current.textScale) + direction)
      );
      return { ...current, textScale: textScaleOrder[nextIndex] };
    });
  }

  function toggleTheme() {
    setReaderPreferences((current) => ({
      ...current,
      theme: current.theme === "dark" ? "light" : "dark"
    }));
  }

  function captureLanguageScrollPosition(): PendingLanguageScroll | null {
    const anchor = readerAnchorOffset();
    const visibleSection = Array.from(document.querySelectorAll<HTMLElement>("[data-section-id]")).find((section) => {
      const rect = section.getBoundingClientRect();
      return rect.top <= anchor + 20 && rect.bottom >= anchor;
    });
    const sectionId = visibleSection?.dataset.sectionId ?? activeSectionId;
    if (!sectionId) {
      return null;
    }

    const sectionNode = visibleSection ?? document.querySelector<HTMLElement>(`[data-section-id="${sectionId}"]`);
    if (!sectionNode) {
      return null;
    }

    const anchorY = window.scrollY + readerAnchorOffset();
    const sectionTop = window.scrollY + sectionNode.getBoundingClientRect().top;
    const sectionOffsetRatio = clamp((anchorY - sectionTop) / Math.max(1, sectionNode.scrollHeight), 0, 1);
    const bodyNode = sectionNode.querySelector<HTMLElement>(".sectionBody");
    const blocks = Array.from(bodyNode?.children ?? []) as HTMLElement[];
    const blockIndex = blocks.findIndex((block) => {
      const rect = block.getBoundingClientRect();
      return rect.bottom >= readerAnchorOffset();
    });

    if (blockIndex < 0) {
      return {
        sectionId,
        blockIndex: 0,
        sourceBlockCount: blocks.length,
        blockOffsetRatio: 0,
        sectionOffsetRatio
      };
    }

    const block = blocks[blockIndex];
    const blockTop = window.scrollY + block.getBoundingClientRect().top;
    const blockOffsetRatio = clamp((anchorY - blockTop) / Math.max(1, block.scrollHeight), 0, 1);
    const page = Number(block.dataset.page);
    return {
      sectionId,
      blockId: block.dataset.blockId,
      page: Number.isFinite(page) ? page : undefined,
      blockIndex,
      sourceBlockCount: blocks.length,
      blockOffsetRatio,
      sectionOffsetRatio
    };
  }

  function switchReadingLanguage() {
    pendingLanguageScrollRef.current = captureLanguageScrollPosition();
    runSpatialTransition("language", () => setLanguage(language === "en" ? "zh" : "en"));
  }

  function setImmersiveMode(next: boolean) {
    if (next === isImmersive) {
      return;
    }
    pendingLanguageScrollRef.current = captureLanguageScrollPosition();
    setReaderMenuOpen(false);
    setIsImmersive(next);
  }

  function lookupText(
    text: string, page: number, sectionId: string, blockId: string | undefined,
    sourceText: string, sourceStart?: number, sourceEnd?: number,
    intent?: "inspect-selection" | "save-selection" | "ai-selection"
  ) {
    const anchor = { bookId: currentBookId, blockId, sourceText, sourceStart, sourceEnd };
    const savedWord = !intent && findSavedTerm(bookSavedTerms, text, anchor);
    const pinnedWord = savedWord && (savedWord.exactSelection || savedAiMeaning(savedWord));
    const savedPhrase = !intent && !pinnedWord ? savedPhraseAtOffset(bookSavedTerms, anchor) : undefined;
    if (savedPhrase) {
      text = sourceText.slice(savedPhrase.start, savedPhrase.end);
      sourceStart = savedPhrase.start;
      sourceEnd = savedPhrase.end;
    }
    const cardRange = personalBook?.textEn === sourceText && sourceStart !== undefined
      ? findPhraseCardAtRange(phraseRanges, sourceStart, sourceEnd) : undefined;
    const preciseRange = Boolean(intent || pinnedWord || savedPhrase);
    const range = cardRange && (!preciseRange || (cardRange.start === sourceStart && cardRange.end === sourceEnd)) ? cardRange : undefined;
    const target = range ? undefined : resolveDictionaryTarget(text, sourceText, sourceStart, sourceEnd,
      key => termIndex.get(key), preciseRange ? 1 : undefined);
    const query = range?.text || target?.query || text.trim();
    const phraseInput = normalizeLookup(text).includes(" ");
    const entry: TermEntry = range ? {term: range.text, translation: range.card.meaningZh,
      explanation: range.card.usageTip || "", lookupKeys: [normalizeLookup(range.text)]} : target?.entry
      ?? (phraseInput
        ? termIndex.get(normalizeLookup(text))
        : lookupCandidates(text).map((key) => termIndex.get(key)).find(Boolean))
      ?? lookupFallback(query);
    const section = lesson?.sections.find((item) => item.id === sectionId);
    const contextGloss = blockId ? manual?.contextGlosses?.[blockId] : undefined;
    const sourceTranslation = range ? undefined : alignedBlockTranslation(section, blockId, page, manual?.contextGlosses, sentenceAtOffset(sourceText, sourceStart, sourceEnd));
    ensureOverlayHistory();
    setShowToc(false);
    setShowVocab(false);
    setShowNotes(false);
    setActiveAiAssist(null);
    setSheetHeightVh(range ? 76 : 52);
    const context = range ? authoredContext(range.card) : resolveContextExplanation({
      query,
      dictionaryTranslation: entry.translation,
      partOfSpeech: entry.partOfSpeech,
      sourceText: sentenceAtOffset(sourceText, sourceStart, sourceEnd),
      sourceTranslation,
      contextGloss
    });
    if (!range) context.exampleText = sentenceAtOffset(sourceText, sourceStart, sourceEnd);
    openLookup({
      exactSelection: preciseRange,
      phraseCard: range?.card,
      query,
      entry,
      entryKind: target?.entryKind ?? (normalizeLookup(query).includes(" ") ? "phrase" : "word"),
      page,
      sectionId,
      blockId,
      sourceText,
      sourceStart: range?.start ?? target?.sourceStart ?? sourceStart,
      sourceEnd: range?.end ?? target?.sourceEnd ?? sourceEnd,
      sourceOccurrence: target?.sourceOccurrence,
      sourceTranslation,
      context
    }, intent);
  }

  function lookupSelectedPhrase(intent: "inspect-selection" | "save-selection" | "ai-selection") {
    if (!selectedPhrase) {
      return;
    }
    lookupText(
      selectedPhrase.text,
      selectedPhrase.page,
      selectedPhrase.sectionId,
      selectedPhrase.blockId,
      selectedPhrase.sourceText,
      selectedPhrase.sourceStart,
      selectedPhrase.sourceEnd,
      intent
    );
    setSelectedPhrase(null);
    window.getSelection()?.removeAllRanges();
  }

  function dismissPassage() {
    window.getSelection()?.removeAllRanges();
    setSelectedPhrase(null);
  }

  function favoritePassage() {
    if (!selectedPhrase) return;
    const { quote, sectionId, blockId, page } = selectedPhrase;
    const existing = savedFavorites.find(item => item.bookId === currentBookId && item.language === language && item.quote && samePassage(item.quote, quote));
    if (existing) { dismissPassage(); setPassageMessage("这段原文已在收藏中"); return; }
    const now = new Date().toISOString();
    const item: SavedFavorite = { id: crypto.randomUUID(), bookId: currentBookId, bookTitle: currentBookTitleZh,
      chapterId: currentLesson.id, chapter: currentLesson.chapter, chapterTitle: currentLesson.title[language], page,
      sectionId, blockId, language, quote, title: quote.text, savedAt: now, updatedAt: now };
    const next = [item, ...savedFavorites];
    if (!persistSavedFavorites(next)) return;
    persistenceSnapshotsRef.current.favorites = JSON.stringify(next);
    setSavedFavorites(next);
    dismissPassage();
    setPassageMessage("已收藏原文，划线已保留");
  }

  function saveSelectedNote() {
    if (!selectedPhrase) {
      return;
    }

    const now = new Date().toISOString();
    const note: SavedNote = {
      id: `note-${Date.now()}`,
      bookId: currentBookId,
      bookTitle: currentBookTitleZh,
      text: selectedPhrase.text,
      note: "",
      language,
      chapter: currentLesson.chapter,
      chapterTitle: currentLesson.title.en,
      page: selectedPhrase.page,
      sectionId: selectedPhrase.sectionId,
      blockId: selectedPhrase.blockId,
      savedAt: now,
      updatedAt: now
    };
    setSavedNotes((items) => [note, ...items]);
    setSelectedPhrase(null);
    window.getSelection()?.removeAllRanges();
    setStudyBookFilter(currentBookId);
    navigateTo("notes");
  }

  function saveLookupTerm(activeLookup: ActiveLookup, acceptedAi?: ContextCorrectionRecord) {
    const anchor = lookupAnchor(activeLookup);
    if (findSavedTerm(bookSavedTerms, activeLookup.query, anchor)) return;
    const now = new Date();
    const question = activeLookup.questionSource
      ? allQuestions.find((item) => item.questionId === activeLookup.questionSource?.questionId) : undefined;
    const questionChapter = question ? Number(question.chapterId.replace(/\D+/g, "")) : Number.NaN;
    const saved: SavedTerm = {
      id: crypto.randomUUID(),
      bookId: currentBookId,
      bookTitle: currentBookTitleZh,
      contentVersion: manual?.version,
      term: activeLookup.query,
      translation: activeLookup.entry.translation,
      dictionaryMeaning: activeLookup.entry.translation,
      entryKind: activeLookup.entryKind,
      partOfSpeech: activeLookup.entry.partOfSpeech,
      phonetic: activeLookup.entry.phonetic,
      wordRoot: activeLookup.entry.wordRoot,
      wordForms: activeLookup.entry.wordForms,
      englishDefinition: activeLookup.entry.englishDefinition,
      dictionaryExplanation: activeLookup.entry.explanation,
      chapter: question && Number.isFinite(questionChapter) ? questionChapter : lesson?.chapter ?? 1,
      chapterTitle: question ? `${question.domain} · ${question.chapterId}` : lesson?.title.en ?? currentBookTitleZh,
      page: activeLookup.page,
      sectionId: activeLookup.sectionId,
      blockId: activeLookup.blockId,
      sourceText: activeLookup.sourceText,
      sourceStart: activeLookup.sourceStart,
      sourceEnd: activeLookup.sourceEnd,
      sourceOccurrence: activeLookup.sourceOccurrence,
      sourceTranslation: activeLookup.sourceTranslation,
      contextMeaning: activeLookup.context.meaning,
      contextExplanation: activeLookup.context.explanation,
      userMeaning: activeLookup.userMeaning,
      contextCorrectionId: acceptedAi?.id,
      aiSourceSentence: acceptedAi?.source.sourceText,
      exactSelection: activeLookup.exactSelection,
      exampleText: activeLookup.context.exampleText,
      exampleTranslation: activeLookup.context.exampleTranslation,
      aiContextMeaning: acceptedAi?.after.contextMeaningZh,
      aiTranslation: acceptedAi?.after.sentenceTranslationZh,
      aiExplanation: acceptedAi?.after.explanationZh,
      aiModel: acceptedAi?.provenance.model,
      aiGeneratedAt: acceptedAi?.review.acceptedAt || undefined,
      savedAt: now.toISOString(),
      status: "new",
      familiarity: 0,
      reviewCount: 0,
      lapseCount: 0,
      correctStreak: 0,
      nextReviewAt: now.toISOString(),
      intervalDays: 0,
      easeFactor: 2.1,
      ...createInitialTermReview(now),
      sourceType: activeLookup.questionSource ? "question" : "manual",
      sourceBookId: activeLookup.questionSource ? undefined : currentBookId,
      sourceQuestionId: activeLookup.questionSource?.questionId,
      sourceExamId: activeLookup.questionSource?.examId,
      sourceDomain: activeLookup.questionSource?.domain,
      sourcePage: activeLookup.questionSource?.page ?? activeLookup.page
    };
    setSavedTerms(items => findSavedTerm(items, activeLookup.query, anchor) ? items : [saved, ...items]);
  }

  async function requestFlashAiSupplement(
    term: SavedTerm,
    reviewExampleText?: string,
    reviewExampleTranslation?: string
  ) {
    if (!deepSeekKeyStatus.configured) {
      setFlashAiStatus("error");
      setFlashAiMessage("请先在“我的”中配置 DeepSeek API Key。");
      return;
    }
    const sourceText = sentenceAtOffset(term.sourceText, term.sourceStart, term.sourceEnd) || term.exampleText || reviewExampleText || "";
    if (!sourceText.toLocaleLowerCase().includes(term.term.toLocaleLowerCase())) {
      setFlashAiStatus("error");
      setFlashAiMessage("当前词条缺少包含目标词的可靠例句，请回到原文重新加入。");
      return;
    }
    const liveEntry = normalizeLookup(term.term).includes(" ")
      ? termIndex.get(normalizeLookup(term.term))
      : lookupCandidates(term.term).map((key) => termIndex.get(key)).find(Boolean);
    setFlashAiStatus("loading");
    setFlashAiMessage("");
    try {
      const analysis = await analyzeContextWithDeepSeek({
        surface: term.term,
        dictionarySensesZh: savedTermDictionaryMeaning(term, liveEntry?.translation),
        dictionaryPartOfSpeech: liveEntry?.partOfSpeech || term.partOfSpeech || "unknown",
        domain: term.sourceDomain || activeBook?.domainLabel || "Six Sigma",
        currentSentenceEn: sourceText,
        currentSentenceZh: sourceText === reviewExampleText ? reviewExampleTranslation || "" :
          sourceText === term.exampleText ? term.exampleTranslation || "" : "",
        previousSentenceEn: "",
        previousSentenceZh: "",
        nextSentenceEn: "",
        nextSentenceZh: ""
      });
      const generatedAt = new Date().toISOString();
      setSavedTerms((items) => items.map((item) => item.id === term.id ? {
        ...item,
        contextCorrectionId: undefined,
        aiSourceSentence: sourceText,
        aiContextMeaning: analysis.result.contextMeaningZh,
        aiTranslation: analysis.result.sentenceTranslationZh,
        aiExplanation: analysis.result.explanationZh,
        aiModel: analysis.model,
        aiGeneratedAt: generatedAt
      } : item));
      setFlashAiStatus("ready");
      setFlashAiMessage("AI 语境补充已保存到词条。");
    } catch (error) {
      setFlashAiStatus("error");
      const message = error instanceof Error ? error.message : "";
      setFlashAiMessage(
        /API Key|请求过于频繁|网络|超时|余额|额度|模型/i.test(message)
          ? message
          : "AI 返回格式不稳定，已保留本地词典内容，请重试。"
      );
    }
  }

  function openReviewedSource(term: SavedTerm) {
    if (term.sourceType === "question") { openQuestionAnchor(term.sourceQuestionId); return; }
    const { sourceStart: start, sourceEnd: end, sourceText, sectionId, blockId } = term;
    const exact = start !== undefined && end !== undefined ? sourceText.slice(start, end) : "";
    const quote = blockId && start !== undefined && end !== undefined && normalizeLookup(exact) === normalizeLookup(term.term)
      ? { text: exact, segments: [{ sectionId, blockId, start, end, exact,
        before: sourceText.slice(Math.max(0, start - 32), start).split("\n").pop() || "",
        after: sourceText.slice(end, end + 32).split("\n")[0] }] } : undefined;
    openSourceAnchor({ ...term, language: "en", quote });
  }

  function reviewSavedTerm(id: string, outcome: ReviewOutcome) {
    if (ratingLock.current || flashSession.stage !== "answer" || flashSession.ids[flashSession.index] !== id ||
      outcome !== flashSession.pendingRating) return;
    ratingLock.current = true;
    const isReinforcement = Object.hasOwn(flashSession.outcomes, id);
    if (!isReinforcement) {
      const now = new Date();
      setSavedTerms(items => items.map(term => term.id === id ? scheduleTermReview(term, outcome, now) : term));
      setDailyStats(stats => recordDailyReviewCompletion(stats, 1, now, flashSession.goal));
    }
    setFlashSession(nextReviewCard(flashSession, outcome));
    setFlashAiStatus("idle");
    setFlashAiMessage("");
    window.requestAnimationFrame(() => {
      const scroller = document.querySelector<HTMLElement>("[data-flash-review-scroll]");
      if (scroller) scroller.scrollTop = 0;
    });
  }

  function startFlashReview() {
    if (!hasPausedReview) {
      const ids = flashReviewTerms.slice(0, plannedFlashCount).map(item => item.id);
      if (!ids.length) return;
      setFlashSession(newReviewSession(ids, Math.min(dailyStats.goal, dailyStats.completed + ids.length)));
    }
    setFlashReviewActive(true);
  }

  async function speakTerm(term: string) {
    setPronunciationMessage("正在播放英语发音…");
    try {
      await speakEnglish(term);
      setPronunciationMessage("");
    } catch (error) {
      setPronunciationMessage(error instanceof Error ? error.message : "英语发音播放失败");
    }
  }

  function updateSavedNote(id: string, noteText: string) {
    setSavedNotes((items) =>
      items.map((item) =>
        item.id === id
          ? {
              ...item,
              note: noteText,
              updatedAt: new Date().toISOString()
            }
          : item
      )
    );
  }

  function deleteSavedNote(id: string) {
    setSavedNotes((items) => items.filter((item) => item.id !== id));
  }

  function currentFavoriteId(): string | undefined {
    return savedFavorites.find(
      (item) =>
        !item.quote && item.bookId === currentBookId &&
        item.sectionId === currentSection.id &&
        (activeBlockId ? item.blockId === activeBlockId : true)
    )?.id;
  }

  function toggleCurrentFavorite() {
    const existingId = currentFavoriteId();
    if (existingId) {
      deleteFavorite(existingId);
      return;
    }

    const now = new Date().toISOString();
    const favorite: SavedFavorite = {
      id: `favorite-${Date.now()}`,
      bookId: currentBookId,
      bookTitle: currentBookTitleZh,
      chapter: currentLesson.chapter,
      chapterTitle: currentLesson.title.en,
      page: currentPage,
      sectionId: currentSection.id,
      blockId: activeBlockId || undefined,
      title: currentSection.title.zh || currentSection.title.en,
      savedAt: now,
      updatedAt: now
    };
    setSavedFavorites((items) => [favorite, ...items]);
  }

  function deleteFavorite(id: string) {
    setSavedFavorites((items) => items.filter((item) => item.id !== id));
  }

  async function saveDeepSeekKeyFromSettings() {
    setAiSettingsMessage("正在安全保存…");
    try {
      const status = await saveDeepSeekApiKey(deepSeekKeyDraft);
      setDeepSeekKeyStatus(status);
      setDeepSeekKeyDraft("");
      setAiSettingsMessage(status.storage === "android-keystore"
        ? "API Key 已加密保存到 Android Keystore。"
        : "API Key 仅在本次浏览器会话中使用，关闭页面后失效。");
    } catch (error) {
      setAiSettingsMessage(error instanceof Error ? error.message : "API Key 保存失败");
    }
  }

  async function testDeepSeekFromSettings() {
    setAiSettingsMessage("正在测试 DeepSeek 连接…");
    try {
      await testDeepSeekConnection();
      setAiSettingsMessage("连接正常，可以使用查词核验、选文简释和题目精讲。");
    } catch (error) {
      setAiSettingsMessage(error instanceof Error ? error.message : "连接测试失败");
    }
  }

  async function clearDeepSeekFromSettings() {
    try {
      const status = await clearDeepSeekApiKey();
      setDeepSeekKeyStatus(status);
      setDeepSeekKeyDraft("");
      setAiSettingsMessage("API Key 已清除。");
    } catch (error) {
      setAiSettingsMessage(error instanceof Error ? error.message : "API Key 清除失败");
    }
  }

  async function exportAcceptedCorrections() {
    const bundle = acceptedCorrectionExport(contextCorrectionBundle);
    if (bundle.corrections.length === 0) {
      setAiSettingsMessage("还没有已确认的修订可导出。");
      return;
    }
    const fileName = `${currentBookId}-context-corrections-${new Date().toISOString().slice(0, 10)}.json`;
    const file = new File([`${JSON.stringify(bundle, null, 2)}\n`], fileName, { type: "application/json;charset=utf-8" });
    try {
      if (navigator.canShare?.({ files: [file] }) && navigator.share) {
        await navigator.share({ files: [file], title: "语境修订包" });
        setAiSettingsMessage("已打开修订包分享/保存菜单。");
        return;
      }
      const blobUrl = window.URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = fileName;
      link.click();
      window.URL.revokeObjectURL(blobUrl);
      setAiSettingsMessage("已导出统一格式的修订包。");
    } catch {
      setAiSettingsMessage("修订包导出未完成，请稍后重试。");
    }
  }

  async function exportSavedTermsCsv() {
    if (bookSavedTerms.length === 0) {
      setVocabExportMessage("词本为空，暂无可导出的内容。");
      return;
    }

    const csv = savedTermsToCsv(bookSavedTerms);
    const fileName = `${currentBookId}-vocab-${new Date().toISOString().slice(0, 10)}.csv`;
    const file = new File([csv], fileName, { type: "text/csv;charset=utf-8" });

    try {
      if (navigator.canShare?.({ files: [file] }) && navigator.share) {
        await navigator.share({
          files: [file],
          title: "FLY view 词库",
          text: "FLY view vocabulary export"
        });
        setVocabExportMessage("已打开分享/保存菜单。");
        return;
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(csv);
        setVocabExportMessage("已复制 CSV，可粘贴到表格或笔记。");
        return;
      }

      const blobUrl = window.URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = fileName;
      link.click();
      window.URL.revokeObjectURL(blobUrl);
      setVocabExportMessage("已生成 CSV 下载。");
    } catch {
      setVocabExportMessage("导出未完成，请稍后重试。");
    }
  }

  function renderText(text: string, page: number, sectionId: string, blockId?: string, keyboardEntry = false, sourceText = text, sourceOffset = 0) {
    return (
      <InlineReaderText
        text={text}
        phraseRanges={personalBook?.textEn === sourceText ? phraseRanges : undefined}
        sourceText={sourceText}
        sourceOffset={sourceOffset}
        page={page}
        sectionId={sectionId}
        blockId={blockId}
        language={language}
        keyboardEntry={keyboardEntry}
        onLookup={lookupText}
      />
    );
  }

  function blocksForLanguage(section: LessonSection): ContentBlock[] {
    const languageBlocks = section.content[language] ?? [];
    if (language !== "zh") {
      return languageBlocks;
    }

    const enImages = (section.content.en ?? []).filter((block) => block.kind === "image");
    const zhImages = languageBlocks.filter((block) => block.kind === "image");
    if (zhImages.length >= enImages.length) {
      return languageBlocks;
    }

    const zhAssetIds = new Set(languageBlocks.filter((block) => block.kind === "image").map((block) => block.assetId ?? block.src));
    const missingImages = (section.content.en ?? [])
      .map((block, index) => ({ block, index }))
      .filter(({ block }) => block.kind === "image" && !zhAssetIds.has(block.assetId ?? block.src));

    if (missingImages.length === 0) {
      return languageBlocks;
    }

    const merged = [...languageBlocks];
    const enLength = Math.max(1, section.content.en.length);
    for (const { block, index } of missingImages) {
      const insertAt = Math.min(merged.length, Math.max(0, Math.round((index / enLength) * Math.max(1, merged.length))));
      merged.splice(insertAt, 0, block);
    }
    return merged;
  }

  function renderBlock(block: ContentBlock, section: LessonSection) {
    const blockPage = block.page ?? section.page;
    const blockClassName = [
      block.id === highlightBlockId ? "sourceHighlight" : "",
      savedNotes.some((note) => note.bookId === currentBookId && note.blockId === block.id) ? "hasNoteMarker" : "",
      savedFavorites.some((favorite) => !favorite.quote && favorite.bookId === currentBookId && favorite.blockId === block.id) ? "hasFavoriteMarker" : ""
    ].filter(Boolean).join(" ");
    if (personalBook && block.kind === "paragraph" && block.text) {
      return <div key={block.id} className={`personalReadingBody ${blockClassName}`} data-block-id={block.id} data-page={blockPage}>
        {personalParts.map((part, index) => {
          const content = renderText(part.text, blockPage, section.id, block.id, block.id === keyboardLookupBlockId && index === 0, block.text, part.start);
          return part.kind === "heading"
            ? <h2 key={part.start} tabIndex={-1} data-reading-part={part.start} className="personalReadingPart">{content}</h2>
            : <p key={part.start} tabIndex={-1} data-reading-part={part.start} className={`personalReadingPart${part.kind === "question" ? " personalReadingQuestion" : part.kind === "list" ? " personalReadingList" : ""}`}>{content}</p>;
        })}
      </div>;
    }
    if (block.kind === "image") {
      const imageSrc = block.src ? `content/${block.src}` : "";
      const imageAlt = block.alt || `${currentLesson.title.en} page ${blockPage} figure`;
      return (
        <figure
          key={block.id}
          className={blockClassName ? `figureBlock ${blockClassName}` : "figureBlock"}
          data-block-id={block.id}
          data-page={blockPage}
        >
          <img
            src={imageSrc}
            alt={imageAlt}
            loading="lazy"
            decoding="async"
            width={block.width}
            height={block.height}
          />
        </figure>
      );
    }

    if (block.kind === "table") {
      return (
        <div
          key={block.id}
          className={blockClassName ? `tableScroller ${blockClassName}` : "tableScroller"}
          data-block-id={block.id}
          data-page={blockPage}
        >
          <table className="contentTable">
            <tbody>
              {(block.rows ?? []).map((row, rowIndex) => (
                <tr key={`${block.id}-row-${rowIndex}`}>
                  {row.length > 1 && row.every((cell) => cell === row[0]) ? (
                    <td colSpan={row.length}>{renderText(row[0], blockPage, section.id, block.id, block.id === keyboardLookupBlockId && rowIndex === 0)}</td>
                  ) : (
                    row.map((cell, cellIndex) => (
                      <td key={`${block.id}-cell-${rowIndex}-${cellIndex}`}>
                        {renderText(cell, blockPage, section.id, block.id, block.id === keyboardLookupBlockId && rowIndex === 0 && cellIndex === 0)}
                      </td>
                    ))
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (block.kind === "termNote") {
      return (
        <aside
          key={block.id}
          className={blockClassName ? `termNote ${blockClassName}` : "termNote"}
          data-block-id={block.id}
          data-page={blockPage}
        >
          {renderText(block.text ?? "", blockPage, section.id, block.id, block.id === keyboardLookupBlockId)}
        </aside>
      );
    }

    if (block.kind === "heading") {
      return (
        <h3
          key={block.id}
          className={blockClassName ? `inlineHeading ${blockClassName}` : "inlineHeading"}
          data-block-id={block.id}
          data-page={blockPage}
        >
          {renderText(block.text ?? "", blockPage, section.id, block.id, block.id === keyboardLookupBlockId)}
        </h3>
      );
    }

    const className = block.kind === "listItem" ? "readerListItem" : "readerText";
    return (
      <p
        key={block.id}
        className={blockClassName ? `${className} ${blockClassName}` : className}
        data-block-id={block.id}
        data-page={blockPage}
      >
        {renderText(block.text ?? "", blockPage, section.id, block.id, block.id === keyboardLookupBlockId)}
      </p>
    );
  }

  const readerBackLabel = ({ home: "学习首页", library: "材料库", chat: "学习对话", vocab: "词本", notes: "笔记", favorites: "阅读收藏", questions: "题库", settings: "我的" } as Partial<Record<AppView, string>>)[readerOriginRef.current.view] ?? "材料库";
  const outlineIndex = Math.max(0, personalOutline.findIndex((_, index) => !personalOutline[index + 1] || personalOutline[index + 1].start > readingPartStart));
  const activeEntry = personalOutline[outlineIndex];
  return (
    <main
      className={[
        "appShell",
        "spatialStage",
        "page-reader",
        "appFrame",
        isImmersive ? "immersiveMode" : "",
        showToc || showVocab || showNotes || activeLookup || activeAiAssist ? "panelOpen" : ""
      ].filter(Boolean).join(" ")}
      data-app-view="reader"
      data-book-id={currentBookId}
      data-material-kind={personalBook?.kind ?? "textbook"}
      data-theme={readerPreferences.theme}
      data-text-scale={readerPreferences.textScale}
    >
      <div className="readerChrome">
        <header className="topBar">
          <div className="readerToolbar">
          <button className="readerBack" data-reader-back aria-label={`返回${readerBackLabel}`} onClick={returnFromReader}><ArrowLeft size={19}/><span>{readerBackLabel}</span></button>
          <div className="headerActions">
            <ReaderInkTool key={currentBookId + ":" + currentLesson.id + ":" + language} panelRef={readerRef}/>
            {(!personalBook || personalOutline.length > 1) && <button className="tocButton" onClick={openToc} aria-label="打开目录" aria-haspopup="dialog">
              <ListTree size={16} aria-hidden="true"/> 目录
            </button>}
            {(!personalBook || (personalBook.textEn.trim() && personalBook.textZh.trim())) && <button
              className="modeButton"
              onClick={switchReadingLanguage}
              aria-label="切换阅读语言"
            >
              {language === "en" ? "看译文" : "看英文"}
            </button>}
            <button
              className="readerControlButton"
              onClick={() => setReaderMenuOpen((open) => !open)}
              aria-label="打开阅读工具"
              aria-expanded={readerMenuOpen}
              aria-controls="reader-tools"
            >
              更多
            </button>
            {readerMenuOpen && (
              <div id="reader-tools" className="readerMenu" role="group" aria-label="阅读工具">
                <button onClick={toggleCurrentFavorite} aria-label="收藏当前内容">{currentFavoriteId()?"取消收藏":"收藏当前位置"}</button>
                <button onClick={()=>{setReaderMenuOpen(false);setImmersiveMode(true);}} aria-label="进入沉浸阅读">沉浸阅读</button>
                <button aria-label="缩小正文字号" onClick={() => updateTextScale(-1)} disabled={textScaleIndex === 0}>A− 缩小</button>
                <button aria-label="放大正文字号" onClick={() => updateTextScale(1)} disabled={textScaleIndex === textScaleOrder.length - 1}>A+ 放大</button>
                <button onClick={toggleTheme}>{readerPreferences.theme === "dark" ? "亮色" : "深色"}</button>
                <button onClick={() => {
                  setStudyBookFilter(currentBookId);
                  navigateTo("vocab");
                }}>单词本</button>
                <button onClick={() => {
                  setStudyBookFilter(currentBookId);
                  navigateTo("notes");
                }}>笔记</button>
                <button onClick={() => {
                  setStudyBookFilter(currentBookId);
                  navigateTo("favorites");
                }}>收藏页</button>
              </div>
            )}
          </div>
          </div>
        </header>

        {personalBook && personalOutline.length > 1 && activeEntry && <div className="readerFolio" aria-label="阅读位置">
          <span>{activeEntry.detail === "小节" ? activeEntry.title : activeEntry.detail}</span>
          <div className="readerFolioTrack" aria-hidden="true"><i style={{ transform: `scaleX(${(outlineIndex + 1) / personalOutline.length})` }} /></div>
          <span>{outlineIndex + 1} / {personalOutline.length}</span>
        </div>}
        {!personalBook && <details className="readerProgressDetails" onToggle={event => { if (event.currentTarget.open) requestAnimationFrame(centerActivePageInRail); }}><summary>第 {currentLesson.chapter} 章 · 第 {currentPage} 页 <span>页码与进度</span></summary>
        <div className="progressSummary" aria-label="阅读进度">
          <div>
            <strong>p. {currentPage}</strong>
            <span>本章 {currentLesson.pageStart}-{currentLesson.pageEnd} 页 · 章节 {chapterProgress}%</span>
          </div>
          <div className="progressTrack" aria-hidden="true">
            <span style={{ width: `${chapterProgress}%` }} />
          </div>
        </div>

        <nav ref={chapterRailRef} className="chapterRail" aria-label="章节页码" style={{display:pageGroups.length>1?undefined:"none"}}>
          {pageGroups.map((group) => (
            <button
              key={`${group.sectionId}-${group.page}`}
              className={group.page === currentPage ? "sectionPill active" : "sectionPill"}
              onClick={() => selectSource(group.sectionId, group.blockId, group.page)}
              title={group.count > 1 ? `p. ${group.page}, ${group.count} blocks` : `p. ${group.page}`}
            >
              {group.page}
            </button>
          ))}
        </nav>
        </details>}
      </div>

      {isImmersive && (
        <button className="immersiveExit" onClick={() => setImmersiveMode(false)} aria-label="退出沉浸阅读">
          退出沉浸 · p. {currentPage}
        </button>
      )}

      <section ref={readerRef} className="readerPanel" aria-label={personalBook ? personalBook.kind === "memo" ? "备忘录阅读器" : "文章阅读器" : "教材阅读器"}>
        <header className="readerDocumentHeader">
          <p className="readerDocumentType">{personalBook ? personalReadingLabel(personalBook.kind) : `第 ${currentLesson.chapter} 章 · 教材阅读`}</p>
          <h1 lang={/[\u3400-\u9fff]/.test(currentLesson.title[language]) ? "zh" : "en"}>{currentLesson.title[language]}</h1>
          <p className="readerDocumentMeta">{personalBook
            ? [language === "en" ? "英文原文" : personalBook.kind === "memo" ? "中文" : "中文参考", personalBook.terms.length ? `${personalBook.terms.length} 个重点表达` : null].filter(Boolean).join(" · ")
            : currentBookTitleZh}</p>
        </header>
        {currentLesson.sections.map((section) => (
          <article
            key={section.id}
            data-section-id={section.id}
            data-chapter-id={currentLesson.id}
            className={`sectionBlock level${section.level}`}
          >
            {!personalBook && <div className="sectionMeta">p. {section.page}</div>}
            {!personalBook && section.title[language] !== currentLesson.title[language] && <h2 className="sectionTitle">{section.title[language]}</h2>}
            {language === "en" && phraseRanges.length > 0 &&
              <p className="fv-phrase-hint">点带下划线的表达，查看原句里的意思和日常用法。</p>}
            <div lang={language} className={language === "zh" ? "sectionBody zhText" : "sectionBody"}>
              {blocksForLanguage(section).map((block) => renderBlock(block, section))}
            </div>
          </article>
        ))}
        {personalBook ? <footer className="personalReaderEnd">
          <p>{personalBook.kind === "memo" ? "已到这份备忘录末尾" : "已到文章末尾"}</p>
          {personalBook.kind === "article" && <button aria-pressed={currentChapterCompleted} onClick={toggleCurrentChapterCompleted}>{currentChapterCompleted ? "已标记读完 · 撤销" : "标记已读完"}</button>}
          <button onClick={returnFromReader}>返回{readerBackLabel} <ArrowRight size={15}/></button>
        </footer> : <footer className="chapterCompletion" data-chapter-completed={currentChapterCompleted ? "true" : "false"}>
          <div>
            <p className="eyebrow">Chapter {currentLesson.chapter} complete</p>
            <h2>{currentChapterCompleted ? "本章已读完" : "完成本章"}</h2>
            <p>{completedChapterCount} / {currentManual.chapters.length} 章已完成</p>
          </div>
          <div className="chapterCompletionActions">
            <button
              className={currentChapterCompleted ? "chapterReadButton completed" : "chapterReadButton"}
              aria-pressed={currentChapterCompleted}
              onClick={toggleCurrentChapterCompleted}
            >
              <BookmarkCheck size={19} />
              {currentChapterCompleted ? "取消已读" : "标记已读完"}
            </button>
            <button className="nextChapterButton" onClick={nextLesson ? continueAfterChapter : returnFromReader}>
              <span>
                <small>{nextLesson ? `第 ${nextLesson.chapter} 章` : "学习进度"}</small>
                <strong>{nextLesson ? nextLesson.title[language] : `返回${readerBackLabel}`}</strong>
              </span>
              <ArrowRight size={22} />
            </button>
          </div>
        </footer>}
      </section>

      <p className="readerWatermark">Felix-Zuo · non-commercial study edition</p>

      {selectedPhrase && !isOverlayOpen && (
        <div className="selectionActions passage-actions" role="group" aria-label="选段操作" onMouseDown={event => event.preventDefault()}>
          <div className="passage-preview"><span lang={language}>{selectedPhrase.text}</span>
            <button aria-label="取消选区" onClick={dismissPassage}>×</button>
          </div>
            {selectedPhrase.quote.segments.length === 1 && <div className="passage-expand"><span>扩选</span>
              <button aria-label="扩选整句" onClick={() => readerRef.current && expandPassage(readerRef.current, selectedPhrase.quote, language, "sentence")}>整句</button>
              <button aria-label="扩选整段" onClick={() => readerRef.current && expandPassage(readerRef.current, selectedPhrase.quote, language, "paragraph")}>整段</button>
            </div>}
          <div className="passage-buttons">
            <button className="passage-favorite" onClick={favoritePassage}><BookmarkPlus size={16}/>收藏原文</button>
            {selectedPhrase.canLookup && <button onClick={() => lookupSelectedPhrase("save-selection")}><BookOpen size={16}/>加入词本</button>}
            {selectedPhrase.canLookup && <button onClick={() => lookupSelectedPhrase("inspect-selection")}><Search size={16}/>查释义</button>}
            {language === "en" && <button className="aiSelectionAction" onClick={() => selectedPhrase.canLookup ? lookupSelectedPhrase("ai-selection") : askAiAboutSelection()}><Sparkles size={16}/>{selectedPhrase.canLookup ? "AI 释义" : "查看翻译"}</button>}
            <button data-excerpt-note onClick={saveSelectedNote}><NotebookPen size={16}/>摘录</button>
          </div>
        </div>
      )}
      {passageMessage && !selectedPhrase && <p className="passage-toast" role="status">{passageMessage}</p>}

      {showToc && (
        <section
          ref={overlayPanelRef}
          className="tocPanel draggableSheet"
          style={sheetStyle}
          role="dialog"
          aria-modal="true"
          aria-label="目录"
          tabIndex={-1}
        >
          <div className="sheetChrome">
            {sheetHandle()}
            <div className="sheetHeader">
              <div>
                <h2>{personalBook ? personalBook.kind === "memo" ? "小节目录" : "文章目录" : "教材目录"}</h2>
                <p className="readerOutlineSubtitle">{personalBook?.title ?? currentBookTitleZh}</p>
              </div>
              <button className="closeButton" onClick={closeOverlayFromControl}>关闭</button>
            </div>
          </div>
          <div className="sheetScrollBody tocList" data-sheet-scroll-body>
            {personalBook ? <nav className="readerOutlineList" aria-label="段落与小节">
              {personalOutline.map((entry, index) => <button key={entry.start} className="readerOutlineRow"
                aria-current={index === outlineIndex ? "location" : undefined} onClick={() => goToReadingPart(entry.start)}>
                <span className="readerOutlineIndex">{String(index + 1).padStart(2, "0")}</span>
                <span><small>{entry.detail}</small><strong>{entry.title}</strong></span>
                <ArrowRight size={16} aria-hidden="true"/>
              </button>)}
            </nav> : <>
            <div className="tocSearch">
              <input
                type="search"
                value={tocQuery}
                onChange={(event) => setTocQuery(event.target.value)}
                placeholder="搜索章节、标题、页码"
                aria-label="搜索章节和页码"
              />
              {tocQuery && (
                <button type="button" onClick={() => setTocQuery("")}>
                  清除
                </button>
              )}
            </div>
            {!tocQuery.trim() && <div className="readerTocScope" role="group" aria-label="目录范围">
              <button aria-pressed={tocScope === "book"} onClick={() => setTocScope("book")}>全书章节</button>
              <button aria-pressed={tocScope === "chapter"} onClick={() => setTocScope("chapter")}>本章小节</button>
            </div>}
            {tocResults.length === 0 ? (
              <p className="tocEmpty">没有匹配的章节或页码。</p>
            ) : (
              tocResults.map((result) => {
                const isSection = result.kind === "section";
                const isPage = result.kind === "page";
                const resultSection = isSection || isPage ? result.section : undefined;
                const isActive = isPage
                  ? result.page === currentPage
                  : isSection
                    ? result.chapter.id === currentLesson.id && resultSection?.id === currentSection.id
                    : result.chapter.id === currentLesson.id;
                return (
                  <button
                    key={
                      isPage
                        ? `${result.chapter.id}-${result.section.id}-p${result.page}`
                        : isSection
                          ? `${result.chapter.id}-${result.section.id}`
                          : result.chapter.id
                    }
                    className={isActive ? "tocItem active" : "tocItem"}
                    aria-current={isActive ? "location" : undefined}
                    onClick={() => {
                      if (isPage) {
                        selectSource(result.section.id, result.blockId, result.page);
                        return;
                      }
                      if (isSection) {
                        selectChapterSection(result.chapter.id, result.section.id);
                        return;
                      }
                      selectChapter(result.chapter.id);
                    }}
                  >
                    <span>
                      {isPage
                        ? `p. ${result.page}`
                        : isSection
                          ? `p. ${result.section.page}`
                          : `第 ${result.chapter.chapter} 章`}
                    </span>
                    <strong>
                      {isPage || isSection ? result.section.title[language] : result.chapter.title[language]}
                    </strong>
                    {!(tocScope === "chapter" && !tocQuery.trim()) && <small>
                      {isPage
                        ? `Ch. ${result.chapter.chapter}`
                        : isSection
                          ? `Ch. ${result.chapter.chapter}`
                          : `p. ${result.chapter.pageStart}-${result.chapter.pageEnd}`}
                    </small>}
                  </button>
                );
              })
            )}</>}
          </div>
        </section>
      )}

      {isOverlayOpen && <div className="overlayBackdrop" aria-hidden="true" onClick={closeOverlayFromControl} />}

      {showVocab && (
        <section
          ref={overlayPanelRef}
          className="vocabPanel draggableSheet"
          style={sheetStyle}
          role="dialog"
          aria-modal="true"
          aria-label="单词本"
          tabIndex={-1}
        >
          <div className="sheetChrome">
            {sheetHandle()}
            <div className="sheetHeader">
              <div>
                <p className="eyebrow">local vocabulary</p>
                <h2>词本</h2>
                <small className="bookScope">{currentBookTitleZh}</small>
              </div>
              <button className="closeButton" onClick={closeOverlayFromControl}>关闭</button>
            </div>
          </div>
          <div className="sheetScrollBody" data-sheet-scroll-body>
            <div className="vocabSummary">
            <span><strong>{dueTerms.length}</strong> 待复习</span>
            <span><strong>{learningCount}</strong> 学习中</span>
            <span><strong>{masteredCount}</strong> 已掌握</span>
          </div>
          <div className="vocabTools">
            <button onClick={exportSavedTermsCsv} disabled={bookSavedTerms.length === 0}>
              导出 CSV
            </button>
            {vocabExportMessage && <small>{vocabExportMessage}</small>}
          </div>
            <div className="vocabFilters" role="tablist" aria-label="单词筛选">
            <button
              className={vocabFilter === "due" ? "active" : ""}
              onClick={() => setVocabFilter("due")}
            >
              待复习
            </button>
            <button
              className={vocabFilter === "all" ? "active" : ""}
              onClick={() => setVocabFilter("all")}
            >
              全部
            </button>
          </div>
          {bookSavedTerms.length === 0 ? (
            <p className="emptyState">暂无词条。英文模式下点击单词或查询短语后可加入词本。</p>
          ) : visibleSavedTerms.length === 0 ? (
            <p className="emptyState">当前没有到期词条。切换到“全部”可以查看完整词本。</p>
          ) : (
            <div className="vocabList">
              {visibleSavedTerms.map((item) => (
                <article key={item.id} className="vocabItem">
                  <div>
                    <strong>{item.term}</strong>
                    <span>{item.translation}</span>
                    <small>Ch. {item.chapter} · p. {item.page} · 复习 {item.reviewCount} 次</small>
                    <small>{formatNextReview(item)}</small>
                  </div>
                  <div className="vocabItemActions">
                    <button onClick={() => item.sourceType === "question" ? openQuestionAnchor(item.sourceQuestionId) : selectSource(item.sectionId, item.blockId, item.page)}>
                      {item.sourceType === "question" ? "题目" : "原文"}
                    </button>
                    <button className="primary" onClick={() => {
                      closeOverlayForJump();
                      setVocabPageMode("plan");
                      navigateTo("vocab");
                    }}>去学习</button>
                  </div>
                </article>
              ))}
            </div>
            )}
          </div>
        </section>
      )}

      {showNotes && (
        <section
          ref={overlayPanelRef}
          className="notesPanel draggableSheet"
          style={sheetStyle}
          role="dialog"
          aria-modal="true"
          aria-label="学习笔记"
          tabIndex={-1}
        >
          <div className="sheetChrome">
            {sheetHandle()}
            <div className="sheetHeader">
              <div>
                <p className="eyebrow">study notes</p>
                <h2>笔记</h2>
                <small className="bookScope">{currentBookTitleZh}</small>
              </div>
              <button className="closeButton" onClick={closeOverlayFromControl}>关闭</button>
            </div>
          </div>
          <div className="sheetScrollBody" data-sheet-scroll-body>
            {bookSavedNotes.length === 0 ? (
            <p className="emptyState">暂无笔记。选中正文后点击“摘录”即可保存。</p>
          ) : (
            <div className="notesList">
              {bookSavedNotes.map((item) => (
                <article key={item.id} className="noteItem">
                  <div className="noteMeta">
                    <span>Ch. {item.chapter} · p. {item.page}</span>
                    <span>{item.language === "zh" ? "中文" : "EN"}</span>
                  </div>
                  <blockquote>{item.text}</blockquote>
                  <textarea
                    value={item.note}
                    onChange={(event) => updateSavedNote(item.id, event.target.value)}
                    placeholder="写下理解、疑问或复习提示"
                    aria-label={`note for ${item.text.slice(0, 24)}`}
                  />
                  <div className="noteActions">
                    <small>{item.sectionId}</small>
                    <button onClick={() => selectSource(item.sectionId, item.blockId, item.page)}>回原文</button>
                    <button onClick={() => deleteSavedNote(item.id)}>删除</button>
                  </div>
                </article>
              ))}
            </div>
            )}
          </div>
        </section>
      )}

      {renderLookupSheet()}
      {renderAiAssistSheet()}
    </main>
  );
}
