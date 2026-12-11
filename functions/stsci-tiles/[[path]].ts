/**
 * Cloudflare Pages Function: forwards Deep Zoom tile requests to STScI and caches them at the edge.
 * STScI serves its tiles without cross-origin headers, so a browser cannot texture them directly.
 * Only tile addresses of STScI's own form are accepted, so this cannot be used as an open proxy.
 */
const TILE = /^STScI-[0-9A-Z]{20,40}\/manifest_files\/\d{1,2}\/\d{1,4}_\d{1,4}\.(jpg|png)$/;
const MONTH = 60 * 60 * 24 * 30;

/** The upstream address for a requested tile path, or null if it is not a tile. */
export function upstreamFor(parts: string | string[] | undefined): string | null {
  const path = Array.isArray(parts) ? parts.join('/') : (parts ?? '');
  return TILE.test(path) ? `https://stsci-opo.org/${path}` : null;
}

interface Context { request: Request; params: Record<string, string | string[]>; waitUntil: (p: Promise<unknown>) => void }

export async function onRequestGet(context: Context): Promise<Response> {
  const upstream = upstreamFor(context.params.path);
  if (!upstream) return new Response('Not found', { status: 404 });
  const cache = (caches as unknown as { default: Cache }).default;
  // Cached under the bare tile address: a made-up query string cannot force a fresh fetch from STScI each time.
  const key = cacheKey(context.request.url);
  const hit = await cache.match(key);
  if (hit) return hit;
  const r = await fetch(upstream, { headers: { 'User-Agent': 'cosmic-sightlines-tile-cache' } });
  if (!r.ok) return new Response('Tile unavailable', { status: r.status === 404 ? 404 : 502 });
  // Only pictures are passed on, whatever the other server sends.
  const type = imageType(r.headers.get('Content-Type'), upstream);
  if (!type) return new Response('Tile unavailable', { status: 502 });
  const res = new Response(r.body, {
    headers: { 'Content-Type': type, 'Cache-Control': `public, max-age=${MONTH}, immutable`, 'X-Content-Type-Options': 'nosniff' },
  });
  context.waitUntil(cache.put(key, res.clone()));
  return res;
}

/** The address a tile is cached under: no query string, no fragment. */
export function cacheKey(url: string): string {
  const u = new URL(url);
  return `${u.origin}${u.pathname}`;
}

/** The picture type to answer with, or null if the upstream reply is not a JPEG or PNG. A missing type is read from the file name. */
export function imageType(header: string | null, upstream: string): string | null {
  const t = (header ?? '').split(';')[0].trim().toLowerCase();
  if (t === 'image/jpeg' || t === 'image/png') return t;
  if (t === '' || t === 'application/octet-stream' || t === 'binary/octet-stream') return upstream.endsWith('.png') ? 'image/png' : 'image/jpeg';
  return null;
}
