"""
The wobble view's data: for each known system, fetch Gaia DR4's epoch astrometry, fit an orbit to it,
and set the result beside the published values. Writes public/data/gaia/systems.json.

    python -m gaia_pipeline.systems            # uses downloads already in the cache
    python -m gaia_pipeline.systems --fresh    # asks the archive for everything again

Published values below were read from the papers' own PDFs (arXiv versions) on 2026-12-18, table by
table; nothing here is from memory. Gaia DR4's own solutions are not written down here at all: they
are read from the archive each time this runs.
"""
import argparse
import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

from . import convert, epoch, orbit
from .build import ACKNOWLEDGMENT, OUT, ROOT

CACHE = ROOT / ".cache" / "gaia_dr4_epoch"
#: A fitted value this many combined standard errors from a published one is flagged.
FLAG_SIGMA = 3.0
#: A corrected parallax at or below this (mas) gives no usable distance.
MIN_PARALLAX_FOR_DISTANCE = 0.05
#: Measurements this many standard errors from the first fit are set aside before the second.
CLIP_SIGMA = 5.0

EL_BADRY = {"key": "El-Badry et al. 2023", "cite": "El-Badry, K., et al. 2023, MNRAS, 518, 1057", "url": "https://arxiv.org/abs/2209.06833"}
PANUZZO = {"key": "Gaia Collaboration 2024", "cite": "Gaia Collaboration, Panuzzo, P., et al. 2024, A&A, 686, L2", "url": "https://arxiv.org/abs/2404.10486"}
DR4_BH = {"key": "Gaia DR4 black-hole table", "cite": "Gaia DR4, table gaiadr4.bh_two_body_orbit", "url": "https://gea.esac.esa.int/archive/documentation/GDR4/"}
DR4_NSS = {"key": "Gaia DR4 binary-star table", "cite": "Gaia DR4, table gaiadr4.nss_two_body_orbit", "url": "https://gea.esac.esa.int/archive/documentation/GDR4/"}

J2016_JD = 2457389.0


def v(value, error=None):
    return {"value": value, "error": error}


def from_jd(jd):
    """Days from J2017.5 for a Julian date."""
    return jd - epoch.J2017_5_JD


SYSTEMS = [
    {
        "id": "gaia-bh1", "name": "Gaia BH1", "dr3_source_id": 4373465352415301632, "search_periods": (30.0, 6000.0),
        "what": "A Sun-like star circling an unseen object of about nine solar masses every 186 days: the nearest known black hole.",
        "star_mass": {"value": 0.93, "error": 0.05, "source": "El-Badry et al. 2023, Table 1"},
        "published": [
            {"source": EL_BADRY, "label": "El-Badry 2023, Gaia DR3 astrometry only", "table": "Table 1", "uses": "astrometry",
             "period": v(185.77, 0.31), "eccentricity": v(0.49, 0.07), "a0": v(3.00, 0.22), "inclination": v(121.2, 2.8), "node": v(89.6, 3.7),
             "arg_periastron": v(-10.3, 11.6), "t_periastron": v(from_jd(J2016_JD - 12.0), 6.3), "parallax": v(2.09, 0.02), "pm_east": v(-7.70, 0.020), "pm_north": v(-25.85, 0.027),
             "companion_mass": v(12.8, 2.0)},
            {"source": EL_BADRY, "label": "El-Badry 2023, astrometry and radial velocities", "table": "Table 1", "uses": "astrometry and radial velocities",
             "period": v(185.59, 0.05), "eccentricity": v(0.451, 0.005), "a0": v(2.67, 0.02), "inclination": v(126.6, 0.4), "node": v(97.8, 1.0),
             "arg_periastron": v(12.8, 1.1), "t_periastron": v(from_jd(J2016_JD - 1.1), 0.7), "companion_mass": v(9.62, 0.18)},
        ],
    },
    {
        "id": "gaia-bh3", "name": "Gaia BH3", "dr3_source_id": 4318465066420528000, "search_periods": (30.0, 20000.0),
        "what": "An old, metal-poor giant star circling an unseen object of about 33 solar masses every 11 to 12 years: the heaviest stellar black hole known in the Milky Way.",
        "star_mass": {"value": 0.76, "error": 0.05, "source": "Gaia Collaboration 2024, Table 3"},
        "published": [
            {"source": PANUZZO, "label": "Gaia Collaboration 2024, astrometry only", "table": "Table 2", "uses": "astrometry (preliminary DR4 data)",
             "period": v(4194.7, 112.3), "eccentricity": v(0.7262, 0.0056), "a0": v(27.07, 0.56), "inclination": v(110.659, 0.107), "node": v(136.200, 0.147),
             "arg_periastron": v(77.77, 0.66), "t_periastron": v(from_jd(2458177.28), 0.98), "parallax": v(1.6747, 0.0094), "pm_east": v(-28.372, 0.077), "pm_north": v(-155.150, 0.129)},
            {"source": PANUZZO, "label": "Gaia Collaboration 2024, astrometry and radial velocities", "table": "Table 2", "uses": "astrometry and radial velocities",
             "period": v(4253.1, 98.5), "eccentricity": v(0.7291, 0.0048), "a0": v(27.39, 0.49), "inclination": v(110.580, 0.095), "node": v(136.236, 0.128),
             "arg_periastron": v(77.34, 0.76), "t_periastron": v(from_jd(2458177.39), 0.88), "pm_east": v(-28.317, 0.067), "pm_north": v(-155.221, 0.111),
             "companion_mass": v(32.70, 0.82)},
        ],
    },
]

