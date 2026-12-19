"""The orbit model and the fit, on orbits made up for the purpose, where the right answer is known."""
import numpy as np

from gaia_pipeline.orbit import campbell, companion_mass, design, eccentric_anomaly, fit, orbit_xy, predict, summarize, thiele_innes

rad = np.radians


def test_keplers_equation_is_solved():
    for e in (0.0, 0.3, 0.9, 0.99):
        m = np.linspace(-10, 10, 2001)
        big = eccentric_anomaly(m, e)
        assert np.max(np.abs(np.mod(big - e * np.sin(big) - m + np.pi, 2 * np.pi) - np.pi)) < 1e-10


def test_the_orbit_starts_at_periastron_and_closes():
    x, y = orbit_xy(np.array([100.0, 150.0, 200.0]), 100.0, 0.4, 100.0)
    # At periastron the star is 1 - e from the focus; half a period later, 1 + e on the other side.
    assert np.allclose([x[0], y[0]], [0.6, 0.0]) and np.allclose([x[1], y[1]], [-1.4, 0.0], atol=1e-9) and np.allclose([x[2], y[2]], [0.6, 0.0], atol=1e-9)


def test_a_face_on_circle_runs_from_north_toward_east():
    # Inclination 0, node 0, periastron 0: the star starts due north and moves counterclockwise on the sky (toward east).
    a, b, f, g = thiele_innes(2.0, 0.0, 0.0, 0.0)
    assert np.allclose([a, b, f, g], [2, 0, 0, 2])
    x, y = orbit_xy(25.0, 100.0, 0.0, 0.0)   # a quarter of an orbit later
    north, east = a * x + f * y, b * x + g * y
    assert abs(north) < 1e-9 and abs(east - 2.0) < 1e-9
    # Tipped past 90 degrees the same orbit runs the other way.
    a, b, f, g = thiele_innes(2.0, rad(180.0), 0.0, 0.0)
    assert (b * x + g * y) < -1.99


def test_thiele_innes_and_back():
    rng = np.random.default_rng(3)
    for _ in range(300):
        a0, inc, node, argp = rng.uniform(0.1, 30), rad(rng.uniform(1, 179)), rad(rng.uniform(0, 180)), rad(rng.uniform(0, 360))
        got = campbell(*thiele_innes(a0, inc, node, argp))
        assert np.allclose(got, [a0, inc, node, argp], atol=1e-8), (np.degrees([inc, node, argp]), np.degrees(got[1:]))


def test_the_node_is_ambiguous_by_half_a_turn_and_reported_below_180():
    # Astrometry cannot tell these two apart; both give the same constants.
    one = thiele_innes(3.0, rad(60), rad(40), rad(70))
    two = thiele_innes(3.0, rad(60), rad(220), rad(250))
    assert np.allclose(one, two)
    assert abs(np.degrees(campbell(*two)[2]) - 40) < 1e-8


def test_the_measurement_is_one_coordinate_along_the_scan():
    # A star displaced 1 mas east: a scan toward the east sees +1, toward the north 0, toward the west -1.
    lin = [1.0, 0, 0, 0, 0, 0, 0, 0, 0]
    w = predict(np.zeros(3), rad([90.0, 0.0, 270.0]), np.zeros(3), lin, 100.0, 0.0, 0.0)
    assert np.allclose(w, [1, 0, -1], atol=1e-12)
    # Proper motion of 10 mas/yr north, seen a year later by a northward scan; parallax enters through its factor.
    lin = [0, 0, 0, 10.0, 2.0, 0, 0, 0, 0]
    w = predict(np.array([365.25]), rad([0.0]), np.array([-0.5]), lin, 100.0, 0.0, 0.0)
    assert np.allclose(w, [10.0 - 1.0])
    assert design(np.zeros(4), np.zeros(4), np.zeros(4), 50.0, 0.2, 0.0).shape == (4, 9)


