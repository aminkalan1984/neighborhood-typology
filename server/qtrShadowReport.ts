/**
 * گزارش حالت سایه (گام ۵ → ۶ نقشهٔ راه): مقایسهٔ تیپ K-T-R لایهٔ TS با تیپ kernel روی آخرین اجرای هر محله.
 * فقط میخواند (server/data/neighborhood-runs/*.jsonl) و هیچ حالتی را خودکار عوض نمیکند؛
 * تصمیم «ARA_QTR_SOURCE=kernel» با مالک روششناسی است. اختلاف زیاد انتظار میرود و خطا نیست.
 */
import fs from 'node:fs';
import path from 'node:path';
import { serverDataDir } from './paths';
import type { RunRecord } from './neighborhood/history';

export const SHADOW_REPORT_VERSION = 'QSR-v1';

export interface ShadowReportOptions {
  /** حداقل محلهٔ قابل مقایسه برای اعلام آمادگی فنی (پیشفرض ۳۰) */
  minComparable?: number;
  /** حداقل سهم اجراهایی که kernel در دسترس بود (پیشفرض ۰٫۹۵) */
  minKernelAvailability?: number;
  /** فقط اجراهای پس از این تاریخ ISO */
  since?: string;
}

export interface ShadowReport {
  version: string;
  generatedAt: string;
  neighborhoods: number;
  shadowRuns: number;
  comparable: number;
  kernelUnavailable: number;
  agreement: number;
  mismatch: number;
  mismatchRate: number | null;
  kernelAvailability: number | null;
  confusion: Record<string, Record<string, number>>;
  kernelTypeShare: Record<string, number>;
  tsTypeShare: Record<string, number>;
  byCity: Record<string, { comparable: number; mismatch: number }>;
  mismatches: Array<{ neighborhoodId: string; runAt: string; ts: string; kernel: string }>;
  readiness: { technicallyReady: boolean; checks: Array<{ check: string; pass: boolean; detail: string }>; note: string };
}

const label = (t: string | null | undefined) => (t ? String(t) : 'NONE');
const share = (m: Record<string, number>, n: number) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, n ? Math.round((v / n) * 1000) / 1000 : 0]));

/** خالص: از اجراهای هر محله (هر آرایه = یک محله) گزارش میسازد */
export function summarizeShadow(byNeighborhood: RunRecord[][], opts: ShadowReportOptions = {}): ShadowReport {
  const minComparable = opts.minComparable ?? 30;
  const minAvail = opts.minKernelAvailability ?? 0.95;
  const latest: RunRecord[] = [];
  let shadowRuns = 0;
  for (const runs of byNeighborhood) {
    const shadow = runs.filter((r) => r.qtrSource === 'shadow' && r.tsType !== undefined && r.tsType !== null && (!opts.since || r.runAt >= opts.since));
    shadowRuns += shadow.length;
    const last = shadow.sort((a, b) => (a.runAt < b.runAt ? -1 : 1)).at(-1);
    if (last) latest.push(last);
  }
  const avail = latest.filter((r) => r.kernelAvailable === true);
  const unavailable = latest.length - avail.length;
  const confusion: ShadowReport['confusion'] = {};
  const kShare: Record<string, number> = {}; const tShare: Record<string, number> = {};
  const byCity: ShadowReport['byCity'] = {};
  const mismatches: ShadowReport['mismatches'] = [];
  for (const r of avail) {
    const ts = label(r.tsType); const k = label(r.kernelType);
    (confusion[ts] ??= {})[k] = (confusion[ts][k] ?? 0) + 1;
    kShare[k] = (kShare[k] ?? 0) + 1; tShare[ts] = (tShare[ts] ?? 0) + 1;
    const city = r.neighborhoodId.split(':')[0];
    const c = (byCity[city] ??= { comparable: 0, mismatch: 0 });
    c.comparable++;
    if (ts !== k) { c.mismatch++; mismatches.push({ neighborhoodId: r.neighborhoodId, runAt: r.runAt, ts, kernel: k }); }
  }
  const mismatch = mismatches.length;
  const availability = latest.length ? avail.length / latest.length : null;
  const checks = [
    { check: 'comparable_neighborhoods', pass: avail.length >= minComparable, detail: `${avail.length} محلهٔ قابل مقایسه (حداقل ${minComparable})` },
    { check: 'kernel_availability', pass: availability !== null && availability >= minAvail, detail: availability === null ? 'هنوز اجرای سایهای ثبت نشده' : `در دسترس بودن kernel ${(availability * 100).toFixed(1)}٪ (حداقل ${(minAvail * 100).toFixed(0)}٪)` },
  ];
  return {
    version: SHADOW_REPORT_VERSION,
    generatedAt: new Date().toISOString(),
    neighborhoods: byNeighborhood.length,
    shadowRuns,
    comparable: avail.length,
    kernelUnavailable: unavailable,
    agreement: avail.length - mismatch,
    mismatch,
    mismatchRate: avail.length ? Math.round((mismatch / avail.length) * 1000) / 1000 : null,
    kernelAvailability: availability === null ? null : Math.round(availability * 1000) / 1000,
    confusion,
    kernelTypeShare: share(kShare, avail.length),
    tsTypeShare: share(tShare, avail.length),
    byCity,
    mismatches: mismatches.slice(0, 500),
    readiness: {
      technicallyReady: checks.every((c) => c.pass),
      checks,
      note: 'آمادگی فنی ≠ تأیید روششناسی. تغییر ARA_QTR_SOURCE به kernel فقط پس از بازبینی جدول اختلاف توسط مالک پروژه (گام ۶).',
    },
  };
}

/** همهٔ تاریخچههای اجرا را از دیسک میخواند */
export function loadAllRuns(dir = path.join(serverDataDir(), 'neighborhood-runs')): RunRecord[][] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().map((f) =>
    fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as RunRecord]; } catch { return []; } }));
}

export function shadowReportFromDisk(opts: ShadowReportOptions = {}, dir?: string): ShadowReport {
  return summarizeShadow(loadAllRuns(dir), opts);
}

/** نسخهٔ متنی برای بازبینی انسانی (docs/artifacts) */
export function shadowReportMarkdown(r: ShadowReport): string {
  const types = [...new Set([...Object.keys(r.confusion), ...Object.values(r.confusion).flatMap((x) => Object.keys(x))])].sort();
  const lines = [
    `# گزارش حالت سایهٔ Q/T/R (${r.version})`, '', `- زمان: \`${r.generatedAt}\``,
    `- محله: ${r.neighborhoods} · اجرای سایه: ${r.shadowRuns} · قابل مقایسه: ${r.comparable} · kernel در دسترس نبود: ${r.kernelUnavailable}`,
    `- توافق تیپ: ${r.agreement} · اختلاف: ${r.mismatch}${r.mismatchRate === null ? '' : ` (${(r.mismatchRate * 100).toFixed(1)}٪)`}`, '',
    '## ماتریس اختلاف (سطر = TS، ستون = kernel)', '', `| TS \\ kernel | ${types.join(' | ')} |`, `|---|${types.map(() => '---').join('|')}|`,
    ...Object.keys(r.confusion).sort().map((ts) => `| ${ts} | ${types.map((k) => r.confusion[ts][k] ?? 0).join(' | ')} |`), '',
    '## آمادگی فنی برای گام ۶', '', ...r.readiness.checks.map((c) => `- ${c.pass ? '✅' : '❌'} ${c.detail}`), '', `> ${r.readiness.note}`,
  ];
  return lines.join('\n') + '\n';
}
