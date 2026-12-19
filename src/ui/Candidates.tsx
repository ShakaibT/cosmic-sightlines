import { useEffect, useMemo, useRef } from 'react';
import { coverageAt, coverageRank, eclipticOf, STATUS_WORDS, STATUSES, type ScanCoverage } from '../gaia/candidates';
import { useWobble, type CheckStatus, type WobbleSystem } from '../gaia/systems';
import { useApp } from '../state/store';

const W = 720, H = 360;
/** Ecliptic longitude runs to the left, as the sky does seen from inside. */
const sx = (lon: number) => W - (lon / 360) * W;
const sy = (lat: number) => H / 2 - (lat / 180) * H;
/** Few crossings dark, many light: one hue, so the pattern reads without a color key. */
function shade(c: ScanCoverage, v: number): string {
  const t = Math.max(0, Math.min(1, (v - c.min) / (c.max - c.min)));
  return `rgb(${Math.round(14 + 96 * t)}, ${Math.round(22 + 150 * t)}, ${Math.round(40 + 190 * t)})`;
}
/** Each status has its own shape as well as its own color, so the map does not lean on color alone. */
function Mark({ status, x, y }: { status: CheckStatus | 'known'; x: number; y: number }) {
  const r = 5.5;
  if (status === 'known') return <circle className="m-known" cx={x} cy={y} r={r} />;
  if (status === 'unchecked') return <circle className="m-unchecked" cx={x} cy={y} r={r - 1} />;
  if (status === 'in_review') return <path className="m-in_review" d={`M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`} />;
  if (status === 'supported') return <path className="m-supported" d={`M${x} ${y - r}L${x + r} ${y + r * 0.8}L${x - r} ${y + r * 0.8}Z`} />;
  return <path className="m-refuted" d={`M${x - r + 1} ${y - r + 1}L${x + r - 1} ${y + r - 1}M${x + r - 1} ${y - r + 1}L${x - r + 1} ${y + r - 1}`} />;
}

function SkyMap({ coverage, known, candidates }: { coverage: ScanCoverage | null; known: WobbleSystem[]; candidates: WobbleSystem[] }) {
  const cells = useMemo(() => {
    if (!coverage) return null;
    const d = coverage.cellDeg, out: React.ReactNode[] = [];
    coverage.cells.forEach((row, j) => row.forEach((v, i) => {
      if (v !== null) out.push(<rect key={`${i},${j}`} x={sx((i + 1) * d)} y={sy(-90 + (j + 1) * d)} width={(d / 360) * W + 0.5} height={(d / 180) * H + 0.5} fill={shade(coverage, v)} />);
    }));
    return out;
  }, [coverage]);
  const open = (id: string) => useWobble.setState({ open: id, list: false });
  return (
    <svg className="wobble-plot sky-map" viewBox={`-34 -8 ${W + 44} ${H + 40}`} role="img"
      aria-label={`All-sky map in ecliptic coordinates${coverage ? ', shaded by how often Gaia looked at each part of the sky' : ''}, with ${candidates.length} candidate${candidates.length === 1 ? '' : 's'} and ${known.length} known systems marked`}>
      <rect x={0} y={0} width={W} height={H} fill="#0a0e16" />
      {cells}
      {[-60, -30, 0, 30, 60].map((lat) => <g key={lat}><line className={lat === 0 ? 'zero' : 'grid'} x1={0} x2={W} y1={sy(lat)} y2={sy(lat)} /><text className="tick" x={-5} y={sy(lat) + 3} textAnchor="end">{lat > 0 ? `+${lat}` : lat}°</text></g>)}
      {[0, 60, 120, 180, 240, 300, 360].map((lon) => <g key={lon}><line className="grid" x1={sx(lon)} x2={sx(lon)} y1={0} y2={H} /><text className="tick" x={sx(lon)} y={H + 12} textAnchor="middle">{lon}°</text></g>)}
      <text className="axis" x={W / 2} y={H + 24} textAnchor="middle">ecliptic longitude (increasing to the left)</text>
      {known.map((s) => {
        const e = eclipticOf(s.ra, s.dec);
        return <g key={s.id} className="pick" onClick={() => open(s.id)}><title>{s.name} (known system)</title><Mark status="known" x={sx(e.lon)} y={sy(e.lat)} /><text className="name" x={sx(e.lon) + 9} y={sy(e.lat) + 3}>{s.name}</text></g>;
      })}
      {candidates.map((s) => {
        const e = eclipticOf(s.ra, s.dec), status = s.crossCheck?.status ?? 'unchecked';
        return <g key={s.id} className="pick" onClick={() => open(s.id)}><title>{s.name}: {STATUS_WORDS[status]}</title><Mark status={status} x={sx(e.lon)} y={sy(e.lat)} /></g>;
      })}
    </svg>
  );
}

