// ============================================================
// باندهای وضعیت و تیپ تشخیصی K-T-R (بخش ۵.۴ و ۶ الگوریتم)
// ============================================================
import type { DiagnosticType, StatusBand } from './types';
import { BAND_CONFIG, DIAGNOSTIC_TYPES } from './types';

export function scoreToBand(score: number): StatusBand {
  if (score >= 90) return 'EXCELLENT';
  if (score >= 75) return 'GOOD';
  if (score >= 60) return 'MODERATE';
  if (score >= 40) return 'WEAK';
  return 'CRITICAL';
}

/** برچسب فارسی باند وضعیت */
export function bandLabel(band: StatusBand): string {
  return BAND_CONFIG[band].label;
}

/**
 * تیپ تشخیصی K-T-R (جدول §۶ مشخصات) — فقط پنج الگوی تعریف‌شده.
 * ترکیب تعریف‌نشده → 'UNCLASSIFIED' (پیش‌تر بی‌صدا به A یا B برمی‌گشت؛ آن fallback در مشخصات نیست).
 * پارامتر q فقط برای سازگاری امضا نگه داشته شده و در تصمیم نقشی ندارد.
 * مرجع عددی: kernel/engine/qtr_typology.py::QTREngine.ktr_type (همین قاعده، با بررسی پوشش)
 */
export function diagnoseType(
  q: number,
  t: number,
  r: number,
  k: number,
): DiagnosticType {
  void q;
  const high = (v: number) => v >= 60;
  const low = (v: number) => v < 40;
  const medium = (v: number) => v >= 40 && v < 60;

  if (low(k) && low(t) && low(r)) return 'A';
  if (high(k) && low(t) && low(r)) return 'B';
  if (high(k) && high(t) && low(r)) return 'C';
  if (high(k) && high(t) && high(r)) return 'D';
  if (high(k) && medium(t) && high(r)) return 'E';

  return 'UNCLASSIFIED';
}

export function getDiagnosticInterpretation(type: DiagnosticType): string {
  return DIAGNOSTIC_TYPES[type].interpretation;
}

export function getDiagnosticStrategy(type: DiagnosticType): string {
  return DIAGNOSTIC_TYPES[type].strategy;
}
