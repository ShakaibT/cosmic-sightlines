/** The Capture menu's list of reels: recordings that direct themselves through a part of the site. */
import { useState } from 'react';
import { REELS, recordReel } from '../capture/reels';

export function ReelPicker({ disabled, run }: { disabled: boolean; run: (f: () => void) => () => void }) {
  const [id, setId] = useState(REELS[0].id);
  const reel = REELS.find((r) => r.id === id) ?? REELS[0];
  return (
    <div className="reel-picker">
      <label className="cap-row"><span>Reel</span>
        <select value={id} onChange={(e) => setId(e.target.value)} aria-label="Choose a reel to record">
          {REELS.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
        </select>
      </label>
      <small className="dim">{reel.blurb}. The site plays it by itself, with captions, in the size chosen below, then puts the view back.</small>
      <button className="menu-item" disabled={disabled} onClick={run(() => void recordReel(id))}><b>Make this reel</b></button>
    </div>
  );
}
