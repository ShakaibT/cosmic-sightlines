/** The panel beside the size line-up: what is in the row, the comparison in words, and the walk from small to large. */
import { useEffect } from 'react';
import { useCapture } from '../capture/capture';
import { closeLineup, goToStep, lined, LINEUP, openLineup, playWalk, useLineup } from '../sky/lineup';
import { CATALOGUE, companionsOf, compareWords, GROUP_NAMES, MAX_LINEUP, PRESETS, sizeLine, type SizeGroup } from '../sky/sizes';
import { useSystems } from '../sky/systems';
import { useApp } from '../state/store';
import { Badge } from './Badge';

const GROUPS: SizeGroup[] = ['craft', 'small', 'moon', 'planet', 'star'];

/** A button for a body's card: line this body up beside something familiar. Nothing if the body has no size here. */
export function CompareSizes({ id, label }: { id: string; label?: string }) {
  const ids = companionsOf(id);
  if (!ids.length) return null;
  return <button className="clip-button" onClick={() => void openLineup(ids)} title="Stand it beside something familiar at the same scale.">{label ?? 'Compare sizes'}</button>;
}

export function LineupPanel() {
  const { open, ids, step, playing } = useLineup();
  const focus = useApp((s) => s.focus);
  useSystems((s) => s.systems);
  const capturing = useCapture((c) => c.recording !== null || c.busy);
  // Going anywhere else closes the line-up; the camera is already on its way, so only the layers are put back.
  useEffect(() => { if (open && focus !== LINEUP) closeLineup(false); }, [open, focus]);
  if (!open) return null;
  const { things } = lined(), last = things.length - 1;
  const k = step === null ? null : Math.min(step, last);
  // The sentence for what is in view: the newest arrival against the one before it, or the two ends of the row.
  const pair = things.length < 2 ? null : k === null ? [things[last], things[0]] : k === 0 ? null : [things[k], things[k - 1]];
  const rough = things.filter((t) => t.rough), ranged = things.filter((t) => t.rangeKm), discs = things.filter((t) => t.draw === 'disc');
  return (
    <div className="nightbox systembox lineupbox panel" role="group" aria-label="Size line-up">
      <div className="bar"><span>Size line-up</span><button onClick={() => closeLineup()} aria-label="Leave the size line-up" title="Leave">×</button></div>
      <p className="lineup-words" aria-live="polite">{pair ? compareWords(pair[0], pair[1]) : `${things[k ?? 0].label}: ${sizeLine(things[k ?? 0])}.`}</p>
      {things.length > 1 && (
        <div className="row lineup-walk">
          <button disabled={capturing || k === 0} onClick={() => goToStep(k === null ? 0 : k - 1)} title="The next smaller">‹ Smaller</button>
          <button disabled={capturing} onClick={() => playWalk(!playing)} title="Walk up the row from the smallest to the largest, pulling back as it goes">{playing ? 'Stop' : 'Play'}</button>
          <button disabled={capturing || k === last} onClick={() => goToStep(k === null ? 1 : k + 1)} title="The next larger">Larger ›</button>
          <button disabled={capturing || k === null} onClick={() => goToStep(null)} title="Stand back until the whole row is in view">All</button>
        </div>
      )}
      <ol className="system-planets lineup-list">
        {things.map((t, i) => (
          <li key={t.id} className={i === k ? 'current' : ''}>
            <b><button className="linkish" onClick={() => goToStep(i)} title={`Show ${t.label}${i ? ` beside ${things[i - 1].label}` : ''}`}>{t.label}</button></b>
            <button className="lineup-drop" disabled={things.length < 2} onClick={() => void openLineup(ids.filter((x) => x !== t.id))} aria-label={`Take ${t.label} out of the row`} title="Take out of the row">×</button>
            <span>{sizeLine(t)}{t.rough ? ' · not round' : ''}</span>
            <small>{t.source}</small>
          </li>
        ))}
      </ol>
      <label className="lineup-pick">Add
        <select value="" disabled={things.length >= MAX_LINEUP} onChange={(e) => { if (e.target.value) void openLineup([...ids, e.target.value], null); }}>
          <option value="">{things.length >= MAX_LINEUP ? `${MAX_LINEUP} is the most a row holds` : 'Choose something…'}</option>
          {GROUPS.map((g) => (
            <optgroup key={g} label={GROUP_NAMES[g]}>
              {CATALOGUE.filter((c) => c.group === g && !ids.includes(c.id)).sort((a, b) => a.widthKm - b.widthKm).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="lineup-pick">Or start from
        <select value="" onChange={(e) => { const p = PRESETS.find((x) => x.id === e.target.value); if (p) void openLineup(p.ids, p.id === 'ladder' ? 0 : null); }}>
          <option value="">Choose a row…</option>
          {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      <div className="badges">
        <Badge kind="simplified" note={`Every width is true and all are at one scale. The gaps between them are not to scale: these bodies are nowhere near each other, and are stood side by side to be compared. All are lit from one side and stand upright${things.some((t) => t.id === 'saturn') ? ', except Saturn, tipped by its real 26.7 degrees so its rings show' : ''}. A dot marks anything too small to see at the scale in view.${discs.length ? ' Stars other than the Sun are plain discs coloured by their temperature and darkened toward the edge: no pictures of their surfaces are used.' : ''}${rough.length ? ` ${rough.map((t) => t.label).join(', ')} ${rough.length === 1 ? 'is' : 'are'} drawn as a ball of the stated width, though the real shape is far from round.` : ''}`} />
        {ranged.length > 0 && <Badge kind="approximate" note={`The sizes of giant stars are not settled. They swell and shrink, their edges are not sharp, and the width in kilometres rests on a distance that is itself uncertain. ${ranged.map((t) => t.label).join(', ')} ${ranged.length === 1 ? 'is' : 'are'} drawn at the published width, with faint circles at the smallest and largest that the published errors allow.`} />}
      </div>
      <small>The link from “Copy link” reopens this row.</small>
    </div>
  );
}
