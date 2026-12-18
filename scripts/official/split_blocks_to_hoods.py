#!/usr/bin/env python3
"""
تقسیم مساحتی/دازیمتریک بلوک‌های آماری روی مرز محلات (گام ۷ نقشهٔ راه؛ kernel/gis/areal.py).

مشکل: scripts/official/block_info_to_contract.py ردیف‌های بلوکی می‌سازد و با block_map.csv
یک‌به‌یک به محله نسبت می‌دهد؛ بلوکی که روی مرز دو محله افتاده یا حذف می‌شود یا کامل به یکی می‌رسد.
این اسکریپت سهم مساحتی هر بلوک داخل هر محله را در UTM محاسبه می‌کند و شمارش‌ها را تقسیم می‌کند.
نسبت‌ها هرگز میانگین گرفته نمی‌شوند؛ صورت و مخرج جدا جمع می‌شوند (aggregate_ratio).

ورودی‌ها:
  contract   خروجی block_info_to_contract.py (ستون‌های قرارداد؛ block_id پر است)
  blocks     GeoJSON بلوک‌ها با ویژگی شناسهٔ بلوک (پیش‌فرض BLOCK_NO) در EPSG:4326
  hoods      GeoJSON محلات (مثلاً «mahalat/محلات رسمی شهرداری تهران (۳۹۱ محله).geojson»)
خروجی:
  --out       قرارداد در سطح محله (neighborhood_id پر، block_id خالی) برای بارگذاری در کانال قرارداد
  --report    گزارش JSON پوشش: تعداد بلوک، بلوک‌های مرزی، spatial_fit، بلوک‌های بی‌داده

اجرا:
  python scripts/official/split_blocks_to_hoods.py block_contract.csv blocks.geojson \
      "mahalat/محلات رسمی شهرداری تهران (۳۹۱ محله).geojson" --out hood_contract.csv --report split_report.json
  # دازیمتریک: سهم جمعیتی هر بلوک داخل هر محله از یک CSV (block_id,neighborhood_id,pop_share)
  python scripts/official/split_blocks_to_hoods.py ... --mode dasymetric --pop-shares shares.csv
"""
import argparse
import csv
import hashlib
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
KROOT = os.path.join(os.path.dirname(os.path.dirname(HERE)), "kernel")
sys.path.insert(0, KROOT)
from gis.areal import overlap_weights, aggregate_count, AREAL_VERSION  # noqa: E402
from text_fa import normalize_fa  # noqa: E402

COLS = ['indicator_code', 'neighborhood_id', 'block_id', 'postal_prefix', 'numerator', 'denominator', 'value', 'unit',
        'period_start', 'period_end', 'group_key', 'group_value', 'source_org', 'dataset_id', 'extraction_date',
        'contact', 'district']

# همان نگاشت server/neighborhood/text.ts::citySlug
CITY_SLUGS = {
    'تهران': 'tehran', 'کرج': 'karaj', 'مشهد': 'mashhad', 'اصفهان': 'isfahan', 'شیراز': 'shiraz',
    'تبریز': 'tabriz', 'قم': 'qom', 'اهواز': 'ahvaz', 'کرمانشاه': 'kermanshah', 'رشت': 'rasht',
    'یزد': 'yazd', 'کرمان': 'kerman', 'اراک': 'arak', 'همدان': 'hamedan', 'زنجان': 'zanjan', 'اردبیل': 'ardabil',
    'ارومیه': 'urmia', 'ساری': 'sari', 'گرگان': 'gorgan', 'قزوین': 'qazvin', 'بندرعباس': 'bandarabbas',
    'زاهدان': 'zahedan', 'خرم آباد': 'khorramabad',  # همان کلید TS (پس از نرمال‌سازی هرگز مطابق نمی‌شود؛ برابری حفظ شده) 'سنندج': 'sanandaj', 'بوشهر': 'bushehr', 'سمنان': 'semnan',
    'بجنورد': 'bojnurd', 'بیرجند': 'birjand', 'شهرکرد': 'shahrekord', 'یاسوج': 'yasuj', 'ایلام': 'ilam',
    'کاشان': 'kashan', 'قدس': 'qods', 'اسلامشهر': 'eslamshahr', 'خمین': 'khomein',
}


def _base36(n: int) -> str:
    chars = "0123456789abcdefghijklmnopqrstuvwxyz"
    out = ""
    while True:
        n, r = divmod(n, 36)
        out = chars[r] + out
        if n == 0:
            return out


def city_slug(city_fa: str) -> str:
    n = normalize_fa(city_fa)
    if n in CITY_SLUGS:
        return CITY_SLUGS[n]
    h = 0
    for ch in n:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return f"city{_base36(h)}"


