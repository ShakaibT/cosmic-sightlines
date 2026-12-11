import { engine } from '../engine';
import { useApp } from '../state/store';
import { useTick } from './hooks';

const WANTED = typeof window !== 'undefined' && /[?&]fps\b/.test(window.location.search);

/** Frame-time readout for measuring performance: add `?fps` to the address. */
export function FrameStats() {
  useTick(WANTED ? 2 : 0.01);
  const quality = useApp((s) => s.quality);
  const level = useApp((s) => s.level);
  if (!WANTED) return null;
  const f = engine.frameMs;
  return (
    <output className="framestats" aria-label="Frame rate">
      {engine.fps ? `${engine.fps.toFixed(0)} fps · ${f.mean.toFixed(1)} ms mean · ${f.worst.toFixed(0)} ms worst` : 'measuring…'}
      {` · ${quality} · ×${window.devicePixelRatio.toFixed(1)} · level ${level}`}
    </output>
  );
}
