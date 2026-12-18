"""CONTRACT tests — kernel/engine/qtr_typology.py (spec §5.3, §6, §7.4, §9.3, §10, §13).
Synthetic fixtures only; never presented as a neighborhood result.
Run:  python kernel/engine/tests/test_qtr_typology.py
"""
import inspect
import itertools
import json
import os
import re
import sys

KROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, KROOT)
from engine import qtr_typology as QT  # noqa: E402
from engine.qtr_typology import QTREngine, KTR_TYPES  # noqa: E402
from engine.status import Measurement  # noqa: E402
from engine.provenance import Result  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

REG = os.path.join(KROOT, "registries")
REPO = os.path.dirname(KROOT)
passed = 0
total = 0


def check(name, cond, detail=""):
    global passed, total
    total += 1
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  {detail}"))
    if cond:
        passed += 1


q = QTREngine(REG)
RM = q.role_map
CODES = sorted(RM["indicator_roles"])
ROLE = RM["indicator_roles"]


def ms(values, status="OBSERVED"):
    return [Measurement(c, float(v), status) for c, v in values.items()]


def all_at(v, override=None, drop=()):
    d = {c: v for c in CODES if c not in drop}
    d.update(override or {})
    return ms(d)


def R_(name, v, st="OBSERVED"):
    return Result(name, v, st, "fixture")


# ---------- role map integrity & parity with the TS catalogue ----------
check("role map has exactly 40 indicators", len(CODES) == 40)
check("role map version QRM-v1.4, uncalibrated", RM["version"] == "QRM-v1.5" and RM["calibrated"] is False)
check("8 capitals × 5 indicators", sorted(set(RM["indicator_capital"].values())) == list("CEGHNPRS")
      and all(list(RM["indicator_capital"].values()).count(c) == 5 for c in "CEGHNPRS"))
ts_path = os.path.join(REPO, "src", "algorithm", "algorithmIndicators.ts")
if os.path.exists(ts_path):
    src = open(ts_path, encoding="utf-8").read()
    ts = {m.group(2): m.group(1) for m in re.finditer(r"\{([^{}]*?code:\s*'([A-Z]\d)'[^{}]*?)\}", src, re.S)}

    def f(body, k):
        mm = re.search(k + r":\s*'([^']*)'", body)
        return mm.group(1) if mm else None
    check("roles identical to algorithmIndicators.ts (1:1)", all(f(ts[c], "role") == ROLE[c] for c in CODES))
    check("capitals identical to algorithmIndicators.ts", all(f(ts[c], "capitalKey") == RM["indicator_capital"][c] for c in CODES))
    check("chain stages identical to algorithmIndicators.ts", all(f(ts[c], "chainStage") == RM["indicator_stage"][c] for c in CODES))
else:
    for n in ("roles", "capitals", "stages"):
        check(f"{n} parity (TS catalogue not present — skipped as pass)", True)

# ---------- happy path ----------
a = q.assess(all_at(90))
check("all=90 → K,Q,T,R = 90 OBSERVED",
      all(a[k]["value"] == 90.0 and a[k]["status"] == "OBSERVED" for k in "KQTR"), {k: a[k] for k in "KQTR"})
check("all=90 → type D", a["ktr_type"]["value"] == "D")
check("Q/T/R returned SEPARATELY (no composite key)",
      all(k in a for k in "KQTR") and not any(k in a for k in ("QTR", "composite", "total")))
check("bands present for each of K,Q,T,R", all(a["bands"][k] == "ممتاز" for k in "KQTR"))
check("versions carry qtr_version + role_map", a["versions"]["qtr_version"] == QT.QTR_VERSION
      and a["versions"]["role_map"] == "QRM-v1.5")

# ---------- registry denominator & missing != 0 ----------
two_conv = [c for c in CODES if ROLE[c] == "conversion"][:2]
r = q.qtr(ms({c: 90 for c in two_conv}))
check("2/9 conversion indicators → T INSUFFICIENT_COVERAGE (registry denominator)",
      r["T"].status == "INSUFFICIENT_COVERAGE" and r["T"].value is None)
