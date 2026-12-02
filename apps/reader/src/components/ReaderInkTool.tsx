import { useEffect, useRef, useState, type RefObject } from 'react';
import { LassoSelect, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { recognizeReaderInk, type InkPoint } from '../lib/readerInk';
import './ReaderInkTool.css';

export const cancelReaderInk = 'fly-view-cancel-reader-ink';
const instructions = '圈住文字，或在想选的词句下划一笔';

export function ReaderInkTool({ panelRef }: { panelRef: RefObject<HTMLElement | null> }) {
  const [enabled, setEnabled] = useState(false);
  const [hint, setHint] = useState(instructions);
  const trail = useRef<SVGPathElement>(null);
  const ignoreClickUntil = useRef(0);

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (event.detail && performance.now() < ignoreClickUntil.current && event.target instanceof Node && panelRef.current?.contains(event.target)) {
        event.preventDefault(); event.stopImmediatePropagation();
      }
    }
    document.addEventListener('click', handleClick, true);
    return () => document.removeEventListener('click', handleClick, true);
  }, [panelRef]);

  useEffect(() => {
    const panel = panelRef.current;
    const shell = panel?.closest<HTMLElement>('[data-app-view="reader"]');
    if (!enabled || !panel || !shell) return;
    shell.dataset.inkActive = 'true';
    let pointer: number | null = null;
    let points: InkPoint[] = [];
    let frame = 0;

    function paint() {
      frame = 0;
      trail.current?.setAttribute('d', points.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' '));
    }
    function reset() {
      if (pointer !== null && panel!.hasPointerCapture(pointer)) panel!.releasePointerCapture(pointer);
      pointer = null; points = [];
      cancelAnimationFrame(frame); paint();
    }
    function cancel(event: Event) { event.preventDefault(); setEnabled(false); }
    function handleKey(event: KeyboardEvent) { if (event.key === 'Escape') { event.stopPropagation(); cancel(event); } }
    function add(point: PointerEvent) {
      if (points.length >= 2048) points = points.filter((_, index) => index % 2 === 0);
      const last = points[points.length - 1];
      if (!last || Math.hypot(point.clientX - last.x, point.clientY - last.y) > 1.6) points.push({ x: point.clientX, y: point.clientY });
    }
    function down(event: PointerEvent) {
      if (!(event.target instanceof Element) || event.target.closest('.readerInkToggle')) return;
      if (!event.isPrimary || pointer !== null) { reset(); return; }
      if (event.button !== 0) return;
      const target = event.target;
      // Allow a circle to start in a paragraph's margin, but keep headings,
      // navigation, the chapter footer and reading actions fully interactive.
      const inBody = !!target.closest('.sectionBody') || Array.from(panel!.querySelectorAll('.sectionBody')).some(body => {
        const r = body.getBoundingClientRect();
        return event.clientY >= r.top - 9 && event.clientY <= r.bottom + 9
          && event.clientX >= r.left - 18 && event.clientX <= r.right + 18;
      });
      if (!inBody || target.closest('nav,footer,.readerChrome,.selectionActions,[role="dialog"]')) {
        setEnabled(false); return;
      }
      pointer = event.pointerId; points = []; add(event);
      panel!.setPointerCapture(pointer);
      event.preventDefault(); event.stopPropagation();
      setHint(instructions);
    }
    function move(event: PointerEvent) {
      if (event.pointerId !== pointer) return;
      event.preventDefault(); event.stopPropagation();
      const samples = event.getCoalescedEvents?.();
      if (samples?.length) samples.forEach(add); else add(event);
      if (!frame) frame = requestAnimationFrame(paint);
    }
    function up(event: PointerEvent) {
      if (event.pointerId !== pointer) return;
      event.preventDefault(); event.stopPropagation();
      add(event);
      const range = recognizeReaderInk(panel!, points);
      ignoreClickUntil.current = performance.now() + 450;
      reset();
      if (!range) { setHint('没选到正文，可以重新圈紧一点或划在字下方'); return; }
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges(); selection.addRange(range);
      }
      setEnabled(false);
    }
    function lost(event: PointerEvent) { if (event.pointerId === pointer) reset(); }
    function onBlur() { setEnabled(false); }
    window.addEventListener(cancelReaderInk, cancel);
    window.addEventListener('blur', onBlur);
    document.addEventListener('keydown', handleKey, true);
    document.addEventListener('pointerdown', down, true);
    panel.addEventListener('pointermove', move);
    panel.addEventListener('pointerup', up);
    panel.addEventListener('pointercancel', lost);
    panel.addEventListener('lostpointercapture', lost);
    return () => {
      reset(); delete shell.dataset.inkActive;
      window.removeEventListener(cancelReaderInk, cancel);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('keydown', handleKey, true);
      document.removeEventListener('pointerdown', down, true);
      panel.removeEventListener('pointermove', move);
      panel.removeEventListener('pointerup', up);
      panel.removeEventListener('pointercancel', lost);
      panel.removeEventListener('lostpointercapture', lost);
    };
  }, [enabled, panelRef]);

  const shell = panelRef.current?.closest<HTMLElement>('[data-app-view="reader"]');
  return <>
    <button type="button" className="readerInkToggle" aria-label={enabled ? '取消圈选' : '圈选或划线选文'} aria-pressed={enabled}
      onClick={() => {
        if (!enabled) window.getSelection()?.removeAllRanges();
        setHint(instructions); setEnabled(!enabled);
      }}>
      {enabled ? <X size={16} aria-hidden="true"/> : <LassoSelect size={16} aria-hidden="true"/>}<span>{enabled ? '取消' : '圈选'}</span>
    </button>
    {enabled && shell && createPortal(<>
      <svg className="readerInkTrail" aria-hidden="true"><path ref={trail}/></svg>
      <div className="readerInkHint" role="status">{hint}</div>
    </>, shell)}
  </>;
}
