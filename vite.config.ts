import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// STScI serves Deep Zoom tiles without CORS headers, so levels deeper than the local mirror
// (public/tiles, see scripts/mirror-tiles.mjs) are fetched through this proxy, in `npm run dev` and `npm run preview`.
const proxy = { '/stsci-tiles': { target: 'https://stsci-opo.org', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/stsci-tiles/, '') } };

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy,
  },
  preview: { proxy },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
