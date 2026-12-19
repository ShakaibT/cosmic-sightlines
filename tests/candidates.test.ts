import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CANDIDATE_SCHEMA, coverageAt, coverageRank, eclipticOf, readCandidate, readCandidates, REQUIRED_PARAMETERS, REQUIRED_QUALITY, STATUSES, type ScanCoverage } from '../src/gaia/candidates';
import { OBLIQUITY_J2000 } from '../src/core/constants';
import { campbell } from '../src/gaia/orbit';
import { driftAuPerYear, systemAt, type SystemsFile } from '../src/gaia/systems';

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const m = (value: number, error: number) => ({ value, error });
/** Made up for these tests: no such source is claimed to exist or to have a companion. */
const madeUp = () => ({
  sourceId: '1234567890123456789', ra: 10, dec: -20, notes: 'made up for a test',
  crossCheck: { status: 'in_review', checks: [{ what: 'radial velocities', result: 'inconclusive' }] },
  fit: {
    parameters: { period: m(300, 2), eccentricity: m(0.2, 0.05), t_periastron: m(10, 5), a0: m(1.5, 0.1), inclination: m(60, 3), node: m(40, 4), arg_periastron: m(70, 9) },
    quality: { measurements: 400, transits: 45, degreesOfFreedom: 388, chi2: 390, rmsMas: 0.2, orbitsCovered: 6.1 },
  },
});

describe('the candidates file', () => {
  it('ships empty, in the current schema', () => {
    const file = json('public/data/gaia/candidates.json');
    expect(file.schema).toBe(CANDIDATE_SCHEMA);
    expect(file.candidates).toEqual([]);
    expect(readCandidates(file)).toEqual({ candidates: [], problems: [] });
    expect(json('pipeline/candidates.in.json').candidates).toEqual([]);
  });
  it('the written schema and the reader ask for the same things', () => {
    const c = json('public/data/gaia/candidates.schema.json').$defs.candidate;
    expect(c.required).toEqual(['sourceId', 'ra', 'dec', 'fit', 'notes', 'crossCheck']);
    expect(c.properties.fit.properties.parameters.required).toEqual([...REQUIRED_PARAMETERS]);
    expect(c.properties.fit.properties.quality.required).toEqual([...REQUIRED_QUALITY]);
    expect(c.properties.crossCheck.properties.status.enum).toEqual(STATUSES);
    expect(json('public/data/gaia/candidates.schema.json').properties.schema.const).toBe(CANDIDATE_SCHEMA);
  });
  it('reads a minimal entry and works out only what follows from its own numbers', () => {
    const got = readCandidate(madeUp());
    if (typeof got === 'string') throw new Error(got);
    expect(got.kind).toBe('candidate'); expect(got.id).toBe('candidate-1234567890123456789'); expect(got.name).toBe('Candidate 1234567890123456789');
    // The long ID survives exactly, which a number would not.
    expect(got.sourceId).toBe('1234567890123456789');
    expect(got.crossCheck).toEqual({ status: 'in_review', checks: [{ what: 'radial velocities', result: 'inconclusive', note: '' }] });
    // Thiele-Innes constants from the size and angles given.
    const c = campbell(got.fit.thieleInnes);
    expect(c.a).toBeCloseTo(1.5, 9); expect((c.inclination * 180) / Math.PI).toBeCloseTo(60, 8); expect((c.node * 180) / Math.PI).toBeCloseTo(40, 8);
    // Nothing is invented for what the entry does not give.
    expect(got.distancePc).toBeNull(); expect(got.position).toBeNull(); expect(got.transits).toBeNull(); expect(got.starMass).toBeNull(); expect(got.fit.orbitAu).toBeNull();
    expect(got.fit.parameters.companion_mass).toBeUndefined();
    expect(systemAt(got, 0)).toBeNull(); expect(driftAuPerYear(got)).toBeNull();
  });
  it('refuses entries that do not fit, saying why', () => {
    const bad: [string, (e: ReturnType<typeof madeUp>) => unknown][] = [
      ['sourceId', (e) => ({ ...e, sourceId: 1234567890123456789 })],
      ['sourceId', (e) => ({ ...e, sourceId: 'Gaia BH1' })],
      ['ra and dec', (e) => ({ ...e, dec: 95 })],
      ['notes', (e) => { const { notes: _n, ...rest } = e; return rest; }],
      ['crossCheck.status', (e) => ({ ...e, crossCheck: { status: 'confirmed' } })],
      ['cross-check', (e) => ({ ...e, crossCheck: { status: 'supported', checks: [{ what: 'x', result: 'yes' }] } })],
      ['fit.parameters.period', (e) => ({ ...e, fit: { ...e.fit, parameters: { ...e.fit.parameters, period: 300 } } })],
      ['fit.parameters.node', (e) => { const { node: _x, ...rest } = e.fit.parameters; return { ...e, fit: { ...e.fit, parameters: rest } }; }],
      ['eccentricity', (e) => ({ ...e, fit: { ...e.fit, parameters: { ...e.fit.parameters, eccentricity: m(1.2, 0.1) } } })],
      ['fit.quality.rmsMas', (e) => { const { rmsMas: _x, ...rest } = e.fit.quality; return { ...e, fit: { ...e.fit, quality: rest } }; }],
      ['transits.tDays', (e) => ({ ...e, transits: { tDays: 'x' } })],
      ['position', (e) => ({ ...e, position: [1, 2] })],
    ];
    for (const [word, change] of bad) {
      const got = readCandidate(change(madeUp()));
      expect(typeof got, word).toBe('string');
      expect(got as string).toContain(word);
    }
  });
  it('keeps good entries when others fail, and refuses doubles and other schema numbers', () => {
    const got = readCandidates({ schema: 1, candidates: [madeUp(), { sourceId: 'x' }, madeUp()] });
    expect(got.candidates.length).toBe(1);
    expect(got.problems).toEqual(['Entry 2: sourceId must be a string of digits (a Gaia DR4 source ID)', 'Entry 3: source 1234567890123456789 is listed twice']);
    expect(readCandidates({ schema: 2, candidates: [madeUp()] }).candidates).toEqual([]);
    expect(readCandidates('nope').problems.length).toBe(1);
  });
  it('what the pipeline writes for a fitted source is a valid candidate once notes and a status are added', () => {
    // The known systems go through the same fitting code a candidate would, so their entries stand in for one here.
    const systems = (json('public/data/gaia/systems.json') as SystemsFile).systems;
    for (const s of systems) {
      const got = readCandidate({ ...s, notes: '', crossCheck: { status: 'unchecked', checks: [] } });
      if (typeof got === 'string') throw new Error(got);
      expect(got.transits!.tDays.length).toBe(s.fit.quality.transits);
      expect(got.fit.thieleInnes).toEqual(s.fit.thieleInnes);
      expect(got.position).toEqual(s.position);
    }
  });
});