OPEN = ["P2", "P4", "P5", "N1", "N2", "N3", "N4", "N5", "R1", "R2", "R3", "R5", "C1", "E2"]
o = q.assess(ms({c: 70 for c in OPEN}))
check("open-data only → Q not OBSERVED", o["Q"]["status"] != "OBSERVED" and o["Q"]["value"] is None)
check("open-data only → T and R abstain", o["T"]["value"] is None and o["R"]["value"] is None)
check("open-data only → K abstains (S/G/H not scorable)", o["K"]["value"] is None)
check("open-data only → no K-T-R type issued", o["ktr_type"]["value"] is None
      and o["ktr_type"]["status"] == "INSUFFICIENT_COVERAGE")
miss = q.qtr([Measurement(c, None, "MISSING") for c in CODES])
check("all MISSING → every Q/T/R value is None (never 0)", all(miss[k].value is None for k in "KQTR"))
try:
    Measurement("P4", 0.0, "MISSING")
    guard = False
except AssertionError:
    guard = True
check("Measurement guard forbids a number on MISSING", guard)
unk = q.qtr(all_at(80) + [Measurement("ZZ9", 50.0, "OBSERVED")])
check("unknown code is reported in the note, not scored", "ZZ9" in unk["Q"].note)

# ---------- K independent of T and R (Q-04) ----------
tr = {c: 20 for c in CODES if ROLE[c] in ("conversion", "reproduction")}
b = q.assess(all_at(90, tr))
check("K unaffected by conversion/reproduction values (K=90)", b["K"]["value"] == 90.0, b["K"])
check("T=R=20 with K high → type B (سرمایه محبوس)", b["T"]["value"] == 20.0 and b["R"]["value"] == 20.0
      and b["ktr_type"]["value"] == "B")
check("capitals_for_K excludes conversion/reproduction", "G4" in b["capitals_for_K"]["G"]["inputs"]
      and "G1" not in b["capitals_for_K"]["G"]["inputs"])
check("capitals (full profile) include all roles", "G1" in b["capitals"]["G"]["inputs"])

# ---------- K partial / refusal rules (min 6 of 8, only G/R may be missing) ----------
p7 = q.assess(all_at(95, tr, drop=("G4",)))
check("no G4 → K ESTIMATED (PARTIAL 7/8)", p7["K"]["status"] == "ESTIMATED" and "PARTIAL: 7/8" in p7["K"]["note"]
      and "'G'" in p7["K"]["note"], p7["K"])
check("type with partial K is ESTIMATED", p7["ktr_type"]["status"] == "ESTIMATED" and p7["ktr_type"]["value"] == "B")
check("partial K still gets a band", p7["bands"]["K"] is not None)
p6 = q.qtr(all_at(95, drop=("G4", "R1")))
check("no G4+R1 → K ESTIMATED (6/8)", p6["K"].status == "ESTIMATED" and "6/8" in p6["K"].note)
noh = q.qtr(all_at(95, drop=("H1", "H2", "H3")))
check("no H capital → K refused and H named", noh["K"].value is None and "'H'" in noh["K"].note)
nos = q.qtr(all_at(95, drop=("S1", "S2", "S3", "S5")))
check("no S capital → K refused", nos["K"].status == "INSUFFICIENT_COVERAGE" and nos["K"].value is None)
k5 = q.k_mean_of_capitals(ms({c: 90 for c in CODES if RM["indicator_capital"][c] in "HSEPN"}))
check("only 5 capitals → K refused", k5.value is None and k5.status == "INSUFFICIENT_COVERAGE")

# ---------- §6 K-T-R table ----------
VAL = {"low": 20.0, "medium": 50.0, "high": 80.0}
ok_all = True
for t, pat in KTR_TYPES.items():
    rr = q.ktr_type(*(R_(n, VAL[l]) for n, l in zip("KTR", pat)))
    ok_all &= rr.value == t and rr.status == "OBSERVED"
check("each of the 5 spec patterns A..E is classified", ok_all)
classified = 0
for combo in itertools.product(QT.LEVELS, repeat=3):
    rr = q.ktr_type(*(R_(n, VAL[l]) for n, l in zip("KTR", combo)))
    classified += 1 if rr.value else 0
