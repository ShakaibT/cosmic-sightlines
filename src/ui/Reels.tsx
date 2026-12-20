/** The Capture menu's list of reels: recordings that direct themselves through a part of the site. */
import { useState } from 'react';
import { MIN_REEL_SECONDS, REELS, recordReel } from '../capture/reels';
import { useCapture } from '../capture/capture';
import { exportDims } from '../capture/credits';
import { isPhone } from '../quality';
import { APP } from '../appMode';

export function ReelPicker({ disabled, run }: { disabled: boolean; run: (f: () => void) => () => void }) {
  const [id, setId] = useState(REELS[0].id);
  // 4K at 60 frames a second is what a reel is made for; a phone has neither the memory nor the screen for it.
  const [best, setBest] = useState(() => !isPhone() && !(APP && window.matchMedia('(pointer: coarse)').matches));
  const reel = REELS.find((r) => r.id === id) ?? REELS[0];
  // The shape is the one chosen under Size; this box only sets how finely it is drawn.
  const size = useCapture((s) => s.options.size);
  const { w, h } = exportDims(size, true);
  return (
    <div className="reel-picker">
      <label className="cap-row"><span>Reel</span>
        <select value={id} onChange={(e) => setId(e.target.value)} aria-label="Choose a reel to record">
          {REELS.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
        </select>
      </label>
      <small className="dim">{reel.blurb}. {APP ? 'The app' : 'The site'} plays it by itself, with captions, for a little over a minute ({MIN_REEL_SECONDS} seconds or more), then puts the view back.</small>
      <label className="cap-check" title="The shape chosen under Size, drawn at 4K scale and 60 frames a second, one frame at a time. Untick to use the size and rate chosen below as they are."><input type="checkbox" checked={best} onChange={(e) => setBest(e.target.checked)} /> 4K at 60 frames a second</label>
      <small className="dim">{best ? `About 4,000 frames at ${w} × ${h}, in the shape chosen under Size below: about a minute on a fast graphics card, far longer without one, and a file of about 500 MB. ${APP ? 'Keep the app open.' : 'Keep the tab in front.'}` : 'Uses the size and frame rate chosen below.'}</small>
      <button className="menu-item" disabled={disabled} onClick={run(() => void recordReel(id, best ? { best: true, fps: 60 } : {}))}><b>Make this reel</b></button>
    </div>
  );
}
