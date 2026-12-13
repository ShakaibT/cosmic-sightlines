import { describe, expect, it } from 'vitest';
import { decodeView, encodeView, packLayers, unpackLayers, type ViewLink } from '../src/state/permalink';

describe('view links', () => {
  it('round-trips every field', () => {
    const v: ViewLink = {
      utcMs: Date.UTC(2027, 2, 1, 12, 30, 15), paused: true, focus: 'earth', mode: 'look', distKm: 40000, azDeg: -123.456789, elDeg: 20.25,
      fovDeg: 0.0125, eyeKm: [12345.678, -9876.5, 0.25], image: 'orion-nebula', compare: { with: 'hubble-orion', split: 0.375 }, survey: 'twomass', clearView: true, layersChanged: [0, 3, 32],
    };
    expect(decodeView(encodeView(v))).toEqual(v);
    expect(decodeView('#' + encodeView(v))).toEqual(v);
  });

  it('carries far-future and far-past times as TT days', () => {
    const v = decodeView(encodeView({ ttDays: -3.6525e11 }))!;
    expect(v.ttDays).toBe(-3.6525e11);
    expect(v.utcMs).toBeUndefined();
  });

  it('keeps distances from a metre to tens of gigaparsecs to 7 figures', () => {
    for (const d of [0.001, 6371.5, 1.4959787e8, 1.8514e24]) expect(decodeView(encodeView({ distKm: d }))!.distKm).toBeCloseTo(d, -Math.floor(Math.log10(d)) + 5);
  });

  it('carries a tour and its step', () => {
    expect(decodeView(encodeView({ tour: { id: 'image:orion-nebula', step: 3 } }))!.tour).toEqual({ id: 'image:orion-nebula', step: 3 });
  });

  it('writes a readable address', () => {
    const s = encodeView({ utcMs: Date.UTC(2027, 0, 2, 3, 4, 5), focus: 'saturn', distKm: 366000 });
    expect(s).toBe('v=1&t=2027-01-02T03:04:05Z&f=saturn&d=366000');
  });

  it('is not a view link without the version, or when empty or oversized', () => {
    expect(decodeView('')).toBeNull();
    expect(decodeView('#')).toBeNull();
    expect(decodeView('#section-2')).toBeNull();
    expect(decodeView('#f=earth&d=1000')).toBeNull();
    expect(decodeView('#v=2&f=earth')).toBeNull();
    expect(decodeView('#v=1&f=' + 'a'.repeat(2000))).toBeNull();
  });

  it('drops malformed and out-of-range fields but keeps the rest', () => {
    const v = decodeView('#v=1&f=<script>alert(1)</script>&d=NaN&az=1e999&el=95&fov=-3&eye=1,2&img=../../etc/passwd&sv=dss&t=yesterday&ly=!!&tour=x.y&m=sideways&p=1&cv=yes')!;
    expect(v).toEqual({ survey: 'dss', layersChanged: [] });
    expect(decodeView('#v=1&d=0x10&az=45')!).toEqual({ azDeg: 45 });
    expect(decodeView('#v=1&f=__proto__&d=5000')!.focus).toBe('__proto__'); // syntactically an id; rejected later because no such body exists
  });

  it('packs layer differences as a bit mask', () => {
    expect(unpackLayers(packLayers([]))).toEqual([]);
    expect(unpackLayers(packLayers([0]))).toEqual([0]);
    expect(unpackLayers(packLayers([5, 1, 33, 40]))).toEqual([1, 5, 33, 40]);
    expect(unpackLayers('NOT-VALID')).toEqual([]);
  });
});

describe('a planetary system in a link', () => {
  it('is carried by the star’s name and stands in for the focus', () => {
    const link = encodeView({ system: "Barnard's star", focus: 'exo', distKm: 2.5e7 });
    expect(link).toContain('sys=Barnard');
    expect(link).not.toContain('f=exo');
    const back = decodeView(link)!;
    expect(back.system).toBe("Barnard's star");
    expect(back.focus).toBeUndefined();
    expect(back.distKm).toBe(2.5e7);
    expect(decodeView(encodeView({ system: 'TRAPPIST-1' }))?.system).toBe('TRAPPIST-1');
    expect(decodeView(encodeView({ system: 'WD 1856+534' }))?.system).toBe('WD 1856+534');
  });
  it('refuses a name that could not be a star’s', () => {
    expect(decodeView('sys=%3Cscript%3E')?.system).toBeUndefined();
    expect(decodeView(`sys=${'a'.repeat(41)}`)?.system).toBeUndefined();
    expect(decodeView('f=earth')?.system).toBeUndefined();
  });
});
