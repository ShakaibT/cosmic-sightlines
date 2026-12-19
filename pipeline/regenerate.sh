#!/bin/sh
# Rebuilds everything this folder produces, from nothing: a clean Python environment at the pinned
# versions, the tests, a fresh download from the Gaia Archive, the packed star file with its manifest,
# the orbit fits for the wobble view, the scan-coverage map, and any candidates listed in candidates.in.json.
# Needs uv (https://docs.astral.sh/uv/) and a network connection; takes a few minutes.
#
#   ./regenerate.sh           download everything again and rebuild
#   ./regenerate.sh --cached  reuse downloads already in .cache/gaia_dr4 and .cache/gaia_dr4_epoch (for working on the code)
set -eu
cd "$(dirname "$0")"

rm -rf .venv
uv venv --python 3.13 .venv
uv pip install --python .venv/bin/python -r requirements.txt

.venv/bin/python -m pytest -q

if [ "${1:-}" = "--cached" ]; then
  .venv/bin/python -m gaia_pipeline.build
  .venv/bin/python -m gaia_pipeline.systems
  .venv/bin/python -m gaia_pipeline.coverage
else
  .venv/bin/python -m gaia_pipeline.build --fresh
  .venv/bin/python -m gaia_pipeline.systems --fresh
  .venv/bin/python -m gaia_pipeline.coverage --fresh
fi
.venv/bin/python -m gaia_pipeline.candidates
