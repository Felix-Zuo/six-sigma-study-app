import { safePersist } from "./storageHealth";

const prefix = "six-sigma-study:reader-revision:v1:";
const clean = (text: string) => text.replace(/\s+/g, " ").trim();

export function sameExcerpt(a?: string, b?: string) {
  return !!a && !!b && clean(a) === clean(b);
}

/** Identity is scoped to the source and the occurrence within its sentence. */
export function readingRevisionId(bookId: string, blockId: string, source: string, excerpt: string, localStart?: number) {
  return JSON.stringify([bookId, blockId, clean(source), clean(excerpt), localStart ?? null]);
}

function revisionStorageKey(identity: string) {
  let hash = 5381;
  for (let i = 0; i < identity.length; i++) hash = Math.imul(hash, 33) ^ identity.charCodeAt(i);
  return prefix + (hash >>> 0).toString(36);
}

function revisionBucket(id: string): Record<string, string> {
  const value: unknown = JSON.parse(window.localStorage.getItem(revisionStorageKey(id)) || "{}");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid revision storage");
  return value as Record<string, string>;
}

export function readRevision(id: string): string {
  try { const value = revisionBucket(id)[id]; return typeof value === "string" ? value : ""; } catch { return ""; }
}

export function writeRevision(id: string, text: string): boolean {
  return safePersist(() => {
    const values = revisionBucket(id);
    if (text.trim()) values[id] = text.trim();
    else delete values[id];
    if (Object.keys(values).length) window.localStorage.setItem(revisionStorageKey(id), JSON.stringify(values));
    else window.localStorage.removeItem(revisionStorageKey(id));
  });
}

/** Only send the selected section and the immediate surrounding text. */
export function excerptContext(source: string, start: number | undefined, end: number | undefined, excerpt: string) {
  if (start === undefined || end === undefined || end <= start || !sameExcerpt(source.slice(start, end), excerpt)) return excerpt;
  return source.slice(Math.max(0, start - 220), Math.min(source.length, end + 220)).trim();
}
