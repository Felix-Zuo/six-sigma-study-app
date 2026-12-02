/** Screen-space handwriting is resolved against the current layout at pointer-up.
 * The result is a real DOM Range, just like a native long-press selection. */
export type InkPoint = { x: number; y: number };
type Bounds = { left: number; right: number; top: number; bottom: number };
type Piece = { node: Text; start: number; end: number; box: DOMRect };

function boundsOf(points: InkPoint[]): Bounds {
  return points.reduce((b, p) => ({
    left: Math.min(b.left, p.x), right: Math.max(b.right, p.x),
    top: Math.min(b.top, p.y), bottom: Math.max(b.bottom, p.y)
  }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
}

function overlaps(a: Bounds, b: Bounds, pad = 0): boolean {
  return a.right >= b.left - pad && a.left <= b.right + pad && a.bottom >= b.top - pad && a.top <= b.bottom + pad;
}

function inside(point: InkPoint, polygon: InkPoint[]): boolean {
  let yes = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) yes = !yes;
  }
  return yes;
}

function isLoop(points: InkPoint[], box: Bounds): boolean {
  const w = box.right - box.left, h = box.bottom - box.top;
  if (w < 12 || h < 12) return false;
  const first = points[0], last = points[points.length - 1];
  if (Math.hypot(first.x - last.x, first.y - last.y) > Math.max(21, Math.min(w, h) * .55)) return false;
  let twiceArea = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    twiceArea += points[j].x * points[i].y - points[i].x * points[j].y;
  }
  return Math.abs(twiceArea) > w * h * .62;
}

// Token boxes come from the painted glyphs. Inline spans, phrase buttons and
// word wrapping can change without invalidating a selection.
function textPieces(element: Element, stroke: Bounds): Piece[] {
  const pieces: Piece[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    if (node.parentElement?.closest('[aria-hidden="true"],rt') || !node.data.trim()) continue;
    range.selectNodeContents(node);
    if (!overlaps(range.getBoundingClientRect(), stroke, 15)) continue;
    const units = node.data.matchAll(/[\p{Script=Latin}\p{N}]+(?:[’'-][\p{Script=Latin}\p{N}]+)*|[^\s]/gu);
    for (const unit of units) {
      const start = unit.index!, end = start + unit[0].length;
      range.setStart(node, start); range.setEnd(node, end);
      for (const box of range.getClientRects()) {
        if (box.width > 0 && box.height > 0 && overlaps(box, stroke, 15)) pieces.push({ node, start, end, box });
      }
    }
  }
  return pieces;
}

function nearStroke(rect: DOMRect, points: InkPoint[]): number {
  const x = (rect.left + rect.right) / 2;
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b.x - a.x;
    if (Math.abs(dx) < .2 || Math.abs(b.y - a.y) > Math.abs(dx) * .85) continue;
    if (x < Math.min(a.x, b.x) - 1 || x > Math.max(a.x, b.x) + 1) continue;
    const y = a.y + (b.y - a.y) * Math.max(0, Math.min(1, (x - a.x) / dx));
    // Users either trace a word through its center or put a line just below it.
    if (y < rect.top + rect.height * .25 || y > rect.bottom + Math.max(6, rect.height * .35)) continue;
    best = Math.min(best, Math.abs(y - (rect.bottom - rect.height * .20)));
  }
  return best;
}

function piecesRange(first: Piece, last: Piece): Range {
  const result = document.createRange();
  result.setStart(first.node, first.start); result.setEnd(last.node, last.end);
  return result;
}

function endpointPiece(pieces: Piece[], point: InkPoint): Piece | undefined {
  let closest: Piece | undefined, best = Infinity;
  for (const piece of pieces) {
    const rect = piece.box;
    const xGap = Math.max(rect.left - point.x, point.x - rect.right, 0);
    if (xGap > 4 || point.y < rect.top + rect.height * .2 || point.y > rect.bottom + 8) continue;
    const distance = Math.abs(point.y - (rect.bottom - rect.height * .2)) + xGap * 2;
    if (distance < best) { best = distance; closest = piece; }
  }
  return closest;
}

function wholeText(element: Element): Range | null {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let first: Text | null = null, last: Text | null = null, node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    if (!node.data.trim() || node.parentElement?.closest('[aria-hidden="true"],rt')) continue;
    first ??= node; last = node;
  }
  if (!first || !last) return null;
  const range = document.createRange();
  range.setStart(first, 0); range.setEnd(last, last.length);
  return range;
}

const passageSelector = '.sectionBody :is([data-reading-part],p[data-block-id],aside[data-block-id],h3[data-block-id],td,th)';

export function recognizeReaderInk(panel: Element, points: InkPoint[]): Range | null {
  if (points.length < 2) return null;
  const stroke = boundsOf(points), width = stroke.right - stroke.left, height = stroke.bottom - stroke.top;
  const loop = isLoop(points, stroke);
  if (!loop && (width < 13 || height > width * 1.3)) return null;
  let winner: { score: number; range: Range } | undefined;
  for (const passage of panel.querySelectorAll(passageSelector)) {
    const rect = passage.getBoundingClientRect();
    if (!overlaps(rect, stroke, 14)) continue;
    const pieces = textPieces(passage, stroke);
    let hits = pieces.filter(({ box }) => {
      const point = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
      return loop ? inside(point, points) : Number.isFinite(nearStroke(box, points));
    });
    if (!hits.length) continue;
    if (!loop && height < hits[0].box.height * .8) {
      const nearest = hits.reduce((best, piece) => nearStroke(piece.box, points) < nearStroke(best.box, points) ? piece : best);
      hits = hits.filter(hit => Math.abs(hit.box.bottom - nearest.box.bottom) < nearest.box.height * .55);
    }
    const score = hits.reduce((n, hit) => n + Math.max(1, hit.box.width), 0);
    if (winner && score <= winner.score) continue;
    let range = piecesRange(hits[0], hits[hits.length - 1]);
    if (!loop) {
      // At a line wrap the finger travels back across the column. That
      // diagonal is movement between lines, not an extra run of chosen words.
      const from = endpointPiece(pieces, points[0]), to = endpointPiece(pieces, points[points.length - 1]);
      if (from && to && Math.abs(from.box.bottom - to.box.bottom) > from.box.height * .65) {
        range = pieces.indexOf(from) <= pieces.indexOf(to) ? piecesRange(from, to) : piecesRange(to, from);
      }
    }
    if (loop && height >= rect.height * .86 && width >= rect.width * .8 &&
        stroke.top <= rect.top + 5 && stroke.bottom >= rect.bottom - 7) {
      // A finger-drawn oval around a wrapped paragraph naturally cuts its corners.
      range = wholeText(passage) ?? range;
    }
    winner = { range, score };
  }
  return winner?.range ?? null;
}
