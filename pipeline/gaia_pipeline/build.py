"""
Build the 100 parsec star file from Gaia DR4: fetch, choose, convert, pack, describe.

    python -m gaia_pipeline.build            # uses downloads already in the cache
    python -m gaia_pipeline.build --fresh    # asks the archive for everything again
"""
import argparse
import hashlib
import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from astropy.table import Table

from . import convert, pack, query, sample

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / ".cache" / "gaia_dr4"
OUT = ROOT / "public" / "data" / "gaia"
NAME = "dr4-100pc"
#: The file must stay under this, as the viewer fetches it whole.
MAX_BYTES = 15_000_000
BRIGHT_G = 9.0

ACKNOWLEDGMENT = (
    "This work has made use of data from the European Space Agency (ESA) mission Gaia (https://www.cosmos.esa.int/gaia), "
    "processed by the Gaia Data Processing and Analysis Consortium (DPAC, https://www.cosmos.esa.int/web/gaia/dpac/consortium). "
    "Funding for the DPAC has been provided by national institutions, in particular the institutions participating in the Gaia Multilateral Agreement."
)


def column(table, name):
    """A column as float64 with NaN where the archive gave no value."""
    return np.ma.filled(np.ma.asarray(table[name], dtype=np.float64), np.nan)


def load(path, group):
    t = Table.read(path, format="csv")
    rows = {k: column(t, k) for k in ("ra", "dec", "parallax", "parallax_error", "pmra", "pmdec", "phot_g_mean_mag", "bp_rp", "radial_velocity", "rv_expected_sig_to_noise", "tentative_parallax_bias")}
    rows["source_id"] = np.asarray(t["source_id"], dtype=np.uint64)
    rows["group"] = np.full(len(t), group)
    return rows


