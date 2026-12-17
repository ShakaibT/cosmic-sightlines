import { describe, expect, it } from 'vitest';
import { R_SUN_KM } from '../src/core/constants';
import { decodeView, encodeView } from '../src/state/permalink';
import {
  between, CATALOGUE, companionsOf, compareWords, count, decodeLineup, encodeLineup, fitDistance, footprint, GAP, HOST, LADDER, MAX_LINEUP,
  ordered, PRESETS, rowOf, sized, sizeLine, spanAlong, spanOf, widthWords, type HostLookup,
} from '../src/sky/sizes';
import { SMALL, STARS } from '../src/sky/sizes.data';

const get = (id: string) => sized(id)!;
const FOV = (45 * Math.PI) / 180;

describe('what can be lined up', () => {
  it('gives every thing one id, a name, a positive width and a source', () => {
    expect(new Set(CATALOGUE.map((c) => c.id)).size).toBe(CATALOGUE.length);
    for (const c of CATALOGUE) {
      expect(c.widthKm, c.id).toBeGreaterThan(0);
      expect(c.label.length, c.id).toBeGreaterThan(0);
      expect(c.source.length, c.id).toBeGreaterThan(5);
    }
  });
  it('uses the radii the rest of the site uses', () => {
    expect(get('earth').widthKm).toBeCloseTo(12756.2, 1);
    expect(get('sun').widthKm).toBe(2 * R_SUN_KM);
    expect(get('moon').widthKm).toBeCloseTo(3474.8, 1);
    expect(get('hubble').widthKm).toBeCloseTo(0.0132, 6);
    expect(get('iss').widthKm).toBeCloseTo(0.109, 6);
  });
  it('keeps each star’s published radius inside its own range', () => {
    for (const s of STARS) if (s.rangeSuns) { expect(s.rangeSuns[0], s.id).toBeLessThan(s.radiusSuns); expect(s.rangeSuns[1], s.id).toBeGreaterThan(s.radiusSuns); }
    expect(get('vycma').rangeKm![1]).toBeCloseTo(2 * 1540 * R_SUN_KM, 0);
  });
  it('adds no small body the site already has a radius for', () => {
    const builtIn = new Set(CATALOGUE.filter((c) => c.draw !== 'plain' || !c.source.includes('Small-Body')).map((c) => c.id));
    for (const s of SMALL) expect(CATALOGUE.filter((c) => c.id === s.id).length, s.id).toBe(1);
    expect(builtIn.has('ceres')).toBe(true);
  });
  it('sizes the star of another planetary system from the archive’s radius', () => {
    const hosts: HostLookup = (name) => (name === 'TRAPPIST-1' ? [2566, 0.1192] : name === 'Nowhere' ? [5000, null] : null);
    const t = sized(`${HOST}TRAPPIST-1`, hosts)!;
    expect(t.widthKm).toBeCloseTo(2 * 0.1192 * R_SUN_KM, 3);
    expect(t.draw).toBe('disc');
    expect(sized(`${HOST}Nowhere`, hosts)).toBeNull();
    expect(sized(`${HOST}TRAPPIST-1`)).toBeNull();
  });
  it('orders a row smallest first, each thing once, and drops what has no size', () => {
    expect(ordered(['sun', 'earth', 'nothing', 'earth', 'hubble']).map((t) => t.id)).toEqual(['hubble', 'earth', 'sun']);
    expect(ordered(CATALOGUE.map((c) => c.id)).length).toBe(MAX_LINEUP);
  });
  it('has a ladder and presets made only of real things, the ladder climbing all the way', () => {
    for (const p of PRESETS) for (const id of p.ids) expect(sized(id), `${p.id}: ${id}`).not.toBeNull();
    const w = LADDER.map((id) => get(id).widthKm);
    for (let i = 1; i < w.length; i++) expect(w[i], LADDER[i]).toBeGreaterThan(w[i - 1] * 1.5);
    expect(LADDER[0]).toBe('hubble');
  });
  it('compares each kind of thing with something familiar', () => {
    expect(companionsOf('mars')).toEqual(['mars', 'earth']);
    expect(companionsOf('sun')).toContain('earth');
    expect(companionsOf('roman')).toEqual(['roman', 'hubble', 'iss']);
    expect(companionsOf('host:TRAPPIST-1')).toEqual(['sun', 'host:TRAPPIST-1']);
    expect(companionsOf('sel2')).toEqual([]);
    for (const c of CATALOGUE) expect(companionsOf(c.id).length, c.id).toBeGreaterThan(1);
  });
});

