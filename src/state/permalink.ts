/**
 * A view of the simulation written as the part of a web address after "#", and read back.
 * Pure text handling: nothing here touches the engine, so it can be tested on its own.
 * The fragment never leaves the browser (it is not sent to the server).
 *
 * Format, version 1 (every field except v is optional):
 *   v=1  t=2027-03-01T12:00:00Z | tt=<TT days since J2000>   p=0 (clock stopped)
 *   f=<focus id>  m=look  d=<km>  az=<deg>  el=<deg>  fov=<deg>
 *   eye=<x>,<y>,<z> (km from the focus; the camera was pinned there, looking out)
 *   img=<image id>  cmp=<image id compared with img>,<divider position 0-1>  sv=<survey id>  cv=1 (clear view)  ly=<layers that differ from the defaults>
 *   tour=<tour id>.<step>
 *   lu=<size line-up: a preset's name, or ids with commas between>  lus=<step of the walk>
 */
import { decodeLineup, encodeLineup } from '../sky/sizes';

export const LINK_VERSION = 1;
const MAX_LENGTH = 700;
const ID = /^[A-Za-z0-9:_.-]{1,64}$/;

export interface ViewLink {
  /** Simulation time: a UTC instant, or TT days since J2000 for dates outside the civil calendar. */
  utcMs?: number;
  ttDays?: number;
  paused?: boolean;
  focus?: string;
  /** The star whose planetary system is open, by its name in the Exoplanet Archive. It stands in for `focus`. */
  system?: string;
  mode?: 'orbit' | 'look';
  distKm?: number;
  azDeg?: number;
  elDeg?: number;
  fovDeg?: number;
  eyeKm?: [number, number, number];
  image?: string;
  /** The image `image` is being compared with, and where the divider stands (fraction of the width from the left). */
  compare?: { with: string; split: number };
  survey?: string;
  clearView?: boolean;
  /** Indices (into the layer list, in its declared order) of layers that differ from their defaults. */
  layersChanged?: number[];
  tour?: { id: string; step: number };
  /** The size line-up: what stands in the row, and the step of the walk the view is on (none: the whole row). It stands in for `focus`. */
  lineup?: { ids: string[]; step?: number };
}

const num = (x: number, digits = 7): string => String(Number(x.toPrecision(digits)));

/** Layer differences as a base-36 bit mask. New layers must be appended to the list to keep old links valid. */
export function packLayers(changed: number[]): string {
  let mask = 0n;
  for (const i of changed) if (Number.isInteger(i) && i >= 0 && i < 256) mask |= 1n << BigInt(i);
  return mask.toString(36);
}
export function unpackLayers(text: string): number[] {
  if (!/^[0-9a-z]{1,50}$/.test(text)) return [];
  let mask = 0n;
  for (const ch of text) mask = mask * 36n + BigInt(parseInt(ch, 36));
  const out: number[] = [];
  for (let i = 0; mask > 0n && i < 256; i++, mask >>= 1n) if (mask & 1n) out.push(i);
  return out;
}

export function encodeView(v: ViewLink): string {
  const p: [string, string][] = [['v', String(LINK_VERSION)]];
  if (v.utcMs !== undefined) p.push(['t', new Date(Math.round(v.utcMs / 1000) * 1000).toISOString().replace('.000Z', 'Z')]);
  else if (v.ttDays !== undefined) p.push(['tt', num(v.ttDays, 12)]);
  if (v.paused) p.push(['p', '0']);
  if (v.tour) p.push(['tour', `${v.tour.id}.${v.tour.step}`]);
  if (v.lineup) { p.push(['lu', encodeLineup(v.lineup.ids)]); if (v.lineup.step !== undefined) p.push(['lus', String(v.lineup.step)]); }
  else if (v.system) p.push(['sys', v.system]);
  else if (v.focus) p.push(['f', v.focus]);
  if (v.mode === 'look') p.push(['m', 'look']);
  if (v.distKm !== undefined) p.push(['d', num(v.distKm)]);
  if (v.azDeg !== undefined) p.push(['az', num(v.azDeg, 9)]);
  if (v.elDeg !== undefined) p.push(['el', num(v.elDeg, 9)]);
  if (v.fovDeg !== undefined) p.push(['fov', num(v.fovDeg, 6)]);
  if (v.eyeKm) p.push(['eye', v.eyeKm.map((x) => num(x, 10)).join(',')]);
  if (v.image) p.push(['img', v.image]);
  if (v.image && v.compare) p.push(['cmp', `${v.compare.with},${num(v.compare.split, 3)}`]);
  if (v.survey) p.push(['sv', v.survey]);
  if (v.clearView) p.push(['cv', '1']);
  if (v.layersChanged?.length) p.push(['ly', packLayers(v.layersChanged)]);
  // Kept readable on purpose: ":" and "," are allowed in a fragment as they are.
  return p.map(([k, val]) => `${k}=${encodeURIComponent(val).replace(/%3A/g, ':').replace(/%2C/g, ',')}`).join('&');
}

