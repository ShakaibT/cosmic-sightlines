"""
Astrometric orbits from Gaia epoch astrometry. Arithmetic only: no files, no network, nothing drawn.

What Gaia measures. Each time a star crosses the focal plane, each CCD gives one number: where the
star's image was along the direction the telescope was scanning, to a fraction of a milliarcsecond.
Across the scan it measures almost nothing. So a transit is not a position on the sky; it is one
coordinate of a position, along a known direction that differs from transit to transit. The epoch
astrometry gives that coordinate, w, on a plane touching the sky at a fixed reference point
(ra0, dec0), with the scan position angle theta (from north toward east). If the star is displaced
from the reference point by `east` and `north`, then (DR4 documentation, section 4.5.1)

    w = east * sin(theta) + north * cos(theta).

This module never turns the measurements into two-dimensional positions. It predicts w for each
measurement from a model of the star's path and compares in one dimension, which is the only
comparison the data support.

The model (the documentation's eq. 4.144), with t in years from J2017.5:

    w = sin(theta) * (d_east + pm_east * t) + cos(theta) * (d_north + pm_north * t)
        + parallax_factor * parallax
        + cos(theta) * (A * X + F * Y) + sin(theta) * (B * X + G * Y)

X and Y are where the star is on its orbit in the orbit's own plane, in units of the semi-major
axis: X = cos E - e, Y = sqrt(1 - e^2) sin E, with E from Kepler's equation. A, B, F, G are the
Thiele-Innes constants, which fold the orbit's size and its three orientation angles into four
numbers that enter linearly. So for a given period, eccentricity and time of periastron, the other
nine numbers come from linear least squares, and only those three need a search.
"""
import numpy as np

#: The model's linear terms, in order.
LINEAR = ("d_east", "d_north", "pm_east", "pm_north", "parallax", "A", "B", "F", "G")
DAYS_PER_YEAR = 365.25


def eccentric_anomaly(mean_anomaly, e):
    """Solve Kepler's equation E - e sin E = M by Newton's method. Safe for e < 1."""
    m = np.mod(np.asarray(mean_anomaly, dtype=np.float64) + np.pi, 2 * np.pi) - np.pi
    big = m + e * np.sin(m) / np.sqrt(1 - 2 * e * np.cos(m) + e * e + 1e-300)
    for _ in range(60):
        step = (big - e * np.sin(big) - m) / (1 - e * np.cos(big))
        big = big - step
        if np.max(np.abs(step)) < 1e-14:
            break
    return big


def orbit_xy(t_days, period, e, t_peri):
    """Position on the orbit in its own plane, in units of the semi-major axis, x toward periastron."""
    big = eccentric_anomaly(2 * np.pi * (np.asarray(t_days, dtype=np.float64) - t_peri) / period, e)
    return np.cos(big) - e, np.sqrt(1 - e * e) * np.sin(big)


def thiele_innes(a, inclination, node, arg_peri):
    """
    Thiele-Innes constants A, B, F, G from the semi-major axis and the angles in radians: inclination,
    position angle of the ascending node (from north toward east) and argument of periastron.
    With them, north = A X + F Y and east = B X + G Y.
    """
    ci, cn, sn, cw, sw = np.cos(inclination), np.cos(node), np.sin(node), np.cos(arg_peri), np.sin(arg_peri)
    return (a * (cw * cn - sw * sn * ci), a * (cw * sn + sw * cn * ci), a * (-sw * cn - cw * sn * ci), a * (-sw * sn + cw * cn * ci))


def campbell(big_a, big_b, big_f, big_g):
    """
    Semi-major axis and the three angles (radians) from Thiele-Innes constants.

    Astrometry alone cannot tell an orbit from the same orbit with the node and the periastron both
    turned by 180 degrees, so the node is returned in [0, 180) as is the custom; a radial velocity
    is what settles it. The inclination is in [0, 180]: above 90 the orbit runs clockwise on the sky.
    """
    u = (big_a**2 + big_b**2 + big_f**2 + big_g**2) / 2
    v = big_a * big_g - big_b * big_f
    root = np.sqrt(np.maximum(u * u - v * v, 0.0))
    a = np.sqrt(u + root)
    cos_i = v / (a * a)
    plus = np.arctan2(big_b - big_f, big_a + big_g)    # arg_peri + node
    minus = np.arctan2(-big_b - big_f, big_a - big_g)  # arg_peri - node
    node = (plus - minus) / 2
    arg_peri = (plus + minus) / 2
    flip = (node < 0) | (node >= np.pi)
    node = np.where(flip, node + np.where(node < 0, np.pi, -np.pi), node)
    arg_peri = np.mod(np.where(flip, arg_peri + np.pi, arg_peri), 2 * np.pi)
    return a, np.arccos(np.clip(cos_i, -1, 1)), node, arg_peri


