#!/usr/bin/env node
/**
 * Automatic data refresh: runs the fetch scripts, keeps only real changes, checks STScI for new Roman
 * pictures, and writes a report for a person to review. It changes files in the working folder and
 * nothing else: it never commits, pushes or deploys. The scheduled job in
 * .github/workflows/data-refresh.yml runs it and puts the result up for review.
 *
 *   npm run refresh:data              # the weekly set: orbit elements, trajectories, pointing logs
 *   npm run refresh:data -- all       # also the monthly set: exposures, comets and asteroids, exoplanets
 *   npm run refresh:data -- tles horizons   # named sources only
 *   npm run refresh:data -- --no-images     # skip the check for new Roman pictures
 *
 * Every fetch script stamps its output with the time it ran. A file that differs from the committed one
 * only in that stamp is put back, so a refresh that found nothing new leaves nothing to review. If a
 * script fails, its files are put back as they were and the failure is reported; the others still run.
 *
 * Writes .cache/refresh/report.md and .cache/refresh/result.json ({ changed, failed, newImages }).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeChange, filesWorthKeeping, imagePageInfo, report, unknownImageIds } from './lib/refresh.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, '.cache', 'refresh');

/** Each source: the script that fetches it and the only paths that script may change. */
const SOURCES = {
  tles: { name: 'Hubble and ISS orbit elements', what: 'CelesTrak', script: 'fetch-tles.mjs', paths: ['public/data/tle'], set: 'weekly' },
  horizons: { name: 'Spacecraft, moon and probe trajectories', what: 'JPL Horizons', script: 'fetch-horizons.mjs', paths: ['public/data/ephem'], not: ['public/data/ephem/smallbodies.json'], set: 'weekly' },
  pointing: { name: 'Where Roman, Webb and Hubble pointed', what: 'MAST archive', script: 'fetch-pointing.mjs', paths: ['public/data/pointing'], set: 'weekly' },
  exposures: { name: 'Exposures behind the Roman pictures', what: 'MAST archive', script: 'fetch-exposures.mjs', paths: ['public/data/images/exposures', 'public/data/images/images.json'], set: 'monthly' },
  smallbodies: { name: 'Comet and asteroid orbits', what: 'JPL Horizons', script: 'fetch-smallbodies.mjs', paths: ['public/data/ephem/smallbodies.json', 'tests/fixtures/smallbodies-check.json'], set: 'monthly' },
  exoplanets: { name: 'Stars with planets', what: 'NASA Exoplanet Archive', script: 'fetch-exoplanets.mjs', paths: ['public/data/sky/planethosts.json', 'public/data/sky/systems.json'], set: 'monthly' },
};
const LISTINGS = ['https://www.stsci.edu/gallery', 'https://www.stsci.edu/roman/news-and-events/roman-first-images'];
const IMAGE_PAGE = 'https://www.stsci.edu/contents/media/images/';
const UA = { 'user-agent': 'cosmic-sightlines-data-refresh/1.0' };

const args = process.argv.slice(2), flags = args.filter((a) => a.startsWith('--')), words = args.filter((a) => !a.startsWith('--'));
const unknown = words.filter((w) => w !== 'all' && w !== 'weekly' && !SOURCES[w]);
if (unknown.length) { console.error(`Unknown source: ${unknown.join(', ')}. Known: ${Object.keys(SOURCES).join(', ')}, weekly, all.`); process.exit(2); }
const chosen = Object.keys(SOURCES).filter((k) => words.includes(k) || words.includes('all') || ((words.length === 0 || words.includes('weekly')) && SOURCES[k].set === 'weekly'));

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
const committed = (path) => { try { return git('show', `HEAD:${path}`); } catch { return null; } };
/** Changed and new files under a source's paths: [{ path, tracked }]. */
function touched(source) {
  const lines = git('status', '--porcelain', '--untracked-files=all', '--', ...source.paths).split('\n').filter(Boolean);
  return lines.map((l) => ({ path: l.slice(3).trim(), tracked: !l.startsWith('??') })).filter((f) => !(source.not ?? []).includes(f.path));
}
const putBack = (paths) => { if (paths.length) git('checkout', 'HEAD', '--', ...paths); };

