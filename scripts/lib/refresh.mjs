/**
 * The parts of the automatic data refresh (scripts/refresh-data.mjs) that need no network or disk, so
 * they can be tested: telling a real change from a new date stamp, describing a change, reading
 * STScI's gallery pages, and writing the report a reviewer reads.
 */

/** The date stamp every fetch script writes. A file that differs only in this has not changed. */
const STAMP = 'fetchedUtc';

/** A JSON text with every date stamp removed, at any depth; null if the text is not JSON. */
export function withoutStamps(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  const strip = (v) => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => k !== STAMP).map(([k, x]) => [k, strip(x)]));
    return v;
  };
  return JSON.stringify(strip(data));
}

/** True when two versions of a JSON file hold the same data, whatever their date stamps say. */
export function sameData(before, after) {
  if (before === after) return true;
  const a = withoutStamps(before), b = withoutStamps(after);
  return a !== null && a === b;
}

/**
 * Which changed files to keep. `files` is [{ path, before, after }] with the text of each version
 * (null for a binary file or one that did not exist before). A JSON file whose data is the same is
 * dropped, unless the binary file it describes (same name, .bin) changed: then its new date is true.
 */
export function filesWorthKeeping(files) {
  const real = new Set(files.filter((f) => f.before === null || f.after === null || !sameData(f.before, f.after)).map((f) => f.path));
  for (const f of files) if (f.path.endsWith('.json') && real.has(f.path.replace(/\.json$/, '.bin'))) real.add(f.path);
  return files.filter((f) => real.has(f.path)).map((f) => f.path);
}

/**
 * Plain "field: old → new" lines for the single values that differ between two versions of a JSON
 * file, down to three levels (enough for an element set inside a snapshot). Lists and long text are
 * only counted or noted as changed; nothing is interpreted.
 */
export function describeChange(before, after, limit = 12) {
  let a, b;
  try { a = JSON.parse(before); b = JSON.parse(after); } catch { return []; }
  const lines = [];
  const show = (v) => (typeof v === 'string' ? (v.length > 90 ? `${v.slice(0, 87)}...` : v) : String(v));
  const walk = (x, y, path, depth) => {
    for (const key of new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])) {
      if (key === STAMP) continue;
      const p = path ? `${path}.${key}` : key, u = x?.[key], v = y?.[key];
      if (JSON.stringify(u) === JSON.stringify(v)) continue;
      if (Array.isArray(u) || Array.isArray(v)) lines.push(Array.isArray(u) && Array.isArray(v) && u.length !== v.length ? `${p}: ${u.length} → ${v.length} entries` : `${p}: changed`);
      else if (u && v && typeof u === 'object' && typeof v === 'object') { if (depth < 3) walk(u, v, p, depth + 1); else lines.push(`${p}: changed`); }
      else if (u === undefined) lines.push(`${p}: added (${show(typeof v === 'object' ? 'a group of values' : v)})`);
      else if (v === undefined) lines.push(`${p}: removed`);
      else lines.push(`${p}: ${show(u)} → ${show(v)}`);
    }
  };
  walk(a, b, '', 1);
  return lines.length > limit ? [...lines.slice(0, limit), `and ${lines.length - limit} more values`] : lines;
}

/** The image-page identifiers linked from an STScI page (26 letters and digits), in page order, once each. */
export function imagePageIds(html) {
  const ids = [];
  for (const m of html.matchAll(/\/contents\/media\/images\/([0-9A-Z]{26})\b/g)) if (!ids.includes(m[1])) ids.push(m[1]);
  return ids;
}

const plain = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&rsquo;/g, '’').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * What an STScI image page says about itself: its title, and whether its "Fast Facts" name Roman.
 * `roman` is true or false when the page has that section, and null when it does not, so a page that
 * cannot be read is reported as unknown and never guessed. (Every page's menu names Roman, so only
 * the Fast Facts are looked at.)
 */
export function imagePageInfo(html) {
  const title = plain(/<title>([^<|]*)/.exec(html)?.[1] ?? '') || null;
  const start = html.indexOf('id="ffDataDescription"');
  if (start < 0) return { title, roman: null };
  const end = html.indexOf('id="ffColorInfo"', start);
  const facts = plain(html.slice(start, end > start ? end : start + 6000));
  return { title, roman: /Roman Space Telescope|Wide Field Instrument/i.test(facts) };
}

/** Image pages on the listing pages that the app does not have yet. */
export function unknownImageIds(listingHtmls, knownIds) {
  const known = new Set(knownIds), out = [];
  for (const html of listingHtmls) for (const id of imagePageIds(html)) if (!known.has(id) && !out.includes(id)) out.push(id);
  return out;
}

/**
 * The report, in Markdown. `sources` is [{ name, what, status: 'changed' | 'same' | 'failed', files,
 * details, error }]; `images` is { checked, error, found: [{ id, url, title, roman }] }.
 */
export function report({ sources, images, when }) {
  const out = [`Automatic data refresh, ${when}.`, ''];
  const changed = sources.filter((s) => s.status === 'changed'), failed = sources.filter((s) => s.status === 'failed'), same = sources.filter((s) => s.status === 'same');
  if (changed.length) {
    out.push('### Changed', '');
    for (const s of changed) {
      out.push(`**${s.name}** (${s.what})`, '');
      for (const f of s.files) {
        out.push(`- \`${f.path}\``);
        for (const d of f.details ?? []) out.push(`  - ${d}`);
      }
      out.push('');
    }
  }
  if (same.length) out.push('### Checked, no change', '', ...same.map((s) => `- ${s.name} (${s.what})`), '');
  if (failed.length) {
    out.push('### Failed, left as they were', '');
    for (const s of failed) out.push(`- **${s.name}**: ${s.error}`);
    out.push('');
  }
  if (images) {
    out.push('### New Roman pictures', '');
    if (images.error) out.push(`The check failed: ${images.error}`);
    else if (!images.found.length) out.push('None. Every picture on STScI\'s listing pages is already in the app.');
    else {
      out.push('On STScI\'s listing pages and not yet in the app. Adding one is done by hand (`npm run scaffold:image -- <page>`, then the checks in the README), so that its text and distance are checked by a person.', '');
      for (const i of images.found) out.push(`- [${i.title ?? i.id}](${i.url}): ${i.roman === true ? 'a Roman picture' : i.roman === false ? 'not a Roman picture, by its own Fast Facts' : 'telescope not stated on the page'}`);
    }
    out.push('');
  }
  if (!changed.length && !failed.length && !(images?.found.length || images?.error)) out.push('Nothing to review.', '');
  return out.join('\n');
}
