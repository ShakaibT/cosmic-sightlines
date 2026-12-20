# Publishing

The site is static files plus one small tile-forwarding function. Recommended: a public GitHub
repository, built and served free by Cloudflare Pages.

## Before the first push

1. Your name is already in `LICENSE` and in `AUTHOR` in `src/ui/credits.ts`; change it there if needed.
2. After creating the repository, put its address in `REPO_URL` in `src/ui/credits.ts`.

## GitHub

```bash
git init -b main
```

```bash
git add -A
```

```bash
git commit -m "Cosmic Sightlines: first public release"
```

Then create an empty public repository on github.com and follow its "push an existing repository"
lines. About 95 MB is committed (textures, models, data). The 180 MB local tile mirror
(`public/tiles`), downloads (`.cache`) and ESA's Gaia model are deliberately left out by
`.gitignore`.

## Cloudflare Pages

In the Cloudflare dashboard: Workers & Pages → Create → Pages → Connect to Git → pick the
repository, then:

| Setting | Value |
|---|---|
| Build command | `npm run build:hosted` |
| Build output directory | `dist` |
| Environment variable | `NODE_VERSION` = `22` |

That is all. The `functions/` folder is picked up automatically: it serves `/stsci-tiles/*`, which
forwards zoom-tile requests to STScI and caches each tile at Cloudflare for 30 days. Every push to
`main` redeploys. You get a free `<project>.pages.dev` address and can attach a domain later.

Free-plan limits that matter: 100,000 function calls a day (cached tiles do not count once
Cloudflare has them at that location), 20,000 files and 25 MB per file (the build has about 80
files, the largest under 20 MB; with the pictures and data the hosted build held 19,865 files on
2026-12-19, so count before adding pictures: `npm run build:hosted && find dist -type f | wc -l`).

## Other hosts

Any static host works for everything except zooming Roman's images, which needs the `/stsci-tiles`
route. On a host without it, either add an equivalent rewrite to `https://stsci-opo.org/`, or
build with `VITE_TILE_PROXY=off npm run build` after `npm run mirror:tiles` (zoom then stops at the
mirrored level and the tiles add 180 MB or more).

## Checking a release build locally

```bash
npm run build:hosted
```

```bash
npm run preview
```

## Keeping it current

- Hubble and ISS positions come from an orbital-element snapshot that goes stale within weeks:
  `npm run fetch:tles`, commit, push.
- Roman's trajectory is predicted after 6 December 2026: `npm run fetch:horizons` picks up new
  tracking.
- New images: `npm run scaffold:image` (see README).

### The scheduled refresh and branches

`.github/workflows/data-refresh.yml` refreshes the data weekly and puts the result up for review (README,
"Automatic refresh"). It starts in the mode that pushes no branch. Its pull-request mode pushes a branch
called `data-refresh`, so before switching that on (repository variable `DATA_REFRESH_PR` = `true`) check,
in the Cloudflare dashboard under the project's Settings → Build → Branch control, that a push to a branch
other than `main` cannot reach the public site: either untick "Enable Preview Builds", or make sure the
command run for other branches is the preview one (`npx wrangler preview`), not `npx wrangler deploy`.
As of 2026-12-10 this project was deploying other branches to the public address.

## Courtesy and terms

- The detailed sky is fetched by each visitor's browser from CDS (Strasbourg), and the DSS data is
  for non-commercial use: keep the site free and without advertising.
- Zoom tiles are fetched from STScI on visitors' behalf. If the site gets heavy traffic, tell
  STScI's outreach office; the edge cache keeps repeat requests off their servers.
- Do not use NASA, ESA or STScI logos, and do not describe the project as theirs.

## Alternative: Cloudflare Workers (the dashboard's default "Create" flow)

Cloudflare's dashboard now steers new projects to Workers rather than Pages. The repository supports both:
`wrangler.jsonc` serves `dist/` as static assets and runs `worker/index.ts` only for `/stsci-tiles/*`,
reusing the same handler as the Pages Function. In the Workers import screen use:

- Project name: `cosmic-sightlines` (must match `name` in `wrangler.jsonc`)
- Build command: `npm run build:hosted`
- Deploy command: `npx wrangler deploy`
- Leave "Protect with Cloudflare Access" off (it would put a login in front of the site).

Node 22 is selected by `.node-version`.