PARAMETERS = [
    ("period", "Period", "days", None), ("eccentricity", "Eccentricity", "", None), ("a0", "Size of the star's orbit on the sky (a0)", "mas", None),
    ("inclination", "Inclination", "deg", None), ("node", "Position angle of the node", "deg", 180.0), ("arg_periastron", "Argument of periastron", "deg", 360.0),
    ("t_periastron", "Periastron", "days from J2017.5", "period"), ("parallax", "Parallax", "mas", None), ("pm_east", "Proper motion east", "mas/yr", None),
    ("pm_north", "Proper motion north", "mas/yr", None), ("companion_mass", "Companion mass", "solar masses", None),
]


def archive_rows(sql, cache, name):
    """Rows of a small archive query as plain dicts, cached as JSON."""
    path = Path(cache) / f"{name}.json"
    if path.exists():
        return json.loads(path.read_text())
    from astroquery.gaia import Gaia
    problem = None
    for _ in range(5):
        try:
            t = Gaia.launch_job(sql).get_results()
            rows = [{c: (None if np.ma.is_masked(r[c]) else r[c].item() if hasattr(r[c], "item") else str(r[c])) for c in t.colnames} for r in t]
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(rows))
            return rows
        except Exception as error:
            problem = error
    raise RuntimeError(f"Gaia Archive query '{name}' failed: {problem}")


ORBIT_COLUMNS = ("period, period_error, t_periastron, t_periastron_error, eccentricity, eccentricity_error, semi_major_axis, semi_major_axis_error, inclination, inclination_error, "
                 "arg_periastron, arg_periastron_error, pos_ascending_node, pos_ascending_node_error, parallax, parallax_error, pmra, pmra_error, pmdec, pmdec_error, solution_type")


def dr4_published(row, source, label, extra=None):
    """A DR4 archive orbit row in the same shape as the papers' values. DR4 gives the periastron time in days from J2017.5."""
    out = {"source": source, "label": label, "table": row["solution_type"] + " solution", "uses": "astrometry and radial velocities" if "Spectro" in row["solution_type"] else "astrometry",
           "period": v(row["period"], row["period_error"]), "eccentricity": v(row["eccentricity"], row["eccentricity_error"]), "a0": v(row["semi_major_axis"], row["semi_major_axis_error"]),
           "inclination": v(row["inclination"], row["inclination_error"]), "node": v(row["pos_ascending_node"], row["pos_ascending_node_error"]),
           "arg_periastron": v(row["arg_periastron"], row["arg_periastron_error"]), "t_periastron": v(row["t_periastron"], row["t_periastron_error"]), "parallax": v(row["parallax"], row["parallax_error"]),
           "pm_east": v(row["pmra"], row["pmra_error"]), "pm_north": v(row["pmdec"], row["pmdec_error"])}
    out.update(extra or {})
    return out


def wrap(diff, turn):
    return (diff + turn / 2) % turn - turn / 2