describe('where each thing stands', () => {
  const widths = LADDER.map((id) => footprint(get(id))), row = rowOf(widths);
  it('never lets neighbours touch, and sets the gap by both their sizes', () => {
    for (let i = 1; i < widths.length; i++) {
      expect(row.left[i] - row.right[i - 1]).toBeCloseTo(GAP * Math.sqrt(widths[i] * widths[i - 1]), 6);
      expect(row.centre[i]).toBeCloseTo((row.left[i] + row.right[i]) / 2, 6);
    }
    expect(row.left[0]).toBe(0);
  });
  it('shows a newcomer beside the one before it, and everything when asked', () => {
    expect(spanOf(row, widths, 3)).toEqual({ left: row.left[2], right: row.right[3], tall: widths[3] });
    expect(spanOf(row, widths, null)).toEqual({ left: 0, right: row.right[widths.length - 1], tall: widths[widths.length - 1] });
    const alone = spanOf(row, widths, 0);
    expect(alone.left).toBeLessThan(0);
    expect(alone.right).toBeGreaterThan(widths[0]);
    expect(spanOf(row, widths, 99)).toEqual(spanOf(row, widths, widths.length - 1));
  });
  it('moves between two views without losing what both hold', () => {
    const a = spanOf(row, widths, 6), b = spanOf(row, widths, 7);
    expect(between(a, b, 0)).toEqual(a);
    const end = between(a, b, 1);
    expect(end.left).toBeCloseTo(b.left, 3);
    expect(end.right).toBeCloseTo(b.right, 3);
    let last = a.right - a.left;
    for (let u = 0.1; u < 1; u += 0.1) {
      const s = between(a, b, u), w = s.right - s.left;
      // Thing 6 is in both views and stays inside all the way.
      expect(s.left).toBeLessThanOrEqual(row.left[6] + 1e-6);
      expect(s.right).toBeGreaterThanOrEqual(row.right[6] - 1e-6);
      expect(w).toBeGreaterThan(last);
      last = w;
    }
    // Half-way, the width has grown by the square root of the whole ratio: equal ratios in equal times.
    const half = between(a, b, 0.5);
    expect((half.right - half.left) / (a.right - a.left)).toBeCloseTo(Math.sqrt((b.right - b.left) / (a.right - a.left)), 6);
    expect(between(a, a, 0.5)).toEqual(a);
  });
  it('walks the row through whole steps and between them', () => {
    expect(spanAlong(row, widths, 4)).toEqual(spanOf(row, widths, 4));
    const mid = spanAlong(row, widths, 4.5), a = spanOf(row, widths, 4), b = spanOf(row, widths, 5);
    expect(mid.right).toBeGreaterThan(a.right);
    expect(mid.right).toBeLessThan(b.right);
    expect(spanAlong(row, widths, -3)).toEqual(spanOf(row, widths, 0));
    expect(spanAlong(row, widths, 99)).toEqual(spanOf(row, widths, widths.length - 1));
  });
  it('fits every step and every preset on a phone and on a desktop, clear of the panels', () => {
    const shapes: [string, number, number, number][] = [['desktop', 1440 / 860, 0.6, 0.75], ['phone', 390 / 844, 0.94, 0.5], ['tall video', 9 / 16, 0.88, 0.48]];
    const t = Math.tan(FOV / 2);
    for (const [name, aspect, wide, high] of shapes) {
      for (const p of PRESETS) {
        const w = ordered(p.ids).map(footprint), r = rowOf(w);
        for (const step of [null, ...w.map((_, i) => i)]) {
          const span = spanOf(r, w, step), d = fitDistance(span, aspect, FOV, wide, high);
          // The free part of the view, at the row's distance.
          expect(span.right - span.left, `${name} ${p.id} ${step}`).toBeLessThanOrEqual(2 * d * t * aspect * wide);
          // A ball is nearer than its centre, so it looks a little larger than its width at the row's distance.
          const radius = span.tall / 2;
          expect(Math.asin(radius / d), `${name} ${p.id} ${step}`).toBeLessThan(Math.atan(t * high));
        }
      }
    }
  });
});

