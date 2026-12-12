import { R_EARTH_EQ_KM } from '../core/constants';
import { formatDuration, lightSeconds } from '../core/cosmology';
import { formatDistance } from '../core/scale';
import { angleBetween, DEG } from '../core/vec';
import { engine, zoomToCraft } from '../engine';
import { BODY_BY_ID } from '../ephem/system';
import { TLE_NOMINAL_DAYS } from '../ephem/tle';
import { useEffect } from 'react';
import { useApp } from '../state/store';
import { ensurePointing, hasPointingLog, inLog, lastStartedBefore, pointingAt, pointingByIndex, prettyTarget, ttToMjdUtc, usePointing, type PointingLog } from '../telescopes/history';
import { earthBlockedRadiusDeg, inFieldOfRegard, ROMAN_FIELD_OF_REGARD } from '../telescopes/pointing';
import { TELESCOPE_INFO } from '../telescopes/registry';
import { Badge } from './Badge';

const span = (days: number): string => formatDuration(Math.abs(days) * 86_400);
const day = (mjd: number): string => new Date((mjd - 40587) * 86_400_000).toISOString().slice(0, 10);
const where = (ra: number, dec: number): string => `RA ${ra.toFixed(2)}°, Dec ${dec >= 0 ? '+' : '−'}${Math.abs(dec).toFixed(2)}°`;

/** What the archive says the telescope was exposing on at the clock's time. */
function Observing({ log, tt, sunDir }: { log: PointingLog; tt: number; sunDir: [number, number, number] }) {
  const mjd = ttToMjdUtc(tt);
  const now = pointingAt(log, mjd);
  if (now) {
    const sunAngle = angleBetween(now.dir, sunDir) / DEG;
    return (
      <>
        <div><dt>Observing</dt><dd>{prettyTarget(now.name)}{now.calibration ? ' (calibration)' : ''}</dd></div>
        <div><dt>Pointed at</dt><dd>{where(now.raDeg, now.decDeg)}, {sunAngle.toFixed(0)}° from the Sun</dd></div>
        <div><dt>On this field</dt><dd>for {span(mjd - now.startMjd)} so far, {span(now.endMjd - mjd)} to go</dd></div>
      </>
    );
  }
  if (!inLog(log, mjd)) {
    return <div><dt>Observing</dt><dd>Not in the log. It covers {day(log.meta.firstMjd ?? 0)} to {day(log.meta.lastMjd ?? 0)} (fetched {log.meta.fetchedUtc.slice(0, 10)}).</dd></div>;
  }
  const i = lastStartedBefore(log, mjd), last = pointingByIndex(log, i), next = i + 1 < log.n ? pointingByIndex(log, i + 1) : null;
  return (
    <>
      <div><dt>Observing</dt><dd>No exposure in the archive at this moment</dd></div>
      <div><dt>Before</dt><dd>{prettyTarget(last.name)}, ended {span(mjd - last.endMjd)} ago</dd></div>
      {next && <div><dt>Next</dt><dd>{prettyTarget(next.name)}, in {span(next.startMjd - mjd)}</dd></div>}
    </>
  );
}

