"""CONTRACT tests — kernel/engine/safeguards.py (spec §9.4, §9.5) and kernel/engine/stability.py (plan §9.4).
Synthetic fixtures only. Run:  python kernel/engine/tests/test_safeguards_stability.py
"""
import os
import sys

KROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, KROOT)
from engine.safeguards import no_harm_filter, validate_intervention_profile  # noqa: E402
from engine.stability import (bootstrap_type_stability, lu_sensitivity, cutoff_sensitivity,  # noqa: E402
                              leave_one_out, band_index, load_criteria, type_label)
from engine.qtr_typology import QTREngine  # noqa: E402
from engine.status import Measurement  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

REG = os.path.join(KROOT, "registries")
passed = 0
total = 0


def check(name, cond, detail=""):
    global passed, total
    total += 1
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  {detail}"))
    if cond:
        passed += 1


# ---------------- §9.4 no-harm filters ----------------
iv = {"id": "IV-1"}
ok = no_harm_filter(iv, capital_deltas={"P": 5, "S": 0}, si_forecast=0.97, affordability_delta=0.0,
                    displacement_risk=False, has_baseline=True, has_owner=True, is_major_physical=False)
check("all evidence clean → PASS", ok["status"] == "PASS", ok)
check("unknown inputs → REVIEW, never PASS", no_harm_filter(iv)["status"] == "REVIEW")
check("F1: ≥2 capitals harmed → REJECT",
      no_harm_filter(iv, capital_deltas={"S": -3, "C": -1, "P": 8})["status"] == "REJECT")
check("F1: one harmed capital alone is not a rejection",
      next(r for r in no_harm_filter(iv, capital_deltas={"S": -3, "P": 8})["rules"] if r["id"] == "F1")["status"] == "PASS")
check("F2: affordability↓ + displacement risk → REJECT",
      no_harm_filter(iv, affordability_delta=-0.1, displacement_risk=True)["status"] == "REJECT")
check("F2: SI forecast < 0.9 → REJECT", no_harm_filter(iv, si_forecast=0.8)["status"] == "REJECT")
f2 = lambda **kw: next(r for r in no_harm_filter(iv, **kw)["rules"] if r["id"] == "F2")  # noqa: E731
check("F2: observed SI of this intervention < 0.9 → REJECT (stop rule)",
      no_harm_filter(iv, si_observed=0.82)["status"] == "REJECT" and "0.82" in f2(si_observed=0.82)["reason"])
check("F2: observed SI overrides a reassuring forecast", f2(si_observed=0.7, si_forecast=0.99)["status"] == "REJECT")
check("F2: observed SI ≥ 0.9 alone stays REVIEW without affordability evidence", f2(si_observed=0.95)["status"] == "REVIEW")
check("F2: out-of-range SI → REVIEW", f2(si_observed=1.4)["status"] == "REVIEW")
check("F3: major physical without impact assessment → REJECT",
      no_harm_filter(iv, is_major_physical=True, has_social_impact_assessment=False)["status"] == "REJECT")
check("F4: no baseline → REJECT", no_harm_filter(iv, has_baseline=False)["status"] == "REJECT")
check("F5: no owner → REJECT", no_harm_filter(iv, has_owner=False)["status"] == "REJECT")
rj = no_harm_filter(iv, has_baseline=False, has_owner=False)
check("every rejection carries a rule-based reason", len(rj["reasons"]) >= 2 and all(":" in x for x in rj["reasons"]))
check("five rules always evaluated", [r["id"] for r in rj["rules"]] == ["F1", "F2", "F3", "F4", "F5"])

# ---------------- §9.5 ten-part profile ----------------
full = {"targetProblem": "افت استفاده از پارک", "targetCapital": "N", "targetTransition": ["ACCESS", "USE"],
        "targetLocation": "شمال‌شرقی", "targetGroup": "زنان", "causalHypothesis": {"hypothesis": "ناامنی شبانه"},
        "responsible": "شهرداری ناحیه", "authority": "مصوبهٔ شورایاری", "resources": "۲ میلیارد ریال",
        "baseline": ["N1: 40"], "timeTarget": "۶ ماه", "successIndicators": ["N1 ≥ 55"],
        "expectedOutput": "روشنایی", "expectedOutcome": "استفادهٔ شبانه", "expectedImpact": "حضور برابر",
        "unintendedEffects": ["افزایش اجاره"], "stopIndicators": ["SI < 0.9"],
        "escalationRule": "توسعه/اصلاح/خاتمه", "knowledgeForMemory": "روشنایی بدون نگهداری اثر ندارد"}
