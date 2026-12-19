"""Coordinate and unit conversions, checked against textbook constants, the viewer's own JavaScript, and astropy."""
import numpy as np
import astropy.units as u
from astropy.coordinates import SkyCoord
from astropy.time import Time

from gaia_pipeline.convert import (KMS_PC_YR, MAS_YR, PC_KM, absolute_magnitude, basis, distance_pc, moved,
                                   space_velocity, to_sky, to_viewer_frame)


def test_units_are_what_they_say():
    # One kilometer a second is close to one parsec in a million years (0.978 Myr).
    assert abs(1 / KMS_PC_YR - 977_792) < 1
    # One arcsecond a year at one parsec is 4.74 km/s, the constant every textbook quotes.
    assert abs((1000 * MAS_YR) / KMS_PC_YR - 4.74047) < 1e-4
    # The parsec of IAU 2015 Resolution B2, as astropy has it.
    assert abs(PC_KM / u.pc.to(u.km) - 1) < 1e-12


def test_axes_are_icrs():
    p, e, n = basis(0.0, 0.0)
    assert np.allclose(p, [1, 0, 0]) and np.allclose(e, [0, 1, 0]) and np.allclose(n, [0, 0, 1])
    p, _, _ = basis(np.radians(90), 0.0)
    assert np.allclose(p, [0, 1, 0])
    p, _, _ = basis(0.3, np.radians(90))
    assert np.allclose(p, [0, 0, 1])
    # Right-handed at any place: east cross north points outward.
    p, e, n = basis(1.234, -0.5)
    assert np.allclose(np.cross(e, n), p)


def test_agrees_with_the_viewers_javascript():
    # The same case tests/stars.test.ts holds scripts/lib/stars.mjs to: HYG v4.4 id 1 (HIP 1).
    v = space_velocity(np.radians(0.00006 * 15), np.radians(1.089009), 219.7802, -5.2, -1.88, np.nan)
    assert np.allclose(v, [0.00000004, -0.00000554, -0.000002], atol=5e-9)


def test_directions_of_motion():
    ra, dec = np.radians(100.0), np.radians(20.0)
    p, _, _ = basis(ra, dec)
    start = p * 10
    after = lambda pmra, pmdec, rv: moved(start, space_velocity(ra, dec, 10.0, pmra, pmdec, rv), 1000)
    # 1000 mas/yr for 1000 years is 1000 arcseconds.
    assert abs(to_sky(after(0, 1000, np.nan))[1] - (20 + 1000 / 3600)) < 0.005
    assert to_sky(after(1000, 0, np.nan))[0] > 100.29
    assert abs(np.linalg.norm(after(0, 0, 100)) - (10 + 100 * KMS_PC_YR * 1000)) < 1e-9


def test_parallax_bias_is_subtracted():
    # A negative bias means the catalog parallax is too small, so the star is nearer than 1/parallax.
    assert abs(distance_pc(10.0) - 100) < 1e-12
    assert distance_pc(10.0, -0.05) < 100
    assert abs(distance_pc(10.0, -0.05) - 1000 / 10.05) < 1e-12


def test_running_back_to_j2000_and_forward_again_returns_the_catalog_row():
    rng = np.random.default_rng(4)
    n = 500
    ra, dec = rng.uniform(0, 360, n), np.degrees(np.arcsin(rng.uniform(-1, 1, n)))
    dist, pmra, pmdec, rv = rng.uniform(1.3, 100, n), rng.normal(0, 500, n), rng.normal(0, 500, n), rng.normal(0, 60, n)
    pos, vel = to_viewer_frame(ra, dec, dist, pmra, pmdec, rv)
    ra2, dec2, d2 = to_sky(moved(pos, vel, 17.5))
    assert np.allclose(ra2, ra, atol=1e-10) and np.allclose(dec2, dec, atol=1e-10) and np.allclose(d2, dist, rtol=1e-12)


def test_agrees_with_astropy_space_motion():
    # An independent implementation: astropy (ERFA) moves a star along a straight line through space too.
    # ERFA also allows for light-travel time: the motion seen from here is the true motion stretched by
    # about 1/(1 - v_radial/c). This pipeline, like the viewer's existing star files, leaves that out, so
    # the two may differ by up to v/c of the distance traveled (under 0.1% for any star near the Sun)
    # and by no more. Barnard's star (the fastest across the sky), a slow distant star, one near the pole.
    rows = [(269.45, 4.74, 1.83, -801.6, 10362.4, -110.5), (10.0, -45.0, 95.0, 12.0, -7.0, 30.0), (200.0, 88.5, 40.0, 300.0, -250.0, -20.0)]
    for ra, dec, dist, pmra, pmdec, rv in rows:
        pos, vel = to_viewer_frame(ra, dec, dist, pmra, pmdec, rv)
        c = SkyCoord(ra=ra * u.deg, dec=dec * u.deg, distance=dist * u.pc, pm_ra_cosdec=pmra * u.mas / u.yr, pm_dec=pmdec * u.mas / u.yr,
                     radial_velocity=rv * u.km / u.s, frame="icrs", obstime=Time(2017.5, format="jyear"))
        speed_over_c = np.linalg.norm(vel) / KMS_PC_YR / 299_792.458
        for year in (2000.0, 7017.5):
            ours = moved(pos, vel, year - 2000.0)
            theirs = c.apply_space_motion(new_obstime=Time(year, format="jyear")).cartesian.xyz.to_value(u.pc)
            traveled = np.linalg.norm(vel) * abs(year - 2017.5)
            assert np.linalg.norm(ours - theirs) <= 1.5 * speed_over_c * traveled + 1e-9, (ra, year, ours - theirs)


def test_a_star_without_radial_velocity_keeps_its_distance_at_first():
    pos, vel = to_viewer_frame(50.0, 10.0, 20.0, 100.0, -50.0, np.nan)
    p, _, _ = basis(np.radians(50.0), np.radians(10.0))
    assert abs(np.dot(vel, p)) < 1e-18


def test_absolute_magnitude():
    assert absolute_magnitude(5.0, 10.0) == 5.0
    assert abs(absolute_magnitude(10.0, 100.0) - 5.0) < 1e-12
