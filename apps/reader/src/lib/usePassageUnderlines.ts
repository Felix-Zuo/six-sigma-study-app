import { useLayoutEffect, type RefObject } from "react";
import type { SavedFavorite } from "./favoriteStore";
import { resolvePassageRanges } from "./readerPassage";

const highlightName = "fly-saved-passages";

type Line = { left: number; right: number; bottom: number; height: number };

/** Only measure selected text. A range's own rectangles can include whole inline
 * elements as well as their text, or even a block spanning multiple lines. */
function visualLines(range: Range): Line[] {
  const textRange = document.createRange();
  const root = range.commonAncestorContainer;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const clip = range.startContainer.parentElement?.closest(".tableScroller")?.getBoundingClientRect();
  const fragments: Line[] = [];
  for (let node = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    textRange.selectNodeContents(node);
    if (range.compareBoundaryPoints(Range.START_TO_START, textRange) > 0)
      textRange.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, textRange) < 0)
      textRange.setEnd(range.endContainer, range.endOffset);
    for (const rect of textRange.getClientRects()) {
      const left = Math.max(rect.left, clip?.left ?? rect.left);
      const right = Math.min(rect.right, clip?.right ?? rect.right);
      if (right - left > 0.1 && rect.height > 0) fragments.push({ left, right, bottom: rect.bottom, height: rect.height });
    }
  }
  // Segments belong to one paragraph or table cell. In logical text order a
  // wrapped line shares its baseline; punctuation and spaces fill the gaps.
  const lines: Line[] = [];
  for (const rect of fragments) {
    const prev = lines[lines.length - 1];
    if (prev && Math.abs(prev.bottom - rect.bottom) <= Math.min(prev.height, rect.height) * .23
      && rect.left <= prev.right + 3 && rect.right >= prev.left - 3) {
      prev.left = Math.min(prev.left, rect.left);
      prev.right = Math.max(prev.right, rect.right);
      prev.bottom = Math.max(prev.bottom, rect.bottom);
    } else lines.push(rect);
  }
  return lines;
}

export function usePassageUnderlines(
  reader: RefObject<HTMLElement | null>, active: boolean, favorites: readonly SavedFavorite[],
  bookId: string, chapter: number | undefined, language: "en" | "zh"
) {
  useLayoutEffect(() => {
    const root = reader.current;
    if (!active || !root) return;
    const selections = favorites.filter(item => item.bookId === bookId && item.chapter === chapter
      && item.language === language && item.quote?.segments.length);
    if (!selections.length) return;
    const native = typeof Highlight === "function" && typeof CSS !== "undefined" && CSS.highlights;
    const layer = native ? null : document.createElement("div");
    if (layer) {
      layer.className = "savedPassageLines";
      layer.setAttribute("aria-hidden", "true");
      root.append(layer);
    }
    let frame = 0;
    let disposed = false;
    function paint() {
      frame = 0;
      if (!root || disposed) return;
      const ranges = selections.flatMap(item => resolvePassageRanges(root, item.quote!.segments));
      if (native) {
        CSS.highlights.set(highlightName, new Highlight(...ranges));
      } else if (layer) {
        const origin = layer.getBoundingClientRect();
        const fragment = document.createDocumentFragment();
        for (const range of ranges) {
          for (const rect of visualLines(range)) {
            const stroke = document.createElement("i");
            stroke.style.left = `${rect.left - origin.left}px`;
            const scale = window.devicePixelRatio || 1;
            stroke.style.top = `${Math.round((rect.bottom - origin.top - 1) * scale) / scale}px`;
            stroke.style.width = `${rect.right - rect.left}px`;
            fragment.append(stroke);
          }
        }
        layer.replaceChildren(fragment);
      }
    }
    function schedule() { if (!disposed && !frame) frame = requestAnimationFrame(paint); }
    paint();
    const content = new MutationObserver(records => {
      if (records.some(record => record.target !== layer && !layer?.contains(record.target))) schedule();
    });
    content.observe(root, { childList: true, characterData: true, subtree: true });
    const resize = layer && typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    if (layer) {
      resize?.observe(root);
      window.addEventListener("resize", schedule);
      root.addEventListener("scroll", schedule, true);
      document.fonts?.addEventListener("loadingdone", schedule);
    }
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      content.disconnect();
      resize?.disconnect();
      if (layer) {
        window.removeEventListener("resize", schedule);
        root.removeEventListener("scroll", schedule, true);
        document.fonts?.removeEventListener("loadingdone", schedule);
        layer.remove();
      }
      if (native) CSS.highlights.delete(highlightName);
    };
  }, [reader, active, favorites, bookId, chapter, language]);
}
