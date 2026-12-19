"""
How often Gaia looked at each part of the sky: the background of the candidates map.

Gaia's scanning law visits some parts of the sky far more often than others, in a pattern that is
simplest in ecliptic coordinates (bands near ecliptic latitude +-45 degrees, fewer visits along the
ecliptic). Spurious orbits tend to follow that pattern, so candidate positions are best judged
against it. This asks the archive for the average number of focal-plane crossings used in the
astrometric solution (`astrometric_matched_transits`) in cells of ecliptic longitude and latitude,
over a random subset of sources (`random_index`), and writes public/data/gaia/scan-coverage.json.

    python -m gaia_pipeline.coverage            # uses the download already in the cache
    python -m gaia_pipeline.coverage --fresh
"""
import argparse
import json
import sys
from datetime import datetime, timezone

import numpy as np

from .build import ACKNOWLEDGMENT, OUT, ROOT

CACHE = ROOT / ".cache" / "gaia_dr4_epoch"
CELL_DEG = 6
#: Sources with random_index below this are averaged: a random subset, the same every run.
SUBSET = 5_000_000
ADQL = (f"SELECT FLOOR(ecl_lon / {CELL_DEG}) AS i, FLOOR((ecl_lat + 90) / {CELL_DEG}) AS j, "
        f"AVG(astrometric_matched_transits) AS transits, COUNT(*) AS n "
        f"FROM gaiadr4.gaia_source WHERE random_index < {SUBSET} AND astrometric_matched_transits > 0 "
        f"GROUP BY i, j")


def grid(rows, cell=CELL_DEG):
    """Rows of (i, j, mean transits, count) as a latitude-by-longitude table, south first; None where no source fell."""
    nx, ny = 360 // cell, 180 // cell
    out = [[None] * nx for _ in range(ny)]
    counted = 0
    for i, j, mean, n in rows:
        i, j = int(i), int(j)
        # Longitude 360 and latitude +90 exactly would land one cell past the end.
        i, j = min(i, nx - 1), min(j, ny - 1)
        if not (0 <= i < nx and 0 <= j < ny):
            raise ValueError(f"cell ({i}, {j}) is off the sky")
        out[j][i] = round(float(mean), 2)
        counted += int(n)
    return out, counted


def main(argv=None):
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument("--fresh", action="store_true", help="ask the archive again")
    opts = args.parse_args(argv)
    cached = CACHE / "scan_coverage.json"
    if cached.exists() and not opts.fresh:
        rows = json.loads(cached.read_text())
    else:
        from astroquery.gaia import Gaia
        Gaia.ROW_LIMIT = -1
        problem, rows = None, None
        for _ in range(5):
            try:
                # At most 1,800 rows, under the 2,000-row limit of the archive's immediate queries; its queued ones were failing.
                t = Gaia.launch_job(ADQL).get_results()
                rows = [[float(r["i"]), float(r["j"]), float(r["transits"]), int(r["n"])] for r in t]
                break
            except Exception as error:
                problem = error
        if rows is None:
            sys.exit(f"The scan-coverage query failed: {problem}. Nothing written.")
        CACHE.mkdir(parents=True, exist_ok=True)
        cached.write_text(json.dumps(rows))
    cells, counted = grid(rows)
    filled = [v for row in cells for v in row if v is not None]
    if len(filled) < 0.95 * len(cells) * len(cells[0]):
        sys.exit(f"Only {len(filled)} of {len(cells) * len(cells[0])} sky cells came back: the answer looks cut short. Nothing written.")
    out = {
        "what": "Mean number of focal-plane crossings used in Gaia DR4's astrometric solution, per source, in cells of ecliptic longitude and latitude",
        "source": "Gaia DR4 gaia_source.astrometric_matched_transits (ESA/Gaia/DPAC), averaged over a random subset of sources",
        "acknowledgment": ACKNOWLEDGMENT, "generatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "query": ADQL, "sources": counted, "cellDeg": CELL_DEG,
        "layout": "cells[j][i]: j counts latitude cells from -90 degrees north, i counts longitude cells from 0 degrees east",
        "min": min(filled), "max": max(filled), "cells": cells,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "scan-coverage.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"wrote scan coverage: {len(filled)} cells from {counted:,} sources, {out['min']} to {out['max']} crossings, median {float(np.median(filled)):.1f}")


if __name__ == "__main__":
    main()
