import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module shared with the Node scripts
import { describeChange, filesWorthKeeping, imagePageIds, imagePageInfo, report, sameData, unknownImageIds, withoutStamps } from '../scripts/lib/refresh.mjs';

const A = '01M8PTXZE1G93VD0VKC93WE705', B = '01M8PM9JKER78TDVV13JWZ9ATC', C = '01ZZZZZZZZZZZZZZZZZZZZZZZZ';

describe('automatic data refresh: telling a real change from a new date stamp', () => {
  it('treats files that differ only in fetchedUtc, at any depth, as the same', () => {
    const before = JSON.stringify({ fetchedUtc: '2026-12-10', rows: 3, inner: { fetchedUtc: 'x', v: [1, 2] } });
    const after = JSON.stringify({ fetchedUtc: '2026-12-12', rows: 3, inner: { fetchedUtc: 'y', v: [1, 2] } });
    expect(sameData(before, after)).toBe(true);
    expect(sameData(before, after.replace('"rows":3', '"rows":4'))).toBe(false);
  });
  it('does not call broken JSON the same as anything but itself', () => {
    expect(withoutStamps('{oops')).toBeNull();
    expect(sameData('{oops', '{oops!')).toBe(false);
    expect(sameData('{oops', '{oops')).toBe(true);
  });
  it('keeps a header whose binary file changed, and drops one whose data and binary did not', () => {
    const stamp = (d: string, rows = 1) => JSON.stringify({ fetchedUtc: d, rows });
    const keep = filesWorthKeeping([
      { path: 'ephem/roman.json', before: stamp('a'), after: stamp('b') },
      { path: 'ephem/roman.bin', before: null, after: null },
      { path: 'ephem/jwst.json', before: stamp('a'), after: stamp('b') },
      { path: 'ephem/gaia.json', before: stamp('a'), after: stamp('b', 2) },
      { path: 'ephem/new.json', before: null, after: stamp('b') },
    ]);
    expect(keep).toEqual(['ephem/roman.json', 'ephem/roman.bin', 'ephem/gaia.json', 'ephem/new.json']);
  });
});

describe('automatic data refresh: describing a change', () => {
  it('lists changed single values with old and new, skipping the stamp', () => {
    const lines = describeChange(
      JSON.stringify({ fetchedUtc: 'a', pointings: 3366, note: 'same', sets: { hubble: { EPOCH: '2026-12-09' } }, names: ['a'] }),
      JSON.stringify({ fetchedUtc: 'b', pointings: 3401, note: 'same', sets: { hubble: { EPOCH: '2026-12-12' } }, names: ['a', 'b'] }),
    );
    expect(lines).toEqual(['pointings: 3366 → 3401', 'sets.hubble.EPOCH: 2026-12-09 → 2026-12-12', 'names: 1 → 2 entries']);
  });
  it('cuts a long list of differences short and says how many were left out', () => {
    const o = (n: number) => JSON.stringify(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, i + n])));
    const lines = describeChange(o(0), o(1), 5);
    expect(lines).toHaveLength(6);
    expect(lines[5]).toBe('and 15 more values');
  });
});

describe('automatic data refresh: new Roman pictures', () => {
  const listing = `<a href="/contents/media/images/${A}">Orion</a> <a href='/contents/media/images/${B}'>LMC</a> <a href="/contents/media/images/${A}">again</a> <a href="/contents/media/images/short">no</a>`;
  it('reads each image page link once, in page order', () => {
    expect(imagePageIds(listing)).toEqual([A, B]);
  });
  it('reports only pages the app does not have', () => {
    expect(unknownImageIds([listing, `<a href="/contents/media/images/${C}">new</a>`], [A, B])).toEqual([C]);
    expect(unknownImageIds([listing], [A, B])).toEqual([]);
  });
  it('names the telescope only from the Fast Facts, never from the site menu', () => {
    const menu = '<a href="/roman">Nancy Grace Roman Space Telescope</a>';
    const facts = (text: string) => `<dt id="ffDataDescription">Data Description</dt><dd>${text}</dd><dt id="ffColorInfo">Color Info</dt>`;
    expect(imagePageInfo(`<title>Orion Nebula | STScI</title>${menu}${facts('Acquired by the Wide Field Instrument on the Nancy Grace Roman Space Telescope.')}`)).toEqual({ title: 'Orion Nebula', roman: true });
    expect(imagePageInfo(`<title>Whirlpool | STScI</title>${menu}${facts('Hubble data from proposal 10452.')}`)).toEqual({ title: 'Whirlpool', roman: false });
    expect(imagePageInfo(`<title>Mystery | STScI</title>${menu}`)).toEqual({ title: 'Mystery', roman: null });
  });
});

describe('automatic data refresh: the report', () => {
  it('says there is nothing to review when nothing changed, failed or appeared', () => {
    const text = report({ when: '2026-12-12', sources: [{ name: 'Orbit elements', what: 'CelesTrak', status: 'same', files: [] }], images: { found: [] } });
    expect(text).toContain('Nothing to review.');
    expect(text).toContain('- Orbit elements (CelesTrak)');
  });
  it('lists changes, failures and new pictures, and never calls an unreadable page a Roman picture', () => {
    const text = report({
      when: '2026-12-12',
      sources: [
        { name: 'Pointing', what: 'MAST archive', status: 'changed', files: [{ path: 'public/data/pointing/roman.json', details: ['pointings: 3366 → 3401'] }] },
        { name: 'Trajectories', what: 'JPL Horizons', status: 'failed', error: 'HTTP 503' },
      ],
      images: { found: [{ id: C, url: `https://www.stsci.edu/contents/media/images/${C}`, title: null, roman: null }] },
    });
    expect(text).not.toContain('Nothing to review.');
    expect(text).toContain('`public/data/pointing/roman.json`');
    expect(text).toContain('  - pointings: 3366 → 3401');
    expect(text).toContain('**Trajectories**: HTTP 503');
    expect(text).toContain(`[${C}](https://www.stsci.edu/contents/media/images/${C}): telescope not stated on the page`);
  });
});