/** Candidates from the optional file: where they sit on the sky against Gaia's scanning pattern, and a list that opens each in the wobble view. */
export function Candidates() {
  const on = useApp((s) => s.layers.gaiaStars);
  const list = useWobble((s) => s.list);
  const file = useWobble((s) => s.file);
  const candidates = useWobble((s) => s.candidates);
  const found = useWobble((s) => s.candidatesFound);
  const problems = useWobble((s) => s.candidateProblems);
  const coverage = useWobble((s) => s.coverage);
  const box = useRef<HTMLDivElement>(null);
  const close = () => useWobble.setState({ list: false });
  useEffect(() => {
    if (!list) return;
    box.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [list]);
  if (!on || !list || !file) return null;
  const open = (id: string) => useWobble.setState({ open: id, list: false });
  const rows = candidates.map((s) => {
    const e = eclipticOf(s.ra, s.dec), v = coverage ? coverageAt(coverage, e.lon, e.lat) : null;
    return { s, e, v, rank: coverage && v !== null ? coverageRank(coverage, v) : null };
  });
  // How the candidates as a group sit against the scanning pattern: the share that fall in the most-visited quarter of the sky.
  const ranked = rows.filter((r) => r.rank !== null);
  const top = ranked.filter((r) => r.rank! >= 0.75).length;
  return (
    <div className="wobble candidates" role="dialog" aria-modal="true" aria-label="Candidates" ref={box} tabIndex={-1}>
      <header>
        <div><small>Gaia DR4 research layer</small><h2>Candidates</h2></div>
        <button className="wobble-close" onClick={close} style={{ marginLeft: 'auto' }}>Close</button>
      </header>
      <div className="wobble-body">
        <p className="lead">
          {candidates.length
            ? `${candidates.length} candidate${candidates.length === 1 ? '' : 's'} from the candidates file. A candidate is a fit, not a detection.`
            : found ? 'The candidates file is present and lists no candidates. This project names none of its own.' : 'No candidates file was found. This project names no candidates of its own.'}
        </p>
        {problems.length > 0 && (
          <div className="warn" role="alert">
            <p className="warn">{problems.length} entr{problems.length === 1 ? 'y was' : 'ies were'} left out because {problems.length === 1 ? 'it does' : 'they do'} not fit the schema:</p>
            <ul>{problems.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        )}

        <section>
          <h3>Where they are on the sky</h3>
          <SkyMap coverage={coverage} known={file.systems} candidates={candidates} />
          <ul className="sky-key">
            <li><svg viewBox="-8 -8 16 16"><Mark status="known" x={0} y={0} /></svg>known system</li>
            {STATUSES.map((st) => <li key={st}><svg viewBox="-8 -8 16 16"><Mark status={st} x={0} y={0} /></svg>candidate: {STATUS_WORDS[st].toLowerCase()}</li>)}
            {coverage && <li className="ramp"><span style={{ background: `linear-gradient(90deg, ${shade(coverage, coverage.min)}, ${shade(coverage, coverage.max)})` }} />{Math.round(coverage.min)} to {Math.round(coverage.max)} crossings per source</li>}
          </ul>
          <p className="dim">
            {coverage
              ? `The shading is how often Gaia looked: the mean number of focal-plane crossings used in the DR4 astrometric solution, per source, in ${coverage.cellDeg}° cells, from ${coverage.sources.toLocaleString('en-US')} sources drawn at random. Gaia’s scanning law favors two bands near ecliptic latitude ±45° and visits the ecliptic least.`
              : 'The map of how often Gaia looked could not be loaded, so candidates are shown on a plain grid.'}
            {' '}Real companions have no reason to follow that pattern. Candidates that bunch along it, or along single scan directions, are more likely to be made by the way the sky was sampled than by anything orbiting.
            {' '}The map is a plain grid of ecliptic longitude and latitude, so areas near the poles are stretched.
          </p>
          {ranked.length >= 4 && (
            <p className={top / ranked.length > 0.5 ? 'warn' : 'dim'}>
              {top} of {ranked.length} candidates lie in the quarter of the sky Gaia visited most; a quarter would be {num1(ranked.length / 4)} if they were spread evenly over the sky.
              {top / ranked.length > 0.5 ? ' That is more than half: look at the scan pattern before the orbits.' : ''} This counts sky area only and takes no account of where stars are.
            </p>
          )}
        </section>

        <section>
          <h3>List</h3>
          {candidates.length ? (
            <div className="wobble-scroll">
              <table className="wobble-table">
                <thead><tr><th scope="col">Source ID</th><th scope="col">Status</th><th scope="col">Period<small>days</small></th><th scope="col">Orbit size<small>mas</small></th><th scope="col">Scatter<small>mas</small></th><th scope="col">Orbits covered</th><th scope="col">Gaia crossings here<small>mean per source</small></th><th scope="col">Notes</th></tr></thead>
                <tbody>
                  {rows.map(({ s, v, rank }) => (
                    <tr key={s.id}>
                      <th scope="row"><button className="linklike mono" onClick={() => open(s.id)} title="Open in the wobble view">{s.sourceId}</button>{s.name !== `Candidate ${s.sourceId}` && <small>{s.name}</small>}</th>
                      <td><span className={`status status-${s.crossCheck!.status}`}>{STATUS_WORDS[s.crossCheck!.status]}</span></td>
                      <td>{num1(s.fit.parameters.period.value)} ± {num1(s.fit.parameters.period.error)}</td>
                      <td>{s.fit.parameters.a0.value.toFixed(2)} ± {s.fit.parameters.a0.error.toFixed(2)}</td>
                      <td>{s.fit.quality.rmsMas.toFixed(3)}</td>
                      <td>{s.fit.quality.orbitsCovered.toFixed(2)}</td>
                      <td>{v === null ? 'not known' : Math.round(v)}{rank !== null && <small>more than {Math.round(rank * 100)}% of the sky</small>}</td>
                      <td className="notes">{s.notes || <span className="none">none</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="dim">
              Nothing to list. To add candidates, put Gaia DR4 source IDs in <code>pipeline/candidates.in.json</code> and run <code>python -m gaia_pipeline.candidates</code>: each is fitted with the same code that is checked against Gaia BH1 and BH3,
              and written to <code>public/data/gaia/candidates.json</code>. The format is described in <code>candidates.schema.json</code> beside it.
            </p>
          )}
        </section>
        <footer><small>{file.acknowledgment}</small></footer>
      </div>
    </div>
  );
}

function num1(x: number): string {
  return x.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
