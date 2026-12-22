import { APP } from '../appMode';
import { EPHEMERIS_VALID_YEARS } from '../ephem/bodies';
import { earthRotationAngle } from '../core/frames';
import { PRECESSION_VALID_YEARS } from '../core/precession';
import { formatDuration } from '../core/cosmology';
import { formatDistance, TIERS } from '../core/scale';
import { LIGHT_TIME_BODIES, seenFromEarth } from '../ephem/lighttime';
import { BODY_BY_ID } from '../ephem/system';
import { motionTime } from '../engine';
import type { BodyKey } from '../ephem/bodies';
import { ttToJd, ttToUt } from '../core/time';
import { angleBetween, DEG } from '../core/vec';
import { engine, focusOn } from '../engine';
import { BODIES } from '../ephem/system';
import { useApp } from '../state/store';
import { Badge } from './Badge';
import { FarBodyCard, hasFarBodyCard } from './FarBodyCard';
import { TelescopeCard } from './TelescopeCard';
import { CompareSizes } from './Lineup';
import { ImageCard } from './ImageCard';
import { telescopeInfo, useImages } from '../images/catalog';
import { TELESCOPE_INFO } from '../telescopes/registry';
import { useTick } from './hooks';
import { eclipseNow, phaseWords } from './Eclipses';

/** Engine readout: the numbers behind the picture, for checking the simulation against sources. */
export function Readout() {
  useTick(5);
  const { tier, focus, ephemerisReal, romanAvailable, rotationClamped, romanMeta, loadError, available } = useApp();
  const image = useImages((s) => s.images.find((i) => i.id === s.selected));
  const sys = engine.system;
  const g = sys.graph;
  const antiSun = g.relative('earth', 'sun');
  const t = TIERS[tier - 1];
  // Light-time for the focused Sun, Moon or planet: how old the light reaching Earth is, and how far the body has moved since.
  const seen = (LIGHT_TIME_BODIES as string[]).includes(focus) ? seenFromEarth(focus as BodyKey, motionTime(focus === 'moon' ? 'orbiters' : 'helio')) : null;
  // Phase of the Moon or a planet as Earth sees it, and what the shadows are doing when Earth or the Moon is in focus.
  const phase = focus === 'moon' || (BODY_BY_ID.get(focus)?.kind === 'planet' && focus !== 'earth') ? phaseWords(focus) : null;
  const eclipse = focus === 'earth' || focus === 'moon' || focus === 'sun' ? eclipseNow() : null;
  const width = BODY_BY_ID.get(focus)?.radiusKm ? 2 * BODY_BY_ID.get(focus)!.radiusKm! : null;
  return (
    <aside className="panel readout" aria-label="Details">
      <button className="sheet-close" onClick={() => useApp.getState().set({ rightOpen: false })} aria-label="Close this panel">×</button>
      {image && <><h2>{telescopeInfo(image.telescope).label} image</h2><ImageCard im={image} /></>}
      <h2>{TELESCOPE_INFO[focus] ? 'Telescope' : APP ? 'Details' : 'Engine readout'}</h2>
      <label className="row">
        <span>Focus</span>
        <select value={focus} onChange={(e) => focusOn(e.target.value)}>
          {BODIES.filter((b) => available[b.id] !== false).map((b) => (
            <option key={b.id} value={b.id}>{b.label}</option>
          ))}
          {focus === 'observer' && <option value="observer">Your place on Earth</option>}
          {focus === 'exo' && <option value="exo">{engine.system.labelOf('exo')} (planetary system)</option>}
          {[...engine.system.targets.entries()].map(([id, t]) => <option key={id} value={id}>{t.label} (target)</option>)}
        </select>
      </label>
      {!image && <CompareSizes id={focus} />}
      {TELESCOPE_INFO[focus] && !image && <TelescopeCard id={focus} />}
      {hasFarBodyCard(focus) && !image && <FarBodyCard id={focus} />}
      <dl>
        <dt>Tier</dt><dd>{t.index} · {t.name}</dd>
        <dt>Julian date (TT)</dt><dd>{Math.abs(engine.tt) < 4e7 ? ttToJd(engine.tt).toFixed(5) : '—'}</dd>
        {seen && <><dt>Light to Earth takes</dt><dd>{formatDuration(seen.seconds)}</dd>
          <dt>Seen from Earth</dt><dd>where it was then: {formatDistance(seen.movedKm)} from where it is now{width ? ` (${(seen.movedKm / width).toFixed(seen.movedKm / width < 10 ? 2 : 0)} of its width)` : ''}</dd></>}
        {phase && <><dt>{focus === 'moon' ? 'Phase seen from Earth' : 'Seen from Earth'}</dt><dd>{phase}</dd></>}
        {eclipse?.solar && <><dt>Solar eclipse</dt><dd>{eclipse.solar}</dd></>}
        {eclipse?.lunar && <><dt>Lunar eclipse</dt><dd>{eclipse.lunar}</dd></>}
        <dt>Earth–Sun</dt><dd>{formatDistance(sys.distance('earth', 'sun'))}</dd>
        <dt>Earth–Moon</dt><dd>{formatDistance(sys.distance('moon', 'earth'))}</dd>
        <dt>Earth–L2</dt><dd>{formatDistance(sys.distance('sel2', 'earth'))}</dd>
        <dt>Earth rotation angle</dt><dd>{(earthRotationAngle(ttToUt(engine.tt)) / DEG).toFixed(2)}°</dd>
        {romanAvailable && (
          <>
            <dt>Earth–Roman</dt><dd>{formatDistance(sys.distance('roman', 'earth'))}</dd>
            <dt>Roman off anti-Sun line</dt><dd>{(angleBetween(g.relative('roman', 'earth'), antiSun) / DEG).toFixed(1)}°</dd>
          </>
        )}
      </dl>
      <div className="badges">
        {loadError && <Badge kind="approximate" note={`Roman trajectory failed to load: ${loadError}`} />}
        {romanMeta && romanAvailable && (
          <Badge kind="prediction" note={`Roman: JPL Horizons −211, fetched ${romanMeta.fetchedUtc.slice(0, 10)}. ${romanMeta.trajectoryNote}`} />
        )}
        {romanMeta && !romanAvailable && (
          <Badge kind="approximate" note="Roman hidden: this date is outside the trajectory published by JPL Horizons (2026-08-30 to 2028-12-06)." />
        )}
        {!ephemerisReal && (
          <Badge kind="schematic" note={`Beyond ±${EPHEMERIS_VALID_YEARS.toLocaleString()} years the planets and Moon move on matched circular orbits, not the published ephemeris.`} />
        )}
        {rotationClamped && (
          <Badge kind="schematic" note={`Beyond ±${PRECESSION_VALID_YEARS.toLocaleString()} years Earth’s pole is frozen; the precession model is not valid there.`} />
        )}
        <Badge kind="simplified" note="Earth orientation omits nutation (≤17″) and polar motion, and takes UT1 = UTC (≤13.5″)." />
      </div>
    </aside>
  );
}
