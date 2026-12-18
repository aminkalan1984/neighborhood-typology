"""CONTRACT tests — kernel/gis/areal.py (block/pixel -> neighborhood areal aggregation).
The aggregation math runs everywhere; the geometric part (UTM area, half-overlapping block) needs
shapely + pyproj (kernel/requirements.txt) and is SKIPPED with a clear message when they are absent.
Run:  python kernel/gis/tests/test_areal.py
"""
import os
import sys

KROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, KROOT)
from gis.areal import aggregate_ratio, aggregate_count, split_share  # noqa: E402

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


def w(uid, share, pop=None):
    return {"id": uid, "area_share": share, "pop_weight": pop}


# (a) block wholly inside
r = aggregate_ratio({"b1": {"numerator": 30, "denominator": 100}}, [w("b1", 1.0)], min_units=1)
check("(a) block fully inside → ratio 0.30", r["status"] == "OBSERVED" and abs(r["value"] - 0.30) < 1e-12, r)
# (b) half block: numerator AND denominator are both halved -> ratio unchanged, counts halved
rows = {"b1": {"numerator": 30, "denominator": 100}, "b2": {"numerator": 10, "denominator": 100}}
r = aggregate_ratio(rows, [w("b1", 1.0), w("b2", 0.5)], min_units=1)
check("(b) ratio = Σnum·s/Σden·s = 35/150 (never mean of ratios)", abs(r["value"] - 35 / 150) < 1e-12, r)
check("(b) mean-of-ratios would differ (guard against regression)", abs(r["value"] - (0.30 + 0.10) / 2) > 1e-6)
c = aggregate_count({"b1": 100, "b2": 100}, [w("b1", 1.0), w("b2", 0.5)])
check("(b) count split by area share → 150", c["value"] == 150 and c["status"] == "OBSERVED")
# (c) missing numerator excluded from the denominator too (never zero-filled)
rows_m = {"b1": {"numerator": 30, "denominator": 100}, "b2": {"numerator": None, "denominator": 20}}
r = aggregate_ratio(rows_m, [w("b1", 1.0), w("b2", 1.0)], min_units=1, min_coverage=0.8)
check("(c) missing numerator dropped from Σden as well", abs(r["value"] - 0.30) < 1e-12 and "b2" in r["missing"], r)
# (d) coverage below 80% -> no number
rows_d = {"b1": {"numerator": 30, "denominator": 100}, "b2": {"numerator": None, "denominator": 100}}
r = aggregate_ratio(rows_d, [w("b1", 1.0), w("b2", 1.0)], min_units=1)
check("(d) coverage 50% < 80% → INSUFFICIENT_COVERAGE, value None", r["status"] == "INSUFFICIENT_COVERAGE"
      and r["value"] is None and r["coverage"] == 0.5, r)
# spatial fit: few partial coarse units -> 0
r = aggregate_ratio({"g": {"numerator": 5, "denominator": 10}}, [w("g", 0.02)], min_units=4)
check("coarse unit (1 partial cell < 4 units) → spatial_fit 0", r["spatial_fit"] == 0.0)
check("dasymetric mode uses pop_weight", split_share(w("x", 0.5, 0.8), "dasymetric") == 0.8
      and split_share(w("x", 0.5, None), "dasymetric") == 0.5)
check("count with every unit missing → WAITING_FOR_DATA",
      aggregate_count({"b1": None}, [w("b1", 1.0)])["status"] == "WAITING_FOR_DATA")
check("count with some units missing → ESTIMATED", aggregate_count({"b1": 5, "b2": None},
      [w("b1", 1.0), w("b2", 1.0)])["status"] == "ESTIMATED")

# (e) geometry in UTM 39N
try:
    from shapely.geometry import box  # noqa: E402
    from gis.areal import overlap_weights  # noqa: E402
    from gis.spatial import reproject  # noqa: E402
    HAVE_GEO = True
except Exception as e:  # pragma: no cover
    HAVE_GEO = False
    print(f"SKIP geometric tests (shapely/pyproj unavailable: {e})")
if HAVE_GEO:
    # 1 km square in UTM 39N (EPSG:32639) around Tehran, converted to WGS84
    sq_utm = box(530000, 3950000, 531000, 3951000)
    sq_wgs = reproject(sq_utm, "EPSG:32639", "EPSG:4326")
    ws = overlap_weights([{"id": "sq", "geom": sq_wgs}], sq_wgs, "EPSG:32639")
    check("(e) 1 km² square in UTM 39N has area 1e6 m² ± 0.1%", abs(ws[0]["unit_area_m2"] - 1e6) / 1e6 < 1e-3, ws)
    half_utm = box(530500, 3950000, 531500, 3951000)
    half_wgs = reproject(half_utm, "EPSG:32639", "EPSG:4326")
    ws2 = overlap_weights([{"id": "half", "geom": half_wgs}], sq_wgs, "EPSG:32639")
    check("(e) half-overlapping block → share 0.5 ± 0.1%", abs(ws2[0]["area_share"] - 0.5) < 5e-4, ws2)
    try:
        overlap_weights([{"id": "sq", "geom": sq_wgs}], sq_wgs, "EPSG:3857")
        merc = False
    except ValueError:
        merc = True
    check("(e) Web Mercator refused for areas", merc)

print(f"\nAREAL AGGREGATION TESTS: {passed}/{total} passed")
sys.exit(0 if passed == total else 1)
