/**
 * All-sky map: every image, the planned survey regions and the reference planes on one flat chart,
 * in equirectangular or Aitoff projection (ICRS; RA increases to the left; centred on RA 12h).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ICRS_TO_ECLIPTIC, ICRS_TO_GALACTIC, vecToRaDec } from '../core/frames';
import { apply, DEG, normalize, transpose, type Vec3 } from '../core/vec';
import { engine } from '../engine';
import { selectImage } from '../images/actions';
import { loadSurveys, useImages, type SurveyRegion } from '../images/catalog';
import { useApp } from '../state/store';
import { ROMAN_FIELD_OF_REGARD } from '../telescopes/pointing';
import { Badge } from './Badge';

const W = 960, H = 480;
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
  const [surveys, setSurveys] = useState<SurveyRegion[]>([]);
  const [sky, setSky] = useState<ImageData | null>(null);
  const [tick, setTick] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!open) return;
    void loadSurveys().then((s) => setSurveys(s.surveys));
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
    for (const s of surveys) {
      ctx.fillStyle = s.color;
      ctx.globalAlpha = 0.55;
      for (const [ra, dec] of s.cells) { const [x, y] = project(kind, ra * DEG, dec * DEG); ctx.fillRect(x - 1, y - 1, 2.4, 2.4); }
      ctx.globalAlpha = 1;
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
    ctx.font = '11px ui-monospace, monospace';
    for (const { im, p } of marks) {
      ctx.strokeStyle = im.color; ctx.fillStyle = im.color; ctx.lineWidth = selected === im.id ? 2.5 : 1.5;
      if (im.wcs) path(ctx, kind, im.wcs.outline(4), true);
      ctx.beginPath(); ctx.arc(p[0], p[1], selected === im.id ? 7 : 5, 0, 7); ctx.stroke();
      ctx.fillText(im.title.replace(' (coronagraph video)', ''), p[0] + 9, p[1] - 6);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, backdrop, kind, surveys, marks, selected, showFor, romanNow, tick]);

  if (!open) return null;
  return (
    <div className="panel skymap" role="dialog" aria-label="All-sky map">
      <div className="skymap-head">
        <h2>All-sky map</h2>
        <div className="seg">
          {(['aitoff', 'equirectangular'] as const).map((k) => <button key={k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>{k === 'aitoff' ? 'Aitoff' : 'Equirectangular'}</button>)}
        </div>
        <label><input type="checkbox" checked={showFor} onChange={(e) => setShowFor(e.target.checked)} /> Roman field of regard now</label>
        <button className="close" onClick={() => set({ skyMapOpen: false })} aria-label="Close sky map">×</button>
      </div>
      <canvas
        ref={canvas} width={W} height={H}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
          const hit = marks.map((m) => ({ m, d: Math.hypot(m.p[0] - x, m.p[1] - y) })).sort((a, b) => a.d - b.d)[0];
          if (hit && hit.d < 18) selectImage(hit.m.im.id);
        }}
      />
      <ul className="legend row">
        <li><i style={{ background: '#ffd166' }} />Ecliptic</li>
        <li><i style={{ background: '#d58cff' }} />Galactic plane</li>
        <li><i style={{ background: '#ff5fa2' }} />54° and 126° from the Sun</li>
        {surveys.map((s) => <li key={s.key}><i style={{ background: s.color }} />{s.name} (~{s.approxAreaSqDeg.toLocaleString()} sq deg)</li>)}
      </ul>
      <div className="badges">
        <Badge kind="approximate" note="Survey regions are simulated plans from STScI’s roman_notebooks, binned to half-degree cells; they are not executed observations or exact footprints. Image outlines are to scale and tiny at this size, so each also gets a ring. Click a ring to select the image." />
      </div>
    </div>
  );
}
