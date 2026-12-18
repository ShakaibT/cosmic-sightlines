/**
 * Eclipses and phases in words: what the shadows are doing at the clock's time, the Moon's and planets' phases,
 * and jumps to the next or previous eclipse. The maths is in src/sky/eclipses.ts.
 */
import { clipOfEclipse } from '../capture/clips';
import { useCapture } from '../capture/capture';
import { ICRS_TO_ECLIPTIC } from '../core/frames';
import { apply, DEG, transpose, type Vec3 } from '../core/vec';
import { engine, focusOn, lookToward, setTilt, setTime } from '../engine';
import { ephemerisIsReal, sunMoonAt } from '../ephem/bodies';
import { findEclipse, litShare, lunarEclipseAt, moonPhase, shadowPlace, solarEclipseAt } from '../sky/eclipses';
import { leaveSystem } from '../sky/visit';
import { useApp } from '../state/store';
import { useTick } from './hooks';

const ECLIPTIC_POLE: Vec3 = apply(transpose(ICRS_TO_ECLIPTIC), [0, 0, 1]);
const place = (p: { lat: number; lon: number }): string =>
  `${Math.abs(p.lat / DEG).toFixed(1)}°${p.lat < 0 ? 'S' : 'N'} ${Math.abs(p.lon / DEG).toFixed(1)}°${p.lon < 0 ? 'W' : 'E'}`;
const percent = (x: number): string => `${x > 0.995 && x < 1 ? '99' : (x * 100).toFixed(0)}%`;

/** What the Moon's and Earth's shadows are doing with the bodies where they are drawn this frame; null for each when nothing is. */
export function eclipseNow(): { solar: string | null; lunar: string | null } {
  const g = engine.system.graph;
  const sun = g.relative('sun', 'earth'), moon = g.relative('moon', 'earth');
  const s = solarEclipseAt(sun, moon), l = lunarEclipseAt(sun, moon);
  let solar: string | null = null, lunar: string | null = null;
  if (s.kind === 'partial') solar = `Partial solar eclipse: the edge of the Moon’s shadow is on Earth. Where it is deepest, ${percent(s.covered)} of the Sun’s disk is hidden.`;
  else if (s.kind !== 'none') {
    const at = shadowPlace(sun, moon, engine.earthFixed);
    solar = `${s.kind === 'total' ? 'Total' : 'Annular'} solar eclipse: the center of the Moon’s shadow is on the ground${at ? ` at ${place(at)}` : ''}. ` +
      (s.kind === 'total' ? 'The Sun is wholly hidden there.' : `The Moon is too far to cover the Sun: a ring is left, with ${percent(s.covered)} of the disk hidden.`);
  }
  if (l.kind === 'total') lunar = 'Total lunar eclipse: the whole Moon is inside Earth’s umbra.';
  else if (l.kind === 'partial') lunar = `Partial lunar eclipse: ${percent(l.umbral)} of the Moon’s width is inside Earth’s umbra.`;
  else if (l.kind === 'penumbral') lunar = `Penumbral lunar eclipse: the Moon is in the outer part of Earth’s shadow only (${percent(Math.min(1, l.penumbral))} of its width), where part of the Sun still shows. It dims a little.`;
  return { solar, lunar };
}

/** The Moon's phase from Earth, and a planet's lit share from Earth, for the body in focus. */
export function phaseWords(id: string): string | null {
  const g = engine.system.graph;
  if (id === 'moon') {
    const p = moonPhase(g.relative('sun', 'earth'), g.relative('moon', 'earth'), ECLIPTIC_POLE);
    return `${p.name}, ${percent(p.lit)} lit`;
  }
  return `${percent(litShare(g.relative(id, 'earth'), g.relative('sun', 'earth'), [0, 0, 0]))} of its disk lit`;
}

/** Set the clock to the greatest moment of the next or previous eclipse and turn the view to it. Returns false when none was found. */
export function goToEclipse(type: 'solar' | 'lunar', direction: 1 | -1): boolean {
  if (!ephemerisIsReal(engine.tt)) return false;
  const found = findEclipse(sunMoonAt, engine.tt, type, direction);
  if (!found || !ephemerisIsReal(found.tt)) return false;
  const app = useApp.getState();
  if (app.focus === 'exo') leaveSystem();
  // Every motion runs again, or a frozen Moon would not be where the eclipse needs it.
  app.set({ playing: false, frozen: {} });
  setTime(found.tt);
  engine.system.update(found.tt);
  const { moon } = sunMoonAt(found.tt);
  setTilt(0, 0);
  if (type === 'solar') {
    // From the Moon's side, so the shadow is on the face of Earth turned to the camera.
    focusOn('earth');
    lookToward([-moon[0], -moon[1], -moon[2]]);
  } else {
    // From Earth's side: the Moon as the night side of Earth sees it.
    focusOn('moon');
    lookToward(moon);
  }
  return true;
}

/** Left-menu block: what is happening now, and the four jumps. */
export function EclipseMenu() {
  useTick(2);
  const now = eclipseNow();
  const real = ephemerisIsReal(engine.tt);
  const capturing = useCapture((c) => c.recording !== null || c.busy);
  const jump = (type: 'solar' | 'lunar', direction: 1 | -1) => () => { goToEclipse(type, direction); };
  return (
    <div className="eclipses">
      <p className="hint" aria-live="polite">
        {now.solar ?? now.lunar ?? 'No eclipse at the time shown.'}{now.solar && now.lunar ? ` ${now.lunar}` : ''} Moon: {phaseWords('moon')}.
      </p>
      <div className="eclipse-jumps">
        <span>Solar</span>
        <button disabled={!real} onClick={jump('solar', -1)} aria-label="Previous solar eclipse" title="Set the clock to the middle of the solar eclipse before this time">‹ Previous</button>
        <button disabled={!real} onClick={jump('solar', 1)} title="Set the clock to the middle of the next solar eclipse and look at Earth from the Moon’s side" aria-label="Next solar eclipse">Next ›</button>
        <span>Lunar</span>
        <button disabled={!real} onClick={jump('lunar', -1)} aria-label="Previous lunar eclipse" title="Set the clock to the middle of the lunar eclipse before this time">‹ Previous</button>
        <button disabled={!real} onClick={jump('lunar', 1)} title="Set the clock to the middle of the next lunar eclipse and look at the Moon from Earth’s side" aria-label="Next lunar eclipse">Next ›</button>
      </div>
      <button className="clip-button" disabled={!real || capturing || !(now.solar ?? now.lunar)} onClick={() => void clipOfEclipse()} title="A 12-second tall video (9:16) of four hours round the time shown, with the clock’s speed on screen. Jump to an eclipse first.">Make a clip of this eclipse</button>
      <p className="hint">
        The clock stops at the middle of the eclipse; press Play, at about a minute a second, to watch the shadow cross.
        Lunar eclipses in which the Moon only passes through the outer shadow are skipped.
      </p>
    </div>
  );
}
