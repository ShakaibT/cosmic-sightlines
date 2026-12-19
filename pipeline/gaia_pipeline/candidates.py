"""
Candidates: sources someone wants looked at, fitted the same way as the known systems.

Reads pipeline/candidates.in.json (a list of Gaia DR4 source IDs with notes and the state of any
cross-checks), fetches each one's epoch astrometry, fits an orbit with the same code that is checked
against Gaia BH1 and BH3, and writes public/data/gaia/candidates.json for the viewer.

    python -m gaia_pipeline.candidates            # uses downloads already in the cache
    python -m gaia_pipeline.candidates --fresh

The input list ships empty and so does the output: this project names no candidates of its own.
A fit that converges is not a detection. The cross-check status is a person's judgment, written
by hand in the input file; nothing here sets it.
"""
import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from .build import ACKNOWLEDGMENT, OUT
from .systems import CACHE, fit_source

INPUT = Path(__file__).resolve().parents[1] / "candidates.in.json"
SCHEMA_VERSION = 1
#: What a person may say about a candidate. The pipeline never chooses one.
STATUSES = ("unchecked", "in_review", "supported", "refuted")
RESULTS = ("pass", "fail", "inconclusive")
DEFAULT_PERIODS = (30.0, 6000.0)


def read_entry(raw, index):
    """Check one hand-written entry and return it in the shape fit_source takes, with the hand-written parts kept apart."""
    where = f"candidates.in.json entry {index + 1}"
    if not isinstance(raw, dict):
        raise ValueError(f"{where}: must be an object")
    sid = str(raw.get("source_id", ""))
    if not (sid.isdigit() and 1 <= len(sid) <= 19):
        raise ValueError(f"{where}: source_id must be a Gaia DR4 source ID written as a string of digits, got {raw.get('source_id')!r}")
    check = raw.get("cross_check") or {"status": "unchecked", "checks": []}
    if check.get("status") not in STATUSES:
        raise ValueError(f"{where}: cross_check.status must be one of {', '.join(STATUSES)}")
    checks = check.get("checks") or []
    for c in checks:
        if not isinstance(c, dict) or not c.get("what") or c.get("result") not in RESULTS:
            raise ValueError(f"{where}: each cross-check needs 'what' and a 'result' of {', '.join(RESULTS)}")
    periods = tuple(float(x) for x in raw.get("search_periods", DEFAULT_PERIODS))
    if len(periods) != 2 or not 0 < periods[0] < periods[1]:
        raise ValueError(f"{where}: search_periods must be two increasing numbers of days")
    mass = raw.get("star_mass")
    if mass is not None and not (isinstance(mass, dict) and mass.get("value", 0) > 0 and mass.get("error", -1) >= 0 and mass.get("source")):
        raise ValueError(f"{where}: star_mass needs value, error and source (where the mass comes from)")
    spec = {"id": f"candidate-{sid}", "name": str(raw.get("name") or f"Candidate {sid}"), "what": "", "kind": "candidate", "search_periods": periods, "star_mass": mass, "published": []}
    hand = {"notes": str(raw.get("notes", "")), "crossCheck": {"status": check["status"], "checks": [{"what": str(c["what"]), "result": c["result"], "note": str(c.get("note", ""))} for c in checks]}}
    return int(sid), spec, hand


def build(entries, cache, fit=fit_source):
    """Fit every entry. A source that fails is reported in `failed`, never filled in."""
    done, failed, seen = [], [], set()
    for index, raw in enumerate(entries):
        sid, spec, hand = read_entry(raw, index)
        if sid in seen:
            raise ValueError(f"candidates.in.json lists source {sid} twice")
        seen.add(sid)
        print(f"{spec['name']} ...", flush=True)
        try:
            out = fit(spec, sid, cache)
            out.update(hand)
            done.append(out)
        except Exception as error:
            failed.append({"sourceId": str(sid), "name": spec["name"], "problem": str(error)})
            print(f"  FAILED: {error}", flush=True)
    return done, failed


def document(candidates, failed):
    return {
        "schema": SCHEMA_VERSION,
        "about": "Candidate orbits fitted to Gaia DR4 epoch astrometry. A fit is not a detection; see each entry's crossCheck. Schema: candidates.schema.json beside this file.",
        "source": "Gaia DR4 epoch astrometry (ESA/Gaia/DPAC); orbits fitted by pipeline/gaia_pipeline/orbit.py",
        "acknowledgment": ACKNOWLEDGMENT, "generatedUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "epoch": "J2017.5 (JD 2457936.875 TCB); times are days from it", "flagSigma": 3.0,
        "failed": failed, "candidates": candidates,
    }


def main(argv=None):
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument("--fresh", action="store_true", help="accepted for symmetry with the other steps; candidates always reuse the epoch cache unless it was wiped")
    args.parse_args(argv)
    try:
        entries = json.loads(INPUT.read_text())["candidates"]
        done, failed = build(entries, CACHE)
    except (ValueError, KeyError) as error:
        sys.exit(f"{error}. Nothing written.")
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "candidates.json").write_text(json.dumps(document(done, failed), indent=1) + "\n")
    print(f"wrote {len(done)} candidate{'s' if len(done) != 1 else ''} to candidates.json" + (f"; {len(failed)} failed" if failed else ""))


if __name__ == "__main__":
    main()
