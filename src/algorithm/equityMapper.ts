// ============================================================
// نقشه عدالت — شکاف بین گروه‌های اجتماعی (بخش ۷.۴ الگوریتم)
// JusticeGap_i = P_best - P_worst
// ============================================================
import type { JusticeGap } from './types';

/**
 * آستانه‌های حکم متنی — در مشخصات (§۷.۴) عدد ندارند؛ فرض کالیبره‌نشده‌اند (پرسش Q-07).
 * مرجع عددی kernel (QTREngine.equity) تا کالیبراسیون اصلاً حکم متنی صادر نمی‌کند.
 */
export const EQUITY_VERDICT_ASSUMPTIONS = { unequalAbove: 10, criticalAbove: 20, hiddenInequalityAbove: 15, calibrated: false } as const;

export function computeEquityGaps(
  indicators: Array<{
    code: string;
    groupScores: Record<string, number>;
  }>,
): JusticeGap[] {
  return indicators.map(ind => {
    const groups = Object.entries(ind.groupScores);
    if (groups.length < 2) {
      // کمتر از دو گروه: حکم عدالت ممنوع؛ شکاف «نامعلوم» است، نه صفر و نه «برابر»
      return {
        indicatorCode: ind.code,
        bestGroup: 'N/A',
        worstGroup: 'N/A',
        gap: null,
        verdict: 'insufficient' as const,
      };
    }
    groups.sort((a, b) => b[1] - a[1]);
    const gap = Math.round((groups[0][1] - groups[groups.length - 1][1]) * 10) / 10;

    let verdict: JusticeGap['verdict'] = 'equal';
    if (gap > EQUITY_VERDICT_ASSUMPTIONS.criticalAbove) verdict = 'critical';
    else if (gap > EQUITY_VERDICT_ASSUMPTIONS.unequalAbove) verdict = 'unequal_but_good';

    return {
      indicatorCode: ind.code,
      bestGroup: groups[0][0],
      worstGroup: groups[groups.length - 1][0],
      gap,
      verdict,
    };
  });
}

/**
 * قاعده: میانگین خوب + شکاف زیاد = «خوب اما نابرابر»
 */
export function hasHiddenInequality(
  averageScore: number,
  equityGaps: JusticeGap[],
): boolean {
  return averageScore >= 60 && equityGaps.some(g => typeof g.gap === 'number' && g.gap > EQUITY_VERDICT_ASSUMPTIONS.hiddenInequalityAbove);
}
