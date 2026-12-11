import { useEffect, useRef } from 'react';
import { endCompare } from '../images/actions';
import { telescopeInfo, useImages, type SkyImage } from '../images/catalog';
import type { Comparison } from '../images/compare';
import { useApp } from '../state/store';

const set = (patch: Partial<Comparison>) => { const c = useImages.getState().compare; if (c) useImages.setState({ compare: { ...c, ...patch } }); };
const name = (im: SkyImage) => telescopeInfo(im.telescope).label;
/** How often blinking swaps the two pictures: slow enough to be comfortable, quick enough to see what changed. */
const BLINK_MS = 900;

/**
 * The divider between two compared images, and its controls. The line can be dragged (or moved with the
 * arrow keys); left of it the sky shows one telescope's picture, right of it the other's. "Blink" shows
 * them in turn over the whole screen instead.
 */
export function Compare() {
  const c = useImages((s) => s.compare);
  const a = useImages((s) => s.images.find((i) => i.id === s.compare?.a));
  const b = useImages((s) => s.images.find((i) => i.id === s.compare?.b));
  const tier = useApp((s) => s.tier);
  const hidden = useApp((s) => s.viewer !== null || s.skyMapOpen || s.welcome !== null);
  const box = useRef<HTMLDivElement>(null);

  const blinking = !!c?.blink;
  useEffect(() => {
    if (!blinking) return;
    const t = window.setInterval(() => { const now = useImages.getState().compare; if (now) set({ show: now.show === 'a' ? 'b' : 'a' }); }, BLINK_MS);
    return () => window.clearInterval(t);
  }, [blinking]);

  if (!c || !a || !b || hidden) return null;
  // The pictures are only drawn out to the scale of the Sun's neighbourhood.
  if (tier > 3) return <div className="compare"><div className="compare-bar"><span className="dim">Zoom back in to compare the two images</span><button onClick={endCompare}>Done</button></div></div>;

  const drag = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    set({ split: Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / r.width)) });
  };
  const key = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); set({ split: Math.max(0.02, Math.min(0.98, c.split + (e.key === 'ArrowLeft' ? -step : step))) }); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); set({ split: e.key === 'Home' ? 0.02 : 0.98 }); }
  };
  const same = a.telescope === b.telescope;
  const [la, lb] = same ? [a.title, b.title] : [name(a), name(b)];

  return (
    <div className="compare" ref={box}>
      {c.show === 'split' && (
        <div className="compare-line" style={{ left: `${c.split * 100}%` }}>
          <span className="compare-tag left" style={{ color: a.color }}>◀ {la}</span>
          <span className="compare-tag right" style={{ color: b.color }}>{lb} ▶</span>
          <div
            className="compare-grip" role="slider" tabIndex={0}
            aria-label={`Divider: ${la} on the left, ${lb} on the right`} aria-orientation="horizontal"
            aria-valuemin={2} aria-valuemax={98} aria-valuenow={Math.round(c.split * 100)} aria-valuetext={`${Math.round(c.split * 100)}% ${la}`}
            title="Drag, or use the left and right arrow keys"
            onPointerDown={(e) => { e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId); drag(e); }}
            onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e); }}
            onKeyDown={key}
          >⇔</div>
        </div>
      )}
      {c.show !== 'split' && <div className="compare-now" style={{ color: (c.show === 'a' ? a : b).color }}>{c.show === 'a' ? la : lb}</div>}
      <div className="compare-bar" role="group" aria-label="Compare two images">
        <div className="seg">
          <button className={c.show === 'split' && !c.blink ? 'active' : ''} aria-pressed={c.show === 'split' && !c.blink} onClick={() => set({ show: 'split', blink: false })} title="Both at once, either side of a divider you can drag">Divider</button>
          <button className={c.show === 'a' && !c.blink ? 'active' : ''} aria-pressed={c.show === 'a' && !c.blink} onClick={() => set({ show: 'a', blink: false })}>{la}</button>
          <button className={c.show === 'b' && !c.blink ? 'active' : ''} aria-pressed={c.show === 'b' && !c.blink} onClick={() => set({ show: 'b', blink: false })}>{lb}</button>
          <button className={c.blink ? 'active' : ''} aria-pressed={c.blink} onClick={() => set(c.blink ? { blink: false, show: 'split' } : { blink: true, show: 'a' })} title="Show the two in turn, about once a second">Blink</button>
        </div>
        <button onClick={() => useImages.setState({ selected: c.b, exposureIndex: 0, compare: { ...c, a: c.b, b: c.a, split: 1 - c.split, show: c.show === 'a' ? 'b' : c.show === 'b' ? 'a' : 'split' } })} title="Swap which image is on the left">Swap</button>
        <button onClick={endCompare} title="Stop comparing (Esc)">Done</button>
      </div>
    </div>
  );
}