/** Details for the focused telescope: verified facts, live numbers, and how its position is known. */
export function TelescopeCard({ id }: { id: string }) {
  const info = TELESCOPE_INFO[id];
  const body = BODY_BY_ID.get(id)!;
  const tleQuality = useApp((s) => s.tleQuality[id]);
  const tleFetched = useApp((s) => s.tleFetchedUtc);
  const sys = engine.system;
  const g = sys.graph;
  const craft = body.kind === 'spacecraft';
  const dEarth = sys.distance(id, 'earth');
  const log = usePointing((s) => s.logs[id]);
  const logFailed = usePointing((s) => s.failed[id]);
  useEffect(() => ensurePointing(id), [id]);
  const sunAngleOfEarth = craft ? angleBetween(g.relative('earth', id), g.relative('sun', id)) / DEG : 0;
  return (
    <section className="card">
      <h3 style={{ color: body.color }}>{info.name}</h3>
      <p>{info.what}</p>
      <dl>
        {info.facts.map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      <h4>Right now</h4>
      <dl>
        {craft && <div><dt>From Earth’s centre</dt><dd>{formatDistance(dEarth)}</dd></div>}
        {craft && <div><dt>Signal to Earth</dt><dd>{formatDuration(lightSeconds(dEarth))} at the speed of light</dd></div>}
        {craft && dEarth < 1e5 && <div><dt>Altitude</dt><dd>{formatDistance(dEarth - R_EARTH_EQ_KM * (1 - (g.relative(id, 'earth')[2] / dEarth) ** 2 / 298.257))}</dd></div>}
        {craft && <div><dt>From the Sun</dt><dd>{formatDistance(sys.distance(id, 'sun'))}</dd></div>}
        {(id === 'roman' || id === 'jwst' || id === 'euclid') && <div><dt>From Sun–Earth L2</dt><dd>{formatDistance(sys.distance(id, 'sel2'))}</dd></div>}
        {log && <Observing log={log} tt={engine.tt} sunDir={g.relative('sun', id)} />}
        {hasPointingLog(id) && !log && <div><dt>Observing</dt><dd>{logFailed ? 'The pointing log could not be loaded.' : 'Loading the pointing log…'}</dd></div>}
        {id === 'roman' && (
          <div><dt>Earth is</dt><dd>{sunAngleOfEarth.toFixed(1)}° from the Sun, {inFieldOfRegard(sunAngleOfEarth, ROMAN_FIELD_OF_REGARD) ? 'inside' : 'outside'} the pointing band</dd></div>
        )}
        {(id === 'hubble' || id === 'iss') && (
          <div><dt>Sky hidden by Earth</dt><dd>disc of radius {earthBlockedRadiusDeg(dEarth).toFixed(1)}° ({((1 - Math.cos(earthBlockedRadiusDeg(dEarth) * DEG)) * 50).toFixed(0)}% of the sky)</dd></div>
        )}
        {body.geodetic && <div><dt>Position</dt><dd>{Math.abs(body.geodetic[0]).toFixed(4)}° {body.geodetic[0] < 0 ? 'S' : 'N'}, {Math.abs(body.geodetic[1]).toFixed(4)}° {body.geodetic[1] < 0 ? 'W' : 'E'}, {(body.geodetic[2] * 1000).toFixed(0)} m</dd></div>}
      </dl>
      {craft && <button onClick={() => zoomToCraft(id)}>Zoom to spacecraft</button>}
      <div className="badges">
        <Badge kind={id === 'gaia' ? 'prediction' : 'simplified'} note={`Position: ${info.position}`} />
        {tleQuality === 'frozen' && (
          <Badge kind="approximate" note={`This date is more than ${TLE_NOMINAL_DAYS} days from the orbit data (fetched ${tleFetched?.slice(0, 10)}). The orbit’s size and tilt are right; where the satellite is along it is not.`} />
        )}
        {craft && !hasPointingLog(id) && <Badge kind="simplified" note="The 3D model is a real NASA or ESA model at true size, lit by the Sun with its own shadows. Its attitude is not real: it simply faces the Sun." />}
        {hasPointingLog(id) && <Badge kind="simplified" note={`The 3D model is a real NASA model at true size, lit by the Sun with its own shadows. During an exposure it faces the direction the archive records (MAST), and it holds that for up to six hours afterwards; the turn between targets is not shown, it jumps. Roll about the line of sight is not in the log, so the model keeps one side toward the Sun. With no recent exposure it simply faces the Sun.${log ? ` The log merges ${log.meta.archiveRows.toLocaleString()} archive rows into ${log.n.toLocaleString()} pointings; exposures within ${log.meta.mergeDeg}° count as one.` : ''}`} />}
        {id === 'roman' && <Badge kind="simplified" note="Field of regard shows the Sun-angle limit only; no Earth or Moon avoidance angle is published for Roman." />}
        {id === 'hubble' && <Badge kind="simplified" note="Blocked sky uses a spherical Earth with no margin. Hubble also keeps clear of the bright limb; those angles are not in the current primer, so none is drawn." />}
      </div>
      <details>
        <summary>Sources</summary>
        <ul>
          {info.sources.map((u) => (
            <li key={u}><a href={u} target="_blank" rel="noreferrer">{u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 44)}</a></li>
          ))}
        </ul>
      </details>
    </section>
  );
}
