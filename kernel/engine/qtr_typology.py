"""
QTR & Typology Engine — spec-faithful layer («الگوریتم جامع سنجش، تشخیص، تجویز و یادگیری کیفیت محله»،
بخش‌های ۵.۳، ۶، ۷.۴، ۹.۳، ۱۰ و ۱۳ مشخصات).

COMPOSES engine.calc_engine.Engine (atomic math) — never duplicates standardize()/capital_score().
Pure, deterministic, NO network, NO LLM. Numbers come ONLY from labeled, standardized indicators.

What it adds over the existing kernel:
  * Q/T/R computed from indicator ROLE labels read from a versioned role map
    (registries/qtr_role_map_v1.json) — spec §5.3 «هرکدام میانگین وزنی شاخص‌های برچسب‌خورده مربوط به خود».
    The TS version (src/algorithm/qualityMetrics.ts) uses hard-coded coefficients that are NOT in the spec.
  * K = mean of the 8 capital scores, EXCLUDING conversion/reproduction indicators so that K is
    independent of T and R (decision Q-04). Min 6 of 8 capitals and only G/R may be missing
    (owner decisions 2026-12-16); fewer than 8 -> K is PARTIAL (status ESTIMATED).
  * K-T-R diagnostic type with an explicit UNCLASSIFIED outcome for the 22/27 level combinations the
    spec does not define (spec §6 table defines only A..E). No silent fallback.
  * C-A-U-E-O stage profile from the role map's chain stages; empty stage -> no number (never 0),
    plus the kernel bottleneck rule «کمبود پایه اول» (engine.bottleneck.detect_bottleneck).
  * Equity verdict with refusal when group data is insufficient (spec §3 rule, §7.4).
  * Learning gate S-I-F-A-M (spec §10): 1 weak = warning, 1 critical = locked, 2 critical = disrupted.
  * Problem-solving imbalance D(t) and dD/dt (spec §10).
  * Safeguard indicators SI, GI (spec §13). IRI has no formula in the spec -> PENDING_VALIDATION unless
    the caller supplies the documented proxy inputs (see iri()).
  * Rule-based alerts on the kernel's own outputs (alerts()): SI below the stop rule, learning gate
    locked/disrupted, growing problem imbalance, partial K, and a type issued on partial inputs.
"""
import json
import os

from .calc_engine import Engine
from .provenance import Result
from .status import Measurement
from .bottleneck import detect_bottleneck

QTR_VERSION = "QTR-v0.7"
ROLE_MAP_FILE = "qtr_role_map_v1.json"
LEVELS = ("low", "medium", "high")
NUMERIC = ("OBSERVED", "ESTIMATED", "PROXY")
STAGE_CODE = {"CAPACITY": "C", "ACCESS": "A", "USE": "U", "EXPERIENCE": "E", "OUTCOME": "O"}

# Spec §6 table — the ONLY five defined (K, T, R) patterns.
KTR_TYPES = {
    "A": ("low", "low", "low"),
    "B": ("high", "low", "low"),
    "C": ("high", "high", "low"),
    "D": ("high", "high", "high"),
    "E": ("high", "medium", "high"),
}
KTR_FA = {
    "A": ("کمبود پایه و توان حل مسئله", "سرمایه‌گذاری پایه"),
    "B": ("سرمایه محبوس", "آزادسازی ظرفیت و رفع گلوگاه"),
    "C": ("موفقیت شکننده", "تثبیت و جلوگیری از فرسایش"),
    "D": ("محله مولد", "حفاظت، توسعه و انتقال تجربه"),
    "E": ("مشکل محدود در یک حلقه", "مداخله نقطه‌ای"),
}


def load_role_map(registries_dir):
    p = os.path.join(registries_dir, ROLE_MAP_FILE)
    if not os.path.exists(p):
        raise FileNotFoundError(f"role map not found: {p}")
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def _is_num(r):
    return r is not None and getattr(r, "status", None) in NUMERIC and getattr(r, "value", None) is not None


