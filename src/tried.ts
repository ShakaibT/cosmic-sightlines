/** What the visitor has already tried, kept on this device, so suggestions can favor what is new to them. */
const KEY = 'cosmic-sightlines:tried';
let tried: Set<string> | null = null;
function load(): Set<string> {
  if (tried) return tried;
  try { tried = new Set(JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as string[]); } catch { tried = new Set(); }
  return tried;
}
export const hasTried = (id: string): boolean => load().has(id);
export function markTried(id: string): void {
  const t = load();
  if (t.has(id)) return;
  t.add(id);
  try { window.localStorage.setItem(KEY, JSON.stringify([...t])); } catch { /* private browsing: remembered for this visit only */ }
}