def design(t_days, theta_rad, parallax_factor, period, e, t_peri):
    """The matrix whose product with the nine linear terms is the predicted along-scan position."""
    s, c, t = np.sin(theta_rad), np.cos(theta_rad), np.asarray(t_days, dtype=np.float64) / DAYS_PER_YEAR
    x, y = orbit_xy(t_days, period, e, t_peri)
    return np.stack([s, c, s * t, c * t, np.asarray(parallax_factor, dtype=np.float64), c * x, s * x, c * y, s * y], axis=1)


def predict(t_days, theta_rad, parallax_factor, linear, period, e, t_peri):
    """Predicted along-scan positions, mas."""
    return design(t_days, theta_rad, parallax_factor, period, e, t_peri) @ np.asarray(linear, dtype=np.float64)


def solve_linear(w, sigma, t_days, theta_rad, parallax_factor, period, e, t_peri):
    """Best nine linear terms for a given period, eccentricity and periastron time, and the chi-squared left."""
    m = design(t_days, theta_rad, parallax_factor, period, e, t_peri) / sigma[:, None]
    x, *_ = np.linalg.lstsq(m, w / sigma, rcond=None)
    r = w / sigma - m @ x
    return x, float(r @ r)


def single_star(w, sigma, t_days, theta_rad, parallax_factor):
    """The fit with no orbit: five terms. Returns them and the chi-squared left."""
    m = design(t_days, theta_rad, parallax_factor, 1.0, 0.0, 0.0)[:, :5] / sigma[:, None]
    x, *_ = np.linalg.lstsq(m, w / sigma, rcond=None)
    r = w / sigma - m @ x
    return x, float(r @ r)


def fit(w, sigma, t_days, theta_rad, parallax_factor, period_range, periods=600, seed=1):
    """
    Fit the twelve-parameter model. Returns a dict with the best values, their covariance, the
    extra noise needed to explain the scatter, and chi-squared along the period axis.

    How: for each trial period on a fine grid, the best eccentricity and periastron time are found
    over a coarse grid (the nine linear terms solved exactly each time); the best few periods are
    then polished with a least-squares solver over all twelve parameters at once. Measurement errors
    are then enlarged by a noise term added in quadrature until chi-squared equals the number of
    degrees of freedom, and the polish is repeated, so the quoted uncertainties reflect the scatter
    actually seen. Uncertainties come from the curvature of chi-squared at the best fit, which is
    only fair when the data pin the orbit down; `period_covered` says how much of one orbit the data
    span, and below about 1 the period and everything tied to it are poorly known whatever the
    formal errors say.
    """
    from scipy.optimize import least_squares

    w, sigma, t_days = (np.asarray(v, dtype=np.float64) for v in (w, sigma, t_days))
    theta_rad, parallax_factor = np.asarray(theta_rad, dtype=np.float64), np.asarray(parallax_factor, dtype=np.float64)
    n, span = len(w), float(t_days.max() - t_days.min())
    grid_p = np.exp(np.linspace(np.log(period_range[0]), np.log(period_range[1]), periods))
    grid_e = np.linspace(0.0, 0.95, 20)
    phases = np.linspace(0.0, 1.0, 24, endpoint=False)

    def coarse(err):
        out = []
        for p in grid_p:
            best = (np.inf, 0.0, 0.0)
            for e in grid_e:
                for ph in (phases if e > 0 else phases[:1]):
                    chi2 = solve_linear(w, err, t_days, theta_rad, parallax_factor, p, e, ph * p)[1]
                    if chi2 < best[0]:
                        best = (chi2, e, ph * p)
            out.append(best)
        return np.array(out)

    def residuals(q, err):
        p, e, tp = np.exp(q[0]), q[1], q[2]
        return (predict(t_days, theta_rad, parallax_factor, q[3:], p, e, tp) - w) / err

    def polish(start, err):
        lower = np.r_[np.log(period_range[0] / 2), 0.0, -np.inf, np.full(9, -np.inf)]
        upper = np.r_[np.log(period_range[1] * 2), 0.99, np.inf, np.full(9, np.inf)]
        return least_squares(residuals, start, args=(err,), bounds=(lower, upper), x_scale="jac", xtol=1e-12, ftol=1e-12, gtol=1e-12, max_nfev=4000)

    def best_fit(err, profile):
        tried = []
        # The lowest few separate dips in chi-squared along the period axis.
        order = [k for k in np.argsort(profile[:, 0]) if (k == 0 or profile[k, 0] <= profile[k - 1, 0]) and (k == len(profile) - 1 or profile[k, 0] <= profile[k + 1, 0])][:5]
        for k in order or [int(np.argmin(profile[:, 0]))]:
            chi2, e, tp = profile[k]
            lin = solve_linear(w, err, t_days, theta_rad, parallax_factor, grid_p[k], e, tp)[0]
            tried.append(polish(np.r_[np.log(grid_p[k]), min(max(e, 0.01), 0.98), tp, lin], err))
        return min(tried, key=lambda r: r.cost)

    profile = coarse(sigma)
    first = best_fit(sigma, profile)
    dof = n - 12
    chi2_formal = 2 * first.cost
    # Extra noise, added in quadrature, that brings chi-squared down to the degrees of freedom.
    jitter = 0.0
    if chi2_formal > dof:
        lo, hi = 0.0, 50 * float(np.median(sigma)) + 1.0
        raw = first.fun * sigma
        for _ in range(80):
            jitter = (lo + hi) / 2
            if np.sum(raw**2 / (sigma**2 + jitter**2)) > dof:
                lo = jitter
            else:
                hi = jitter
    err = np.sqrt(sigma**2 + jitter**2)
    best = polish(first.x, err)
    q = best.x
    # Covariance of the twelve parameters from the Jacobian at the best fit.
    cov = np.linalg.pinv(best.jac.T @ best.jac)
    # Periastron time is only defined up to whole periods; bring it to the one nearest the middle of the data.
    period = float(np.exp(q[0]))
    mid = float((t_days.max() + t_days.min()) / 2)
    t_peri = float(q[2] + period * np.round((mid - q[2]) / period))
    five, chi2_single = single_star(w, err, t_days, theta_rad, parallax_factor)
    return {
        "period": period, "eccentricity": float(q[1]), "t_periastron": t_peri, "linear": dict(zip(LINEAR, (float(v) for v in q[3:]))),
        "vector": np.r_[q[0], q[1], t_peri, q[3:]], "covariance": cov,
        "n": n, "dof": dof, "chi2_formal_errors": float(chi2_formal), "jitter": float(jitter), "chi2": float(2 * best.cost),
        "chi2_single_star": chi2_single, "single_star": dict(zip(LINEAR[:5], (float(v) for v in five))),
        "rms": float(np.sqrt(np.mean((best.fun * err) ** 2))), "span_days": span, "period_covered": span / period,
        "period_profile": {"period": grid_p.tolist(), "chi2": profile[:, 0].tolist()}, "error_used": err,
    }