def compare(ours, published, period):
    """
    One row per parameter: our value, each published value, how many combined standard errors apart
    they are, and a flag where that is more than FLAG_SIGMA. Angles are compared round the circle
    (the node modulo 180 degrees, which is all astrometry can tell) and periastron times modulo the
    period, with the period's own uncertainty carried over the orbits in between.
    """
    rows = []
    for key, label, unit, turn in PARAMETERS:
        mine = ours.get(key)
        row = {"key": key, "label": label, "unit": unit, "fit": mine, "published": []}
        for p in published:
            ref = p.get(key)
            if not ref or mine is None:
                row["published"].append(None)
                continue
            diff = mine["value"] - ref["value"]
            ref_error = ref["error"] or 0.0
            shown = ref["value"]
            if turn == "period":
                cycles = round(diff / period)
                diff -= cycles * period
                shown = ref["value"] + cycles * period
                ref_error = float(np.hypot(ref_error, cycles * (p["period"]["error"] or 0.0)))
            elif turn:
                diff = wrap(diff, turn)
                shown = mine["value"] - diff
            sigma = float(np.hypot(mine["error"], ref_error))
            n = abs(diff) / sigma if sigma > 0 else None
            row["published"].append({"value": shown, "error": ref_error, "difference": diff, "sigmas": n, "flag": bool(n is not None and n > FLAG_SIGMA)})
        rows.append(row)
    return rows


def fit_system(spec, cache):
    """A known system, named in the literature by its DR3 identifier."""
    dr3 = spec["dr3_source_id"]
    # ESA: the DR4 source list is independent of DR3's. The DR4 identifier comes from the crossmatch table, never by assumption.
    match = archive_rows(f"SELECT source_id, dr3_source_id, angular_distance, magnitude_difference, probable_match FROM gaiadr4.dr3_neighbourhood WHERE dr3_source_id = {dr3}", cache, f"match_{dr3}")
    probable = [m for m in match if str(m["probable_match"]).lower() == "true"]
    if len(probable) != 1:
        raise RuntimeError(f"{spec['name']}: expected one probable DR4 match for DR3 {dr3}, found {len(probable)}. Nothing written for it.")
    sid = int(probable[0]["source_id"])
    out = fit_source(spec, sid, cache)
    out.update({"dr3SourceId": str(dr3), "crossmatch": {"table": "gaiadr4.dr3_neighbourhood", "angularDistanceMas": probable[0]["angular_distance"], "sameIdentifier": sid == dr3}})
    return out