v = validate_intervention_profile(full)
check("complete profile → 10/10", v["complete"] and v["n_complete"] == 10)
part = dict(full, baseline=[], responsible="", causalHypothesis={"hypothesis": ""})
vp = validate_intervention_profile(part)
check("empty baseline/owner/hypothesis → parts 4,5,6 missing", vp["missing_parts"] == [4, 5, 6], vp["missing_parts"])
check("empty profile → 0/10", validate_intervention_profile({})["n_complete"] == 0)

# ---------------- stability ----------------
crit = load_criteria(REG)
check("stability criteria registry loads (SC-v1.0, uncalibrated)", crit["version"] == "SC-v1.0" and crit["calibrated"] is False)
q = QTREngine(REG)
CODES = sorted(q.role_map["indicator_roles"])
ROLE = q.role_map["indicator_roles"]
check("band_index uses lower edges (39.5→0, 40→1, 89.9→3, 90→4)",
      [band_index(q.engine, x) for x in (39.5, 40, 89.9, 90)] == [0, 1, 3, 4])

conv = [c for c in CODES if ROLE[c] == "conversion"]
fixed = [Measurement(c, 90.0, "OBSERVED") for c in CODES if c not in conv]
stable_samples = {c: [22.0, 24.0, 26.0, 20.0, 23.0] for c in conv}
bs = bootstrap_type_stability(q, fixed, stable_samples, replicates=200, seed=7)
check("tight survey responses → stable modal type", bs["stable"] and bs["agreement"] >= 0.8, bs)
check("bootstrap base type equals deterministic type", bs["base_type"] == type_label(q, fixed + [
    Measurement(c, 23.0, "OBSERVED") for c in conv]))
check("bootstrap is reproducible with the same seed",
      bootstrap_type_stability(q, fixed, stable_samples, replicates=50, seed=3)["distribution"]
      == bootstrap_type_stability(q, fixed, stable_samples, replicates=50, seed=3)["distribution"])
wide = {c: [40.0, 80.0] for c in conv}  # T hovers around the 60 cut-off -> D vs E
bw = bootstrap_type_stability(q, fixed, wide, replicates=300, seed=11)
check("responses straddling the cut-offs → labelled ناپایدار", (not bw["stable"]) and bw["label"] == "ناپایدار", bw["distribution"])
check("bootstrap reports 95% interval for T", bw["ci95"]["T"]["lo"] is not None and bw["ci95"]["T"]["lo"] <= bw["ci95"]["T"]["hi"])
try:
    bootstrap_type_stability(q, fixed, {fixed[0].indicator_code: [1.0]}, replicates=5)
    clash = False
except ValueError:
    clash = True
check("a code cannot be both fixed and resampled", clash)

lu = lu_sensitivity(q.engine, {"P4": 50.0, "N1": 0.5, "XX1": 3.0, "H1": None})
check("L/U sensitivity evaluates registry indicators and skips unknown/None",
      "XX1" in lu["skipped"] and "H1" in lu["skipped"] and len(lu["per_indicator"]) >= 1, lu["skipped"])
check("L/U sensitivity is diagnostic-only (uncalibrated note)", "diagnostic" in lu["note"])
check("each L/U result has 4 variants", all(len(r["variants"]) == 4 for r in lu["per_indicator"].values()))

def hood(base, override=None):
    d = {c: base for c in CODES}
    d.update(override or {})
    return [Measurement(c, float(x), "OBSERVED") for c, x in d.items()]

hoods = {"n1": hood(90), "n2": hood(90, {c: 20 for c in conv + [c for c in CODES if ROLE[c] == "reproduction"]}),
         "n3": hood(62, {c: 38 for c in conv + [c for c in CODES if ROLE[c] == "reproduction"]})}
cs = cutoff_sensitivity(q, hoods)
check("cut-off sensitivity reports both alternatives", set(cs["alternatives"]) == {"35/65", "45/55"})
check("cut-off sensitivity restores 40/60 afterwards", (q.low_below, q.high_from) == (40.0, 60.0))
check("near-edge neighborhood changes type under 35/65", "n3" in cs["alternatives"]["35/65"]["changed"], cs)
lo = leave_one_out(q, {"n1": hood(90), "n2": hood(90)})
check("leave-one-out on robust fixtures flags nothing", lo["pass"] and not lo["flagged"])
# exactly 5/9 conversion indicators -> T sits on the 50% coverage gate; dropping any one of them flips the result
fragile = {"f1": [m for m in hood(90) if m.indicator_code not in conv[:4]]}
lof = leave_one_out(q, fragile)
check("leave-one-out flags single-indicator-dependent results", len(lof["flagged"]) >= 1, lof["flagged"])

print(f"\nSAFEGUARDS + STABILITY CONTRACT TESTS: {passed}/{total} passed")
sys.exit(0 if passed == total else 1)
