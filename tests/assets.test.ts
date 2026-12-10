import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { raDecToVec } from '../src/core/frames';
import { CMB_APEX_ICRS, CMB_DIPOLE_KM_S, cmbFrameVelocity } from '../src/core/galactic';
import { DEG } from '../src/core/vec';
import { GALAXY_CARDS, STRUCTURES, structureDistanceMpc } from '../src/sky/structures';

describe('outer-tier pictures and labels', () => {
  it('moves a heliocentric velocity to the microwave-background frame', () => {
    expect(cmbFrameVelocity(1000, CMB_APEX_ICRS)).toBeCloseTo(1000 + CMB_DIPOLE_KM_S, 6);
    expect(cmbFrameVelocity(1000, CMB_APEX_ICRS.map((x) => -x) as [number, number, number])).toBeCloseTo(1000 - CMB_DIPOLE_KM_S, 6);
    // The apex lies in Leo/Crater: about RA 168, Dec -7 degrees.
    const apex = raDecToVec(167.94 * DEG, -6.94 * DEG);
    expect(apex[0] * CMB_APEX_ICRS[0] + apex[1] * CMB_APEX_ICRS[1] + apex[2] * CMB_APEX_ICRS[2]).toBeGreaterThan(0.9999);
  });
  it('places the named clusters at sensible distances', () => {
    const d = Object.fromEntries(STRUCTURES.map((s) => [s.name, structureDistanceMpc(s)]));
    expect(d['Virgo Cluster']).toBe(16.5);
    expect(d['Coma Cluster']).toBeGreaterThan(100); expect(d['Coma Cluster']).toBeLessThan(115);
    expect(d['Shapley Supercluster']).toBeGreaterThan(205); expect(d['Shapley Supercluster']).toBeLessThan(230);
    for (const s of STRUCTURES) expect(d[s.name]).toBeGreaterThan(10);
  });
  it('has a catalogue entry and a picture for every galaxy card, and a file for every spacecraft model', () => {
    const local = JSON.parse(readFileSync('public/data/sky/localgroup.json', 'utf8')).galaxies as { name: string; ra: number; dec: number }[];
    for (const c of GALAXY_CARDS) {
      const g = local.find((x) => x.name === c.name);
      expect(g, c.name).toBeTruthy();
      // The picture is centred within a degree and a half of the catalogue position.
      const a = raDecToVec(c.ra * DEG, c.dec * DEG), b = raDecToVec(g!.ra * DEG, g!.dec * DEG);
      expect(Math.acos(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / DEG).toBeLessThan(1.5);
      expect(existsSync(`public/textures/${c.file}`)).toBe(true);
    }
    const models = JSON.parse(readFileSync('public/models/models.json', 'utf8')) as Record<string, { credit: string }>;
    for (const id of ['roman', 'jwst', 'hubble', 'euclid', 'tess', 'chandra', 'gaia', 'iss']) {
      expect(models[id].credit.length).toBeGreaterThan(3);
      expect(existsSync(`public/models/${id}.glb`)).toBe(true);
    }
  });
});

describe('start-up weight', () => {
  it('has a light small copy for every texture listed as having one', async () => {
    const { statSync } = await import('node:fs');
    const { LOW_RES } = await import('../src/scene/lowres.generated');
    expect(LOW_RES.size).toBeGreaterThan(10);
    for (const f of LOW_RES) {
      expect(existsSync(`public/textures/${f}`), f).toBe(true);
      expect(statSync(`public/textures/lo/${f}`).size, f).toBeLessThan(450_000);
    }
    // The pictures on screen first must be among them, or the opening view waits on megabytes.
    for (const f of ['earth_day.jpg', 'earth_night.jpg', 'milkyway.jpg']) expect(LOW_RES.has(f)).toBe(true);
  });
  it('keeps the Roman preview pictures compact', async () => {
    const { statSync, readdirSync } = await import('node:fs');
    for (const f of readdirSync('public/images').filter((x) => x.endsWith('.jpg'))) expect(statSync(`public/images/${f}`).size, f).toBeLessThan(2_000_000);
  });
});