def synthetic(period, e, t_peri, a0, inc, node, argp, noise, n=70, per_transit=8, seed=0, span=(-1000.0, 850.0), claimed=None):
    """Made-up Gaia-like data: transits at scattered times and scan angles, several CCDs each."""
    rng = np.random.default_rng(seed)
    t = np.repeat(np.sort(rng.uniform(*span, n)), per_transit) + np.tile(np.arange(per_transit) * 5e-5, n)
    theta = np.repeat(rng.uniform(0, 2 * np.pi, n), per_transit)
    # A parallax factor with a yearly rhythm that depends on the scan direction, as the real one does.
    pf = np.sin(2 * np.pi * t / 365.25 + 0.7) * np.sin(theta) + 0.4 * np.cos(2 * np.pi * t / 365.25) * np.cos(theta)
    lin = np.r_[0.3, -0.2, -7.7, -25.8, 2.06, thiele_innes(a0, rad(inc), rad(node), rad(argp))]
    w = predict(t, theta, pf, lin, period, e, t_peri) + rng.normal(0, noise, len(t))
    return w, np.full(len(t), claimed or noise), t, theta, pf


def test_the_fit_recovers_an_orbit_the_data_cover_many_times():
    truth = dict(period=185.6, e=0.45, t_peri=8.0, a0=2.67, inc=126.6, node=97.8, argp=12.8)
    r = fit(*synthetic(**truth, noise=0.12), period_range=(30, 3000), periods=300)
    s = summarize(r)
    for key, want, turn in (("period", 185.6, None), ("eccentricity", 0.45, None), ("a0", 2.67, None), ("inclination", 126.6, None),
                            ("node", 97.8, 180), ("arg_periastron", 12.8, 360), ("parallax", 2.06, None), ("pm_east", -7.7, None), ("pm_north", -25.8, None)):
        diff = s[key]["value"] - want
        if turn:
            diff = (diff + turn / 2) % turn - turn / 2
        assert abs(diff) < 4 * s[key]["error"] + 1e-9, (key, s[key], want)
        assert s[key]["error"] > 0
    # Tight where it should be: the period to a fraction of a day, the size to a few percent.
    assert s["period"]["error"] < 0.5 and s["a0"]["error"] < 0.1
    # The periastron time agrees up to whole periods.
    assert abs((s["t_periastron"]["value"] - 8.0 + 92.8) % 185.6 - 92.8) < 4 * s["t_periastron"]["error"]
    # No extra noise is needed when the errors are honest, and an orbit beats no orbit by a wide margin.
    assert r["jitter"] < 0.05 and r["chi2_single_star"] > 20 * r["chi2"]
    assert r["period_covered"] > 9


def test_underestimated_errors_are_found_out():
    truth = dict(period=185.6, e=0.45, t_peri=8.0, a0=2.67, inc=126.6, node=97.8, argp=12.8)
    r = fit(*synthetic(**truth, noise=0.2, claimed=0.1), period_range=(30, 3000), periods=300)
    # True scatter 0.2 against a claimed 0.1: the missing part is sqrt(0.2^2 - 0.1^2) = 0.17.
    assert abs(r["jitter"] - 0.173) < 0.03
    assert abs(r["chi2"] - r["dof"]) < 1 and r["chi2_formal_errors"] > 3 * r["dof"]


def test_an_orbit_longer_than_the_data_is_reported_as_such():
    truth = dict(period=4250.0, e=0.73, t_peri=240.0, a0=27.4, inc=110.6, node=136.2, argp=77.3)
    r = fit(*synthetic(**truth, noise=0.1), period_range=(30, 20000), periods=300)
    s = summarize(r)
    # Less than half of one orbit was seen; the fit must say so, and its period error must be large.
    assert r["period_covered"] < 0.5
    assert s["period"]["error"] > 20
    # What a partial arc does pin down is still right: parallax, and the orbit's tilt.
    assert abs(s["parallax"]["value"] - 2.06) < 5 * s["parallax"]["error"]
    assert abs(s["inclination"]["value"] - 110.6) < 5 * s["inclination"]["error"] + 0.5


def test_companion_mass_from_keplers_third_law():
    # Earth round the Sun seen from 1 pc: the Sun's own orbit is 3e-6 au, i.e. 3e-3 mas... use a clean made-up case instead.
    # Star of 1 solar mass and companion of 9: a = 10^(1/3) * P^(2/3) au; the star's share of it is 9/10.
    m1, m2, p_years = 1.0, 9.0, 0.5
    a_star = (m1 + m2) ** (1 / 3) * p_years ** (2 / 3) * m2 / (m1 + m2)
    parallax = 2.0
    assert abs(companion_mass(a_star * parallax, parallax, p_years * 365.25, m1) - 9.0) < 1e-9