def main(argv=None):
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument("--fresh", action="store_true", help="discard cached downloads and query the archive again")
    opts = args.parse_args(argv)
    if opts.fresh and CACHE.exists():
        shutil.rmtree(CACHE)
    CACHE.mkdir(parents=True, exist_ok=True)

    adql = query.queries()
    parts, fetched = [], {}
    for name, text in adql.items():
        print(f"fetching {name} ...", flush=True)
        group = "single" if name.startswith("single") else "binary" if name == "binary" else "recovered"
        path, expected = query.fetch(name, text, CACHE)
        rows = load(path, group)
        if len(rows["source_id"]) != expected:
            sys.exit(f"{path.name} holds {len(rows['source_id']):,} rows but the archive counted {expected:,}. Nothing written.")
        fetched[name] = expected
        parts.append(rows)
    r = {k: np.concatenate([p[k] for p in parts]) for k in parts[0]}

    # A source can have more than one non-single-star solution; keep its best-measured parallax. No star twice.
    order = np.lexsort((-(r["parallax"] / r["parallax_error"]), r["source_id"]))
    r = {k: v[order] for k, v in r.items()}
    first = np.concatenate([[True], r["source_id"][1:] != r["source_id"][:-1]])
    duplicates = int((~first).sum())
    r = {k: v[first] for k, v in r.items()}

    keep, counts = sample.choose(r["parallax"], r["parallax_error"], r["tentative_parallax_bias"], r["pmra"], r["pmdec"], r["phot_g_mean_mag"])
    r = {k: v[keep] for k, v in r.items()}
    n = len(r["source_id"])
    if n == 0:
        sys.exit("No stars passed the cuts: the archive's answer is not what this pipeline expects. Nothing written.")

    rv_measured = int(np.isfinite(r["radial_velocity"]).sum())
    r["radial_velocity"] = sample.trusted_radial_velocity(r["radial_velocity"], r["rv_expected_sig_to_noise"])
    has_bias = np.isfinite(r["tentative_parallax_bias"])
    dist = convert.distance_pc(r["parallax"], np.nan_to_num(r["tentative_parallax_bias"], nan=0.0))
    pos, vel = convert.to_viewer_frame(r["ra"], r["dec"], dist, r["pmra"], r["pmdec"], r["radial_velocity"])
    g = r["phot_g_mean_mag"]
    has_rv, has_color = np.isfinite(r["radial_velocity"]), np.isfinite(r["bp_rp"])
    F = pack.FLAGS
    flags = (has_rv * F["radial_velocity"] | has_color * F["color"] | (r["group"] != "single") * F["binary_solution"]
             | (r["group"] == "recovered") * F["recovered"] | (g < BRIGHT_G) * F["bright"] | (~has_bias) * F["no_bias"]
             | sample.suspect_speed(np.linalg.norm(vel, axis=1) / convert.KMS_PC_YR) * F["suspect_speed"]).astype(np.uint8)
    records = pack.pack(r["source_id"], pos, vel, g, convert.absolute_magnitude(g, dist), r["bp_rp"], flags, r["parallax"] / r["parallax_error"])
    data = records.tobytes()
    if len(data) > MAX_BYTES:
        sys.exit(f"The star file would be {len(data):,} bytes, over the {MAX_BYTES:,} limit. Nothing written; the cuts need a decision.")

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{NAME}.bin").write_bytes(data)
    count = lambda flag: int(((flags & F[flag]) > 0).sum())
    manifest = {
        "source": "ESA Gaia mission, Data Release 4 (ESA/Gaia/DPAC), fetched from the Gaia Archive at ESAC",
        "release": query.RELEASE,
        "table": query.SOURCE,
        "acknowledgment": ACKNOWLEDGMENT,
        "generatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "file": f"{NAME}.bin",
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "count": n,
        "recordBytes": pack.RECORD,
        "layout": "source_id uint64; x,y,z pc float32; vx,vy,vz pc/yr float32; G, absolute G, BP-RP thousandths int16 (BP-RP -32768 where missing); flags uint8; parallax over error uint8 (capped at 255). Little-endian, brightest first.",
        "flags": F,
        "frame": "ICRS axes, origin at the Sun (solar-system barycenter); +x toward RA 0h Dec 0, +z toward the north celestial pole",
        "epoch": "J2000.0",
        "catalogEpoch": f"J{convert.DR4_EPOCH}",
        "units": {"position": "parsec", "velocity": "parsec per Julian year", "magnitude": "thousandths of a magnitude"},
        "cuts": {"fetchMinParallaxMas": query.FETCH_MIN_PARALLAX, "minCorrectedParallaxMas": sample.MIN_PARALLAX_MAS, "minParallaxOverError": sample.MIN_PARALLAX_SNR, "minRvExpectedSignalToNoise": sample.MIN_RV_SIGNAL_TO_NOISE, "suspectSpeedKmS": sample.SUSPECT_SPEED_KMS,
                 "steps": [{"cut": name, "left": left} for name, left in counts], "duplicateSolutionsDropped": duplicates},
        "fetched": fetched,
        "counts": {"singleStarSolution": int((r["group"] == "single").sum()), "binarySolution": count("binary_solution"), "recoveredFromBinaryTables": count("recovered"),
                   "withRadialVelocity": count("radial_velocity"), "radialVelocitiesSetAside": rv_measured - count("radial_velocity"), "withColor": count("color"), "brighterThanG9": count("bright"), "withoutParallaxBias": count("no_bias"), "suspectSpeed": count("suspect_speed")},
        "range": {"distancePc": [float(dist.min()), float(dist.max())], "g": [float(g.min()), float(g.max())], "speedKmS": [0.0, float(np.linalg.norm(vel, axis=1).max() / convert.KMS_PC_YR)]},
        "queries": adql,
        "software": {"astroquery": __import__("astroquery").__version__, "astropy": __import__("astropy").__version__, "numpy": np.__version__},
    }
    (OUT / f"{NAME}.json").write_text(json.dumps(manifest, indent=1) + "\n")
    print(f"wrote {n:,} stars, {len(data):,} bytes, to {OUT / (NAME + '.bin')}")
    for name, left in counts:
        print(f"  {left:>9,}  {name}")


if __name__ == "__main__":
    main()
