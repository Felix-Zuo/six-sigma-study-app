/** Display-only structure. Offsets always point into the unchanged source text. */
export type PersonalReadingPart = { text: string; start: number; kind: 'paragraph' | 'heading' | 'question' | 'list' };

function titleKey(value: string): string {
  return value.normalize('NFKC').replace(/^\s*#{1,6}\s*/, '').replace(/[\s·|｜:：—–-]/g, '').toLowerCase();
}

export function personalReadingParts(source: string, title: string): PersonalReadingPart[] {
  const parts: PersonalReadingPart[] = [];
  let first = true;
  let questions = false;
  for (const match of source.matchAll(/[^\r\n]+/g)) {
    const raw = match[0];
    const leading = raw.length - raw.trimStart().length;
    let text = raw.trim();
    let start = (match.index ?? 0) + leading;
    if (!text) continue;
    if (first && titleKey(text) === titleKey(title)) { first = false; continue; }
    first = false;
    const markdown = text.match(/^#{1,6}\s+/);
    if (markdown) { start += markdown[0].length; text = text.slice(markdown[0].length); }
    const heading = Boolean(markdown)
      || /^(?:第?\s*[一二三四1-4]\s*周|week\s+[1-4])(?:\b|\s|[（(:：·｜|—–-])/i.test(text)
      || /^(?:三(?:个)?问(?:题)?|练习三问|开口练习|读后练习|理解检查|可核实的记录|统计覆盖与未知|接下来的建议|学习重点|本周重点|今天的安排|three (?:quick )?questions|questions? to (?:try|answer|think about)|practice questions|reading practice|(?:ielts )?speaking practice|useful (?:phrases|expressions)|try it yourself|read and think|your turn|中文参考|中文翻译|参考答案|重点表达)(?:\s*[：:]?.*)?$/i.test(text)
      || (text.length < 70 && /^(?:\d{1,2}[.)、]|[一二三四五六七八九十]+[、.])\s*[^。.!?？]{2,55}$/.test(text))
      || (text.length < 65 && /^[A-Z][A-Z\s/&—–:-]+$/.test(text));
    if (heading) questions = /三问|三个问题|练习|questions|your turn|practice/i.test(text);
    const question = !heading && (/^(?:Q\s*[1-3]?|问题\s*[一二三1-3]?)[：:.\s]/i.test(text)
      || (/^(?:[1-3][.)、]|[一二三][、.])\s*/.test(text) && (questions || /[?？]/.test(text))));
    parts.push({ text, start, kind: heading ? 'heading' : question ? 'question' : /^[-•*]\s|^\d+[.)、]\s/.test(text) ? 'list' : 'paragraph' });
  }
  return parts;
}

export function personalReadingLabel(kind: 'article' | 'expression' | 'memo'): string {
  return kind === 'memo' ? '计划与笔记' : kind === 'expression' ? '表达收藏' : '阅读文章';
}

export type ReadingOutlineEntry = { start: number; title: string; detail: string };

/** Use authored headings. In an unheaded introduction, draw signposts from the text itself. */
export function personalReadingOutline(parts: PersonalReadingPart[]): ReadingOutlineEntry[] {
  const entries: ReadingOutlineEntry[] = [];
  const headingIndex = parts.findIndex(part => part.kind === 'heading');
  const introLength = headingIndex < 0 ? parts.length : headingIndex;
  const groupSize = introLength > 16 ? Math.ceil(introLength / 8) : 2;
  for (let index = 0; index < introLength; index += groupSize) {
    const end = Math.min(index + groupSize, introLength);
    const part = parts[index];
    entries.push({
      start: part.start,
      title: part.text,
      detail: end === index + 1 ? `第 ${end} 段` : `第 ${index + 1}–${end} 段`
    });
  }
  for (const part of parts) {
    if (part.kind === 'heading') entries.push({ start: part.start, title: part.text, detail: '小节' });
  }
  return entries;
}

/** Scheduled lessons append speaking questions after the original article. */
export function readingBodyWords(text: string, daily: boolean): number {
  const body = daily ? text.split(/^\s*IELTS Speaking Practice\s*$/im, 1)[0] : text;
  return body.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)?.length ?? 0;
}
