import { normalizeLookup } from "./tokenize";
import { sentenceAtOffset } from "./vocabStudy";
import type { SavedTerm } from "./vocabStore";
import type { ContextExplanation } from "./contextLookup";

export type ReadingTermAnchor = {
  bookId: string;
  blockId?: string;
  questionId?: string;
  sourceText: string;
  sourceStart?: number;
  sourceEnd?: number;
};

const normalizeText = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

export function savedAiMeaning(term: SavedTerm) {
  return term.userMeaning?.trim() || term.aiContextMeaning?.trim() || (term.contextCorrectionId ? term.contextMeaning?.trim() : undefined);
}

/** A repeated surface in one sentence needs its own occurrence to distinguish senses. */
export function sentenceOccurrence(query: string, sourceText: string, start?: number, end?: number) {
  if (start === undefined || end === undefined) return undefined;
  const sentence = sentenceAtOffset(sourceText, start, end);
  const sentenceStart = sourceText.lastIndexOf(sentence, start);
  if (sentenceStart < 0) return undefined;
  const word = query.trim().toLowerCase(), text = sentence.toLowerCase();
  if (!word) return undefined;
  const offsets: number[] = [];
  for (let next = text.indexOf(word); next >= 0; next = text.indexOf(word, next + word.length)) {
    if (!/[a-z0-9]/.test(text[next - 1] || "") && !/[a-z0-9]/.test(text[next + word.length] || "")) offsets.push(next);
  }
  const index = offsets.findIndex(offset => offset <= start - sentenceStart && offset + word.length >= end - sentenceStart);
  return offsets.length > 1 && index >= 0 ? index : undefined;
}

export function matchesSavedContext(term: SavedTerm, anchor: ReadingTermAnchor) {
  if (term.bookId !== anchor.bookId || (term.sourceType === "question") !== Boolean(anchor.questionId)) return false;
  if (anchor.questionId && term.sourceQuestionId !== anchor.questionId) return false;
  if (term.blockId && anchor.blockId && term.blockId !== anchor.blockId) return false;
  const sentence = normalizeText(sentenceAtOffset(anchor.sourceText, anchor.sourceStart, anchor.sourceEnd));
  const savedSentence = normalizeText(sentenceAtOffset(term.sourceText, term.sourceStart, term.sourceEnd));
  if (!sentence) return false;
  if (sentenceOccurrence(term.term, anchor.sourceText, anchor.sourceStart, anchor.sourceEnd) !==
    sentenceOccurrence(term.term, term.sourceText, term.sourceStart, term.sourceEnd)) return false;
  if (term.sourceStart !== undefined && term.sourceEnd !== undefined) return sentence === savedSentence;
  return sentence === savedSentence || sentence === normalizeText(term.aiSourceSentence || term.exampleText || "");
}

/** A tap inside a previously saved expression should bring back that exact
 * expression in its source sentence, even if the offline dictionary lacks it. */
export function savedPhraseAtOffset(terms: SavedTerm[], anchor: ReadingTermAnchor) {
  const { sourceStart: start, sourceEnd: end, sourceText } = anchor;
  if (start === undefined || end === undefined) return;
  const text = sourceText.toLowerCase();
  const candidates = terms.filter(item => item.entryKind === "phrase" && matchesSavedContext(item, anchor));
  for (const term of candidates.sort((a, b) => b.term.length - a.term.length)) {
    const phrase = term.term.toLowerCase();
    if (!phrase) continue;
    const left = text.lastIndexOf(phrase, start);
    if (left < 0 || left + phrase.length < end) continue;
    if (/[a-z0-9]/i.test(text[left-1] || "") || /[a-z0-9]/i.test(text[left+phrase.length] || "")) continue;
    return { term, start: left, end: left + phrase.length };
  }
}

export function findSavedTerm(terms: SavedTerm[], query: string, anchor: ReadingTermAnchor) {
  const key = normalizeLookup(query);
  return terms.find(term => normalizeLookup(term.term) === key && matchesSavedContext(term, anchor));
}

export function contextWithSavedMeaning(base: ContextExplanation, term: SavedTerm): ContextExplanation {
  const meaning = savedAiMeaning(term);
  if (!meaning) return base;
  return {
    ...base, meaning,
    explanation: term.aiExplanation || term.contextExplanation || "",
    exampleText: term.aiSourceSentence || sentenceAtOffset(term.sourceText, term.sourceStart, term.sourceEnd) || base.exampleText,
    exampleTranslation: term.aiTranslation || term.exampleTranslation,
    evidence: "accepted-correction", confidence: "curated", needsVerification: false
  };
}