def fit_source(spec, sid, cache):
    """
    Fetch one DR4 source's epoch astrometry, fit an orbit, and return everything the viewer shows.
    `spec` gives id, name, what, search_periods, published (may be empty) and star_mass (may be None:
    then no companion mass is worked out, since it cannot be without one).
    """
    found = archive_rows(f"SELECT source_id, ra, dec, parallax, parallax_error, tentative_parallax_bias, pmra, pmdec, radial_velocity, phot_g_mean_mag, bp_rp, astrometry_origin FROM gaiadr4.gaia_source WHERE source_id = {sid}", cache, f"source_{sid}")
    if len(found) != 1:
        raise RuntimeError(f"{spec['name']}: source {sid} is not in gaiadr4.gaia_source ({len(found)} rows). Is it a DR4 identifier?")
    src = found[0]
    (src,) = archive_rows(f"SELECT source_id, ra, dec, parallax, parallax_error, tentative_parallax_bias, pmra, pmdec, radial_velocity, phot_g_mean_mag, bp_rp, astrometry_origin FROM gaiadr4.gaia_source WHERE source_id = {sid}", cache, f"source_{sid}")
    nss = archive_rows(f"SELECT {ORBIT_COLUMNS} FROM gaiadr4.nss_two_body_orbit WHERE source_id = {sid}", cache, f"nss_orbit_{sid}")
    bh = archive_rows(f"SELECT {ORBIT_COLUMNS}, gaia_black_hole_candidate_id, confidence_level, m1, m2, m2_lower, m2_upper FROM gaiadr4.bh_two_body_orbit WHERE source_id = {sid}", cache, f"bh_orbit_{sid}")

    table = epoch.fetch(sid, cache)
    obs, dropped = epoch.observations(table)
    args = lambda o: (o["w"], o["sigma"], o["t"], o["theta"], o["pf"])
    first = orbit.fit(*args(obs), period_range=spec["search_periods"])
    resid = obs["w"] - orbit.predict(obs["t"], obs["theta"], obs["pf"], list(first["linear"].values()), first["period"], first["eccentricity"], first["t_periastron"])
    keep = np.abs(resid) <= CLIP_SIGMA * first["error_used"]
    clipped = int((~keep).sum())
    if clipped:
        obs = {k: a[keep] for k, a in obs.items()}
        result = orbit.fit(*args(obs), period_range=spec["search_periods"])
    else:
        result = first
    ours = orbit.summarize(result)

    bias = src["tentative_parallax_bias"] or 0.0
    plx = ours["parallax"]["value"] - bias
    # Below this the distance is beyond 20 kpc or negative: no distance, size in au or mass can honestly be given.
    far = not plx > MIN_PARALLAX_FOR_DISTANCE
    m1 = spec.get("star_mass")
    if m1 and not far:
        mass = orbit.companion_mass(ours["a0"]["value"], plx, ours["period"]["value"], m1["value"])
        # Its uncertainty by the same sampling as the angles, with the star's mass drawn from its own error.
        rng = np.random.default_rng(2)
        draws = rng.multivariate_normal(result["vector"], result["covariance"], size=4000, method="svd")
        draws = draws[(draws[:, 1] >= 0) & (draws[:, 1] < 1)]
        a_draw = orbit.campbell(draws[:, 8], draws[:, 9], draws[:, 10], draws[:, 11])[0]
        masses = [orbit.companion_mass(a, max(q[7] - bias, 1e-3), np.exp(q[0]), max(rng.normal(m1["value"], m1["error"]), 0.05)) for a, q in zip(a_draw, draws)]
        ours["companion_mass"] = {"value": mass, "error": float(np.std(masses))}

    published = list(spec["published"])
    for row in nss:
        published.append(dr4_published(row, DR4_NSS, f"Gaia DR4 catalog ({row['solution_type']})"))
    for row in bh:
        err = None if row["m2_upper"] is None else (row["m2_upper"] - row["m2_lower"]) / 2
        published.append(dr4_published(row, DR4_BH, f"Gaia DR4 black-hole table ({row['solution_type']})", {"companion_mass": v(row["m2"], err)}))

    lin = list(result["linear"].values())
    model = orbit.predict(obs["t"], obs["theta"], obs["pf"], lin, result["period"], result["eccentricity"], result["t_periastron"])
    single = orbit.predict(obs["t"], obs["theta"], obs["pf"], lin[:5] + [0, 0, 0, 0], result["period"], result["eccentricity"], result["t_periastron"])
    wobble = epoch.per_transit(obs, obs["w"] - single, result["error_used"])
    after = epoch.per_transit(obs, obs["w"] - model, result["error_used"])
    orbit_only = orbit.predict(wobble["t"], wobble["theta"], np.zeros(len(wobble["t"])), [0, 0, 0, 0, 0] + lin[5:], result["period"], result["eccentricity"], result["t_periastron"])
    no_orbit = orbit.single_star(*args(obs))
    resid_single = epoch.per_transit(obs, obs["w"] - orbit.design(obs["t"], obs["theta"], obs["pf"], 1.0, 0.0, 0.0)[:, :5] @ no_orbit[0], result["error_used"])

    # Where to put its marker: Gaia's catalog parallax and motion where it gives them, else this fit's.
    cat = src["parallax"] is not None and src["pmra"] is not None and src["parallax"] - bias > MIN_PARALLAX_FOR_DISTANCE
    dist = pos = vel = None
    if cat or not far:
        dist = float(convert.distance_pc(src["parallax"] if cat else ours["parallax"]["value"], bias))
        pos, vel = convert.to_viewer_frame(src["ra"], src["dec"], dist, src["pmra"] if cat else ours["pm_east"]["value"], src["pmdec"] if cat else ours["pm_north"]["value"],
                                           src["radial_velocity"] if src["radial_velocity"] is not None else np.nan)
    rnd = lambda a, d=5: [round(float(x), d) for x in a]
    return {
        "id": spec["id"], "name": spec["name"], "what": spec["what"], "kind": spec.get("kind", "known"),
        "sourceId": str(sid),
        "ra": src["ra"], "dec": src["dec"], "distancePc": dist, "g": src["phot_g_mean_mag"], "bpRp": src["bp_rp"],
        "position": None if pos is None else rnd(pos, 6), "velocity": None if vel is None else [float(x) for x in vel],
        "starMass": m1 or None,
        "fit": {
            "parameters": ours,
            "thieleInnes": {k: result["linear"][k] for k in ("A", "B", "F", "G")},
            "parallaxBiasMas": bias, "orbitAu": None if far else ours["a0"]["value"] / plx,
            "quality": {"measurements": result["n"], "transits": int(len(wobble["t"])), "degreesOfFreedom": result["dof"], "rmsMas": result["rms"], "extraNoiseMas": result["jitter"],
                        "chi2WithQuotedErrors": result["chi2_formal_errors"], "chi2": result["chi2"], "chi2NoOrbit": result["chi2_single_star"],
                        "spanDays": result["span_days"], "orbitsCovered": result["period_covered"], "clipped": clipped, "leftOut": dropped},
            "periodScan": {"period": rnd(result["period_profile"]["period"][::3], 2), "chi2": rnd(result["period_profile"]["chi2"][::3], 1)},
            "caution": None if result["period_covered"] >= 1 else f"The data cover {result['period_covered']:.2f} of one orbit. The period, and the orbit's size and timing with it, rest on an arc; their true uncertainty is larger than the formal errors, which assume the best fit is the only good one.",
        },
        "published": [{"label": p["label"], "cite": p["source"]["cite"], "url": p["source"]["url"], "table": p["table"], "uses": p["uses"]} for p in published],
        "comparison": compare(ours, published, ours["period"]["value"]),
        "transits": {
            "tDays": rnd(wobble["t"], 4), "scanAngleDeg": rnd(np.degrees(wobble["theta"]), 4), "parallaxFactor": rnd(wobble["pf"], 5), "ccds": [int(n) for n in wobble["n"]],
            "wobbleMas": rnd(wobble["value"], 4), "errorMas": rnd(wobble["error"], 4), "modelMas": rnd(orbit_only, 4), "residualMas": rnd(after["value"], 4),
            "residualNoOrbitMas": rnd(resid_single["value"], 4),
        },
    }


