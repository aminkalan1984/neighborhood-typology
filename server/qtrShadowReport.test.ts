/** آزمون گزارش حالت سایه (server/qtrShadowReport.ts) — خالص، بدون شبکه */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { RunRecord } from './neighborhood/history';
import { shadowReportMarkdown, summarizeShadow } from './qtrShadowReport';

const run = (id: string, runAt: string, ts: string | null, kernel: string | null, available = true, src = 'shadow'): RunRecord =>
  ({ runAt, neighborhoodId: id, level: 'PROVISIONAL', fingerprint: 'f', versions: {}, scores: {}, qtrSource: src, tsType: ts, kernelType: kernel, kernelAvailable: available });

test('uses the latest shadow run per neighborhood and builds the confusion matrix', () => {
  const r = summarizeShadow([
    [run('tehran:m1', '2026-12-01', 'A', 'A'), run('tehran:m1', '2026-12-10', 'B', 'UNCLASSIFIED')],
    [run('tehran:m2', '2026-12-10', 'B', 'B')],
    [run('karaj:m3', '2026-12-10', 'A', null)],
    [run('tehran:m4', '2026-12-10', 'D', 'D', false)],
    [run('tehran:m5', '2026-12-10', 'A', 'A', true, 'kernel')],
  ], { minComparable: 2 });
  assert.equal(r.comparable, 3);
  assert.equal(r.kernelUnavailable, 1);
  assert.equal(r.mismatch, 2);
  assert.equal(r.agreement, 1);
  assert.equal(r.confusion.B.UNCLASSIFIED, 1);
  assert.equal(r.confusion.A.NONE, 1, 'نبود تیپ kernel صریحاً NONE شمرده میشود');
  assert.deepEqual(r.byCity.tehran, { comparable: 2, mismatch: 1 });
  assert.equal(r.kernelAvailability, 0.75);
  assert.equal(r.readiness.technicallyReady, false, 'در دسترس بودن ۷۵٪ کمتر از ۹۵٪ است');
});

test('empty history → not ready, null rates', () => {
  const r = summarizeShadow([]);
  assert.equal(r.mismatchRate, null);
  assert.equal(r.readiness.technicallyReady, false);
  assert.ok(shadowReportMarkdown(r).includes('آمادگی فنی'));
});

test('since filter excludes older runs', () => {
  const r = summarizeShadow([[run('tehran:m1', '2026-11-01', 'A', 'B')]], { since: '2026-12-01' });
  assert.equal(r.comparable, 0);
});
