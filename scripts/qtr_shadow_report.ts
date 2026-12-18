/**
 * گزارش حالت سایهٔ Q/T/R — گام ۵ → ۶ نقشهٔ راه.
 * اجرا:  npx tsx scripts/qtr_shadow_report.ts [--since 2026-12-01] [--min 30] [--out artifacts/qtr_shadow_report]
 * خروجی: <out>.json و <out>.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { shadowReportFromDisk, shadowReportMarkdown } from '../server/qtrShadowReport';

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = arg('out') ?? 'artifacts/qtr_shadow_report';
const report = shadowReportFromDisk({ since: arg('since'), minComparable: arg('min') ? Number(arg('min')) : undefined });
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(`${out}.json`, JSON.stringify(report, null, 1));
fs.writeFileSync(`${out}.md`, shadowReportMarkdown(report));
console.log(shadowReportMarkdown(report));
console.log(`→ ${out}.json , ${out}.md`);
