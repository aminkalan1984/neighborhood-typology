/**
 * آزمون یکدستی پایگاه اجراها با هسته (server/decisionRunStore.ts) و خلاصهٔ قطعی /explain (server/cardSummary.ts).
 * پایگاه اجراها در process.cwd()/server/data مینویسد؛ پس cwd به پوشهٔ موقت برده میشود.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { DecisionCard } from '../src/algorithm/types';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ara-runstore-'));
process.chdir(tmp);

function card(name: string, Q: number | null, T: number | null, R: number | null): DecisionCard {
  return {
    neighborhoodName: name, assessmentDate: '2026-12-16', qualityVerdict: { Q, T, R }, diagnosticType: 'B',
    capitalScores: [], chainProfile: {} as DecisionCard['chainProfile'], chainGaps: { G_CA: 0, G_AU: 0, G_UE: 0, G_EO: 0 }, equityMap: [],
    bottleneck: { capital: 'P', transition: ['ACCESS', 'USE'], location: 'کل محله', group: 'تمام ساکنان', time: 'فعلی' },
    hypotheses: [], interventions: [{ id: 'IV-P-ACCESS-USE', name: 'روشنایی معابر' } as DecisionCard['interventions'][number]],
    priorityRanking: [{ id: 'IV-P-ACCESS-USE', score: 0.4, rank: 1 }], levers: [], trend: { direction: 'first_run', deltaQ: 0, deltaT: 0, deltaR: 0 },
    equityDataStatus: 'missing', evaluationPlan: { baseline: [], targets: ['Q ≥ 70'], outputIndicators: [], outcomeIndicators: [], impactIndicators: [], sideEffects: [], stopRules: [] },
    learningNotebook: [], finalStatement: 'TS',
  } as DecisionCard;
}

test('trend compares only runs of the same number source, and nulls give not_comparable', async () => {
  const { DecisionRunStore } = await import('./decisionRunStore');
  const store = new DecisionRunStore();
  const n = 'آزمون (تهران)';
  const r1 = store.createRun(n, 'baseline', ['P4'], false, false); store.completeRun(r1, card(n, 60, 50, 40));
  const k1 = store.createRun(n, 'baseline', ['P4'], false, false); store.completeRun(k1, card(n, 99, 99, 99));
  store.applyKernelQuality(k1, { qualityVerdict: { Q: 70, T: null, R: 30 }, diagnosticType: 'UNCLASSIFIED', finalStatement: 'K', trend: { direction: 'first_run', deltaQ: 0, deltaT: 0, deltaR: 0 }, versions: { qtr_version: 'QTR-v0.7' } });

  const ts = store.computeTrend(n, { Q: 65, T: 50, R: 40 }, 'x', 'ts');
  assert.equal(ts.comparedToRunId, r1, 'اجرای kernel نباید مبنای روند TS باشد');
  assert.equal(ts.deltaQ, 5);

  const k = store.computeTrend(n, { Q: 75, T: 40, R: 30 }, 'y', 'kernel');
  assert.equal(k.comparedToRunId, k1);
  assert.equal(k.direction, 'not_comparable');
  assert.equal(k.deltaT, null);
  assert.equal(k.deltaQ, 5);

  const stored = store.getRun(k1)!;
  assert.equal(stored.qtrSource, 'kernel');
  assert.deepEqual(stored.card!.qualityVerdict, { Q: 70, T: null, R: 30 });
  assert.deepEqual((stored.card as unknown as { legacyQuality: { qualityVerdict: unknown } }).legacyQuality.qualityVerdict, { Q: 99, T: 99, R: 99 }, 'نسخهٔ TS برای ممیزی میماند');
  const summary = store.listRuns(n).find((r) => r.runId === k1)!;
  assert.equal(summary.qtrSource, 'kernel');
  assert.equal(summary.qualityVerdict.T, null);
  assert.equal(store.applyKernelQuality('run-missing', { qualityVerdict: { Q: 1, T: 1, R: 1 }, diagnosticType: 'A', finalStatement: '', trend: { direction: 'first_run', deltaQ: 0, deltaT: 0, deltaR: 0 } }), null);
});

test('deterministic summary shows — for abstained numbers and names the number source', async () => {
  const { deterministicCardSummary } = await import('./cardSummary');
  const k = { ...card('م', 70.04, null, 30), qtrSource: 'kernel' as const, qtrVersions: { qtr_version: 'QTR-v0.7' }, trend: { direction: 'not_comparable' as const, deltaQ: 5, deltaT: null, deltaR: 0 } };
  const text = deterministicCardSummary(k, 'چرا T؟');
  assert.ok(text.includes('Q=70 T=— R=30'), text);
  assert.ok(text.includes('هستهٔ محاسبات (QTR-v0.7)'));
  assert.ok(text.includes('امتناع: T'));
  assert.ok(text.includes('قابل مقایسه نیست'));
  assert.ok(text.includes('[IV-P-ACCESS-USE]'));
  assert.ok(!/null|NaN|undefined/.test(text));
  assert.ok(deterministicCardSummary(card('م', 60, 50, 40)).includes('لایهٔ TS'));
});
