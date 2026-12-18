"""
Safeguards — spec §9.4 (پنج فیلتر عدم‌مداخله) and §9.5 (شناسنامهٔ ده‌جزئی اقدام).

Rule-based, deterministic, NO network, NO LLM. Unknown input is never treated as PASS:
a rule whose evidence is missing returns REVIEW, so «داده نداریم» never becomes «بی‌خطر است».

Five no-harm filters (an intervention is REJECTED if any fires):
  F1 تخریب سرمایه‌ها      : ≥2 capitals with a predicted decrease (capital_deltas < 0)
  F2 جابه‌جایی/استطاعت     : affordability decreases AND displacement risk is present
                              (or social-retention forecast SI < si_floor, default 0.9 = TS stopRule)
  F3 کالبدی بزرگ بی‌سنجش   : major physical project without a social/displacement impact assessment
  F4 بدون خط پایه         : no measured baseline -> effect can never be evaluated
  F5 بدون مسئول نگهداری   : no accountable owner for operation/maintenance
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

SAFEGUARDS_VERSION = "SAFE-v1.1"
PASS, REVIEW, REJECT = "PASS", "REVIEW", "REJECT"


def _rule(rid: str, name: str, status: str, reason: str) -> Dict[str, str]:
    return {"id": rid, "name_fa": name, "status": status, "reason": reason}


def no_harm_filter(intervention: Dict[str, Any], capital_deltas: Optional[Dict[str, Optional[float]]] = None,
                   si_forecast: Optional[float] = None, affordability_delta: Optional[float] = None,
                   displacement_risk: Optional[bool] = None, has_baseline: Optional[bool] = None,
                   has_owner: Optional[bool] = None, is_major_physical: Optional[bool] = None,
                   has_social_impact_assessment: Optional[bool] = None, si_floor: float = 0.9,
                   si_observed: Optional[float] = None) -> Dict[str, Any]:
    rules: List[Dict[str, str]] = []

    # F1 — multi-capital harm
    if capital_deltas is None or all(v is None for v in capital_deltas.values()):
        rules.append(_rule("F1", "تخریب چند سرمایه", REVIEW, "اثر پیش‌بینی‌شده بر سرمایه‌ها برآورد نشده است"))
    else:
        harmed = sorted(k for k, v in capital_deltas.items() if v is not None and v < 0)
        unknown = sorted(k for k, v in capital_deltas.items() if v is None)
        if len(harmed) >= 2:
            rules.append(_rule("F1", "تخریب چند سرمایه", REJECT, f"کاهش پیش‌بینی‌شده در سرمایه‌های {harmed}"))
        elif unknown:
            rules.append(_rule("F1", "تخریب چند سرمایه", REVIEW, f"اثر بر {unknown} نامعلوم است"))
        else:
            rules.append(_rule("F1", "تخریب چند سرمایه", PASS, f"سرمایه‌های آسیب‌دیده: {harmed or 'هیچ'}"))

    # F2 — displacement / affordability / social retention
    # si_observed = SI measured for THIS intervention (qtrMonitoring); it takes precedence over a forecast
    if si_observed is not None and not (0.0 <= si_observed <= 1.0):
        rules.append(_rule("F2", "جابه‌جایی و استطاعت", REVIEW, f"SI سنجیده {si_observed} خارج از بازهٔ ۰..۱ است"))
    elif si_observed is not None and si_observed < si_floor:
        rules.append(_rule("F2", "جابه‌جایی و استطاعت", REJECT,
                           f"SI سنجیدهٔ همین مداخله {si_observed} < {si_floor} (قاعدهٔ توقف)"))
    elif si_forecast is not None and si_forecast < si_floor:
        rules.append(_rule("F2", "جابه‌جایی و استطاعت", REJECT, f"SI پیش‌بینی‌شده {si_forecast} < {si_floor}"))
    elif affordability_delta is None or displacement_risk is None:
        rules.append(_rule("F2", "جابه‌جایی و استطاعت", REVIEW, "اثر بر استطاعت مسکن یا خطر جابه‌جایی سنجیده نشده است"))
    elif affordability_delta < 0 and displacement_risk:
        rules.append(_rule("F2", "جابه‌جایی و استطاعت", REJECT, "کاهش استطاعت همراه با خطر جابه‌جایی ساکنان"))
    else:
        rules.append(_rule("F2", "جابه‌جایی و استطاعت", PASS, "نشانهٔ جابه‌جایی یا کاهش استطاعت دیده نشد"))

    # F3 — major physical project without social impact assessment
    if is_major_physical is None:
        rules.append(_rule("F3", "پروژهٔ کالبدی بزرگ بی‌سنجش اثر", REVIEW, "مقیاس کالبدی اقدام مشخص نیست"))
    elif not is_major_physical:
        rules.append(_rule("F3", "پروژهٔ کالبدی بزرگ بی‌سنجش اثر", PASS, "اقدام کالبدی بزرگ نیست"))
    elif has_social_impact_assessment is None:
        rules.append(_rule("F3", "پروژهٔ کالبدی بزرگ بی‌سنجش اثر", REVIEW, "وضعیت سنجش اثر اجتماعی/جابه‌جایی نامعلوم است"))
    elif not has_social_impact_assessment:
        rules.append(_rule("F3", "پروژهٔ کالبدی بزرگ بی‌سنجش اثر", REJECT, "پروژهٔ کالبدی بزرگ بدون سنجش اثر اجتماعی و جابه‌جایی"))
    else:
        rules.append(_rule("F3", "پروژهٔ کالبدی بزرگ بی‌سنجش اثر", PASS, "سنجش اثر اجتماعی انجام شده است"))

    # F4 — baseline
    if has_baseline is None:
        rules.append(_rule("F4", "بدون خط پایه", REVIEW, "وجود خط پایه اعلام نشده است"))
    else:
        rules.append(_rule("F4", "بدون خط پایه", PASS if has_baseline else REJECT,
                           "خط پایهٔ سنجیده موجود است" if has_baseline else "بدون خط پایه، اثر قابل ارزیابی نیست"))

    # F5 — owner
    if has_owner is None:
        rules.append(_rule("F5", "بدون مسئول نگهداری", REVIEW, "مسئول بهره‌برداری/نگهداری اعلام نشده است"))
    else:
        rules.append(_rule("F5", "بدون مسئول نگهداری", PASS if has_owner else REJECT,
                           "مسئول نگهداری مشخص است" if has_owner else "اقدام بدون مسئول نگهداری رها می‌شود"))

    statuses = [r["status"] for r in rules]
    overall = REJECT if REJECT in statuses else (REVIEW if REVIEW in statuses else PASS)
    return {"intervention_id": (intervention or {}).get("id"), "status": overall, "rules": rules,
            "reasons": [f'{r["id"]}: {r["reason"]}' for r in rules if r["status"] != PASS],
            "version": SAFEGUARDS_VERSION}


# §9.5 — the ten mandatory parts of an intervention profile (field names of src/algorithm/interventionProfile.ts)
PROFILE_PARTS = [
    (1, "مسئله و گلوگاه هدف", ["targetProblem"]),
    (2, "سرمایه یا رابطهٔ تبدیل هدف", ["targetCapital", "targetTransition"]),
    (3, "مکان و گروه هدف", ["targetLocation", "targetGroup"]),
    (4, "فرضیهٔ علّی و مسیر اثر", ["causalHypothesis"]),
    (5, "مسئول، همکاران، اختیار و منابع", ["responsible", "authority", "resources"]),
    (6, "خط پایه، هدف زمانی و شاخص‌های سنجش", ["baseline", "timeTarget", "successIndicators"]),
    (7, "خروجی، پیامد و اثر بلندمدت", ["expectedOutput", "expectedOutcome", "expectedImpact"]),
    (8, "خطرهای ناخواسته و شاخص توقف", ["unintendedEffects", "stopIndicators"]),
    (9, "قاعدهٔ توسعه، اصلاح یا خاتمه", ["escalationRule"]),
    (10, "دانش برای حافظهٔ زنده", ["knowledgeForMemory"]),
]


def _filled(v: Any) -> bool:
    if v is None:
        return False
    if isinstance(v, str):
        return bool(v.strip())
    if isinstance(v, (list, tuple)):
        return len(v) > 0 and all(_filled(x) for x in v)
    if isinstance(v, dict):
        return _filled(v.get("hypothesis")) if "hypothesis" in v else bool(v)
    return True


def validate_intervention_profile(profile: Dict[str, Any]) -> Dict[str, Any]:
    """Checks the 10 mandatory parts (spec §9.5). Returns per-part completeness and the missing fields."""
    profile = profile or {}
    parts, missing = {}, []
    for no, name, fields in PROFILE_PARTS:
        empty = [f for f in fields if not _filled(profile.get(f))]
        parts[no] = {"name_fa": name, "complete": not empty, "missing_fields": empty}
        if empty:
            missing.append(no)
    return {"complete": not missing, "missing_parts": missing, "parts": parts,
            "n_complete": 10 - len(missing), "version": SAFEGUARDS_VERSION}
