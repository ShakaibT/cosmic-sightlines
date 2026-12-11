import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// STScI serves Deep Zoom tiles without CORS headers, so levels deeper than the local mirror
// (public/tiles, see scripts/mirror-tiles.mjs) are fetched through this proxy, in `npm run dev` and `npm run preview`.
const proxy = { '/stsci-tiles': { target: 'https://stsci-opo.org', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/stsci-tiles/, '') } };

/**
 * `npm run preview` answers with the headers in public/_headers (the `/*` block), as the live site does,
 * so the browser tests run under the same content security policy and fail if it blocks something.
 */
function siteHeaders() {
  return {
    name: 'site-headers',
    configurePreviewServer(server: { middlewares: { use: (fn: (req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => void) => void } }) {
      const block = readFileSync(new URL('./public/_headers', import.meta.url), 'utf8').split(/\n(?=\S)/).find((b) => b.startsWith('/*\n')) ?? '';
      const headers = block.split('\n').slice(1).map((l) => l.trim().match(/^([A-Za-z-]+):\s*(.+)$/)).filter((m): m is RegExpMatchArray => !!m);
      // Plain http on localhost: the "https only" header would make no sense there.
      server.middlewares.use((_req, res, next) => { for (const [, k, v] of headers) if (k !== 'Strict-Transport-Security') res.setHeader(k, v); next(); });
    },
  };
}

export default defineConfig({
  plugins: [react(), siteHeaders()],
  server: {
    port: 5173,
    proxy,
  },
  preview: { proxy },
  build: {
    // Keep stylesheet syntax that phones from 2021 on understand: without this the phone layout's
    // media query is rewritten to `width<=768px`, which iPhones before iOS 16.4 ignore.
    cssTarget: ['chrome90', 'safari15', 'firefox90'],
    rollupOptions: {
      output: {
        // The 3D engine changes far less often than the app, so it gets its own file and stays cached across releases.
        manualChunks: (id: string) => (/node_modules\/(three|@react-three|postprocessing|three-stdlib|troika|meshline|maath|camera-controls|@monogrid|detect-gpu|stats)/.test(id) ? 'three' : undefined),
      },
    },
    chunkSizeWarningLimit: 1200,
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