describe('the all-sky map', () => {
  it('turns right ascension and declination into ecliptic longitude and latitude', () => {
    expect(eclipticOf(0, 0).lon).toBeCloseTo(0, 9); expect(eclipticOf(0, 0).lat).toBeCloseTo(0, 9);
    // The north ecliptic pole is at RA 18h, Dec 90 degrees minus the obliquity.
    const tilt = (OBLIQUITY_J2000 * 180) / Math.PI;
    expect(tilt).toBeCloseTo(23.44, 2);
    expect(eclipticOf(270, 90 - tilt).lat).toBeCloseTo(90, 5);
    // The June solstice point: RA 6h on the ecliptic, longitude 90.
    const s = eclipticOf(90, tilt);
    expect(s.lon).toBeCloseTo(90, 5); expect(s.lat).toBeCloseTo(0, 5);
    expect(eclipticOf(180, 0).lon).toBeCloseTo(180, 9);
  });
  const tiny: ScanCoverage = { what: '', source: '', cellDeg: 90, min: 10, max: 80, sources: 8, cells: [[10, 20, 30, 40], [50, 60, null, 80]] };
  it('looks up the cell a place falls in', () => {
    expect(coverageAt(tiny, 0, -90)).toBe(10); expect(coverageAt(tiny, 100, -1)).toBe(20); expect(coverageAt(tiny, 359.9, 89.9)).toBe(80);
    expect(coverageAt(tiny, 360, 90)).toBe(80);
    expect(coverageAt(tiny, 200, 10)).toBeNull();
    expect(coverageRank(tiny, 10)).toBe(0); expect(coverageRank(tiny, 80)).toBeCloseTo(6 / 7, 9);
  });
  it('the shipped coverage map shows Gaia’s scanning pattern', () => {
    const c = json('public/data/gaia/scan-coverage.json') as ScanCoverage;
    expect(c.cells.length * c.cellDeg).toBe(180); expect(c.cells[0].length * c.cellDeg).toBe(360);
    expect(c.cells.flat().every((v) => v !== null && v >= c.min && v <= c.max)).toBe(true);
    const mean = (lat: number) => { const row = c.cells[Math.floor((lat + 90) / c.cellDeg)] as number[]; return row.reduce((a, b) => a + b, 0) / row.length; };
    // Many more crossings in the bands near +-45 degrees ecliptic latitude than along the ecliptic.
    expect(mean(45)).toBeGreaterThan(1.5 * mean(0)); expect(mean(-45)).toBeGreaterThan(1.5 * mean(0));
    expect(mean(45)).toBeGreaterThan(mean(75));
  });
});
