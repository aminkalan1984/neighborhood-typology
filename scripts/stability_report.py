#!/usr/bin/env python3
"""
گزارش پایداری گونه‌بندی (گام ۱۰ نقشهٔ راه؛ kernel/engine/stability.py).

ورودی: یک فایل JSON با این شکل (هر عدد = امتیاز استانداردشدهٔ ۰..۱۰۰ همان شاخص):
  {
    "neighborhoods": { "<id>": [{"indicator_code":"P4","value":71.2,"status":"OBSERVED"}, ...] },
    "samples":       { "<id>": {"S1": [پاسخ‌های فردی ۰..۱۰۰], ...} },     # اختیاری — بوت‌استرپ پیمایش
    "raw_values":    { "<id>": {"P4": 0.62, ...} },                         # اختیاری — حساسیت L/U روی مقدار خام
    "boundary_variants": { "<id>": {"-50": [measurements], "+50": [measurements]} }   # اختیاری — حساسیت مرز
  }
یا مسیر پوشهٔ تاریخچهٔ اجراها (server/data/neighborhood-runs/*.jsonl) با --from-history؛ در آن حالت
آخرین امتیاز ثبت‌شدهٔ هر محله خوانده می‌شود (فقط آزمون‌های آستانه و leave-one-out).

اجرا:
  python scripts/stability_report.py input.json --out artifacts/stability_report.json
  python scripts/stability_report.py server/data/neighborhood-runs --from-history --out artifacts/stability_report.json
"""
import argparse
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
KROOT = os.path.join(os.path.dirname(HERE), "kernel")
sys.path.insert(0, KROOT)
from engine.qtr_typology import QTREngine  # noqa: E402
from engine.status import Measurement  # noqa: E402
from engine import stability as S  # noqa: E402

REG = os.path.join(KROOT, "registries")
NUMERIC = ("OBSERVED", "ESTIMATED", "PROXY")


def to_ms(items):
    return [Measurement(m["indicator_code"], float(m["value"]) if m.get("status", "OBSERVED") in NUMERIC else None,
                        m.get("status", "OBSERVED")) for m in items]


def from_history(folder):
    hoods = {}
    for f in sorted(glob.glob(os.path.join(folder, "*.jsonl"))):
        lines = [x for x in open(f, encoding="utf-8").read().splitlines() if x.strip()]
        if not lines:
            continue
        last = json.loads(lines[-1])
        ms = [Measurement(code, float(v["score"]), "OBSERVED") for code, v in (last.get("scores") or {}).items()
              if v.get("score") is not None and 0 <= float(v["score"]) <= 100]
        if ms:
            hoods[last.get("neighborhoodId") or os.path.basename(f)] = ms
    return hoods


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("--from-history", action="store_true")
    ap.add_argument("--out", default="stability_report.json")
    a = ap.parse_args()
    q = QTREngine(REG)
    crit = S.load_criteria(REG)
    if a.from_history:
        hoods, samples, raws, bvars = from_history(a.input), {}, {}, {}
    else:
        data = json.load(open(a.input, encoding="utf-8"))
        hoods = {k: to_ms(v) for k, v in (data.get("neighborhoods") or {}).items()}
        samples, raws, bvars = data.get("samples") or {}, data.get("raw_values") or {}, data.get("boundary_variants") or {}
    if not hoods:
        raise SystemExit("هیچ محله‌ای با امتیاز معتبر یافت نشد")

    report = {"criteria": crit, "versions": q.versions, "n_neighborhoods": len(hoods),
              "base_types": {k: S.type_label(q, v) for k, v in hoods.items()}}
    pairs = [tuple(p) for p in (crit.get("cutoff_sensitivity") or {}).get("pairs", [[35, 65], [45, 55]])]
    report["cutoff"] = S.cutoff_sensitivity(q, hoods, pairs=pairs)
    report["leave_one_out"] = S.leave_one_out(q, hoods, (crit.get("leave_one_out") or {}).get("max_type_change_share", 0.2))
    bs_cfg = crit.get("bootstrap") or {}
    report["bootstrap"] = {}
    for hid, smp in samples.items():
        fixed = [m for m in hoods.get(hid, []) if m.indicator_code not in smp]
        report["bootstrap"][hid] = S.bootstrap_type_stability(q, fixed, smp, replicates=bs_cfg.get("replicates", 1000),
                                                              seed=bs_cfg.get("seed", 20261216),
                                                              min_agreement=bs_cfg.get("min_agreement", 0.8))
    lu_cfg = crit.get("lu_sensitivity") or {}
    report["lu_sensitivity"] = {hid: S.lu_sensitivity(q.engine, rv, lu_cfg.get("relative_shift", 0.1),
                                                      lu_cfg.get("max_band_steps", 1)) for hid, rv in raws.items()}
    report["boundary"] = {}
    for hid, variants in bvars.items():
        base = report["base_types"].get(hid)
        types = {k: S.type_label(q, to_ms(v)) for k, v in variants.items()}
        report["boundary"][hid] = {"base": base, "variants": types, "stable": all(t == base for t in types.values())}
    summary = {
        "unstable_bootstrap": sorted(k for k, v in report["bootstrap"].items() if not v["stable"]),
        "lu_failed": sorted(k for k, v in report["lu_sensitivity"].items() if not v["pass"]),
        "boundary_unstable": sorted(k for k, v in report["boundary"].items() if not v["stable"]),
        "loo_flagged_indicators": report["leave_one_out"]["flagged"],
        "cutoff_share_changed": {k: v["share_changed"] for k, v in report["cutoff"]["alternatives"].items()},
    }
    report["summary"] = summary
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    json.dump(report, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps(summary, ensure_ascii=False, indent=1))
    print(f"گزارش کامل: {a.out}")


if __name__ == "__main__":
    main()