def summarize(result, samples=20000, seed=1):
    """
    Best value and one-sigma uncertainty of the quantities people quote: period, eccentricity,
    periastron time, parallax, proper motion, and the orbit's size and angles. The angles are not
    linear in the fitted numbers, so their uncertainties come from drawing many parameter sets from
    the fit's covariance and converting each.
    """
    rng = np.random.default_rng(seed)
    v, cov = result["vector"], result["covariance"]
    draws = rng.multivariate_normal(v, cov, size=samples, method="svd")
    draws = draws[(draws[:, 1] >= 0) & (draws[:, 1] < 1)]

    def derive(q):
        q = np.atleast_2d(q)
        a, inc, node, argp = campbell(q[:, 8], q[:, 9], q[:, 10], q[:, 11])
        return {"period": np.exp(q[:, 0]), "eccentricity": q[:, 1], "t_periastron": q[:, 2], "parallax": q[:, 7], "pm_east": q[:, 5], "pm_north": q[:, 6],
                "a0": a, "inclination": np.degrees(inc), "node": np.degrees(node), "arg_periastron": np.degrees(argp)}

    best, spread = derive(v), derive(draws)
    out = {}
    for k in best:
        b, s = float(best[k][0]), spread[k]
        if k in ("node", "arg_periastron"):
            # Angles wrap; measure the scatter about the best value.
            turn = 180.0 if k == "node" else 360.0
            s = b + (np.mod(s - b + turn / 2, turn) - turn / 2)
        out[k] = {"value": b, "error": float(np.std(s))}
    return out


def companion_mass(a0_mas, parallax_mas, period_days, star_mass):
    """
    Mass of an unseen companion (solar masses) from the size of the star's orbit, when the companion
    gives no light, so the star itself is the photocenter. Kepler's third law in solar units:
    (a_star in au)^3 / (P in years)^2 = M2^3 / (M1 + M2)^2, solved for M2 by Newton's method.
    """
    f = (a0_mas / parallax_mas) ** 3 / (period_days / DAYS_PER_YEAR) ** 2
    m2 = max(f, 1.0)
    for _ in range(200):
        g = m2**3 - f * (star_mass + m2) ** 2
        m2 -= g / (3 * m2**2 - 2 * f * (star_mass + m2))
    return float(m2)
