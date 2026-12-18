"""
Typology stability — spec-independent robustness layer (plan §9.4, «پایداری گونه‌بندی»).

In the absence of ground truth, «درست» means STABLE against perturbations that should not change
the result. Five tests, all deterministic (seeded) and offline:
  1. bootstrap_type_stability  — resample survey responses -> distribution of Q/T/R and K-T-R type (+ CI, ALT-3)
  2. lu_sensitivity            — shift L/U by ±10% -> band change must be ≤ 1 step
  3. cutoff_sensitivity        — 40/60 -> 35/65 and 45/55 -> share of neighborhoods whose type changes
  4. leave_one_out             — drop one indicator at a time -> no single indicator flips > 20% of types
  5. boundary sensitivity      — needs geometry (±50 m buffer); run by scripts/stability_report.py when a
                                 boundary-perturbed measurement set is supplied (no geometry here).
Acceptance criteria are read from registries/stability_criteria_v1.json (Q-12 assumption, uncalibrated).
"""
from __future__ import annotations

import json
import os
import random
from typing import Any, Dict, List, Optional

from .status import Measurement

STABILITY_VERSION = "STAB-v1.0"
CRITERIA_FILE = "stability_criteria_v1.json"


def load_criteria(registries_dir: str) -> Dict[str, Any]:
    p = os.path.join(registries_dir, CRITERIA_FILE)
    if not os.path.exists(p):
        raise FileNotFoundError(f"stability criteria not found: {p}")
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def type_label(qtr, measurements: List[Measurement]) -> str:
    """K-T-R type label: A..E, 'UNCLASSIFIED' or the abstention status (e.g. INSUFFICIENT_COVERAGE)."""
    out = qtr.qtr(measurements)
    t = qtr.ktr_type(out["K"], out["T"], out["R"])
    if t.value:
        return t.value
    return "UNCLASSIFIED" if str(t.note).startswith("UNCLASSIFIED") else t.status


def _percentile(sorted_vals: List[float], p: float) -> Optional[float]:
    if not sorted_vals:
        return None
    k = (len(sorted_vals) - 1) * p
    lo, hi = int(k), min(int(k) + 1, len(sorted_vals) - 1)
    return round(sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (k - lo), 4)


def bootstrap_type_stability(qtr, fixed: List[Measurement], samples: Dict[str, List[float]],
                             replicates: int = 1000, seed: int = 20261216,
                             min_agreement: float = 0.8) -> Dict[str, Any]:
    """fixed: measurements that do not vary (open data, contracts).
    samples: {code: [per-respondent standardized score 0..100]} — resampled with replacement.
    Returns the type distribution, modal type, agreement share and 95% intervals for K/Q/T/R."""
    samples = {c: [float(x) for x in v if x is not None] for c, v in (samples or {}).items()}
    samples = {c: v for c, v in samples.items() if v}
    fixed_codes = {m.indicator_code for m in fixed}
    clash = sorted(fixed_codes & set(samples))
    if clash:
        raise ValueError(f"codes both fixed and resampled: {clash}")

    def build(means):
        return list(fixed) + [Measurement(c, round(v, 4), "OBSERVED") for c, v in means.items()]

    base_means = {c: sum(v) / len(v) for c, v in samples.items()}
    base_type = type_label(qtr, build(base_means))
    rng = random.Random(seed)
    dist: Dict[str, int] = {}
    series: Dict[str, List[float]] = {"K": [], "Q": [], "T": [], "R": []}
    for _ in range(int(replicates)):
        means = {c: sum(rng.choice(v) for _ in v) / len(v) for c, v in samples.items()}
        ms = build(means)
        out = qtr.qtr(ms)
        for k in series:
            r = out[k]
            if r.status in ("OBSERVED", "ESTIMATED") and r.value is not None:
                series[k].append(float(r.value))
        t = qtr.ktr_type(out["K"], out["T"], out["R"])
        lab = t.value or ("UNCLASSIFIED" if str(t.note).startswith("UNCLASSIFIED") else t.status)
        dist[lab] = dist.get(lab, 0) + 1
    n = max(1, int(replicates))
    modal = max(sorted(dist), key=lambda k: dist[k]) if dist else None
    agreement = round(dist.get(modal, 0) / n, 4) if modal else 0.0
    ci = {}
    for k, v in series.items():
        sv = sorted(v)
        ci[k] = {"lo": _percentile(sv, 0.025), "hi": _percentile(sv, 0.975), "n_numeric": len(sv)}
    return {"test": "bootstrap", "base_type": base_type, "modal_type": modal, "agreement": agreement,
            "base_type_share": round(dist.get(base_type, 0) / n, 4), "stable": agreement >= min_agreement,
            "label": None if agreement >= min_agreement else "ناپایدار", "distribution": dist, "ci95": ci,
            "replicates": n, "seed": seed, "min_agreement": min_agreement, "version": STABILITY_VERSION}