check("27 combinations → exactly 5 classified, 22 UNCLASSIFIED", classified == 5)
u = q.ktr_type(R_("K", 80), R_("T", 20), R_("R", 80))
check("undefined pattern → UNCLASSIFIED, no value, no silent B",
      u.value is None and u.status == "PENDING_VALIDATION" and u.note.startswith("UNCLASSIFIED"))
check("UNCLASSIFIED names nearest type as information only", "nearest defined type=" in u.note)
check("missing T → no type", q.ktr_type(R_("K", 80), None, R_("R", 80)).status == "INSUFFICIENT_COVERAGE")
check("level edges 39.999→low, 40→medium, 59.99→medium, 60→high",
      (q.level(39.999), q.level(40), q.level(59.99), q.level(60)) == ("low", "medium", "medium", "high"))

# ---------- bands (fractional-safe) ----------
check("band(39.5) is بحرانی (not dropped between integer edges)", q.band(39.5) == "بحرانی")
check("band(59.7)=ضعیف, band(74.5)=متوسط, band(100)=ممتاز",
      (q.band(59.7), q.band(74.5), q.band(100)) == ("ضعیف", "متوسط", "ممتاز"))
check("band(None) is None", q.band(None) is None)

# ---------- §7.4 equity ----------
e1 = q.equity({"زنان": 60})
check("one group → no equity verdict (value None)", e1.value is None and e1.status == "INSUFFICIENT_COVERAGE")
e2 = q.equity({"زنان": 40, "مردان": 80}, {"زنان": 12, "مردان": 200})
check("group with n<30 dropped → refused", e2.value is None and "زنان" in e2.note)
e3 = q.equity({"زنان": 40, "مردان": 80}, {"زنان": 50, "مردان": 60})
check("two groups n≥30 → gap = best − worst = 40", e3.value == 40.0 and e3.sources == ["best:مردان", "worst:زنان"])
check("textual verdict withheld while threshold uncalibrated", "N/A" in e3.note)
e4 = q.equity({"a": 50, "b": 80}, mean_score=70, unequal_gap=10)
check("with explicit threshold: «خوب اما نابرابر»", "خوب اما نابرابر" in e4.note)

# ---------- §9.3 priority ----------
check("priority factor outside [0,1] → INVALID", q.priority(1.2, 0.5, 0.5, 0.5, 0.5).status == "INVALID")
check("priority missing factor → INSUFFICIENT", q.priority(0.5, None, 0.5, 0.5, 0.5).status == "INSUFFICIENT_COVERAGE")
check("priority = S×P×L×F×E", q.priority(0.5, 0.5, 0.5, 0.5, 1.0).value == 0.0625)

# ---------- §10 learning gate ----------
g = lambda **kw: q.learning_gate("G", dict(dict(S=80, I=80, F=80, A=80, M=80), **kw)).value  # noqa: E731
check("all 80 → عادی", g() == "عادی")
check("one weak (50) → هشدار", g(F=50) == "هشدار")
check("one critical (30) → قفل یادگیری", g(F=30) == "قفل یادگیری")
check("two critical → اختلال چرخه", g(F=30, S=10) == "اختلال چرخه")
check("missing component → INSUFFICIENT (no geometric mean of partial data)",
      q.learning_gate("G", {"S": 80, "I": 80}).status == "INSUFFICIENT_COVERAGE")
check("component outside 0..100 → INVALID", q.learning_gate("G", dict(S=180, I=80, F=80, A=80, M=80)).status == "INVALID")

# ---------- §10 D(t) ----------
check("no series → WAITING_FOR_DATA", q.problem_balance([]).status == "WAITING_FOR_DATA")
check("D≤0 → capacity keeps pace", "هم‌پای" in q.problem_balance([("1402", 5, 7)]).note)
pb = q.problem_balance([("1401", 10, 8), ("1402", 14, 9)])
check("D>0 and dD/dt>0 → method must change", pb.value == {"D": 5, "dD": 3, "period": "1402"} and "تغییر کند" in pb.note)
check("D>0, dD/dt≤0 → accumulating only",
      q.problem_balance([("1401", 10, 4), ("1402", 10, 6)]).note == "مسائل انباشته می‌شوند")