def main(argv=None):
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument("--fresh", action="store_true", help="discard cached downloads and ask the archive again")
    opts = args.parse_args(argv)
    if opts.fresh and CACHE.exists():
        shutil.rmtree(CACHE)
    CACHE.mkdir(parents=True, exist_ok=True)
    systems, failed = [], []
    for spec in SYSTEMS:
        print(f"{spec['name']} ...", flush=True)
        try:
            systems.append(fit_system(spec, CACHE))
        except Exception as error:  # a lookup that fails is reported, never papered over
            failed.append({"name": spec["name"], "problem": str(error)})
            print(f"  FAILED: {error}", flush=True)
    if not systems:
        sys.exit("No system could be built. Nothing written.")
    out = {
        "source": "Gaia DR4 epoch astrometry (ESA/Gaia/DPAC), fetched from the Gaia Archive through DataLink; orbits fitted by pipeline/gaia_pipeline/orbit.py",
        "acknowledgment": ACKNOWLEDGMENT, "generatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "epoch": "J2017.5 (JD 2457936.875 TCB); times are days from it",
        "conventions": "Scan angle from north toward east; along-scan position = east*sin(angle) + north*cos(angle). Node from north toward east, in [0,180) (astrometry cannot tell it from node+180). Inclination above 90 degrees: clockwise on the sky.",
        "flagSigma": FLAG_SIGMA, "failed": failed, "systems": systems,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "systems.json").write_text(json.dumps(out, indent=1) + "\n")
    for s in systems:
        q = s["fit"]["quality"]
        print(f"{s['name']}: {q['measurements']} measurements in {q['transits']} transits, rms {q['rmsMas']:.3f} mas, extra noise {q['extraNoiseMas']:.3f} mas, {q['orbitsCovered']:.2f} orbits covered, clipped {q['clipped']}")
        for row in s["comparison"]:
            if not row["fit"]:
                continue
            cells = ["   --   " if p is None else f"{p['value']:.4g}±{p['error']:.2g} ({p['sigmas']:.1f}σ{'!' if p['flag'] else ''})" for p in row["published"]]
            print(f"  {row['label'][:28]:28s} {row['fit']['value']:.5g}±{row['fit']['error']:.2g} | " + " | ".join(cells))


if __name__ == "__main__":
    main()