def band_index(engine, score: Optional[float]) -> Optional[int]:
    """0..4 index of the status band using LOWER edges (fractional-safe)."""
    if score is None:
        return None
    bands = sorted(engine.thresholds.get("status_bands") or [], key=lambda b: b["lo"])
    idx = None
    for i, b in enumerate(bands):
        if score >= b["lo"]:
            idx = i
    return idx


def _z(direction: str, x: float, L: float, U: float) -> Optional[float]:
    if U == L:
        return None
    if direction == "inverse":
        v = (U - x) / (U - L)
    else:
        v = (x - L) / (U - L)
    return round(100.0 * max(0.0, min(1.0, v)), 4)


def lu_sensitivity(engine, raw_values: Dict[str, Optional[float]], shift: float = 0.10,
                   max_steps: int = 1) -> Dict[str, Any]:
    """Shift L and U by ±shift (relative) in all four combinations and report the maximum band change.
    DIAGNOSTIC ONLY: L/U are uncalibrated (PENDING_VALIDATION), so this uses the raw formula of
    Engine.standardize without its calibration gate and never publishes a score."""
    per, skipped = {}, {}
    for code, x in sorted((raw_values or {}).items()):
        lu = (engine.thresholds.get("indicator_LU") or {}).get(code)
        if x is None:
            skipped[code] = "no raw value"
            continue
        if not lu or lu.get("L") is None or lu.get("U") is None:
            skipped[code] = "no L/U in threshold registry"
            continue
        direction = engine.direction_of(lu.get("direction"))
        if direction == "threshold":
            skipped[code] = "optimal-band indicator"
            continue
        L, U = float(lu["L"]), float(lu["U"])
        base = _z(direction, float(x), L, U)
        variants = {}
        for a in (-shift, shift):
            for b in (-shift, shift):
                variants[f"L{a:+.0%}/U{b:+.0%}"] = _z(direction, float(x), L * (1 + a), U * (1 + b))
        bi = band_index(engine, base)
        steps = max(abs(band_index(engine, v) - bi) for v in variants.values() if v is not None) if base is not None else None
        per[code] = {"base": base, "variants": variants, "max_band_steps": steps,
                     "pass": steps is not None and steps <= max_steps}
    failed = sorted(c for c, r in per.items() if not r["pass"])
    return {"test": "lu_sensitivity", "shift": shift, "max_steps": max_steps, "per_indicator": per,
            "skipped": skipped, "failed": failed, "pass": bool(per) and not failed,
            "note": "diagnostic only — thresholds uncalibrated", "version": STABILITY_VERSION}


def cutoff_sensitivity(qtr, neighborhoods: Dict[str, List[Measurement]],
                       pairs=((35, 65), (45, 55))) -> Dict[str, Any]:
    """Re-type every neighborhood with alternative low/high cut-offs; report share whose type changes."""
    base = {nid: type_label(qtr, ms) for nid, ms in neighborhoods.items()}
    lo0, hi0 = qtr.low_below, qtr.high_from
    out = {}
    try:
        for lo, hi in pairs:
            qtr.low_below, qtr.high_from = float(lo), float(hi)
            types = {nid: type_label(qtr, ms) for nid, ms in neighborhoods.items()}
            changed = sorted(nid for nid in types if types[nid] != base[nid])
            out[f"{lo}/{hi}"] = {"types": types, "changed": changed,
                                 "share_changed": round(len(changed) / max(1, len(types)), 4)}
    finally:
        qtr.low_below, qtr.high_from = lo0, hi0
    return {"test": "cutoff_sensitivity", "base": base, "base_cutoffs": f"{lo0:g}/{hi0:g}", "alternatives": out,
            "note": "no fixed acceptance threshold (report only)", "version": STABILITY_VERSION}


def leave_one_out(qtr, neighborhoods: Dict[str, List[Measurement]], max_share: float = 0.20) -> Dict[str, Any]:
    """Drop each supplied indicator in turn; flag indicators that change the type of > max_share neighborhoods."""
    base = {nid: type_label(qtr, ms) for nid, ms in neighborhoods.items()}
    codes = sorted({m.indicator_code for ms in neighborhoods.values() for m in ms})
    per = {}
    for code in codes:
        changed = []
        for nid, ms in neighborhoods.items():
            if not any(m.indicator_code == code for m in ms):
                continue
            t = type_label(qtr, [m for m in ms if m.indicator_code != code])
            if t != base[nid]:
                changed.append(nid)
        per[code] = {"changed": changed, "share": round(len(changed) / max(1, len(neighborhoods)), 4)}
    flagged = sorted(c for c, r in per.items() if r["share"] > max_share)
    return {"test": "leave_one_out", "base": base, "per_indicator": per, "flagged": flagged,
            "max_share": max_share, "pass": not flagged, "version": STABILITY_VERSION}