const finite = (s: string | null, lo: number, hi: number): number | undefined => {
  if (s === null || !/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s)) return undefined;
  const x = Number(s);
  return Number.isFinite(x) && x >= lo && x <= hi ? x : undefined;
};
const id = (s: string | null): string | undefined => (s !== null && ID.test(s) ? s : undefined);

/**
 * Read a fragment ("#v=1&..." or without the "#"). Returns null if it is not a view link at all.
 * Anything malformed or out of range is dropped field by field, so a damaged link still opens the
 * parts that make sense. Whether the ids name real things is checked when the view is applied.
 */
export function decodeView(hash: string): ViewLink | null {
  const text = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!text || text.length > MAX_LENGTH) return null;
  let q: URLSearchParams;
  try { q = new URLSearchParams(text); } catch { return null; }
  if (q.get('v') !== String(LINK_VERSION)) return null;
  const v: ViewLink = {};
  const t = q.get('t');
  if (t && /^[+-]?\d{4,6}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z$/.test(t)) {
    const ms = Date.parse(t);
    if (Number.isFinite(ms)) v.utcMs = ms;
  }
  if (v.utcMs === undefined) {
    const tt = finite(q.get('tt'), -2e12, 2e12);
    if (tt !== undefined) v.ttDays = tt;
  }
  if (q.get('p') === '0') v.paused = true;
  const tour = q.get('tour')?.match(/^([A-Za-z0-9:_-]{1,64})\.(\d{1,2})$/);
  if (tour) v.tour = { id: tour[1], step: Number(tour[2]) };
  v.focus = id(q.get('f'));
  const sys = q.get('sys');
  if (sys !== null && /^[A-Za-z0-9 .+'()*-]{1,40}$/.test(sys)) { v.system = sys; v.focus = undefined; }
  const lu = q.get('lu'), row = lu === null ? null : decodeLineup(lu);
  if (row) {
    const step = q.get('lus');
    v.lineup = { ids: row, ...(step !== null && /^\d{1,2}$/.test(step) ? { step: Number(step) } : {}) };
    v.focus = undefined; v.system = undefined;
  }
  if (q.get('m') === 'look') v.mode = 'look';
  v.distKm = finite(q.get('d'), 1e-6, 1e25);
  v.azDeg = finite(q.get('az'), -360, 360);
  v.elDeg = finite(q.get('el'), -89, 89);
  v.fovDeg = finite(q.get('fov'), 1e-3, 120);
  const eye = q.get('eye')?.split(',').map((s) => finite(s, -1e25, 1e25));
  if (eye?.length === 3 && eye.every((x) => x !== undefined)) v.eyeKm = eye as [number, number, number];
  v.image = id(q.get('img'));
  const cmp = q.get('cmp')?.split(',');
  if (cmp?.length === 2 && id(cmp[0]) && finite(cmp[1], 0, 1) !== undefined) v.compare = { with: cmp[0], split: finite(cmp[1], 0, 1)! };
  v.survey = id(q.get('sv'));
  if (q.get('cv') === '1') v.clearView = true;
  const ly = q.get('ly');
  if (ly) v.layersChanged = unpackLayers(ly);
  for (const k of Object.keys(v) as (keyof ViewLink)[]) if (v[k] === undefined) delete v[k];
  return v;
}
