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
  const hit = await cache.match(context.request);
  if (hit) return hit;
  const r = await fetch(upstream, { headers: { 'User-Agent': 'cosmic-sightlines-tile-cache' } });
  if (!r.ok) return new Response('Tile unavailable', { status: r.status === 404 ? 404 : 502 });
  const res = new Response(r.body, {
    headers: { 'Content-Type': r.headers.get('Content-Type') ?? 'image/jpeg', 'Cache-Control': `public, max-age=${MONTH}, immutable` },
  });
  context.waitUntil(cache.put(context.request, res.clone()));
  return res;
}
