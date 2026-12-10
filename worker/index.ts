/**
 * Cloudflare Workers entry. The built site in dist/ is served as static assets; this script only
 * runs for /stsci-tiles/* (see wrangler.jsonc) and reuses the same handler as the Pages Function.
 */
import { onRequestGet } from '../functions/stsci-tiles/[[path]]';

interface Env { ASSETS: { fetch: (r: Request) => Promise<Response> } }
interface Ctx { waitUntil: (p: Promise<unknown>) => void }

const PREFIX = '/stsci-tiles/';

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith(PREFIX)) return env.ASSETS.fetch(request);
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
    return onRequestGet({ request, params: { path: pathname.slice(PREFIX.length) }, waitUntil: (p) => ctx.waitUntil(p) });
  },
};