const results = [];
for (const key of chosen) {
  const source = SOURCES[key];
  // Only a clean start can tell this run's changes from someone's unfinished work.
  const dirty = touched(source);
  if (dirty.length) { results.push({ name: source.name, what: source.what, status: 'failed', error: `skipped: ${dirty.length} file(s) under ${source.paths.join(', ')} already differ from the last commit` }); continue; }
  console.log(`\n== ${source.name} (${source.script})`);
  const run = spawnSync(process.execPath, [join(ROOT, 'scripts', source.script)], { cwd: ROOT, stdio: ['ignore', 'inherit', 'pipe'], encoding: 'utf8', timeout: 45 * 60_000 });
  const after = touched(source);
  if (run.status !== 0) {
    putBack(after.filter((f) => f.tracked).map((f) => f.path));
    const why = run.error?.message ?? (run.stderr ?? '').trim().split('\n').filter(Boolean).pop() ?? `exit code ${run.status}`;
    results.push({ name: source.name, what: source.what, status: 'failed', error: why.slice(0, 300) });
    console.log(`   failed: ${why}`);
    continue;
  }
  const versions = [];
  for (const f of after) {
    const text = /\.json$/.test(f.path);
    versions.push({ path: f.path, before: f.tracked && text ? committed(f.path) : null, after: text ? await readFile(join(ROOT, f.path), 'utf8') : null, tracked: f.tracked });
  }
  // A binary file counts as changed whenever git says so; a JSON file only when its data differs.
  const keep = new Set(filesWorthKeeping(versions.map((v) => (v.path.endsWith('.json') ? v : { ...v, before: null, after: null }))));
  putBack(versions.filter((v) => !keep.has(v.path) && v.tracked).map((v) => v.path));
  const files = versions.filter((v) => keep.has(v.path)).map((v) => ({ path: v.path, details: !v.tracked ? ['new file'] : v.before && v.after ? describeChange(v.before, v.after) : ['binary data changed'] }));
  results.push({ name: source.name, what: source.what, status: files.length ? 'changed' : 'same', files });
  console.log(files.length ? `   changed: ${files.map((f) => f.path).join(', ')}` : '   no change');
}

/** New Roman pictures: image pages on STScI's listing pages that images.json does not have. */
let images = null;
if (!flags.includes('--no-images')) {
  images = { found: [] };
  try {
    const page = async (url) => { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.text(); };
    const known = JSON.parse(await readFile(join(ROOT, 'public/data/images/images.json'), 'utf8')).images.map((i) => i.pageId).filter(Boolean);
    const listings = [];
    for (const url of LISTINGS) listings.push(await page(url));
    // A listing page with no picture links at all means the site changed, not that there is nothing new.
    if (!listings.some((h) => unknownImageIds([h], []).length)) throw new Error('no picture links found on the listing pages; their layout may have changed');
    for (const id of unknownImageIds(listings, known).slice(0, 20)) {
      let info = { title: null, roman: null };
      try { info = imagePageInfo(await page(IMAGE_PAGE + id)); } catch { /* reported as unknown */ }
      images.found.push({ id, url: IMAGE_PAGE + id, ...info });
    }
    // A picture that says it is from another telescope is not news here.
    images.found = images.found.filter((i) => i.roman !== false);
    console.log(`\n== New Roman pictures: ${images.found.length}`);
  } catch (e) { images.error = String(e.message ?? e).slice(0, 300); console.log(`\n== New Roman pictures: check failed, ${images.error}`); }
}

const text = report({ sources: results, images, when: new Date().toISOString().slice(0, 10) });
const result = { changed: results.some((r) => r.status === 'changed'), failed: results.filter((r) => r.status === 'failed').length + (images?.error ? 1 : 0), newImages: images?.found.length ?? 0 };
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, 'report.md'), text);
await writeFile(join(OUT, 'result.json'), JSON.stringify(result));
console.log(`\n${text}`);
