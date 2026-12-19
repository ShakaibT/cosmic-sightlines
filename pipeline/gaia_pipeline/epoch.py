"""
Gaia DR4 epoch astrometry: fetching it, and turning the archive's table into the plain arrays the
orbit fit takes. Column names and meanings are from the DR4 data model (epoch_astrometry) and
documentation section 4.5.1, read 2026-12-18.

One row of the archive's table is one crossing of the focal plane. Its per-CCD columns are arrays of
ten: the sky mapper first, then the nine astrometric CCDs (AF1 to AF9). Only the nine are used: the
documentation says the sky mapper's errors are badly underestimated and strongly advises against it.
"""
from pathlib import Path

import numpy as np

#: J2017.5 (Gaia DR4's reference epoch) in nanoseconds from J2010.0, the zero of obs_time_tcb.
J2017_5_NS = 7.5 * 365.25 * 86400e9
#: Julian date (TCB) of J2017.5.
J2017_5_JD = 2457936.875
NS_PER_DAY = 86400e9
#: An along-scan position beyond this many mas from the reference point is not a real measurement. The documentation
#: warns of values far outside any real window; the threshold itself is this pipeline's choice.
MAX_ABS_W = 1.0e5


def fetch(source_id, cache, tries=5):
    """The epoch astrometry table of one source, through DataLink; kept in the cache as ECSV."""
    from astropy.table import Table
    path = Path(cache) / f"epoch_astrometry_{source_id}.ecsv"
    if path.exists():
        return Table.read(path)
    from astroquery.gaia import Gaia
    problem = None
    for _ in range(tries):
        try:
            got = Gaia.load_data(ids=[source_id], data_release="Gaia DR4", retrieval_type="EPOCH_ASTROMETRY", data_structure="DATAMODEL_GAIA", format="votable")
            (item,) = got.values()
            table = item[0].to_table()
            if len(table) == 0 or set(np.asarray(table["source_id"]).tolist()) != {source_id}:
                raise ValueError("the archive's answer is empty or for another source")
            path.parent.mkdir(parents=True, exist_ok=True)
            table.write(path, overwrite=True)
            return table
        except Exception as error:
            problem = error
    raise RuntimeError(f"Epoch astrometry for {source_id} could not be fetched: {problem}")


def _row(value, dtype=np.float64, fill=np.nan):
    return np.ma.filled(np.ma.asarray(value, dtype=dtype), fill)


def observations(table):
    """
    One entry per usable CCD measurement, as arrays:
      w, sigma  along-scan position and its quoted error, mas
      t         barycentric time, days from J2017.5 (TCB): the time at Gaia plus the light-travel correction
      theta     scan position angle, radians, from north toward east
      pf        along-scan parallax factor
      transit   index of the focal-plane crossing the measurement belongs to
    and a count of what was left out, by reason.
    """
    cols = {k: [] for k in ("w", "sigma", "t", "theta", "pf", "transit")}
    dropped = {"sky mapper": 0, "no measurement": 0, "out of range": 0, "not used in Gaia's own solution": 0}
    for k, r in enumerate(table):
        w, s = _row(r["centroid_pos_al"]), _row(r["centroid_pos_error_al"])
        theta, t = _row(r["scan_pos_angle"]), _row(r["obs_time_tcb"])
        used = _row(r["used_by_agis_al"], dtype=bool, fill=False)
        dropped["sky mapper"] += 1
        for j in range(1, len(w)):
            if not (np.isfinite(w[j]) and np.isfinite(s[j]) and s[j] > 0 and np.isfinite(theta[j]) and np.isfinite(t[j])):
                dropped["no measurement"] += 1
            elif abs(w[j]) > MAX_ABS_W:
                dropped["out of range"] += 1
            elif not used[j]:
                dropped["not used in Gaia's own solution"] += 1
            else:
                cols["w"].append(w[j]); cols["sigma"].append(s[j]); cols["theta"].append(np.radians(theta[j]))
                cols["t"].append((t[j] + float(r["obs_time_bary_corr"]) - J2017_5_NS) / NS_PER_DAY)
                cols["pf"].append(float(r["parallax_factor_al"])); cols["transit"].append(k)
    out = {k: np.asarray(v, dtype=np.int64 if k == "transit" else np.float64) for k, v in cols.items()}
    return out, dropped


def per_transit(obs, values, errors):
    """
    Weighted mean of a per-CCD quantity over each focal-plane crossing: one point per crossing for
    plotting. The nine CCDs of a crossing are a few seconds apart and share a scan angle to a
    thousandth of a degree, so they measure the same thing nine times. Returns arrays over crossings:
    time, scan angle (radians), parallax factor, mean value, its error, and the number of CCDs.
    """
    ids = np.unique(obs["transit"])
    out = {k: np.zeros(len(ids)) for k in ("t", "theta", "pf", "value", "error", "n")}
    for i, k in enumerate(ids):
        m = obs["transit"] == k
        wt = 1 / errors[m] ** 2
        out["t"][i], out["pf"][i], out["n"][i] = obs["t"][m].mean(), obs["pf"][m].mean(), m.sum()
        out["theta"][i] = np.arctan2(np.sin(obs["theta"][m]).mean(), np.cos(obs["theta"][m]).mean())
        out["value"][i] = np.sum(values[m] * wt) / wt.sum()
        out["error"][i] = 1 / np.sqrt(wt.sum())
    return out