class QTREngine:
    def __init__(self, registries_dir, data_version=None, engine=None):
        self.engine = engine or Engine(registries_dir, data_version)
        self.role_map = load_role_map(registries_dir)
        lv = self.role_map.get("levels") or {}
        self.low_below = float(lv.get("low_below", 40))   # decision Q-03
        self.high_from = float(lv.get("high_from", 60))   # decision Q-03
        self.versions = dict(self.engine.versions, qtr_version=QTR_VERSION,
                             role_map=self.role_map.get("version"))

    # ---------- helpers ----------
    def _registry_codes(self):
        return sorted((self.role_map.get("indicator_roles") or {}).keys())

    def _missing(self, code):
        return Measurement(code, None, "MISSING", missing_reason="not supplied (registry denominator)")

    def band(self, score):
        """Status band label (spec §5.4). Uses LOWER edges so fractional scores (e.g. 39.5) are never
        dropped between integer bands — Engine.band uses lo<=s<=hi on integer edges."""
        if score is None:
            return None
        bands = sorted(self.engine.thresholds.get("status_bands") or [], key=lambda b: b["lo"])
        label = None
        for b in bands:
            if score >= b["lo"]:
                label = b["label_fa"]
        return label

    # ---------- §5.3 Q, T, R (+K) ----------
    def group_of(self, code):
        """Return the Q/T/R/K group(s) of an indicator from the role map. Unknown -> []."""
        role = (self.role_map.get("indicator_roles") or {}).get(code)
        if role is None:
            return []
        groups = (self.role_map.get("role_to_group") or {}).get(role, [])
        return groups if isinstance(groups, list) else [groups]

    def qtr(self, measurements):
        """measurements: list[Measurement] already standardized 0..100 (Engine.standardize).
        Returns {"K","Q","T","R"} as SEPARATE Results — never combined (spec §5.3).
        Coverage is measured against ALL role-mapped indicators of the group (registry denominator),
        not only the supplied ones: Engine.capital_score divides by len(measurements), so every
        unsupplied code is added as MISSING. Otherwise 2 of 9 conversion indicators would yield T."""
        groups = {"K": [], "Q": [], "T": [], "R": []}
        unassigned, supplied = [], set()
        for m in measurements:
            supplied.add(m.indicator_code)
            gs = self.group_of(m.indicator_code)
            if not gs and m.indicator_code not in (self.role_map.get("indicator_roles") or {}):
                unassigned.append(m.indicator_code)
            for gk in gs:
                if gk in groups:
                    groups[gk].append(m)
        for code in self._registry_codes():
            if code in supplied:
                continue
            for gk in self.group_of(code):
                if gk in groups:
                    groups[gk].append(self._missing(code))
        out = self.engine.qtr(groups)
        if (self.role_map.get("k_basis") or {}).get("method") == "mean_of_capitals":
            out["K"] = self.k_mean_of_capitals(measurements)
        for k, r in out.items():
            r.versions = self.versions
            if unassigned:
                r.note = (r.note + "; " if r.note else "") + f"unknown codes ignored: {sorted(set(unassigned))}"
        return out

    # ---------- K = mean of the 8 capital scores (decision Q-04) ----------
    def capital_scores(self, measurements, exclude_roles=None):
        """Kj per capital via Engine.capital_score over its registry indicators
        (unsupplied -> MISSING, so the 50% coverage gate is honest).
        exclude_roles: roles left out (for K: conversion/reproduction, so K is independent of T/R)."""
        cap_of = self.role_map.get("indicator_capital") or {}
        roles = self.role_map.get("indicator_roles") or {}
        excl = set(exclude_roles or [])
        by_cap = {c: [] for c in sorted(set(cap_of.values()))}
        supplied = {m.indicator_code: m for m in measurements}
        for code, cap in sorted(cap_of.items()):
            if roles.get(code) in excl:
                continue
            by_cap[cap].append(supplied.get(code) or self._missing(code))
        out = {}
        for cap, ms in by_cap.items():
            r = self.engine.capital_score(ms)
            r.name = f"capital:{cap}"
            r.versions = self.versions
            out[cap] = r
        return out

    def k_mean_of_capitals(self, measurements):
        kb = self.role_map.get("k_basis") or {}
        min_caps = int(kb.get("min_capitals", 8))
        caps = self.capital_scores(measurements, kb.get("exclude_roles"))
        scored = {c: r.value for c, r in caps.items() if _is_num(r)}
        missing = sorted(set(caps) - set(scored))
        fid = "K=mean(Kj, 8 capitals)"
        allowed = kb.get("allowed_missing")
        if allowed is not None:
            forbidden = sorted(set(missing) - set(allowed))
            if forbidden:
                return Result("K", None, "INSUFFICIENT_COVERAGE", fid, inputs=sorted(scored), versions=self.versions,
                              note=f"capital(s) {forbidden} unscored; only {sorted(allowed)} may be missing")
        if len(scored) < min_caps:
            return Result("K", None, "INSUFFICIENT_COVERAGE", fid, inputs=sorted(scored), versions=self.versions,
                          note=f"{len(scored)}/{len(caps)} capitals scored (min {min_caps}); unscored: {missing}")
        val = round(sum(scored.values()) / len(scored), 4)
        excl = kb.get("exclude_roles") or []
        if missing:
            # ESTIMATED = عدد هست اما ناقص؛ کارت باید «K جزئی» و سرمایه‌های غایب را اعلام کند
            return Result("K", val, "ESTIMATED", fid, inputs=sorted(scored), versions=self.versions,
                          note=f"PARTIAL: {len(scored)}/{len(caps)} capitals; missing: {missing}; "
                               f"excl. roles {excl}; equal weights (uncalibrated)")
        return Result("K", val, "OBSERVED", fid, inputs=sorted(scored), versions=self.versions,
                      note=f"mean of {len(scored)} capital scores excl. roles {excl}; equal weights (uncalibrated)")

    # ---------- §5 C-A-U-E-O stage profile + bottleneck ----------
    def chain_profile(self, measurements, base_threshold=60.0):
        """Stage score = Engine.capital_score over the registry indicators of that chain stage
        (unsupplied -> MISSING). Empty/thin stage -> no number (fixes TS averageChainStage=0)."""
        stage_of = self.role_map.get("indicator_stage") or {}
        supplied = {m.indicator_code: m for m in measurements}
        by_stage = {s: [] for s in STAGE_CODE.values()}
        for code, st in sorted(stage_of.items()):
            sc = STAGE_CODE.get(st)
            if sc:
                by_stage[sc].append(supplied.get(code) or self._missing(code))
        stages = {}
        for sc, ms in by_stage.items():
            r = self.engine.capital_score(ms)
            r.name = f"stage:{sc}"
            r.formula_id = f"{sc}=mean(stage indicators)"
            r.versions = self.versions
            stages[sc] = r
        vals = {s: (r.value if r.status == "OBSERVED" else None) for s, r in stages.items()}
        gaps = self.engine.chain_gaps(vals["C"], vals["A"], vals["U"], vals["E"], vals["O"])
        bottleneck = detect_bottleneck({s: {"value": r.value, "status": r.status} for s, r in stages.items()},
                                       base_threshold=base_threshold)
        return {"stages": {s: r.as_dict() for s, r in stages.items()},
                "gaps": {g: r.as_dict() for g, r in gaps.items()},
                "bottleneck": bottleneck}

    # ---------- §6 K-T-R type ----------
    def level(self, score):
        if score is None:
            return None
        if score < self.low_below:
            return "low"
        if score >= self.high_from:
            return "high"
        return "medium"

    def ktr_type(self, K, T, R):
        """K, T, R: Results (or None). Returns Result with value in {A..E} or None.
        UNCLASSIFIED (status PENDING_VALIDATION) for combinations not in the spec table."""
        vals = {}
        for name, r in (("K", K), ("T", T), ("R", R)):
            st = getattr(r, "status", None) if r is not None else None
            v = getattr(r, "value", None) if r is not None else None
            vals[name] = v if st in ("OBSERVED", "ESTIMATED") else None
        missing = [k for k, v in vals.items() if v is None]
        if missing:
            return Result("ktr_type", None, "INSUFFICIENT_COVERAGE", "KTR(spec§6)", versions=self.versions,
                          note=f"missing/unscored: {missing}; no type is issued")
        partial = [n for n, r in (("K", K), ("T", T), ("R", R)) if getattr(r, "status", None) == "ESTIMATED"]
        pattern = tuple(self.level(vals[k]) for k in ("K", "T", "R"))
        for t, pat in KTR_TYPES.items():
            if pat == pattern:
                interp, strategy = KTR_FA[t]
                return Result("ktr_type", t, "ESTIMATED" if partial else "OBSERVED", "KTR(spec§6)",
                              inputs=["K", "T", "R"], versions=self.versions,
                              note=f"pattern={pattern}; {interp}; راهبرد: {strategy}"
                                   + (f"; PARTIAL inputs: {partial}" if partial else ""))
        nearest = sorted(KTR_TYPES, key=lambda t: sum(
            abs(LEVELS.index(a) - LEVELS.index(b)) for a, b in zip(KTR_TYPES[t], pattern)))[0]
        return Result("ktr_type", None, "PENDING_VALIDATION", "KTR(spec§6)", inputs=["K", "T", "R"],
                      versions=self.versions,
                      note=f"UNCLASSIFIED: pattern={pattern} is not defined in spec §6; "
                           f"nearest defined type={nearest} (informational only)")

    # ---------- §7.4 equity ----------
    def equity(self, group_scores, group_n=None, min_groups=None, min_n=None, mean_score=None,
               unequal_gap=None):
        """group_scores: {group: score0..100}; group_n: {group: n}. Refuses verdict when data is thin.
        unequal_gap: threshold for «خوب اما نابرابر» — NOT defined in spec; read from role map or None."""
        eq = self.role_map.get("equity") or {}
        min_groups = int(min_groups if min_groups is not None else eq.get("min_groups", 2))
        min_n = int(min_n if min_n is not None else eq.get("min_n", 30))
        group_n = group_n or {}
        ok = {g: s for g, s in (group_scores or {}).items()
              if s is not None and (not group_n or (group_n.get(g) or 0) >= min_n)}
        dropped = sorted(set(group_scores or {}) - set(ok))
        if len(ok) < min_groups:
            return Result("equity", None, "INSUFFICIENT_COVERAGE", "P_best-P_worst", versions=self.versions,
                          note=f"no equity verdict: {len(ok)} usable group(s) (min {min_groups}, n≥{min_n}); "
                               f"dropped={dropped}")
        best = max(ok, key=ok.get)
        worst = min(ok, key=ok.get)
        gap = round(ok[best] - ok[worst], 4)
        thr = unequal_gap if unequal_gap is not None else eq.get("unequal_gap")
        verdict = None
        if thr is not None and mean_score is not None:
            good = mean_score >= self.high_from
            verdict = "خوب اما نابرابر" if (good and gap > thr) else ("خوب و عادلانه" if good else None)
        r = Result("equity", gap, "OBSERVED", "P_best-P_worst", inputs=sorted(ok), versions=self.versions,
                   note=f"best={best}, worst={worst}; verdict={verdict or 'N/A (threshold uncalibrated)'}"
                        + (f"; dropped(n<{min_n})={dropped}" if dropped else ""))
        r.sources = [f"best:{best}", f"worst:{worst}"]
        return r

    # ---------- §9.3 priority ----------
    def priority(self, severity, population, leverage, feasibility, equity):
        """All factors on 0..1. Delegates to Engine.priority (S×P×L×F×E)."""
        for k, v in (("severity", severity), ("population", population), ("leverage", leverage),
                     ("feasibility", feasibility), ("equity", equity)):
            if v is not None and not (0.0 <= v <= 1.0):
                return Result("priority", None, "INVALID", "S×P×L×F×E", versions=self.versions,
                              note=f"{k}={v} outside [0,1]")
        r = self.engine.priority(severity, population, leverage, feasibility, equity)
        r.versions = self.versions
        return r

    # ---------- §10 learning gate ----------
    def learning_gate(self, capital, components, weak_below=None, critical_below=None):
        """components: {"S","I","F","A","M"} on 0..100 (None = not measured).
        Spec: 1 weak -> هشدار; 1 critical -> قفل یادگیری; ≥2 critical -> اختلال چرخه.
        Numeric cut-offs default to status-band edges (Q-08 assumption; spec defers to calibration)."""
        lg = self.role_map.get("learning_gate") or {}
        weak_below = float(weak_below if weak_below is not None else lg.get("weak_below", 60))
        critical_below = float(critical_below if critical_below is not None else lg.get("critical_below", 40))
        keys = ("S", "I", "F", "A", "M")
        components = components or {}
        missing = [k for k in keys if components.get(k) is None]
        if missing:
            return Result(f"learning_gate:{capital}", None, "INSUFFICIENT_COVERAGE", "G(SIFAM)",
                          versions=self.versions, note=f"missing components: {missing}")
        bad = [k for k in keys if not (0.0 <= float(components[k]) <= 100.0)]
        if bad:
            return Result(f"learning_gate:{capital}", None, "INVALID", "G(SIFAM)", versions=self.versions,
                          note=f"components outside 0..100: {bad}")
        crit = [k for k in keys if components[k] < critical_below]
        weak = [k for k in keys if critical_below <= components[k] < weak_below]
        if len(crit) >= 2:
            gate = "اختلال چرخه"
        elif len(crit) == 1:
            gate = "قفل یادگیری"
        elif weak:
            gate = "هشدار"
        else:
            gate = "عادی"
        prod = 1.0
        for k in keys:
            prod *= max(float(components[k]), 0.0)
        geo = round(prod ** (1.0 / 5.0), 4)
        r = Result(f"learning_gate:{capital}", gate, "OBSERVED", "G(SIFAM)", inputs=list(keys),
                   versions=self.versions,
                   note=f"critical={crit}; weak={weak}; H(geomean)={geo}; "
                        f"cut-offs uncalibrated ({critical_below}/{weak_below})")
        r.sources = [f"geomean:{geo}"]
        return r

    # ---------- §10 problem-solving imbalance ----------
    def problem_balance(self, series):
        """series: list of (period, generated P(t), solved S(t)) ordered by period.
        D(t)=P−S. Spec: D≤0 OK; D>0 accumulating; dD/dt>0 -> method must change."""
        clean = [(t, p, s) for t, p, s in (series or []) if p is not None and s is not None]
        if not clean:
            return Result("problem_balance", None, "WAITING_FOR_DATA", "D(t)=P(t)-S(t)", versions=self.versions)
        D = [(t, p - s) for t, p, s in clean]
        last_t, last_d = D[-1]
        trend = (last_d - D[-2][1]) if len(D) >= 2 else None
        if last_d <= 0:
            msg = "ظرفیت حل مسئله هم‌پای تولید مسئله است"
        elif trend is not None and trend > 0:
            msg = "مسائل انباشته می‌شوند و ناترازی رو به افزایش است؛ روش حل مسئله باید تغییر کند"
        else:
            msg = "مسائل انباشته می‌شوند"
        return Result("problem_balance", {"D": last_d, "dD": trend, "period": last_t}, "OBSERVED",
                      "D(t)=P(t)-S(t)", versions=self.versions, note=msg)

    # ---------- §13 safeguard indicators ----------
    def social_retention(self, target_households_before, retained_after):
        """SI = retained target households / target households before intervention."""
        if not target_households_before or retained_after is None:
            return Result("SI", None, "WAITING_FOR_DATA", "SI=retained/target", versions=self.versions,
                          note="needs household counts before/after the intervention")
        if retained_after < 0 or retained_after > target_households_before:
            return Result("SI", None, "INVALID", "SI=retained/target", versions=self.versions,
                          note="retained must be within [0, target]")
        return Result("SI", round(retained_after / target_households_before, 4), "OBSERVED",
                      "SI=retained/target", versions=self.versions)

    def gender_inclusion(self, women_count, men_count, co_reads=None):
        """GI = women&girls / men presence count. Spec §13: never sufficient alone; required co-reads:
        perceived safety, real presence, access, hours, age. Missing co-reads are listed in the note."""
        if women_count is None or not men_count:
            return Result("GI", None, "WAITING_FOR_DATA", "GI=women/men", versions=self.versions,
                          note="needs field presence counts by gender")
        if women_count < 0 or men_count < 0:
            return Result("GI", None, "INVALID", "GI=women/men", versions=self.versions, note="negative count")
        need = {"perceived_safety", "hours", "age", "access"}
        missing = sorted(need - set((co_reads or {}).keys()))
        return Result("GI", round(women_count / men_count, 4), "OBSERVED", "GI=women/men", versions=self.versions,
                      note=("co-reads missing: " + ", ".join(missing)) if missing else "co-reads present")

    def iri(self, solved_internally=None, solved_total=None):
        """IRI — spec gives a definition but NO formula. Documented proxy (ASSUMPTION Q-09, needs approval):
        share of solved problems resolved with internal capitals/networks without emergency outside
        intervention. Without inputs -> PENDING_VALIDATION."""
        if solved_internally is None or not solved_total:
            return Result("IRI", None, "PENDING_VALIDATION", "IRI(proxy)=internal/total_solved",
                          versions=self.versions, note="spec §13 defines IRI without formula; proxy unapproved")
        if solved_internally < 0 or solved_internally > solved_total:
            return Result("IRI", None, "INVALID", "IRI(proxy)=internal/total_solved", versions=self.versions,
                          note="internal must be within [0, total]")
        return Result("IRI", round(solved_internally / solved_total, 4), "PROXY",
                      "IRI(proxy)=internal/total_solved", versions=self.versions,
                      note="proxy pending methodology approval (Q-09)")

    def safeguards(self, inputs=None):
        """One-shot SI/GI/IRI from optional inputs:
        {"si": {"before", "retained"}, "gi": {"women", "men", "co_reads"}, "iri": {"internal", "total"}}"""
        inputs = inputs or {}
        si, gi, ir = inputs.get("si") or {}, inputs.get("gi") or {}, inputs.get("iri") or {}
        return {"SI": self.social_retention(si.get("before"), si.get("retained")).as_dict(),
                "GI": self.gender_inclusion(gi.get("women"), gi.get("men"), gi.get("co_reads")).as_dict(),
                "IRI": self.iri(ir.get("internal"), ir.get("total")).as_dict()}

    # ---------- rule-based alerts (spec §10, §13; evaluation-plan stop rules) ----------
    def alerts(self, res):
        """Deterministic alerts derived ONLY from already-computed results (no new numbers).
        Thresholds come from the role map (`alerts`), defaulting to the stop rule «SI < 0.9» that the TS
        evaluation plan already uses. Each alert: {code, severity: stop|warn|info, message_fa, source}."""
        cfg = self.role_map.get("alerts") or {}
        si_floor = float(cfg.get("si_stop_below", 0.9))
        gi_floor = cfg.get("gi_warn_below")
        out = []

        def add(code, severity, msg, source):
            out.append({"code": code, "severity": severity, "message_fa": msg, "source": source})

        sg = res.get("safeguards") or {}
        si = sg.get("SI") or {}
        if si.get("status") == "OBSERVED" and si.get("value") is not None and si["value"] < si_floor:
            add("SI_STOP", "stop", f"ماندگاری اجتماعی SI={si['value']} زیر قاعدهٔ توقف {si_floor} است؛ "
                                    "توسعهٔ مداخله متوقف و اثر جابهجایی بررسی شود", "safeguards.SI")
        gi = sg.get("GI") or {}
        if gi.get("status") == "OBSERVED" and gi.get("value") is not None:
            if gi_floor is not None and gi["value"] < float(gi_floor):
                add("GI_LOW", "warn", f"حضور برابر GI={gi['value']} زیر {gi_floor} است", "safeguards.GI")
            if "co-reads missing" in str(gi.get("note")):
                add("GI_CO_READS", "info", "GI بدون خوانش همزمان (امنیت ادراکی، ساعت، سن، دسترسی) بهتنهایی کافی نیست",
                    "safeguards.GI")
        for cap, r in sorted((res.get("learning") or {}).items()):
            if r.get("value") in ("قفل یادگیری", "اختلال چرخه"):
                add("LEARNING_GATE", "stop" if r["value"] == "اختلال چرخه" else "warn",
                    f"دروازهٔ یادگیری سرمایهٔ {cap}: {r['value']} ({r.get('note', '')})", f"learning.{cap}")
        pb = res.get("problem_balance") or {}
        v = pb.get("value") if pb.get("status") == "OBSERVED" else None
        if isinstance(v, dict) and v.get("D") is not None and v["D"] > 0:
            rising = v.get("dD") is not None and v["dD"] > 0
            add("PROBLEM_IMBALANCE", "warn" if rising else "info",
                f"D={v['D']} در دورهٔ {v.get('period')}" + ("، رو به افزایش؛ روش حل مسئله باید تغییر کند" if rising
                                                         else "؛ مسائل انباشته میشوند"), "problem_balance")
        k = res.get("K") or {}
        if k.get("status") == "ESTIMATED":
            add("K_PARTIAL", "info", f"K جزئی است: {k.get('note', '')}", "K")
        t = res.get("ktr_type") or {}
        if t.get("status") == "ESTIMATED":
            add("TYPE_PARTIAL", "info", "تیپ K-T-R با ورودی جزئی صادر شده است", "ktr_type")
        return out

    # ---------- one-shot ----------
    def assess(self, measurements, groups=None, group_n=None, safeguard_inputs=None,
               learning=None, problem_series=None):
        out = self.qtr(measurements)
        typ = self.ktr_type(out["K"], out["T"], out["R"])
        res = {k: v.as_dict() for k, v in out.items()}
        res["capitals"] = {c: r.as_dict() for c, r in self.capital_scores(measurements).items()}
        res["capitals_for_K"] = {c: r.as_dict() for c, r in self.capital_scores(
            measurements, (self.role_map.get("k_basis") or {}).get("exclude_roles")).items()}
        res["ktr_type"] = typ.as_dict()
        res["bands"] = {k: self.band(v.value) if _is_num(v) else None for k, v in out.items()}
        res["levels"] = {k: self.level(v.value) if _is_num(v) else None for k, v in out.items()}
        res["chain"] = self.chain_profile(measurements)
        if groups:
            mean_by_code = {m.indicator_code: m.value for m in measurements if m.value is not None}
            res["equity"] = {code: self.equity(gs, (group_n or {}).get(code),
                                               mean_score=mean_by_code.get(code)).as_dict()
                             for code, gs in groups.items()}
        res["safeguards"] = self.safeguards(safeguard_inputs)
        if learning:
            res["learning"] = {cap: self.learning_gate(cap, comps).as_dict() for cap, comps in learning.items()}
        res["problem_balance"] = self.problem_balance(problem_series).as_dict()
        res["alerts"] = self.alerts(res)
        res["versions"] = self.versions
        return res
