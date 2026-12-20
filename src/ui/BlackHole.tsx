/** The panel beside a black hole: what was measured, the set views, the switches, and S2's speed read out live. */
import { APP } from '../appMode';
import { closeFacts } from './appSheet';
import { useEffect } from 'react';
import { AU_KM, C_KM_S, LY_KM, PC_KM } from '../core/constants';
import { formatDistance } from '../core/scale';
import { motionTime } from '../engine';
import { atClosest, closestApproaches, holeById, horizonKm, isHole, shadowKm, shadowUas, starAt, STARS, STARS_SOURCE, ttToYear, type BlackHole } from '../sky/blackholes';
import { leaveHole, restoreClock, S2, useHole, viewClose, viewFromEarth, viewOrbits, watchS2 } from '../sky/holeVisit';
import { useApp } from '../state/store';
import { Badge } from './Badge';
import { useTick } from './hooks';

const fig = (v: number, digits = 3): string => { const n = Number(v.toPrecision(digits)); return Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : String(n); };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** A date of the stars' clock as "19 May 2018". */
export function dayOf(ttDays: number): string {
  const d = new Date(Date.UTC(2000, 0, 1, 12) + ttDays * 86_400_000);
  return Number.isNaN(d.getTime()) ? `year ${Math.round(ttToYear(ttDays)).toLocaleString('en-US')}` : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** The hole's sizes in plain words. */
export function sizeWords(h: BlackHole): string[] {
  const ly = (h.distancePc * PC_KM) / LY_KM;
  return [
    `Mass: ${h.massText}.`,
    `Distance: ${h.distanceText} (${ly >= 1e6 ? `${fig(ly / 1e6)} million` : fig(ly)} light-years).`,
    `Event horizon, if it does not spin: ${formatDistance(2 * horizonKm(h))} across.`,
    `Its shadow, made larger by the hole’s own bending of light: ${formatDistance(shadowKm(h))} across, which is ${fig(shadowUas(h))} millionths of an arcsecond in our sky. The Event Horizon Telescope measured a ring ${h.ringUas} ± ${h.ringErrUas} across.`,
  ];
}

/** S2 at this moment, and its closest approaches either side. */
function S2Now() {
  useTick(4);
  const t = motionTime('stars'), at = starAt(S2, t), { last, next } = closestApproaches(S2, t), c = atClosest(S2);
  return (
    <>
      <p>
        <b style={{ color: '#b9d2ff' }}>S2</b> on {dayOf(t)}: {fig(at.distanceKm / AU_KM)} au from the hole, moving at {fig(at.speedKmS)} km/s ({fig((at.speedKmS / C_KM_S) * 100, 2)}% of the speed of light).
        It goes round in {S2[7]} years. Closest approach: {dayOf(last)} and next {dayOf(next)}, at {fig(c.distanceKm / AU_KM)} au and {fig(c.speedKmS)} km/s.
      </p>
      <div className="row">
        <button onClick={() => watchS2('measured')} title="Set the date to five months before the closest approach of 19 May 2018, the one GRAVITY followed, and watch S2 swing round the hole">Watch the 2018 pass</button>
        <button onClick={() => watchS2('next')} title="Set the date to five months before the next closest approach after the date on the clock">Its next pass</button>
      </div>
    </>
  );
}

export function BlackHolePanel() {
  const focus = useApp((s) => s.focus);
  const { picture, compare, orbits } = useHole();
  // Going anywhere else puts the clock back as it was.
  useEffect(() => { if (!isHole(focus)) restoreClock(); }, [focus]);
  const h = holeById(focus);
  if (!h) return null;
  const ours = h.id === 'sgra';
  return (
    <div className="nightbox systembox holebox panel" role="group" aria-label={`Black hole ${h.label}`}>
      <div className="bar"><span>{h.label}</span><button onClick={APP ? closeFacts : leaveHole} aria-label={APP ? 'Close' : 'Leave this black hole'} title={APP ? 'Close' : 'Leave'}>×</button></div>
      <p>{h.where[0].toUpperCase() + h.where.slice(1)}.</p>
      <ul className="hole-facts">{sizeWords(h).map((w) => <li key={w}>{w}</li>)}</ul>
      <div className="row">
        <button onClick={() => viewClose(h)} title="Close in, where the hole’s shadow and the bent sky round it fill the view">Go close</button>
        <button onClick={() => viewFromEarth(h)} title="Turn the view to the side Earth sees the hole from, north up">From Earth’s side</button>
        {ours && <button onClick={viewOrbits} title="Stand back to see the stars that circle the hole, with the clock at a year a second">The stars’ orbits</button>}
      </div>
      <label className="check"><input type="checkbox" checked={picture} onChange={(e) => { useHole.setState({ picture: e.target.checked }); if (e.target.checked) { viewFromEarth(h); viewClose(h); } }} /> Lay the Event Horizon Telescope’s picture over it, at true size (yellow: the ring it measured, with its error)</label>
      <label className="check"><input type="checkbox" checked={compare} onChange={(e) => useHole.setState({ compare: e.target.checked })} /> Our solar system at the same scale (gray rings: our planets’ orbits)</label>
      {ours && <label className="check"><input type="checkbox" checked={orbits} onChange={(e) => useHole.setState({ orbits: e.target.checked })} /> Orbits of the {STARS.length} stars (blue-white: hot young stars; orange: cool giants)</label>}
      {ours && <S2Now />}
      <div className="badges">
        <Badge kind="simplified" note="The hole is treated as not spinning; real ones spin, which would flatten one side of the shadow a little. The view is that of someone hanging still: the effects of the visitor’s own speed and of time running slow near the hole are left out. No glowing gas is drawn, so the ring here is only the sky bent round the hole; the real ring is hot gas." />
        <Badge kind="simplified" note={`The sky behind the hole is Earth’s sky, standing in: nobody has mapped the sky as it looks from ${ours ? 'the center of the Milky Way' : 'inside Messier 87'}. The Milky Way picture is bent exactly; each star is moved to its main bent image only, without the brightening or the second image.${ours ? ' The circling stars are drawn where they are, not where bent light would show them, and each keeps one fixed orbit: the slow turning of S2’s orbit that GRAVITY measured is left out.' : ''}`} />
        {picture && <Badge kind="approximate" note={`No scale is published for this press picture, so it is sized by matching its ring to the measured ${h.ringUas} millionths of an arcsecond; compare the black disk with the yellow ring, not with the picture’s edge. From this close the shadow also looks about 1% smaller than it does from Earth. Picture cropped and resized.`} />}
      </div>
      <small>
        Mass and distance: {h.sources.mass}. Ring: {h.sources.ring}.{ours ? ` Stars: ${STARS_SOURCE}.` : ''} Picture: <a href={h.picture.page} target="_blank" rel="noreferrer">EHT Collaboration</a>, released {h.picture.released}, CC BY 4.0.
      </small>
    </div>
  );
}
