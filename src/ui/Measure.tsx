/** Identify and measure: name what is under a click, read coordinates, measure an angle and the size it stands for. */
import { useEffect, useState } from 'react';
import { DEG } from '../core/vec';
import { engine, lookToward } from '../engine';
import { formatDec, formatRa } from '../images/format';
import { useImages } from '../images/catalog';
import { setMeasure, SIMBAD_HOSTS, useMeasure } from '../sky/identify';
import { angleBetween } from '../core/vec';
import { formatAngle, formatLength, LY_PER_PC, parseSkyPosition, positionAngle, raDecToVec, sizeAtPc, vecToRaDec } from '../sky/measure';
import { useApp } from '../state/store';
import { Badge } from './Badge';

const PC_KM = 3.0856775814913673e13;
const where = (v: [number, number, number]) => { const p = vecToRaDec(v); return `${formatRa(p.ra)}  ${formatDec(p.dec)}`; };
const light = (pc: number) => formatLength(pc);

export function MeasurePanel() {
  const m = useMeasure();
  const selected = useImages((s) => s.images.find((i) => i.id === s.selected));
  const [goto, setGoto] = useState('');
  const [ly, setLy] = useState('');
  const [lyFrom, setLyFrom] = useState('');
  // The view's centre, for touch screens where there is no pointer to follow.
  const [centre, setCentre] = useState<[number, number, number] | null>(null);
  useEffect(() => {
    if (!m.on) return;
    const t = setInterval(() => { const d = engine.camDir; setCentre([-d[0], -d[1], -d[2]]); }, 250);
    return () => clearInterval(t);
  }, [m.on]);
  // Offer a distance for the ruler: the object just identified, else the selected picture.
  const top = m.hits.find((h) => h.distancePc);
  useEffect(() => {
    if (top?.distancePc) { setLy(String(+(top.distancePc * LY_PER_PC).toPrecision(4))); setLyFrom(top.name); }
    else if (selected?.distanceKm) { setLy(String(+((selected.distanceKm / PC_KM) * LY_PER_PC).toPrecision(4))); setLyFrom(selected.title); }
  }, [top?.name, top?.distancePc, selected?.id, selected?.distanceKm, selected?.title]);
  if (!m.on) return null;

  const target = parseSkyPosition(goto);
  const go = () => {
    if (!target) return;
    const dir = raDecToVec(target.ra, target.dec);
    useApp.getState().set({ pin: { label: `${formatRa(target.ra)} ${formatDec(target.dec)}`, dir } });
    lookToward(dir);
  };
  const sep = m.a && m.b ? angleBetween(m.a, m.b) : null;
  const dist = Number(ly.replace(/,/g, ''));
  const first = m.hits[0];
  const mirror = m.source && m.source !== SIMBAD_HOSTS[0];

  return (
    <div className="nightbox measurebox panel" role="group" aria-label="Identify and measure">
      <div className="bar"><span>Identify and measure</span><button onClick={() => setMeasure(false)} aria-label="Close identify and measure" title="Close">×</button></div>
      <div className="row" role="group" aria-label="What a click does">
        <button className={m.mode === 'identify' ? 'active' : ''} aria-pressed={m.mode === 'identify'} onClick={() => useMeasure.setState({ mode: 'identify' })}>Identify</button>
        <button className={m.mode === 'ruler' ? 'active' : ''} aria-pressed={m.mode === 'ruler'} onClick={() => useMeasure.setState({ mode: 'ruler' })}>Ruler</button>
      </div>
      <p className="coords" aria-live="off"><span className="dim">{m.cursor ? 'Pointer' : 'Centre of view'}</span><br />{m.cursor ? where(m.cursor) : centre ? where(centre) : '—'}</p>

      {m.mode === 'identify' && (
        <div className="measure-result" aria-live="polite">
          {m.status === 'idle' && <p className="dim">Click or tap the sky to ask what is there.</p>}
          {m.status === 'loading' && <p className="dim">Asking SIMBAD…</p>}
          {m.status === 'error' && <p>SIMBAD could not be reached. Its main site and its mirror were both tried; try again in a moment.</p>}
          {m.status === 'empty' && <p>Nothing catalogued within {formatAngle(m.radiusDeg * DEG)} of that spot. Zoom in or click nearer the object.</p>}
          {m.status === 'done' && first && (
            <>
              <p><b>{first.name}</b>{first.kind ? <> · {first.kind}</> : null}</p>
              <p className="dim">{formatAngle(first.sepRad)} from the click · RA {formatRa(first.raDeg * DEG)}, Dec {formatDec(first.decDeg * DEG)}</p>
              {first.distancePc
                ? <p>About {light(first.distancePc)} away <span className="dim">({first.distanceFrom === 'parallax' ? 'from its measured parallax' : `from its redshift, ${first.redshift?.toFixed(4)}`})</span></p>
                : first.redshift ? <p>Redshift {first.redshift.toFixed(4)} <span className="dim">(too far for the simple distance rule used here)</span></p>
                : <p className="dim">No distance in SIMBAD’s basic record.</p>}
              {m.hits.length > 1 && <p className="dim">Also within {formatAngle(m.radiusDeg * DEG)}: {m.hits.slice(1).map((h) => `${h.name}${h.kind ? ` (${h.kind})` : ''}`).join('; ')}</p>}
              <small>From <a href="https://simbad.cds.unistra.fr/simbad/" target="_blank" rel="noreferrer">SIMBAD</a> (CDS, Strasbourg){mirror ? ', answered by its mirror at the Center for Astrophysics, which may be some weeks behind' : ''}.</small>
              <Badge kind="approximate" note={`Shows the most-written-about catalogue objects within ${formatAngle(m.radiusDeg * DEG)} of the click (about 14 screen pixels), not everything that is there, and the first one is not always the thing you see. ${first.distanceFrom === 'redshift' ? 'The distance is redshift × the speed of light ÷ 70 km/s per megaparsec; the galaxy’s own motion can put it off by a tenth or more.' : ''}`} />
            </>
          )}
        </div>
      )}

      {m.mode === 'ruler' && (
        <div className="measure-result" aria-live="polite">
          {!m.a && <p className="dim">Click or tap two points on the sky.</p>}
          {m.a && !m.b && <p className="dim">Now the second point.</p>}
          {m.a && m.b && sep != null && (
            <>
              <p><b>{formatAngle(sep)}</b> apart <span className="dim">· B lies {(positionAngle(m.a, m.b) / DEG).toFixed(1)}° east of north from A</span></p>
              <label className="check"><span>At a distance of</span><input type="text" inputMode="decimal" value={ly} onChange={(e) => { setLy(e.target.value); setLyFrom(''); }} aria-label="Distance in light-years" size={9} /><span>light-years</span></label>
              {lyFrom && <small>Distance of {lyFrom}.</small>}
              {dist > 0 && <p>that is <b>{formatLength(sizeAtPc(dist / LY_PER_PC, sep))}</b> across.</p>}
              <Badge kind="simplified" note="Size is the width across the line of sight at the one distance entered. It is wrong for anything nearer or farther than that, says nothing about depth, and does not hold at distances where the expansion of space matters (beyond roughly a billion light-years)." />
              <button onClick={() => useMeasure.setState({ a: null, b: null })}>Clear the ruler</button>
            </>
          )}
        </div>
      )}

      <form className="check" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <input value={goto} onChange={(e) => setGoto(e.target.value)} placeholder="Go to: 5h 34m 32s +22° 01′" aria-label="Go to coordinates: right ascension and declination" autoComplete="off" />
        <button type="submit" disabled={!target}>Go</button>
      </form>
      {goto.trim() && !target && <small>Type right ascension then declination, like 05:34:32 +22:00:52, or two numbers in degrees, like 83.63 22.01.</small>}
    </div>
  );
}
