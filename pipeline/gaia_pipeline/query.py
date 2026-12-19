"""
The questions put to the Gaia Archive, and the fetching. Every table and column name here was read
from the DR4 archive's own metadata (tap_schema) on 2026-12-18; none is carried over from DR3.

Results are kept as CSV files in the cache folder, one per query, each checked against the archive's
own row count, so a run that stops half-way carries on where it left off. `--fresh` in build.py throws the cache away.
"""
import time
from pathlib import Path

RELEASE = "Gaia DR4"
SOURCE = "gaiadr4.gaia_source"
#: Fetched a little beyond 100 pc (10 mas): the zero-point correction is at most 0.08 mas, so nothing that ends inside is missed.
FETCH_MIN_PARALLAX = 9.5
#: Slices of right ascension, so no single download is large.
RA_BANDS = 8

_PHOT = "g.phot_g_mean_mag, g.bp_rp, g.radial_velocity, g.radial_velocity_error, g.rv_expected_sig_to_noise, g.tentative_parallax_bias"
_COLUMNS = f"g.source_id, g.ra, g.dec, g.parallax, g.parallax_error, g.pmra, g.pmdec, {_PHOT}"
#: Non-single-star tables whose solution replaces the single-star one in gaia_source.
BINARY_ORIGINS = ("nss_two_body_orbit", "nss_multiple_orbits", "nss_vim_fl")
#: Non-single-star tables holding a parallax for sources that gaia_source leaves without one (DR4 known issues).
RECOVERY_TABLES = ("nss_acceleration_astro", "nss_two_body_orbit")


def queries():
    """Name and ADQL of every query, in the order they are run."""
    out = {}
    width = 360 // RA_BANDS
    for k in range(RA_BANDS):
        # Single-star solutions that DPAC does not flag as unreliable.
        out[f"single_{k:02d}of{RA_BANDS:02d}"] = (
            f"SELECT {_COLUMNS} FROM {SOURCE} AS g WHERE g.parallax >= {FETCH_MIN_PARALLAX} "
            f"AND g.astrometry_origin = 'all_source_astrometry' AND g.unreliable_astrometry = 'false' "
            f"AND g.ra >= {k * width} AND g.ra < {(k + 1) * width}"
        )
    origins = ", ".join(f"'{o}'" for o in BINARY_ORIGINS)
    # Binaries and multiples: gaia_source carries the motion of the system's center from the orbit solution.
    out["binary"] = f"SELECT {_COLUMNS} FROM {SOURCE} AS g WHERE g.parallax >= {FETCH_MIN_PARALLAX} AND g.astrometry_origin IN ({origins})"
    for table in RECOVERY_TABLES:
        # Binaries with no parallax in gaia_source: position, parallax and motion from the non-single-star table itself.
        out[f"recovered_{table}"] = (
            f"SELECT g.source_id, n.ra, n.dec, n.parallax, n.parallax_error, n.pmra, n.pmdec, {_PHOT}, n.solution_type "
            f"FROM gaiadr4.{table} AS n JOIN {SOURCE} AS g ON g.source_id = n.source_id "
            f"WHERE g.parallax IS NULL AND n.parallax >= {FETCH_MIN_PARALLAX}"
        )
    return out


def count_query(adql):
    """The ADQL that counts the rows a query should return."""
    return "SELECT COUNT(*) AS n" + adql[adql.index(" FROM "):]


def rows_in(path):
    """Data rows in a downloaded CSV file (lines after the header)."""
    with open(path, "rb") as f:
        return max(0, sum(1 for _ in f) - 1)


def fetch(name, adql, cache, tries=6):
    """
    Run one query as an asynchronous archive job and save its rows as CSV. Returns the file's path
    and the number of rows the archive says the query has.

    The archive is first asked how many rows the query has, and a download with any other number is
    thrown away and asked for again: on 2026-12-18 the archive returned one result cut short at
    32,769 rows of 39,197 with no error. The expected count is kept beside the download so a cached
    file is checked the same way.
    """
    path, tally = Path(cache) / f"{name}.csv", Path(cache) / f"{name}.count"
    if path.exists() and tally.exists() and rows_in(path) == int(tally.read_text()):
        return path, int(tally.read_text())
    # Imported here so the tests and the arithmetic never need the network library.
    from astroquery.gaia import Gaia
    Gaia.ROW_LIMIT = -1
    part = path.with_suffix(".part")
    problem = None
    for attempt in range(1, tries + 1):
        try:
            expected = int(Gaia.launch_job(count_query(adql)).get_results()["n"][0])
            Gaia.launch_job_async(adql, dump_to_file=True, output_format="csv", output_file=str(part))
            got = rows_in(part)
            if got != expected:
                raise ValueError(f"the archive returned {got:,} rows where the query has {expected:,}")
            part.rename(path)
            tally.write_text(str(expected))
            return path, expected
        except Exception as error:  # the archive answers 500, times out or cuts a result short now and then
            problem = error
            part.unlink(missing_ok=True)
            print(f"  {name}: attempt {attempt} of {tries} failed ({str(error).strip().splitlines()[0][:120]})", flush=True)
            if attempt < tries:
                time.sleep(30 * attempt)
    raise RuntimeError(f"Gaia Archive query '{name}' failed {tries} times; nothing was written. Last problem: {problem}") from problem
