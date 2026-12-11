import { dateToTt, formatInstant, RATES } from '../core/time';
import { engine, setTime } from '../engine';
import { useApp } from '../state/store';
import { useState } from 'react';
import { useTick } from './hooks';
import { goToObservation, selectImage } from '../images/actions';
import { useImages } from '../images/catalog';

export function Timeline() {
  useTick(10);
  /** Phone layout: the less-used controls (reverse, rate, date) sit behind a toggle. */
  const [more, setMore] = useState(false);
  const { playing, direction, rateIndex, autoRate, romanMeta, set, setRateIndex } = useApp();
  const images = useImages((s) => s.images);
  const selected = useImages((s) => s.selected);
  const track = engine.system.roman;
  const span = track ? { start: track.start, end: track.end } : null;
  const frac = span ? Math.max(0, Math.min(1, (engine.tt - span.start) / (span.end - span.start))) : 0;
  const inSpan = span ? engine.tt >= span.start && engine.tt <= span.end : false;
  return (
    <footer className={`timeline${more ? ' more' : ''}`} aria-label="Clock">
      <div className="transport">
        <button onClick={() => set({ direction: direction === 1 ? -1 : 1 })} title="Reverse (R)" className={`rev${direction === -1 ? ' active' : ''}`}>
          {direction === -1 ? '◀ reverse' : '▶ forward'}
        </button>
        <button onClick={() => set({ playing: !playing })} title="Play / pause (Space)" className="play">
          {playing ? 'Pause' : 'Play'}
        </button>
        <div className="tl-rate">
        <button onClick={() => setRateIndex(rateIndex - 1)} title="Slower ([)" aria-label="Slower" disabled={rateIndex === 0}>−</button>
        <select value={rateIndex} onChange={(e) => setRateIndex(Number(e.target.value))} aria-label="Clock rate">
          {RATES.map((r, i) => (
            <option key={r.label} value={i}>{r.label}</option>
          ))}
        </select>
        <button onClick={() => setRateIndex(rateIndex + 1)} title="Faster (])" aria-label="Faster" disabled={rateIndex === RATES.length - 1}>+</button>
        <label className="auto" title="Match the clock rate to the active scale tier">
          <input type="checkbox" checked={autoRate} onChange={(e) => set({ autoRate: e.target.checked })} /> auto
        </label>
        </div>
      </div>
      <div className="clock">{formatInstant(engine.tt)}</div>
      <div className="jump">
        <button onClick={() => setTime(dateToTt(new Date()))} title="Jump to now (N)" className="now">Now</button>
        <button className={`tl-more${more ? ' active' : ''}`} onClick={() => setMore(!more)} aria-expanded={more} aria-label="More clock controls">⋯</button>
        <input
          type="datetime-local"
          aria-label="Jump to date (UTC)"
          title="Jump to date (UTC)"
          onChange={(e) => {
            const d = new Date(`${e.target.value}:00Z`);
            if (!Number.isNaN(d.getTime())) setTime(dateToTt(d));
          }}
        />
      </div>
      <div className="scrub">
        <span className="dim">{romanMeta ? 'Roman trajectory' : 'loading trajectory…'}</span>
        <div className="scrubwrap">
          <input
            type="range" min={0} max={1} step={0.0002} value={frac} disabled={!span}
            className={inSpan ? '' : 'out'}
            aria-label="Scrub through Roman's published trajectory"
            onChange={(e) => span && setTime(span.start + Number(e.target.value) * (span.end - span.start))}
          />
          {span && images.filter((im) => im.obs && im.obs.mid >= span.start && im.obs.mid <= span.end).map((im) => (
            <button
              key={im.id} className={`obsmark ${selected === im.id ? 'active' : ''}`} title={`${im.title}: taken ${formatInstant(im.obs!.mid).slice(0, 16)} UTC`}
              style={{ left: `${((im.obs!.mid - span.start) / (span.end - span.start)) * 100}%`, background: im.color }}
              onClick={() => { selectImage(im.id); goToObservation(im.id); }} aria-label={`Go to ${im.title} observation`}
            />
          ))}
        </div>
        <span className="dim">{span ? `${formatInstant(span.start).slice(0, 10)} → ${formatInstant(span.end).slice(0, 10)}` : ''}</span>
      </div>
    </footer>
  );
}
