/**
 * All-sky map: every image, the planned survey regions and the reference planes on one flat chart,
 * in equirectangular or Aitoff projection (ICRS; RA increases to the left; centerd on RA 12h).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ICRS_TO_ECLIPTIC, ICRS_TO_GALACTIC, vecToRaDec } from '../core/frames';
import { apply, DEG, normalize, transpose, type Vec3 } from '../core/vec';
import { engine } from '../engine';
import { APP } from '../appMode';
import { selectImage } from '../images/actions';
import { loadSurveys, telescopeInfo, useImages, type SurveyRegion } from '../images/catalog';
import { useApp } from '../state/store';
import { ensurePointing, firstCovered, lastStartedBefore, pointingAt, POINTING_EPOCH_MJD, ttToMjdUtc, usePointing } from '../telescopes/history';
import { ROMAN_FIELD_OF_REGARD } from '../telescopes/pointing';
import { Badge } from './Badge';

const W = 960, H = 480;
/** A survey cell counts as reached when a real Roman pointing lies within this of its center: half the camera's long side plus half a cell. */
const REACHED_DEG = 0.45;
type Projection = 'equirectangular' | 'aitoff';

/** Map (RA, Dec in radians) to canvas pixels. Longitude is measured from RA 12h, positive to the left. */
function project(kind: Projection, ra: number, dec: number): [number, number] {
  let lon = ra - Math.PI;
  lon = ((lon + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  if (kind === 'equirectangular') return [W / 2 - (lon / Math.PI) * (W / 2), H / 2 - (dec / (Math.PI / 2)) * (H / 2)];
  const a = Math.acos(Math.cos(dec) * Math.cos(lon / 2));
  const sinc = a < 1e-9 ? 1 : Math.sin(a) / a;
  const x = (2 * Math.cos(dec) * Math.sin(lon / 2)) / sinc, y = Math.sin(dec) / sinc;
  return [W / 2 - (x / Math.PI) * (W / 2), H / 2 - (y / (Math.PI / 2)) * (H / 2)];
}

/** Draw a path on the sphere, lifting the pen where it wraps round the map edge. */
function path(ctx: CanvasRenderingContext2D, kind: Projection, pts: Vec3[], close = false) {
  ctx.beginPath();
  let prev: [number, number] | null = null;
  const list = close ? [...pts, pts[0]] : pts;
  for (const v of list) {
    const { ra, dec } = vecToRaDec(v);
    const p = project(kind, ra, dec);
    if (!prev || Math.abs(p[0] - prev[0]) > W / 3) ctx.moveTo(p[0], p[1]);
    else ctx.lineTo(p[0], p[1]);
    prev = p;
  }
  ctx.stroke();
}
const circle = (toIcrs: number[] | null, lat = 0): Vec3[] => {
  const pts: Vec3[] = [];
  for (let a = 0; a <= 360; a += 1) {
    const v: Vec3 = [Math.cos(lat) * Math.cos(a * DEG), Math.cos(lat) * Math.sin(a * DEG), Math.sin(lat)];
    pts.push(toIcrs ? apply(toIcrs as never, v) : v);
  }
  return pts;
};
/** Small circle of angular radius `r` (radians) about an axis. */
function capEdge(axis: Vec3, r: number): Vec3[] {
  const z = normalize(axis);
  const x = normalize(Math.abs(z[2]) < 0.9 ? [z[1], -z[0], 0] : [0, z[2], -z[1]]);
  const y: Vec3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const pts: Vec3[] = [];
  for (let a = 0; a <= 360; a += 2) {
    const c = Math.cos(a * DEG) * Math.sin(r), s = Math.sin(a * DEG) * Math.sin(r), k = Math.cos(r);
    pts.push([x[0] * c + y[0] * s + z[0] * k, x[1] * c + y[1] * s + z[1] * k, x[2] * c + y[2] * s + z[2] * k]);
  }
  return pts;
}

export function SkyMap() {
  const open = useApp((s) => s.skyMapOpen);
  const set = useApp((s) => s.set);
  const romanNow = useApp((s) => s.available.roman);
  const images = useImages((s) => s.images);
  const selected = useImages((s) => s.selected);
  const [kind, setKind] = useState<Projection>('aitoff');
  const [showFor, setShowFor] = useState(true);
  const [showDone, setShowDone] = useState(true);
  // Over a hundred names on one map cannot be read: Roman's own are named, the rest on request or one at a time.
  const [showNames, setShowNames] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const log = usePointing((s) => s.logs.roman);
  const [surveys, setSurveys] = useState<SurveyRegion[]>([]);
  const [sky, setSky] = useState<ImageData | null>(null);
  const [tick, setTick] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!open) return;
    void loadSurveys().then((s) => setSurveys(s.surveys));
    ensurePointing('roman');
    // The Milky Way panorama, shrunk once, is the backdrop for both projections.
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 1024; c.height = 512;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0, 1024, 512);
      setSky(g.getImageData(0, 0, 1024, 512));
    };
    img.src = '/textures/lo/milkyway.jpg'; // the map is drawn about 1000 px wide, so the small copy is plenty
    const id = setInterval(() => setTick((t) => t + 1), 2000);
    return () => clearInterval(id);
  }, [open]);

  const backdrop = useMemo(() => {
    if (!sky) return null;
    const out = new ImageData(W, H);
    // Forward-map each source pixel (the source is finer than the map, so no holes are left).
    for (let j = 0; j < 512; j++)
      for (let i = 0; i < 1024; i++) {
        const ra = (0.5 - (i + 0.5) / 1024) * 2 * Math.PI, dec = (0.5 - (j + 0.5) / 512) * Math.PI;
        const [x, y] = project(kind, ra, dec);
        const s = (j * 1024 + i) * 4;
        for (let dy = 0; dy < 2; dy++)
          for (let dx = 0; dx < 2; dx++) {
            const px = Math.floor(x) + dx, py = Math.floor(y) + dy;
            if (px < 0 || py < 0 || px >= W || py >= H) continue;
            const d = (py * W + px) * 4;
            // The panorama is faint; stretch it so the Milky Way band reads as a backdrop.
            for (let k = 0; k < 3; k++) out.data[d + k] = Math.min(255, Math.max(0, sky.data[s + k] - 22) * 1.1);
            out.data[d + 3] = 255;
          }
      }
    return out;
  }, [sky, kind]);

  const marks = useMemo(() => images.map((im) => { const { ra, dec } = vecToRaDec(im.dir); return { im, p: project(kind, ra, dec) }; }), [images, kind]);

  // Per survey, when each planned cell was first reached by a real pointing (worked out once per log).
  const reached = useMemo(() => (log ? surveys.map((s) => firstCovered(log, s.cells, REACHED_DEG)) : null), [log, surveys]);
  const nowS = (ttToMjdUtc(engine.tt) - POINTING_EPOCH_MJD) * 86_400;
  const done = reached?.map((r) => { let n = 0; for (const t of r) if (t && t <= nowS) n++; return n; }) ?? null;
  const upTo = log ? lastStartedBefore(log, ttToMjdUtc(engine.tt)) : -1;

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !open) return;
    ctx.clearRect(0, 0, W, H);
    if (backdrop) ctx.putImageData(backdrop, 0, 0);
    ctx.lineWidth = 1;
    // Graticule every 30 degrees.
    ctx.strokeStyle = 'rgba(140,160,200,0.22)';
    for (let d = -60; d <= 60; d += 30) path(ctx, kind, circle(null, d * DEG));
    for (let r = 0; r < 360; r += 30) { const pts: Vec3[] = []; for (let d = -90; d <= 90; d += 2) pts.push([Math.cos(d * DEG) * Math.cos(r * DEG), Math.cos(d * DEG) * Math.sin(r * DEG), Math.sin(d * DEG)]); path(ctx, kind, pts); }
    const fill = showDone && reached;
    surveys.forEach((s, k) => {
      ctx.fillStyle = s.color;
      // Planned cells are faint; a cell brightens from the date a real pointing first reached it.
      s.cells.forEach(([ra, dec], i) => {
        const [x, y] = project(kind, ra * DEG, dec * DEG);
        const t = fill ? reached[k][i] : 0;
        ctx.globalAlpha = fill ? (t && t <= nowS ? 1 : 0.28) : 0.55;
        ctx.fillRect(x - 1, y - 1, 2.4, 2.4);
      });
      ctx.globalAlpha = 1;
    });
    if (showDone && log) {
      // Every place Roman has really pointed up to the clock's date, and where it is pointed now.
      ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.85;
      for (let i = 0; i <= upTo; i++) { const [x, y] = project(kind, log.ra[i] * DEG, log.dec[i] * DEG); ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6); }
      ctx.globalAlpha = 1;
      const now = pointingAt(log, ttToMjdUtc(engine.tt));
      if (now) {
        const [x, y] = project(kind, now.raDeg * DEG, now.decDeg * DEG);
        ctx.strokeStyle = '#ff5fa2'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x - 11, y); ctx.lineTo(x - 4, y); ctx.moveTo(x + 4, y); ctx.lineTo(x + 11, y); ctx.moveTo(x, y - 11); ctx.lineTo(x, y - 4); ctx.moveTo(x, y + 4); ctx.lineTo(x, y + 11); ctx.stroke();
        ctx.lineWidth = 1;
      }
    }
    ctx.strokeStyle = '#ffd166'; path(ctx, kind, circle(transpose(ICRS_TO_ECLIPTIC)));
    ctx.strokeStyle = '#d58cff'; path(ctx, kind, circle(transpose(ICRS_TO_GALACTIC)));
    if (showFor && romanNow) {
      const toSun = engine.system.graph.relative('sun', 'roman');
      ctx.strokeStyle = '#ff5fa2'; ctx.setLineDash([4, 3]);
      path(ctx, kind, capEdge(toSun, ROMAN_FIELD_OF_REGARD.min * DEG));
      path(ctx, kind, capEdge(toSun, ROMAN_FIELD_OF_REGARD.max * DEG));
      ctx.setLineDash([]);
      const { ra, dec } = vecToRaDec(normalize(toSun));
      const [sx, sy] = project(kind, ra, dec);
      ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(sx, sy, 5, 0, 7); ctx.fill();
      ctx.font = '10px ui-monospace, monospace'; ctx.fillText('Sun', sx + 8, sy + 3);
    }
    // Every picture is a small ring in its telescope's color. Names are drawn only where they have room:
    // the chosen picture and the one under the pointer first, then Roman's, then (when asked for) any other that fits.
    for (const { im, p } of marks) {
      const on = selected === im.id || over === im.id;
      ctx.strokeStyle = im.color; ctx.lineWidth = on ? 2.5 : 1.3; ctx.globalAlpha = on ? 1 : 0.9;
      if (im.wcs && on) path(ctx, kind, im.wcs.outline(4), true);
      ctx.beginPath(); ctx.arc(p[0], p[1], on ? 7 : 3.5, 0, 7); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.font = '12px system-ui, -apple-system, sans-serif'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    const taken: [number, number, number, number][] = [];
    const rank = (im: (typeof marks)[number]['im']) => (im.id === selected ? 0 : im.id === over ? 1 : im.telescope === 'Roman' ? 2 : 3);
    for (const { im, p } of [...marks].sort((a, b) => rank(a.im) - rank(b.im))) {
      const r = rank(im);
      if (r === 3 && !showNames) break;
      const name = im.title.replace(' (coronagraph video)', ''), w = ctx.measureText(name).width;
      // To the right of its ring, or to the left where the right would run off the map.
      const x = p[0] + 10 + w > W - 4 ? p[0] - 10 - w : p[0] + 10, y = p[1];
      const box: [number, number, number, number] = [x - 3, y - 9, x + w + 3, y + 9];
      if (r > 1 && taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
      taken.push(box);
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)'; ctx.strokeText(name, x, y);
      ctx.fillStyle = r < 2 ? '#fff' : im.color; ctx.fillText(name, x, y);
    }
    ctx.textBaseline = 'alphabetic';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, backdrop, kind, surveys, marks, selected, showFor, romanNow, tick, showDone, reached, log, showNames, over]);

  if (!open) return null;
  /** The picture whose ring is under the pointer, if one is near enough. */
  const nearest = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
    const hit = marks.map((m) => ({ m, d: Math.hypot(m.p[0] - x, m.p[1] - y) })).sort((a, b) => a.d - b.d)[0];
    return hit && hit.d < 18 ? hit.m : null;
  };
  const named = marks.find((m) => m.im.id === (over ?? selected))?.im;
  return (
    <div className="panel skymap" role="dialog" aria-label="All-sky map">
      <div className="skymap-head">
        <h2>All-sky map</h2>
        <div className="seg">
          {(['aitoff', 'equirectangular'] as const).map((k) => <button key={k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>{k === 'aitoff' ? 'Aitoff' : 'Equirectangular'}</button>)}
        </div>
        <label><input type="checkbox" checked={showFor} onChange={(e) => setShowFor(e.target.checked)} /> Roman field of regard now</label>
        <label><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Where Roman has pointed so far</label>
        <label><input type="checkbox" checked={showNames} onChange={(e) => setShowNames(e.target.checked)} /> More picture names</label>
        <button className="close" onClick={() => set({ skyMapOpen: false })} aria-label="Close sky map">×</button>
      </div>
      <canvas
        ref={canvas} width={W} height={H}
        onMouseMove={(e) => { const m = nearest(e); setOver(m ? m.im.id : null); }}
        onMouseLeave={() => setOver(null)}
        style={{ cursor: over ? 'pointer' : undefined }}
        onClick={(e) => {
          const m = nearest(e);
          if (m) selectImage(m.im.id);
        }}
      />
      <p className="skymap-named" aria-live="polite">{named ? <><i style={{ background: named.color }} /><b>{named.title}</b> · {telescopeInfo(named.telescope).label}</> : <span className="dim">{images.length} pictures, one ring each, colored by telescope. {APP ? 'Tap a ring for its name.' : 'Point at a ring for its name; click to choose it.'}</span>}</p>
      <ul className="legend row">
        <li><i style={{ background: '#ffd166' }} />Ecliptic</li>
        <li><i style={{ background: '#d58cff' }} />Galactic plane</li>
        <li><i style={{ background: '#ff5fa2' }} />54° and 126° from the Sun</li>
        {surveys.map((s, k) => <li key={s.key}><i style={{ background: s.color }} />{s.name} (~{s.approxAreaSqDeg.toLocaleString()} sq deg{showDone && done ? `; ${done[k].toLocaleString()} of ${s.cells.length.toLocaleString()} cells reached` : ''})</li>)}
        {showDone && log && <li><i style={{ background: '#ffffff' }} />Roman’s real pointings up to the clock’s date ({(upTo + 1).toLocaleString()} of {log.n.toLocaleString()})</li>}
        {showDone && log && <li><i style={{ background: '#ff5fa2' }} />Cross: pointed there now</li>}
      </ul>
      <div className="badges">
        <Badge kind="approximate" note="Survey regions are simulated plans from STScI’s roman_notebooks, binned to half-degree cells; they are not executed observations or exact footprints. A picture’s outline is to scale and tiny at this size, so each is marked by a ring." />
        {showDone && log && <Badge kind="approximate" note={`White dots are real: every Roman pointing in the public archive (MAST) up to the clock’s date, log fetched ${log.meta.fetchedUtc.slice(0, 10)}. A planned survey cell brightens once any real pointing lies within ${REACHED_DEG}° of its center. That exposure may belong to another program (so far the program titles in Roman’s log are checkout, calibration and early demonstration work), may be in a different filter, and one exposure is far less than the survey plans for that spot. Run the clock to watch the dots accumulate.`} />}
      </div>
    </div>
  );
}
