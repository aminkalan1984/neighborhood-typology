// ============================================================
// مدل یادگیری S-I-F-A-M برای هر سرمایه (بخش ۱۰ الگوریتم)
// L_k = H(S, I, F, A, M) × G
// ============================================================
import type { CapitalKey, LearningCapabilities, LearningResult } from './types';

/**
 * محاسبه امتیاز یادگیری برای یک سرمایه
 */
export function computeLearningScore(
  capitalKey: CapitalKey,
  capabilities: LearningCapabilities,
): LearningResult {
  const { sensing, interpretation, feedback, adaptation, memory } = capabilities;

  // مؤلفهٔ سنجیده = عدد متناهی در بازهٔ ۰..۱ (۰ یعنی «بحرانی»، نه «گمشده»)
  const capNames = ['حسگری', 'تفسیر', 'بازخورد', 'انطباق', 'حافظه'];
  const all = [sensing, interpretation, feedback, adaptation, memory];
  const measured = all
    .map((v, i) => ({ v, i }))
    .filter(x => typeof x.v === 'number' && Number.isFinite(x.v) && x.v >= 0 && x.v <= 1);
  const vals = measured.map(x => x.v);

  // میانگین هندسی واقعی (ریشهٔ n‌ام حاصل‌ضرب). اصلاح: پیش‌تر برای داده ناقص «حاصل‌ضرب ÷ تعداد» حساب می‌شد.
  const geoMean = vals.length > 0
    ? Math.pow(vals.reduce((a, b) => a * b, 1), 1 / vals.length)
    : 0;

  // دروازه گلوگاه
  const minVal = vals.length ? Math.min(...vals) : 0;
  const criticalCount = vals.filter(v => v < 0.2).length;

  let gate: LearningResult['gate'] = 'normal';
  if (criticalCount >= 2) gate = 'disrupted';
  else if (criticalCount === 1) gate = 'locked';
  else if (minVal < 0.4) gate = 'warning';
  // مؤلفهٔ ناسنجیده: دروازه نمی‌تواند «عادی» اعلام شود
  if (vals.length < 5 && gate === 'normal') gate = 'warning';

  const weakest = measured.length ? measured.reduce((a, b) => (b.v < a.v ? b : a)) : null;

  return {
    capitalKey,
    L: Math.round(geoMean * 100) / 100,
    gate,
    weakestCapability: weakest ? capNames[weakest.i] : 'نامشخص',
  };
}

/**
 * سه سطح یادگیری
 */
export type LearningLevel = 'corrective' | 'adaptive' | 'generative';

export function classifyLearningLevel(
  adaptiveDecisions: number,
  totalDecisions: number,
  ruleChanges: number,
): LearningLevel {
  if (totalDecisions === 0) return 'corrective';
  const adaptationRate = adaptiveDecisions / totalDecisions;
  if (ruleChanges > 0 && adaptationRate > 0.5) return 'generative';
  if (adaptationRate > 0.3) return 'adaptive';
  return 'corrective';
}

/**
 * هشدار دینامیک: سرعت یادگیری < سرعت تغییر محیط
 */
export function dynamicResilience(
  learningVelocity: number,
  environmentChangeVelocity: number,
): { ratio: number; healthy: boolean; message: string } {
  const ratio = environmentChangeVelocity > 0 ? learningVelocity / environmentChangeVelocity : Infinity;
  return {
    ratio: Math.round(ratio * 100) / 100,
    healthy: ratio >= 1,
    message: ratio >= 1
      ? 'سرعت یادگیری هم‌پای تغییر محیط است'
      : '⚠️ سرعت یادگیری از سرعت تغییر محیط کمتر است — محله عقب می‌ماند',
  };
}

/**
 * ناترازی حل مسئله: D(t) = P(t) - S(t) و dD/dt (§۱۰)
 * previousImbalance (اختیاری) = D(t-1). اصلاح: شاخهٔ سوم پیش‌تر دست‌نیافتنی بود.
 */
export function problemSolvingImbalance(
  problemsGenerated: number,
  problemsSolved: number,
  previousImbalance?: number,
): { imbalance: number; status: string; trend: number | null } {
  const d = problemsGenerated - problemsSolved;
  const trend = typeof previousImbalance === 'number' && Number.isFinite(previousImbalance) ? d - previousImbalance : null;
  let status: string;
  if (d <= 0) status = 'ظرفیت حل مسئله کافی است';
  else if (trend !== null && trend > 0) status = 'مسائل انباشته می‌شوند و ناترازی رو به افزایش است — روش حل مسئله باید تغییر کند';
  else status = 'مسائل انباشته می‌شوند';
  return { imbalance: d, status, trend };
}