def neighborhood_id(props: dict, geometry: dict) -> str:
    """Same rule as server/neighborhood/gazetteer.ts::featureToEntry (municipal code > OSM id > hash)."""
    slug = city_slug(props.get("city_fa") or "")
    src = str(props.get("boundary_source") or "")
    mun = re.search(r"code=(\d+)", src)
    rel = re.search(r"relation/(\d+)", src)
    osm = props.get("osm_id") if isinstance(props.get("osm_id"), int) else (int(rel.group(1)) if rel else props.get("point_osm_id"))
    if mun:
        local = f"m{mun.group(1)}"
    elif isinstance(osm, int):
        local = f"osm{osm}"
    else:  # rare fallback; JSON number formatting may differ from JS — prefer --hood-id-field in that case
        coords = json.dumps(geometry.get("coordinates", ""), separators=(",", ":"))[:200]
        local = "h" + hashlib.sha1(f"{props.get('name_fa')}|{coords}".encode("utf-8")).hexdigest()[:10]
    return f"{slug}:{local}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("contract")
    ap.add_argument("blocks")
    ap.add_argument("hoods")
    ap.add_argument("--block-id-field", default="BLOCK_NO")
    ap.add_argument("--hood-id-field", default=None, help="ویژگی شناسهٔ محله؛ پیش‌فرض: قاعدهٔ گزتیر")
    ap.add_argument("--mode", choices=["area", "dasymetric"], default="area")
    ap.add_argument("--pop-shares", default=None, help="CSV: block_id,neighborhood_id,pop_share (برای dasymetric)")
    ap.add_argument("--min-share", type=float, default=1e-4)
    ap.add_argument("--out", default="hood_contract.csv")
    ap.add_argument("--report", default="split_report.json")
    a = ap.parse_args()

    from shapely.geometry import shape
    from shapely.strtree import STRtree

    rows = list(csv.DictReader(open(a.contract, encoding="utf-8-sig")))
    blocks = json.load(open(a.blocks, encoding="utf-8-sig"))["features"]
    hoods = json.load(open(a.hoods, encoding="utf-8-sig"))["features"]
    bgeoms, bids = [], []
    for f in blocks:
        bid = (f.get("properties") or {}).get(a.block_id_field)
        if bid is None or not f.get("geometry"):
            continue
        bgeoms.append(shape(f["geometry"]))
        bids.append(str(int(bid)) if isinstance(bid, (int, float)) else str(bid))
    tree = STRtree(bgeoms)
    pop_shares = {}
    if a.mode == "dasymetric":
        if not a.pop_shares:
            raise SystemExit("--mode dasymetric نیازمند --pop-shares است (بدون آن، سهم جمعیتی ساخته نمی‌شود)")
        for r in csv.DictReader(open(a.pop_shares, encoding="utf-8-sig")):
            pop_shares[(str(r["block_id"]), r["neighborhood_id"])] = float(r["pop_share"])

    by_ind = {}  # indicator_code -> {block_id: count}
    meta = {}
    for r in rows:
        if not r.get("block_id"):
            continue
        num = r.get("numerator")
        by_ind.setdefault(r["indicator_code"], {})[str(r["block_id"])] = float(num) if num not in (None, "") else None
        meta.setdefault(r["indicator_code"], r)

    out_rows, report = [], {"version": AREAL_VERSION, "mode": a.mode, "hoods": {}}
    for hf in hoods:
        props = hf.get("properties") or {}
        if props.get("feature_level") and props.get("feature_level") != "mahalleh":
            continue
        g = hf.get("geometry")
        if not g or g.get("type") not in ("Polygon", "MultiPolygon"):
            continue
        hid = str(props.get(a.hood_id_field)) if a.hood_id_field else neighborhood_id(props, g)
        hgeom = shape(g)
        idx = tree.query(hgeom)
        cand = [{"id": bids[int(i)], "geom": bgeoms[int(i)]} for i in idx]
        weights = overlap_weights(cand, hgeom, min_share=a.min_share)
        for w in weights:
            w["pop_weight"] = pop_shares.get((w["id"], hid)) if a.mode == "dasymetric" else None
        boundary = [w["id"] for w in weights if w["area_share"] < 0.999]
        rep = {"name_fa": props.get("name_fa"), "n_blocks": len(weights), "boundary_blocks": len(boundary),
               "metric_crs": weights[0]["metric_crs"] if weights else None, "indicators": {}}
        for code, vals in by_ind.items():
            agg = aggregate_count(vals, weights, mode=a.mode)
            rep["indicators"][code] = {"status": agg["status"], "missing_blocks": len(agg["missing"])}
            if agg["value"] is None:
                continue
            m = meta[code]
            row = dict.fromkeys(COLS, "")
            row.update({k: m.get(k, "") for k in ("unit", "period_start", "period_end", "source_org", "dataset_id",
                                                   "extraction_date", "contact")})
            v = round(agg["value"], 3)
            row.update({"indicator_code": code, "neighborhood_id": hid, "numerator": v, "denominator": 1, "value": v,
                        "dataset_id": f"{m.get('dataset_id', '')}+areal-{a.mode}"})
            out_rows.append(row)
        report["hoods"][hid] = rep

    with open(a.out, "w", newline="", encoding="utf-8-sig") as f:
        wr = csv.writer(f)
        wr.writerow(COLS)
        for r in out_rows:
            wr.writerow([r[c] for c in COLS])
    json.dump(report, open(a.report, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"{len(out_rows)} ردیف محله‌ای در {a.out}؛ گزارش پوشش در {a.report}")


if __name__ == "__main__":
    main()
