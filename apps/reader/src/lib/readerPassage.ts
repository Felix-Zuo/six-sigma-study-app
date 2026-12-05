/** Character offsets use the original UTF-16 text, just like DOM Range. */
export type PassageSegment = {
  sectionId: string;
  blockId: string;
  start: number;
  end: number;
  exact: string;
  before: string;
  after: string;
  cell?: number;
};

export type PassageQuote = { text: string; segments: PassageSegment[] };

function units(block: HTMLElement): HTMLElement[] {
  const children = Array.from(block.querySelectorAll<HTMLElement>('[data-reading-part], td'));
  return children.length ? children : [block];
}

function pointOffset(unit: HTMLElement, node: Node, offset: number) {
  const prefix = document.createRange();
  prefix.selectNodeContents(unit);
  prefix.setEnd(node, offset);
  return prefix.toString().length;
}

export function capturePassage(root: HTMLElement, range: Range): PassageQuote | null {
  if (range.collapsed || !root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const segments: PassageSegment[] = [];
  for (const block of root.querySelectorAll<HTMLElement>('[data-block-id]')) {
    if (!range.intersectsNode(block)) continue;
    const sectionId = block.closest<HTMLElement>('[data-section-id]')?.dataset.sectionId;
    if (!sectionId || !block.dataset.blockId) continue;
    const parts = units(block);
    for (const [index, unit] of parts.entries()) {
      if (!range.intersectsNode(unit)) continue;
      const text = unit.textContent ?? '';
      const from = unit.contains(range.startContainer) ? pointOffset(unit, range.startContainer, range.startOffset) : 0;
      const to = unit.contains(range.endContainer) ? pointOffset(unit, range.endContainer, range.endOffset) : text.length;
      const raw = text.slice(from, to);
      const exact = raw.trim();
      if (!exact) continue;
      const local = from + raw.length - raw.trimStart().length;
      const start = Number(unit.dataset.readingPart ?? 0) + local;
      segments.push({ sectionId, blockId: block.dataset.blockId, start, end: start + exact.length, exact,
        before: text.slice(Math.max(0, local - 32), local), after: text.slice(local + exact.length, local + exact.length + 32),
        ...(unit.tagName === 'TD' ? { cell: index } : {}) });
    }
  }
  return segments.length ? { text: segments.map(segment => segment.exact).join('\n\n'), segments } : null;
}

function rangeAt(unit: HTMLElement, start: number, length: number): Range | undefined {
  const walker = document.createTreeWalker(unit, NodeFilter.SHOW_TEXT);
  let cursor = 0;
  let range: Range | undefined;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = cursor + (node.textContent?.length ?? 0);
    if (!range && start < end) {
      range = document.createRange();
      range.setStart(node, start - cursor);
    }
    if (range && start + length <= end) {
      range.setEnd(node, start + length - cursor);
      return range;
    }
    cursor = end;
  }
}

export function resolvePassageRanges(root: HTMLElement, segments: readonly PassageSegment[]): Range[] {
  const ranges: Range[] = [];
  for (const segment of segments) {
    const section = root.querySelector<HTMLElement>(`[data-section-id="${CSS.escape(segment.sectionId)}"]`);
    const block = section?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(segment.blockId)}"]`);
    if (!block || !segment.exact) continue;
    const candidates: { unit: HTMLElement; local: number; score: number }[] = [];
    for (const [index, unit] of units(block).entries()) {
      if (segment.cell !== undefined && segment.cell !== index) continue;
      const text = unit.textContent || '';
      for (let local = text.indexOf(segment.exact); local >= 0; local = text.indexOf(segment.exact, local + segment.exact.length)) {
        const end = local + segment.exact.length;
        const left = segment.before ? text.slice(0, local).endsWith(segment.before) : local === 0;
        const right = segment.after ? text.slice(end).startsWith(segment.after) : end === text.length;
        const sameOffset = local + Number(unit.dataset.readingPart ?? 0) === segment.start;
        candidates.push({ unit, local, score: 2 * Number(left) + 2 * Number(right) + Number(sameOffset) });
      }
    }
    candidates.sort((a,b) => b.score - a.score);
    const best = candidates[0];
    if (!best || best.score === candidates[1]?.score) continue;
    const range = rangeAt(best.unit, best.local, segment.exact.length);
    if (range) ranges.push(range);
  }
  return ranges;
}

export function samePassage(a: PassageQuote, b: PassageQuote) {
  return a.text === b.text && a.segments.length === b.segments.length && a.segments.every((s, i) => {
    const other = b.segments[i];
    return s.sectionId === other.sectionId && s.blockId === other.blockId && s.cell === other.cell && s.start === other.start && s.end === other.end;
  });
}

export function expandPassage(root: HTMLElement, quote: PassageQuote, language: 'zh'|'en', scope: 'sentence'|'paragraph') {
  if (quote.segments.length !== 1) return;
  const [current] = resolvePassageRanges(root, quote.segments);
  const unit = current?.startContainer.parentElement?.closest<HTMLElement>('[data-reading-part], td, [data-block-id]');
  const text = unit?.textContent;
  if (!current || !unit || !text) return;
  let start = 0, end = text.length;
  if (scope === 'sentence') {
    const from = pointOffset(unit, current.startContainer, current.startOffset);
    const to = pointOffset(unit, current.endContainer, current.endOffset);
    const sentences = typeof Intl.Segmenter === 'function'
      ? [...new Intl.Segmenter(language, { granularity: 'sentence' }).segment(text)]
      : [...text.matchAll(/[^.!?。！？]+[.!?。！？]*|[.!?。！？]+/gu)].map(m => ({ index: m.index!, segment: m[0] }));
    const intersecting = sentences.filter(s => s.index < to && s.index + s.segment.length > from);
    if (!intersecting.length) return;
    const last = intersecting[intersecting.length - 1];
    start = intersecting[0].index;
    end = last.index + last.segment.trimEnd().length;
  }
  const range = rangeAt(unit, start, end - start);
  if (range) { const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range); }
}
