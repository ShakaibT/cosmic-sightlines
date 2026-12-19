import { useEffect, useMemo, useRef, useState } from 'react';
import { campbell, starOffset, yearOf } from '../gaia/orbit';
import { STATUS_WORDS } from '../gaia/candidates';
import { driftAuPerYear, everySystem, orbitOf, systemLabels, useWobble, type Compared, type Measured, type Transits, type WobbleSystem } from '../gaia/systems';
import { useApp } from '../state/store';
import { Badge } from './Badge';
import { WobbleView3D, type WobbleView } from './WobbleView3D';

const RAD = Math.PI / 180;
/** A value written to the precision its uncertainty supports: two figures of the error. */
function places(error: number): number {
  return error > 0 && Number.isFinite(error) ? Math.max(0, Math.min(6, 1 - Math.floor(Math.log10(error)))) : 3;
}
const num = (x: number, d: number) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: Math.abs(x) >= 10000 });
function pm(m: Measured | Compared): string {
  const d = places(m.error);
  return m.error > 0 ? `${num(m.value, d)} ± ${num(m.error, d)}` : num(m.value, 3);
}
const whole = (x: number) => Math.round(x).toLocaleString('en-US');
/** Names and units of fitted quantities, for entries that come without a comparison table. */
const PARAMETER_WORDS: Record<string, [string, string]> = {
  period: ['Period', 'days'], eccentricity: ['Eccentricity', ''], t_periastron: ['Periastron', 'days from J2017.5'], a0: ['Size of the star’s orbit on the sky (a0)', 'mas'],
  inclination: ['Inclination', 'deg'], node: ['Position angle of the node', 'deg'], arg_periastron: ['Argument of periastron', 'deg'], parallax: ['Parallax', 'mas'],
  pm_east: ['Proper motion east', 'mas/yr'], pm_north: ['Proper motion north', 'mas/yr'], companion_mass: ['Companion mass', 'solar masses'],
};

/** Names of the systems by their markers in the scene, and a row of buttons to open each. */
export function GaiaSystemLabels() {
  const on = useApp((s) => s.layers.gaiaStars);
  const file = useWobble((s) => s.file);
  const error = useWobble((s) => s.error);
  const candidates = useWobble((s) => s.candidates);
  if (!on) return null;
  if (error) return <div className="gaia-tip wobble-bar" role="alert">Orbit fits could not be loaded: {error}</div>;
  if (!file) return null;
  const open = (id: string) => useWobble.setState({ open: id });
  return (
    <>
      <div className="wobble-bar" role="group" aria-label="Stars with a fitted orbit about an unseen companion">
        <span>Found by their star’s wobble</span>
        {file.systems.map((s) => <button key={s.id} onClick={() => open(s.id)} title={`${s.what} Opens the wobble view.`}>{s.name}</button>)}
        <button className="candidates-open" onClick={() => useWobble.setState({ list: true })} title="Candidates from the optional candidates file, on an all-sky map of how often Gaia looked">Candidates ({candidates.length})</button>
      </div>
      {[...file.systems, ...candidates.filter((c) => c.position)].map((s) => (
        <button key={s.id} className={`wobble-label${s.kind === 'candidate' ? ' candidate' : ''}`} style={{ display: 'none' }} onClick={() => open(s.id)} title={`${s.name}: open the wobble view`}
          ref={(el) => { if (el) systemLabels.set(s.id, el); else systemLabels.delete(s.id); }}>
          {s.name}
        </button>
      ))}
    </>
  );
}

