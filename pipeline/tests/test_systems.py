"""Reading the archive's epoch table, and comparing a fit with published values. No network: the table is made here."""
import numpy as np
from astropy.table import Table

from gaia_pipeline import epoch
from gaia_pipeline.systems import SYSTEMS, compare


def transit(t_ns, w, used=None):
    ccd = lambda v: np.asarray(v, dtype=object)
    return {"obs_time_tcb": [float(t_ns + k * 4.9e9) for k in range(10)], "obs_time_bary_corr": 2.0e11, "scan_pos_angle": [90.0] * 10,
            "parallax_factor_al": 0.5, "centroid_pos_al": w, "centroid_pos_error_al": [0.1] * 10, "used_by_agis_al": used or [False] + [True] * 9}


def test_only_real_astrometric_ccd_measurements_are_kept():
    nan = float("nan")
    rows = [transit(epoch.J2017_5_NS, [5.0] + [1.0] * 9),
            transit(epoch.J2017_5_NS + 86400e9, [5.0, 1.0, nan, 4.0e6] + [1.0] * 6, [False, True, True, True, False] + [True] * 5)]
    obs, dropped = epoch.observations(Table(rows=rows))
    # 9 from the first crossing; the second loses one missing, one absurd, one Gaia itself set aside.
    assert len(obs["w"]) == 9 + 6
    assert dropped == {"sky mapper": 2, "no measurement": 1, "out of range": 1, "not used in Gaia's own solution": 1}
    assert not np.any(obs["w"] == 5.0)   # the sky mapper's value never gets in
    # Time: nanoseconds from J2010 at Gaia, plus the light-travel correction, as days from J2017.5.
    assert abs(obs["t"][0] - (4.9e9 + 2.0e11) / 86400e9) < 1e-9
    assert np.allclose(obs["theta"], np.pi / 2) and np.allclose(obs["pf"], 0.5)
    assert list(np.unique(obs["transit"])) == [0, 1]


def test_one_point_per_crossing_is_the_weighted_mean():
    rows = [transit(epoch.J2017_5_NS, [0.0] + [1.0, 3.0] + [2.0] * 7)]
    obs, _ = epoch.observations(Table(rows=rows))
    got = epoch.per_transit(obs, obs["w"], obs["sigma"])
    assert abs(got["value"][0] - 2.0) < 1e-12 and abs(got["error"][0] - 0.1 / 3) < 1e-12 and got["n"][0] == 9


def test_comparison_counts_standard_errors_and_flags_disagreement():
    v = lambda value, error: {"value": value, "error": error}
    ours = {"period": v(100.0, 3.0), "node": v(179.0, 1.0), "arg_periastron": v(359.0, 1.0), "t_periastron": v(5.0, 1.0), "eccentricity": v(0.5, 0.01)}
    pub = [{"period": v(104.0, 4.0), "node": v(1.0, 1.0), "arg_periastron": v(-2.0, 1.0), "t_periastron": v(-296.0, 1.0), "eccentricity": v(0.6, 0.01)}]
    rows = {r["key"]: r for r in compare(ours, pub, 100.0)}
    assert abs(rows["period"]["published"][0]["sigmas"] - 0.8) < 1e-9 and not rows["period"]["published"][0]["flag"]
    # Angles go round: 179 and 1 degrees are 2 apart for a node (known modulo 180); 359 and -2 are 1 apart.
    assert abs(rows["node"]["published"][0]["difference"] + 2.0) < 1e-9
    assert abs(rows["arg_periastron"]["published"][0]["difference"] - 1.0) < 1e-9
    # Periastron three orbits earlier: brought forward by three periods, the period's error carried along (3 x 4 days).
    p = rows["t_periastron"]["published"][0]
    assert abs(p["value"] - 4.0) < 1e-9 and abs(p["error"] - np.hypot(1.0, 12.0)) < 1e-9 and not p["flag"]
    # Seven standard errors apart is flagged.
    assert rows["eccentricity"]["published"][0]["flag"]
    # A parameter one side lacks gives no comparison rather than a made-up one.
    assert rows["parallax"]["fit"] is None and rows["parallax"]["published"] == [None]


def test_published_values_carry_their_source():
    for spec in SYSTEMS:
        assert spec["dr3_source_id"] > 0 and spec["star_mass"]["source"]
        for p in spec["published"]:
            assert p["source"]["cite"] and p["source"]["url"].startswith("https://arxiv.org/abs/") and p["table"]