describe('the comparison in words', () => {
  it('says counts the way a person would', () => {
    expect(count(3.66)).toBe('3.7');
    expect(count(109.08)).toBe('109');
    expect(count(1298000)).toBe('1.3 million');
    expect(count(12345)).toBe('12,300');
    expect(count(2.6e9)).toBe('2.6 billion');
    expect(count(4.2e22)).toBe('4.2 × 10^22');
  });
  it('gives widths in a fitting unit', () => {
    expect(widthWords(0.0132)).toBe('13.2 m');
    expect(widthWords(12756.2)).toBe('12,756 km');
    expect(widthWords(939.4)).toBe('939.4 km');
    expect(widthWords(1391400)).toBe('1.39 million km');
    expect(widthWords(1.98e9)).toBe('1.98 billion km');
  });
  it('compares Earth with the Sun, Hubble with the station, and the Sun with the largest star', () => {
    expect(compareWords(get('sun'), get('earth'))).toBe('The Sun is 109 times as wide as Earth, and 1.3 million times its volume.');
    expect(compareWords(get('earth'), get('sun'))).toBe(compareWords(get('sun'), get('earth')));
    // Not round: no volume is claimed.
    expect(compareWords(get('iss'), get('hubble'))).toBe('The ISS is 8.3 times as wide as Hubble.');
    expect(compareWords(get('vycma'), get('sun'))).toBe('VY Canis Majoris is between 1,300 and 1,540 times as wide as the Sun, and between 2.2 billion and 3.7 billion times its volume.');
    expect(compareWords(get('voyager1'), get('voyager2'))).toMatch(/same width/);
  });
  it('gives a star in Suns, with its range, and anything else in metres or kilometres', () => {
    expect(sizeLine(get('betelgeuse'))).toBe('702 to 880 × the Sun’s width');
    expect(sizeLine(get('sirius'))).toBe('1.7 × the Sun’s width');
    expect(sizeLine(get('hubble'))).toBe('13.2 m long');
    expect(sizeLine(get('sun'))).toBe('1.39 million km across');
  });
});

describe('the line-up in a link', () => {
  it('writes a preset by name and anything else by its ids', () => {
    expect(encodeLineup(LADDER)).toBe('ladder');
    expect(encodeLineup(['sun', 'earth'])).toBe('earth-sun');
    expect(encodeLineup(['mars', 'earth'])).toBe('mars,earth');
    expect(decodeLineup('ladder')).toEqual(LADDER);
    expect(decodeLineup('mars,earth,mars')).toEqual(['mars', 'earth']);
    expect(decodeLineup('sun,host:TRAPPIST-1')).toEqual(['sun', 'host:TRAPPIST-1']);
    expect(decodeLineup('<script>')).toBeNull();
  });
  it('survives the trip through a view link, with the step of the walk', () => {
    const link = encodeView({ lineup: { ids: ['sun', 'host:Proxima Cen'], step: 1 }, focus: 'earth' });
    expect(link).toContain('lu=sun,host:Proxima%20Cen');
    expect(link).not.toContain('f=earth');
    expect(decodeView(link)).toEqual({ lineup: { ids: ['sun', 'host:Proxima Cen'], step: 1 } });
    expect(decodeView(encodeView({ lineup: { ids: LADDER } }))).toEqual({ lineup: { ids: LADDER } });
    expect(decodeView('v=1&lu=%00&f=mars')).toEqual({ focus: 'mars' });
  });
});
