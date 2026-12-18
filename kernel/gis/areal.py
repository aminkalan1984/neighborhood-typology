"""
Areal aggregation: statistical block / grid cell / raster pixel  ->  neighborhood.

Fills a real gap: scripts/official/block_info_to_contract.py emits block rows and relies on a
pre-built block_map.csv (1 block -> 1 neighborhood). Blocks that straddle a boundary are either
dropped (UNMAPPED_BLOCK) or wholly assigned. This module provides the area/population-weighted split.

Rules (spec §3 «قواعد کفایت شواهد» + repo constraint "missing != 0"):
  * COUNTS (population, households, businesses) are split by area share (or by a
    population-weight share when provided: dasymetric).
  * RATIOS are NEVER averaged. Numerator and denominator are aggregated separately, then divided.
  * Areas/distances are computed in a metric CRS chosen by gis.spatial.pick_metric_crs (UTM 38N-41N).
    EPSG:3857 (Web Mercator) must never be used for areas.
  * A source unit coarser than the neighborhood (coverage of the neighborhood by < min_units
    independent units, none of them fully inside) is flagged spatial_fit=0 — same rule as
    server/evidence/reliability.ts spatialFit.

Geometry functions depend on shapely + pyproj (already in kernel/requirements.txt); the
aggregation math (aggregate_ratio / aggregate_count) is pure Python and dependency-free.
"""
from __future__ import annotations

from typing import Any, Dict, Iterable, List, Optional

AREAL_VERSION = "AREAL-v1.0"


def overlap_weights(src_units: Iterable[Dict[str, Any]], target_geom, metric_crs: Optional[str] = None,
                    reproject=None, min_share: float = 1e-6) -> List[Dict[str, Any]]:
    """src_units: [{"id":..., "geom": shapely geometry in EPSG:4326, "pop_weight": optional float}]
    target_geom: shapely geometry (EPSG:4326). Returns per-unit share of the unit lying inside target.
    metric_crs: defaults to the Iran UTM zone of the target centroid (gis.spatial.pick_metric_crs)."""
    if reproject is None or metric_crs is None:
        from gis.spatial import pick_metric_crs, reproject as _rp
        reproject = reproject or _rp
        metric_crs = metric_crs or pick_metric_crs(target_geom)["epsg"]
    if str(metric_crs).upper() in ("EPSG:3857", "EPSG:900913"):
        raise ValueError("Web Mercator is not an equal-area CRS; use a UTM zone (EPSG:32638..32641)")
    tgt = reproject(target_geom, "EPSG:4326", metric_crs)
    out = []
    for u in src_units:
        g = reproject(u["geom"], "EPSG:4326", metric_crs)
        if g.is_empty or g.area <= 0:
            continue
        inter = g.intersection(tgt)
        if inter.is_empty:
            continue
        share = inter.area / g.area
        if share < min_share:
            continue
        out.append({"id": u["id"], "area_share": share, "inter_area_m2": inter.area,
                    "unit_area_m2": g.area, "pop_weight": u.get("pop_weight"), "metric_crs": metric_crs})
    return out


def split_share(w: Dict[str, Any], mode: str) -> float:
    """mode 'area' -> area share; 'dasymetric' -> pop_weight if provided (0..1 share of unit pop inside)."""
    if mode == "dasymetric" and w.get("pop_weight") is not None:
        return float(w["pop_weight"])
    return float(w["area_share"])


def _spatial_fit(weights: List[Dict[str, Any]], min_units: int) -> float:
    return 0.0 if (len(weights) < min_units and all(w["area_share"] < 1.0 for w in weights)) else 1.0


def aggregate_ratio(rows: Dict[str, Dict[str, Optional[float]]], weights: List[Dict[str, Any]],
                    mode: str = "area", min_units: int = 4, min_coverage: float = 0.8) -> Dict[str, Any]:
    """rows: {unit_id: {"numerator": x|None, "denominator": y|None}}.
    Aggregates Σnum·share / Σden·share. Missing is excluded and reported, never zero-filled.
    coverage = share of the target's denominator mass that has non-missing data."""
    num = den = den_all = 0.0
    used, missing = [], []
    for w in weights:
        r = rows.get(w["id"])
        s = split_share(w, mode)
        if r is None or r.get("denominator") is None:
            missing.append(w["id"])
            continue
        den_all += r["denominator"] * s
        if r.get("numerator") is None:
            missing.append(w["id"])
            continue
        num += r["numerator"] * s
        den += r["denominator"] * s
        used.append(w["id"])
    n_units = len(weights)
    spatial_fit = _spatial_fit(weights, min_units)
    if den <= 0:
        return {"value": None, "status": "INSUFFICIENT_COVERAGE", "used": used, "missing": missing,
                "n_units": n_units, "spatial_fit": spatial_fit, "mode": mode, "note": "no usable denominator",
                "version": AREAL_VERSION}
    coverage = den / den_all if den_all > 0 else 0.0
    status = "OBSERVED" if coverage >= min_coverage else "INSUFFICIENT_COVERAGE"
    return {"value": (num / den) if status == "OBSERVED" else None, "status": status,
            "numerator": num, "denominator": den, "coverage": round(coverage, 4),
            "used": used, "missing": missing, "n_units": n_units, "spatial_fit": spatial_fit,
            "mode": mode, "version": AREAL_VERSION}


def aggregate_count(rows: Dict[str, Optional[float]], weights: List[Dict[str, Any]],
                    mode: str = "area") -> Dict[str, Any]:
    """rows: {unit_id: count|None}. Returns Σcount·share and the list of missing units."""
    total, used, missing = 0.0, [], []
    for w in weights:
        v = rows.get(w["id"])
        if v is None:
            missing.append(w["id"])
            continue
        total += v * split_share(w, mode)
        used.append(w["id"])
    if not used:
        return {"value": None, "status": "WAITING_FOR_DATA", "used": used, "missing": missing, "mode": mode,
                "version": AREAL_VERSION}
    return {"value": total, "status": "OBSERVED" if not missing else "ESTIMATED",
            "used": used, "missing": missing, "mode": mode, "version": AREAL_VERSION}