interface Frame { w: number; h: number; l: number; r: number; t: number; b: number }
const FRAME: Frame = { w: 520, h: 190, l: 46, r: 10, t: 10, b: 26 };
function nice(span: number, target = 5): number {
  const raw = span / target, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
}
function ticks(lo: number, hi: number, target = 5): number[] {
  const step = nice(hi - lo, target), out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

/** Values against time with error bars: one point per crossing of Gaia's focal plane. */
function TimePlot({ tr, values, model, label, cursor }: { tr: Transits; values: number[]; model?: number[]; label: string; cursor: React.RefObject<SVGLineElement | null> }) {
  const f = FRAME;
  const years = tr.tDays.map(yearOf);
  const x0 = Math.floor(Math.min(...years) * 2) / 2, x1 = Math.ceil(Math.max(...years) * 2) / 2;
  const every = [...values, ...(model ?? [])];
  const pad = (Math.max(...every) - Math.min(...every)) * 0.08 + Math.max(...tr.errorMas);
  const y0 = Math.min(...every) - pad, y1 = Math.max(...every) + pad;
  const sx = (v: number) => f.l + ((v - x0) / (x1 - x0)) * (f.w - f.l - f.r);
  const sy = (v: number) => f.h - f.b - ((v - y0) / (y1 - y0)) * (f.h - f.t - f.b);
  const yt = ticks(y0, y1, 4), xt = ticks(x0, x1, 6);
  const d = Math.max(0, -Math.floor(Math.log10(nice(y1 - y0, 4))));
  return (
    <svg className="wobble-plot" viewBox={`0 0 ${f.w} ${f.h}`} role="img" aria-label={label} data-x0={x0} data-x1={x1}>
      {yt.map((v) => <g key={v}><line className={v === 0 ? 'zero' : 'grid'} x1={f.l} x2={f.w - f.r} y1={sy(v)} y2={sy(v)} /><text className="tick" x={f.l - 5} y={sy(v) + 3} textAnchor="end">{v.toFixed(d)}</text></g>)}
      {xt.map((v) => <text key={v} className="tick" x={sx(v)} y={f.h - 9} textAnchor="middle">{v}</text>)}
      <text className="axis" transform={`translate(11 ${(f.h - f.b + f.t) / 2}) rotate(-90)`} textAnchor="middle">mas</text>
      {model && model.map((m, i) => <circle key={`m${i}`} className="model" cx={sx(years[i])} cy={sy(m)} r={4.2} />)}
      {values.map((v, i) => (
        <g key={i}>
          <line className="bar" x1={sx(years[i])} x2={sx(years[i])} y1={sy(v - tr.errorMas[i])} y2={sy(v + tr.errorMas[i])} />
          <circle className="point" cx={sx(years[i])} cy={sy(v)} r={1.9} />
        </g>
      ))}
      <line ref={cursor} className="cursor" x1={f.l} x2={f.l} y1={f.t} y2={f.h - f.b} />
    </svg>
  );
}

/** The fitted orbit on the sky, and what each measurement says about it: a line, not a point. */
function SkyPlot({ sys, dot }: { sys: WobbleSystem; dot: React.RefObject<SVGCircleElement | null> }) {
  const size = 300, c = size / 2, orbit = orbitOf(sys), tr = sys.transits;
  const crossings = tr?.tDays ?? [];
  const a0 = sys.fit.parameters.a0.value;
  const path = useMemo(() => Array.from({ length: 361 }, (_, i) => starOffset(orbit, orbit.tPeriastron + (orbit.period * i) / 360)), [orbit]);
  const reach = Math.max(...path.map((p) => Math.hypot(p.north, p.east))) * 1.18;
  const k = (c - 16) / reach;
  // East is to the left, as on the sky.
  const sx = (east: number) => c - east * k, sy = (north: number) => c - north * k;
  const half = a0 * 0.22;
  const bar = nice(reach, 2.5);
  const peri = path[0];
  return (
    <svg className="wobble-plot wobble-sky" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={tr ? 'The star’s fitted orbit on the sky with each measurement drawn as a line' : 'The star’s fitted orbit on the sky'} data-k={k}>
      <polygon className="orbit" points={path.map((p) => `${sx(p.east).toFixed(2)},${sy(p.north).toFixed(2)}`).join(' ')} />
      {tr && crossings.map((t, i) => {
        const th = tr.scanAngleDeg[i] * RAD, o = starOffset(orbit, t);
        // The measurement fixes the star's place along the scan direction only; across it, nothing.
        const off = tr.wobbleMas[i] - tr.modelMas[i];
        const e = o.east + off * Math.sin(th), n = o.north + off * Math.cos(th);
        const ve = Math.cos(th) * half, vn = -Math.sin(th) * half;
        return <line key={i} className="scan" x1={sx(e - ve)} y1={sy(n - vn)} x2={sx(e + ve)} y2={sy(n + vn)} />;
      })}
      <path className="center" d={`M${c - 5} ${c}H${c + 5}M${c} ${c - 5}V${c + 5}`} />
      <circle className="peri" cx={sx(peri.east)} cy={sy(peri.north)} r={3} />
      <text className="tick" x={sx(peri.east) + (peri.east > 0 ? -6 : 6)} y={sy(peri.north) + (peri.north > 0 ? -5 : 11)} textAnchor={peri.east > 0 ? 'end' : 'start'}>periastron</text>
      <circle ref={dot} className="now" cx={c} cy={c} r={4.5} />
      <text className="axis" x={c} y={11} textAnchor="middle">N</text>
      <text className="axis" x={7} y={c + 3} textAnchor="middle">E</text>
      <line className="scale" x1={size - 14 - bar * k} x2={size - 14} y1={size - 12} y2={size - 12} />
      <text className="tick" x={size - 14 - (bar * k) / 2} y={size - 17} textAnchor="middle">{bar} mas</text>
    </svg>
  );
}

function ComparisonTable({ sys, flagSigma }: { sys: WobbleSystem; flagSigma: number }) {
  const flagged = sys.comparison.flatMap((r) => r.published.filter((p) => p?.flag)).length;
  return (
    <>
      <div className="wobble-scroll">
        <table className="wobble-table">
          <thead>
            <tr><th scope="col">Quantity</th><th scope="col">This fit<small>Gaia DR4 epoch astrometry only</small></th>{sys.published.map((p) => <th key={p.label} scope="col">{p.label}<small>{p.uses}</small></th>)}</tr>
          </thead>
          <tbody>
            {sys.comparison.filter((r) => r.fit).map((r) => (
              <tr key={r.key}>
                <th scope="row">{r.label}{r.unit && <small>{r.unit}</small>}</th>
                <td>{pm(r.fit!)}</td>
                {r.published.map((p, i) => p
                  ? <td key={i} className={p.flag ? 'flag' : undefined}>{pm(p)}<small>{p.sigmas === null ? '' : `${p.sigmas.toFixed(1)}σ from this fit`}{p.flag ? ': disagrees' : ''}</small></td>
                  : <td key={i} className="none">not given</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={flagged ? 'warn' : 'dim'}>
        {flagged
          ? `${flagged} published value${flagged === 1 ? '' : 's'} differ${flagged === 1 ? 's' : ''} from this fit by more than ${flagSigma} combined standard errors, marked above.`
          : `No published value differs from this fit by more than ${flagSigma} combined standard errors.`}
        {' '}Angles are compared round the circle, the node modulo 180° (all that astrometry alone can tell), and periastron times a whole number of orbits apart.
      </p>
    </>
  );
}

function Panel({ sys, flagSigma }: { sys: WobbleSystem; flagSigma: number }) {
  const q = sys.fit.quality, p = sys.fit.parameters, orbit = useMemo(() => orbitOf(sys), [sys]);
  const tr = sys.transits;
  // Without the measurements themselves the replay runs over one orbit from periastron.
  const seen = useMemo<[number, number]>(() => (tr ? [Math.min(...tr.tDays), Math.max(...tr.tDays)] : [orbit.tPeriastron, orbit.tPeriastron + orbit.period]), [tr, orbit]);
  // The replay runs over what Gaia saw, or one whole orbit if that is longer.
  const range = useMemo<[number, number]>(() => [seen[0], Math.max(seen[1], seen[0] + orbit.period)], [seen, orbit]);
  // How much the orbit must be enlarged to show against the star's drift: about a sixth of the track.
  const drift = driftAuPerYear(sys), au = sys.fit.orbitAu;
  const canDrift = drift !== null && au !== null;
  const trackAu = drift ? (Math.hypot(drift[0], drift[1], drift[2]) * (range[1] - range[0])) / 365.25 : 0;
  const suggested = canDrift ? [1, 2, 5, 10, 20, 50, 100].find((k) => k * au * 2 >= trackAu / 6) ?? 100 : 1;
  const [enlarge, setEnlarge] = useState(suggested);
  const [followed, setFollow] = useState(false);
  const follow = followed || !canDrift;
  const [playing, setPlaying] = useState(true);
  const clock = useRef(range[0]);
  const dot = useRef<SVGCircleElement>(null), cursorA = useRef<SVGLineElement>(null), cursorB = useRef<SVGLineElement>(null), date = useRef<HTMLSpanElement>(null);
  const view = useMemo<WobbleView>(() => ({ enlarge: follow ? 1 : enlarge, follow, from: range[0], to: range[1] }), [enlarge, follow, range]);
  const loopSeconds = Math.max(12, Math.min(30, ((range[1] - range[0]) / orbit.period) * 4));

  useEffect(() => {
    let raf = 0, last = performance.now();
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (playing && !still) {
        clock.current += (dt / loopSeconds) * (range[1] - range[0]);
        if (clock.current > range[1]) clock.current = range[0];
      }
      const t = clock.current, o = starOffset(orbit, t);
      const sky = dot.current?.ownerSVGElement;
      if (dot.current && sky) {
        const k = Number(sky.dataset.k);
        dot.current.setAttribute('cx', (150 - o.east * k).toFixed(2));
        dot.current.setAttribute('cy', (150 - o.north * k).toFixed(2));
      }
      for (const c of [cursorA.current, cursorB.current]) {
        const svg = c?.ownerSVGElement;
        if (!c || !svg) continue;
        const x0 = Number(svg.dataset.x0), x1 = Number(svg.dataset.x1);
        const x = FRAME.l + ((yearOf(t) - x0) / (x1 - x0)) * (FRAME.w - FRAME.l - FRAME.r);
        c.setAttribute('x1', x.toFixed(1)); c.setAttribute('x2', x.toFixed(1));
        c.style.visibility = t > seen[1] ? 'hidden' : 'visible';
      }
      if (date.current) date.current.textContent = `${yearOf(t).toFixed(2)}${tr && t > seen[1] ? ' (after the last DR4 measurement)' : ''}`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, loopSeconds, range, seen, orbit, tr]);

  const c = campbell(sys.fit.thieleInnes);
  const ratio = sys.starMass && p.companion_mass ? sys.starMass.value / p.companion_mass.value : null;
  const candidate = sys.kind === 'candidate';
  const size = au !== null ? `${num(au, 2)} au` : `${num(p.a0.value, 2)} mas on the sky (its distance is not known well enough to say how far that is)`;
  return (
    <>
      {candidate
        ? <p className="lead warn">A candidate, not a detection. The orbit below is a fit to Gaia’s measurements; a fit that converges does not show a companion is there.</p>
        : <p className="lead">{sys.what}</p>}
      <dl className="wobble-facts">
        <div><dt>Gaia DR4 source ID</dt><dd className="mono">{sys.sourceId}</dd></div>
        {sys.dr3SourceId && sys.crossmatch && <div><dt>Gaia DR3 source ID</dt><dd className="mono">{sys.dr3SourceId}<small>{sys.crossmatch.sameIdentifier ? 'the same number in both' : 'differs from DR4’s'}; matched through {sys.crossmatch.table}, {num(sys.crossmatch.angularDistanceMas, 1)} mas apart</small></dd></div>}
        {candidate && <div><dt>Position</dt><dd>RA {num(sys.ra, 4)}°, Dec {num(sys.dec, 4)}°</dd></div>}
        <div><dt>Distance</dt><dd>{sys.distancePc === null ? 'not known' : `${whole(sys.distancePc)} pc`}{sys.distancePc !== null && <small>from Gaia DR4’s parallax and zero-point correction</small>}</dd></div>
        {sys.g !== null && <div><dt>G magnitude</dt><dd>{num(sys.g, 2)}</dd></div>}
      </dl>
      {candidate && sys.crossCheck && (
        <section>
          <h3>Cross-checks and notes</h3>
          <p><span className={`status status-${sys.crossCheck.status}`}>{STATUS_WORDS[sys.crossCheck.status]}</span></p>
          {sys.crossCheck.checks.length > 0
            ? <ul className="wobble-checks">{sys.crossCheck.checks.map((k, i) => <li key={i}><b className={`result-${k.result}`}>{k.result}</b> {k.what}{k.note && <small>{k.note}</small>}</li>)}</ul>
            : <p className="dim">No cross-checks are recorded for this source.</p>}
          {sys.notes ? <p>{sys.notes}</p> : <p className="dim">No notes.</p>}
          <p className="dim">The status and notes were written by a person in the candidates file; nothing in the pipeline or the viewer sets them.</p>
        </section>
      )}

      <section>
        <h3>{ratio === null ? 'The star’s fitted orbit' : 'The star and its unseen companion'}</h3>
        <div className="wobble-stage">
          <WobbleView3D sys={sys} view={view} clock={clock} seen={seen} />
          <div className="wobble-factor" role="status">{view.enlarge === 1 ? 'Wobble at true size (×1)' : `Wobble enlarged ×${view.enlarge}`}</div>
          <div className="wobble-date">Date <span ref={date} /></div>
          <ul className="wobble-key">
            <li className="k-star">star{tr ? ' (path bright where Gaia DR4 saw it)' : ''}</li>
            {ratio !== null && <li className="k-hole">unseen companion</li>}
            {!follow && <li className="k-center">center of mass, drifting</li>}
          </ul>
        </div>
        <div className="wobble-controls">
          <button onClick={() => setPlaying((v) => !v)} aria-pressed={playing}>{playing ? 'Pause' : 'Play'}</button>
          {canDrift && (
            <>
              <label>Enlarge the wobble
                <select value={follow ? 1 : enlarge} disabled={follow} onChange={(e) => setEnlarge(Number(e.target.value))}>
                  {[1, 2, 5, 10, 20, 50, 100].map((k) => <option key={k} value={k}>×{k}{k === 1 ? ' (true size)' : ''}</option>)}
                </select>
              </label>
              <label className="check"><input type="checkbox" checked={followed} onChange={(e) => setFollow(e.target.checked)} /> Travel with the system</label>
            </>
          )}
        </div>
        <p className="dim">
          {follow
            ? `Seen moving along with the star, nothing is enlarged: the star’s orbit is ${size} in semi-major axis${ratio !== null && au !== null ? ` and the companion’s ${num(au * ratio, 2)} au, in true proportion` : ''}.`
            : `Over the ${num((range[1] - range[0]) / 365.25, 1)} years shown the pair drifts ${whole(trackAu)} au through space while the star’s orbit is ${size} in semi-major axis, so ${ratio === null ? 'the orbit is' : 'both orbits are'} drawn ${view.enlarge === 1 ? 'at true size' : `${view.enlarge} times too large`} against the drift.`}
          {!canDrift && ' The drift through space is not drawn: the fit gives no usable proper motion and parallax for it.'}
          {ratio === null && ' No companion is drawn: where it would sit depends on both masses, and the star’s mass is not given.'}
          {' '}Drag to turn the view: it opens as seen from the Sun, north up and east to the left.
        </p>
        <div className="badges">
          <Badge kind="schematic" note="The star and the companion are drawn far larger than they are. Which half of the orbit is nearer to us is a convention here: astrometry alone cannot tell, and this fit uses no radial velocities. The yearly parallax loop is left out." />
        </div>
      </section>

      <section>
        <h3>What Gaia measured</h3>
        <p className="dim">
          Gaia does not record where a star is. Each time the star crosses its focal plane it records one number: how far along the scanning direction the star’s image sat. The direction changes from one crossing to the next.
          So every measurement here is a line the star must lie on, not a point, and the fit compares predicted and measured positions along that one direction only.
        </p>
        <div className="wobble-two">
          <figure>
            <SkyPlot sys={sys} dot={dot} />
            <figcaption>The fitted orbit on the sky. {tr ? 'Each short line is one crossing: the star lies somewhere along it. ' : ''}The moving dot is the star in the replay above.</figcaption>
          </figure>
          {tr ? (
            <div>
              <figure>
                <TimePlot tr={tr} values={tr.wobbleMas} model={tr.modelMas} label="Along-scan offset left after removing position, proper motion and parallax, with the fitted orbit’s prediction" cursor={cursorA} />
                <figcaption>Along-scan offset once position, proper motion and parallax are taken out. Dots with error bars: measured. Open circles: the fitted orbit. The points do not trace a smooth curve because each was taken along a different direction.</figcaption>
              </figure>
              <figure>
                <TimePlot tr={tr} values={tr.residualMas} label="Residuals: measured minus fitted" cursor={cursorB} />
                <figcaption>Residuals: measured minus the full fit. Scatter {num(q.rmsMas, 3)} mas over {q.measurements} CCD measurements in {q.transits} crossings.</figcaption>
              </figure>
            </div>
          ) : <p className="warn">This entry carries no measurements, only fitted numbers, so the measured offsets and residuals cannot be shown or checked here.</p>}
        </div>
        <p className="dim">
          {tr && <>Each point is the weighted mean of up to nine CCD measurements a few seconds apart; the fit itself uses all {q.measurements} separately.{' '}</>}
          {q.chi2NoOrbit !== undefined && <>Without an orbit the same data give χ² = {whole(q.chi2NoOrbit)}; with one, </>}
          {q.chi2NoOrbit === undefined && <>The fit gives χ² = </>}
          {whole(q.chi2)} for {q.degreesOfFreedom} degrees of freedom
          {q.extraNoiseMas ? `, after adding ${num(q.extraNoiseMas, 3)} mas of noise to the quoted errors${q.chi2WithQuotedErrors !== undefined ? ` (${whole(q.chi2WithQuotedErrors)} without it)` : ''}` : ''}.
          {' '}The data cover {num(q.orbitsCovered, 2)} of one orbit.
          {q.leftOut && <>{' '}Left out: the sky mapper’s measurement in every crossing, {q.leftOut['no measurement'] ?? 0} CCD slots with no measurement, {q.leftOut["not used in Gaia's own solution"] ?? 0} that Gaia’s own solution set aside, and {q.clipped ?? 0} more than five standard errors from a first fit.</>}
        </p>
        {sys.fit.caution && <p className="warn">{sys.fit.caution}</p>}
      </section>

      <section>
        <h3>{sys.published.length ? 'Fit against published values' : 'Fitted values'}</h3>
        {sys.published.length ? <ComparisonTable sys={sys} flagSigma={flagSigma} /> : (
          <>
            <div className="wobble-scroll">
              <table className="wobble-table wobble-plain">
                <tbody>
                  {Object.entries(p).map(([k, v]) => <tr key={k}><th scope="row">{PARAMETER_WORDS[k]?.[0] ?? k}{PARAMETER_WORDS[k]?.[1] && <small>{PARAMETER_WORDS[k][1]}</small>}</th><td>{pm(v)}</td></tr>)}
                </tbody>
              </table>
            </div>
            <p className="dim">No published orbit is on file for this source to compare with.</p>
          </>
        )}
        <p className="dim">
          Inclination {num(c.inclination / RAD, 1)}° is {c.inclination > Math.PI / 2 ? 'above 90°, so the star goes round clockwise on the sky' : 'below 90°, so the star goes round counterclockwise on the sky'}.
          {sys.starMass && p.companion_mass && <>{' '}The companion’s mass takes the star’s mass as {num(sys.starMass.value, 2)} ± {num(sys.starMass.error, 2)} solar masses ({sys.starMass.source}) and assumes the companion gives no light.</>}
        </p>
        {sys.published.length > 0 && (
          <ul className="wobble-sources">
            {sys.published.filter((s, i, all) => all.findIndex((o) => o.cite === s.cite) === i).map((s) => <li key={s.cite}><a href={s.url} target="_blank" rel="noreferrer">{s.cite}</a></li>)}
          </ul>
        )}
      </section>
    </>
  );
}

/** The wobble view: measurements, fitted orbit, residuals and a replay of the star and its unseen companion. */
export function Wobble() {
  const on = useApp((s) => s.layers.gaiaStars);
  const file = useWobble((s) => s.file);
  const candidates = useWobble((s) => s.candidates);
  const open = useWobble((s) => s.open);
  const sys = everySystem({ file, candidates }).find((s) => s.id === open) ?? null;
  const box = useRef<HTMLDivElement>(null);
  const close = () => useWobble.setState({ open: null });
  useEffect(() => {
    if (!sys) return;
    box.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [sys]);
  if (!on || !sys || !file) return null;
  return (
    <div className="wobble" role="dialog" aria-modal="true" aria-label={`Wobble view: ${sys.name}`} ref={box} tabIndex={-1}>
      <header>
        <div><small>Wobble view{sys.kind === 'candidate' ? ' · candidate' : ''}</small><h2>{sys.name}</h2></div>
        <nav>
          {file.systems.map((s) => <button key={s.id} aria-pressed={s.id === sys.id} onClick={() => useWobble.setState({ open: s.id })}>{s.name}</button>)}
          <button onClick={() => useWobble.setState({ open: null, list: true })}>Candidates ({candidates.length})</button>
        </nav>
        <button className="wobble-close" onClick={close}>Close</button>
      </header>
      <div className="wobble-body">
        <Panel key={sys.id} sys={sys} flagSigma={file.flagSigma} />
        <footer><small>{file.acknowledgment}</small><small>Fitted {file.generatedUtc.slice(0, 10)} by pipeline/gaia_pipeline. Times are days from {file.epoch.split(';')[0]}.</small></footer>
      </div>
    </div>
  );
}
