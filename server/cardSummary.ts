/**
 * خلاصهٔ قطعی کارت تصمیم (بدون AI) برای POST /api/decision-support/explain.
 * اعداد بیپوشش «—» نمایش داده میشوند و منبع عدد (لایهٔ TS یا هستهٔ محاسبات) صریح اعلام میشود.
 */
import type { DecisionCard } from '../src/algorithm/types';

const fmt = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v * 10) / 10) : '—');

export function deterministicCardSummary(card: DecisionCard, question?: string): string {
  const t = card.qualityVerdict ?? { Q: null, T: null, R: null };
  const src = card.qtrSource === 'kernel' ? `هستهٔ محاسبات${card.qtrVersions?.qtr_version ? ` (${card.qtrVersions.qtr_version})` : ''}` : 'لایهٔ TS (legacy/shadow)';
  const abstained = (['Q', 'T', 'R'] as const).filter((k) => t[k] === null || t[k] === undefined);
  const trend = card.trend;
  const trendLine = !trend || trend.direction === 'first_run' ? 'روند: اجرای نخست'
    : trend.direction === 'not_comparable' ? 'روند: قابل مقایسه نیست (یکی از دو اجرا Q/T/R بیعدد دارد)'
      : `روند: ${trend.direction} (ΔQ=${fmt(trend.deltaQ)}، ΔT=${fmt(trend.deltaT)}، ΔR=${fmt(trend.deltaR)})`;
  const lines = [
    `تحلیل محله ${card.neighborhoodName}:`,
    `Q=${fmt(t.Q)} T=${fmt(t.T)} R=${fmt(t.R)} — تیپ ${card.diagnosticType ?? '—'} — منبع عدد: ${src}`,
    abstained.length ? `امتناع: ${abstained.join('، ')} صادر نشد (شواهد کافی نیست)` : '',
    trendLine,
    `گلوگاه: سرمایه ${card.bottleneck.capital} در گذار ${card.bottleneck.transition[0]}→${card.bottleneck.transition[1]} (${card.bottleneck.location} — ${card.bottleneck.group})`,
    card.hypotheses.length > 0 ? `مهمترین فرضیه علت: ${card.hypotheses[0].hypothesis}` : 'فرضیه علّی معناداری تولید نشد',
    card.priorityRanking[0]
      ? `اقدام اول: ${card.interventions.find((i) => i.id === card.priorityRanking[0].id)?.name ?? '—'} [${card.priorityRanking[0].id}]`
      : 'اقدام اجرایی فعالی باقی نماند — همه با فیلتر عدممداخله حذف شدند',
  ].filter(Boolean);
  if (question) lines.push(`درباره «${question}»: پاسخ بر اساس اجزای کارت بالا قابل استناد است؛ برای تحلیل عمیقتر کلید AI سرور را تنظیم کنید.`);
  return lines.join('\n');
}
