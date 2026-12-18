#!/usr/bin/env python3
"""
گام ۰ نقشهٔ راه — سنجش دسترسی منابع داده از داخل ایران.

این اسکریپت را روی یک سرور داخل ایران اجرا کنید؛ به هر نشانی جدول ۵.۱ طرح درخواست HEAD/GET می‌زند،
کد پاسخ، زمان و خطا را ثبت و docs/DATA_ACCESS_IR.md را بازنویسی می‌کند. هیچ داده‌ای دانلود نمی‌شود
(فقط ۲۰۴۸ بایت اول برای تشخیص پاسخ). ستون «از داخل ایران» با این خروجی از [استنباط] به [تأییدشده] می‌رسد.

اجرا:  python scripts/check_data_access_ir.py --out docs/DATA_ACCESS_IR.md --json artifacts/data_access_ir.json
"""
import argparse
import json
import os
import socket
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

SOURCES = [
    ("OpenStreetMap / Overpass", "https://overpass-api.de/api/status", "ODbL"),
    ("Overpass mirror (kumi)", "https://overpass.kumi.systems/api/status", "ODbL"),
    ("WorldPop", "https://data.worldpop.org/", "CC BY 4.0"),
    ("مرکز آمار ایران", "https://www.amar.org.ir/", "دولتی"),
    ("Copernicus Data Space STAC", "https://catalogue.dataspace.copernicus.eu/stac", "Copernicus"),
    ("Element84 Earth Search STAC", "https://earth-search.aws.element84.com/v1", "Copernicus/USGS"),
    ("USGS EarthExplorer (Landsat)", "https://earthexplorer.usgs.gov/", "Public domain"),
    ("ESA WorldCover (S3)", "https://esa-worldcover.s3.eu-central-1.amazonaws.com/", "CC BY 4.0"),
    ("GHSL", "https://ghsl.jrc.ec.europa.eu/", "CC BY 4.0"),
    ("JRC CEMS-GloFAS flood", "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/CEMS-GLOFAS/", "CC BY 4.0"),
    ("GEM Global Active Faults (GitHub)", "https://github.com/GEMScienceTools/gem-global-active-faults", "CC BY-SA 4.0"),
    ("Copernicus DEM GLO-30 (S3)", "https://copernicus-dem-30m.s3.amazonaws.com/", "Copernicus"),
    ("Open-Meteo Air Quality", "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=35.7&longitude=51.4&hourly=pm2_5", "CC BY 4.0"),
    ("پایش کیفیت هوای تهران", "https://air.tehran.ir/", "نامعلوم"),
    ("Ookla Open Data (GitHub)", "https://github.com/teamookla/ookla-open-data", "CC BY-NC-SA 4.0"),
    ("Ookla Open Data (S3)", "https://ookla-open-data.s3.amazonaws.com/", "CC BY-NC-SA 4.0"),
    ("سامانهٔ ۱۳۷ تهران", "https://137.tehran.ir/", "نامعلوم"),
    ("اطلس تهران", "https://atlas.tehran.ir/", "نامعلوم"),
]


def probe(url, timeout):
    t0 = time.time()
    req = urllib.request.Request(url, headers={"User-Agent": "ara-data-access-check/1.0"}, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            r.read(2048)
            return {"ok": 200 <= r.status < 400, "status": r.status, "ms": int((time.time() - t0) * 1000), "error": None}
    except urllib.error.HTTPError as e:
        # 4xx از سرور یعنی سرور در دسترس است (مثلاً 403 بدون کلید)
        return {"ok": e.code < 500, "status": e.code, "ms": int((time.time() - t0) * 1000), "error": f"HTTP {e.code}"}
    except (urllib.error.URLError, socket.timeout, OSError) as e:
        return {"ok": False, "status": None, "ms": int((time.time() - t0) * 1000), "error": str(getattr(e, "reason", e))[:160]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="docs/DATA_ACCESS_IR.md")
    ap.add_argument("--json", default=None)
    ap.add_argument("--timeout", type=float, default=15)
    ap.add_argument("--vantage", default=os.environ.get("ARA_VANTAGE", "نامشخص (نام سرور/شهر/ISP را با --vantage بدهید)"))
    a = ap.parse_args()
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    results = []
    for name, url, lic in SOURCES:
        r = probe(url, a.timeout)
        results.append({"name": name, "url": url, "license": lic, **r})
        print(f"{'OK ' if r['ok'] else 'ERR'} {r['status']!s:>4} {r['ms']:>6}ms  {name}")
    lines = [
        "# دسترسی منابع داده از داخل ایران (گام ۰ نقشهٔ راه)",
        "",
        f"- زمان آزمون (UTC): `{now}`",
        f"- نقطهٔ آزمون: {a.vantage}",
        "- روش: `scripts/check_data_access_ir.py` — درخواست GET با ۲۰۴۸ بایت اول؛ 4xx = سرور در دسترس (مثلاً نیازمند کلید).",
        "",
        "| منبع | نشانی | مجوز | نتیجه | کد | زمان (ms) | خطا |",
        "|---|---|---|---|---|---|---|",
    ]
    for r in results:
        lines.append(f"| {r['name']} | `{r['url']}` | {r['license']} | {'✅ در دسترس' if r['ok'] else '❌ مسدود/خطا'} | "
                     f"{r['status'] or '—'} | {r['ms']} | {r['error'] or '—'} |")
    lines += ["", "> این جدول جایگزین ستون «[استنباط]» جدول ۵.۱ طرح است. هر بار که سرور یا ISP عوض شد دوباره اجرا کنید."]
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    open(a.out, "w", encoding="utf-8").write("\n".join(lines) + "\n")
    if a.json:
        os.makedirs(os.path.dirname(os.path.abspath(a.json)), exist_ok=True)
        json.dump({"tested_at": now, "vantage": a.vantage, "results": results}, open(a.json, "w", encoding="utf-8"),
                  ensure_ascii=False, indent=1)
    print(f"\n{sum(r['ok'] for r in results)}/{len(results)} در دسترس — {a.out}")


if __name__ == "__main__":
    main()