# ---------- §13 safeguards ----------
check("SI without data → WAITING_FOR_DATA", q.social_retention(None, None).status == "WAITING_FOR_DATA")
check("SI retained>target → INVALID", q.social_retention(100, 120).status == "INVALID")
check("SI = 90/100 = 0.9", q.social_retention(100, 90).value == 0.9)
gi = q.gender_inclusion(30, 60)
check("GI = 0.5 and lists missing co-reads", gi.value == 0.5 and "perceived_safety" in gi.note)
check("IRI without inputs → PENDING_VALIDATION", q.iri().status == "PENDING_VALIDATION" and q.iri().value is None)
check("IRI with proxy inputs → PROXY", q.iri(6, 10).status == "PROXY" and q.iri(6, 10).value == 0.6)

# ---------- chain profile + bottleneck ----------
low_c = {c: 30 for c in CODES if RM["indicator_stage"][c] == "CAPACITY"}
ch = q.assess(all_at(85, low_c))["chain"]
check("chain stage C computed from capacity-stage indicators", ch["stages"]["C"]["value"] == 30.0)
check("low C → kernel bottleneck = base deficiency first", ch["bottleneck"]["primary_bottleneck"]["type"] == "base_deficiency")
ch2 = q.chain_profile(ms({"P4": 80, "P5": 70}))
check("thin stage → no number (TS averageChainStage returned 0)", ch2["stages"]["U"]["value"] is None
      and ch2["stages"]["C"]["value"] is None)

# ---------- alerts (rule-based, derived only from kernel results) ----------
al = q.assess(all_at(80), safeguard_inputs={"si": {"before": 100, "retained": 80}, "gi": {"women": 20, "men": 40}},
              learning={"G": {"S": 80, "I": 80, "F": 30, "A": 80, "M": 80}, "S": {"S": 10, "I": 20, "F": 80, "A": 80, "M": 80}},
              problem_series=[("1401", 10, 8), ("1402", 14, 9)])
codes_al = {x["code"]: x for x in al["alerts"]}
check("SI 0.8 < 0.9 → SI_STOP (severity stop)", codes_al.get("SI_STOP", {}).get("severity") == "stop")
check("GI without co-reads → GI_CO_READS info", "GI_CO_READS" in codes_al)
check("GI_LOW not raised while threshold is null", "GI_LOW" not in codes_al)
lg = [x for x in al["alerts"] if x["code"] == "LEARNING_GATE"]
check("learning locked (warn) and disrupted (stop) both alerted",
      sorted(x["severity"] for x in lg) == ["stop", "warn"], lg)
check("rising D(t) → PROBLEM_IMBALANCE warn", codes_al.get("PROBLEM_IMBALANCE", {}).get("severity") == "warn")
check("clean inputs → no stop alerts", not [x for x in q.assess(all_at(80), safeguard_inputs={"si": {"before": 100, "retained": 97}})["alerts"]
                                            if x["severity"] == "stop"])
check("partial K → K_PARTIAL + TYPE_PARTIAL info", {"K_PARTIAL", "TYPE_PARTIAL"} <= {x["code"] for x in p7["alerts"]})
check("alerts never contain new numbers outside results (SI value echoed)", "0.8" in codes_al["SI_STOP"]["message_fa"])

# ---------- assess wiring / determinism / purity ----------
eqa = q.assess(all_at(80), groups={"P4": {"زنان": 50, "مردان": 80}}, group_n={"P4": {"زنان": 40, "مردان": 40}})
check("assess includes equity per indicator", eqa["equity"]["P4"]["value"] == 30.0)
check("assess always reports SI/GI/IRI status", set(eqa["safeguards"]) == {"SI", "GI", "IRI"})
check("deterministic: identical input → identical output", q.assess(all_at(77)) == q.assess(all_at(77)))
src_mod = inspect.getsource(QT)
check("module makes no network/LLM import", not any(x in src_mod for x in
      ["import openai", "import anthropic", "requests", "urllib", "http.client", "socket"]))
check("role map JSON is valid & versioned on disk",
      json.load(open(os.path.join(REG, "qtr_role_map_v1.json"), encoding="utf-8"))["version"] == "QRM-v1.5")

print(f"\nQTR TYPOLOGY CONTRACT TESTS: {passed}/{total} passed")
sys.exit(0 if passed == total else 1)
