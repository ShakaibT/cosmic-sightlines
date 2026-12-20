#!/bin/bash
# Builds the web view's files for the iPhone and Mac apps into apple/Web, then the Xcode project.
#   ./build.sh          everything
#   ./build.sh code     only the code has changed (pictures and maps are already there)
set -euo pipefail
cd "$(dirname "$0")/.."
npx tsc --noEmit
# No copy of public/ by the bundler: it is most of a gigabyte, so only what changed is brought over below.
VITE_HOSTED=1 npx vite build --config apple/vite.config.mjs --outDir apple/build/web --emptyOutDir --logLevel warn
mkdir -p apple/Web
# The visit counter on the public site has no place in an app.
perl -0pi -e 's/\s*<!-- Cloudflare Web Analytics.*?-->\s*<script[^>]*cloudflareinsights[^>]*><\/script>//s' apple/build/web/index.html
rsync -a --delete apple/build/web/assets/ apple/Web/assets/
cp apple/build/web/index.html apple/Web/index.html
if [ "${1:-all}" != code ]; then
  # Left out: STScI's tiles (they come from the live site) and ESA's Gaia model (not ours to pass on).
  for d in data images models pyramids textures; do rsync -a --delete --exclude gaia.glb "public/$d/" "apple/Web/$d/"; done
fi
(cd apple && xcodegen generate --quiet)
du -sh apple/Web
