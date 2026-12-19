"""The cuts that define the sample."""
import numpy as np

from gaia_pipeline.query import FETCH_MIN_PARALLAX, count_query, queries, rows_in
from gaia_pipeline.sample import MIN_PARALLAX_MAS, choose, suspect_speed, trusted_radial_velocity

nan = np.nan


def test_each_cut_removes_what_it_should():
    #            kept    no pm  noisy  too far  no G   kept by bias
    parallax = [20.0,   20.0,  20.0,  9.99,    20.0,  9.96]
    error =    [0.1,    0.1,   2.5,   0.1,     0.1,   0.1]
    bias =     [-0.03,  -0.03, -0.03, nan,     -0.03, -0.05]
    pmra =     [1.0,    nan,   1.0,   1.0,     1.0,   1.0]
    g =        [10.0,   10.0,  10.0,  10.0,    nan,   10.0]
    keep, counts = choose(parallax, error, bias, pmra, pmra, g)
    assert list(keep) == [True, False, False, False, False, True]
    assert [left for _, left in counts] == [6, 4, 3, 2]


def test_a_missing_bias_leaves_the_parallax_alone():
    keep, _ = choose([10.0, 9.999], [0.1, 0.1], [nan, nan], [0.0, 0.0], [0.0, 0.0], [5.0, 5.0])
    assert list(keep) == [True, False]


def test_the_archive_is_asked_for_more_than_is_kept():
    # DR4's bias is never beyond -0.08 mas; the fetch margin must cover it many times over.
    assert MIN_PARALLAX_MAS - FETCH_MIN_PARALLAX >= 0.4
    q = queries()
    assert all("gaiadr4." in text and "gaiadr3" not in text for text in q.values())
    singles = [text for name, text in q.items() if name.startswith("single")]
    # The slices of right ascension cover the whole circle once.
    assert "g.ra >= 0 " in singles[0] and singles[-1].endswith("g.ra < 360")


def test_a_radial_velocity_from_a_weak_spectrum_is_set_aside():
    #                                      good   weak    none   from an orbit solution (no number given)
    rv = trusted_radial_velocity([20.0, 850.0, nan, -35.0], [40.0, 3.2, nan, nan])
    assert rv[0] == 20.0 and np.isnan(rv[1]) and np.isnan(rv[2]) and rv[3] == -35.0


def test_every_download_can_be_checked_against_the_archives_own_count(tmp_path):
    for text in queries().values():
        c = count_query(text)
        assert c.startswith("SELECT COUNT(*) AS n FROM gaiadr4.") and c.endswith(text[text.index(" WHERE "):])
    f = tmp_path / "x.csv"
    f.write_text("source_id,ra\n1,2.0\n3,4.0\n")
    assert rows_in(f) == 2
    f.write_text("")
    assert rows_in(f) == 0


def test_a_star_faster_than_the_galaxy_can_hold_is_marked():
    assert list(suspect_speed([30.0, 499.9, 500.1, 888.0])) == [False, False, True, True]
