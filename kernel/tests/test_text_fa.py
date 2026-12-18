"""Parity tests — kernel/text_fa.py must equal server/neighborhood/text.ts on the shared vectors.
Run:  python kernel/tests/test_text_fa.py
"""
import json
import os
import sys

KROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, KROOT)
from text_fa import normalize_fa, match_key  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

passed = 0
total = 0


def check(name, cond, detail=""):
    global passed, total
    total += 1
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  {detail}"))
    if cond:
        passed += 1


VEC = json.load(open(os.path.join(KROOT, "tests", "fa_vectors.json"), encoding="utf-8"))["vectors"]
check("shared vector file has ≥ 14 cases", len(VEC) >= 14)
for v in VEC:
    got_n, got_k = normalize_fa(v["input"]), match_key(v["input"])
    check(f"parity: {v['input']!r}", got_n == v["normalize_fa"] and got_k == v["match_key"],
          f"normalize={got_n!r} vs {v['normalize_fa']!r}; key={got_k!r} vs {v['match_key']!r}")
check("Arabic yeh/kaf unify with Persian", match_key("يوسف آباد") == match_key("یوسف‌آباد"))
check("prefix «محله» is dropped from the key", match_key("محله تجریش") == match_key("تجریش"))
check("None → empty string (never raises)", normalize_fa(None) == "")

print(f"\nTEXT_FA PARITY TESTS: {passed}/{total} passed")
sys.exit(0 if passed == total else 1)
