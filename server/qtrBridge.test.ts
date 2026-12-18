/**
 * آزمون پل Q/T/R (server/qtrBridge.ts): توابع خالص بدون شبکه + یک آزمون یکپارچه با kernel واقعی
 * (اگر مفسر Python/سرویس kernel بالا نیاید، آن آزمون صریحاً skip می‌شود؛ ARA_TEST_KERNEL=0 هم skip می‌کند).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNoHarmInputs, buildQtrRequest, interpretQtr, kernelStatementLines, numOrNull, qtrSource, rewriteFinalStatement, shadowTypeMismatch, unavailableQtr } from './qtrBridge';
import type { KernelQtrAssess, KernelResult, KtrTypeValue } from './kernelQtrTypes';

const R = <V,>(name: string, value: V | null, status: string, note = ''): KernelResult<V> =>
  ({ name, value, status: status as KernelResult['status'], formula_id: 'fixture', inputs: [], sources: [], versions: {}, note });

function fixture(over: Partial<KernelQtrAssess> = {}): KernelQtrAssess {
  const sg = R<number>('SI', null, 'WAITING_FOR_DATA');
  return {
    K: R<number>('K', 95, 'ESTIMATED', "PARTIAL: 7/8 capitals; missing: ['G']; excl. roles ['conversion', 'reproduction']"),
    Q: R<number>('Q', 77.5, 'OBSERVED'), T: R<number>('T', 30, 'OBSERVED'), R: R<number>('R', 30, 'OBSERVED'),
    ktr_type: R<KtrTypeValue>('ktr_type', 'B', 'ESTIMATED', "pattern=('high', 'low', 'low'); سرمایه محبوس; PARTIAL inputs: ['K']"),
    capitals: { G: R<number>('capital:G', 30, 'OBSERVED') }, capitals_for_K: {},
    bands: { K: 'ممتاز', Q: 'خوب', T: 'بحرانی', R: 'بحرانی' }, levels: { K: 'high', Q: 'high', T: 'low', R: 'low' },
    chain: { stages: {} as never, gaps: {} as never, bottleneck: { status: 'OBSERVED', primary_bottleneck: null, base_deficiency: { flagged: false } } },
    safeguards: { SI: sg, GI: sg, IRI: R<number>('IRI', null, 'PENDING_VALIDATION') },
    problem_balance: R<{ D: number; dD: number | null; period: string }>('problem_balance', null, 'WAITING_FOR_DATA'),
    versions: { qtr_version: 'QTR-v0.6', role_map: 'QRM-v1.4' },
    ...over,
  };
}

test('qtrSource defaults to shadow and accepts kernel/legacy only', () => {
  assert.equal(qtrSource({}), 'shadow');
  assert.equal(qtrSource({ ARA_QTR_SOURCE: 'KERNEL' }), 'kernel');
  assert.equal(qtrSource({ ARA_QTR_SOURCE: 'legacy' }), 'legacy');
  assert.equal(qtrSource({ ARA_QTR_SOURCE: 'nonsense' }), 'shadow');
});

test('numOrNull never turns a non-numeric status into a number', () => {
  assert.equal(numOrNull(R<number>('Q', 0, 'INSUFFICIENT_COVERAGE')), null);
  assert.equal(numOrNull(R<number>('Q', 42, 'OBSERVED')), 42);
  assert.equal(numOrNull(null), null);
});

test('buildQtrRequest sends 0..100 scores and marks missing/out-of-range as MISSING', () => {
  const req = buildQtrRequest({ scores: [{ code: 'P4', score: 71.23456 }, { code: 'N3', score: null }, { code: 'X', score: 140 }, { code: 'R5', score: 50, proxy: true }], equityAllowed: false, groupValues: { P4: { a: 1, b: 2 } } });
  assert.deepEqual(req.measurements.map((m) => [m.indicator_code, m.status]), [['P4', 'OBSERVED'], ['N3', 'MISSING'], ['X', 'MISSING'], ['R5', 'PROXY']]);
  assert.equal(req.measurements[0].value, 71.2346);
  assert.equal(req.measurements[1].value, null);
  assert.equal(req.groups, undefined, 'گروه‌ها فقط وقتی دروازهٔ عدالت باز است ارسال می‌شوند');
  assert.ok(buildQtrRequest({ scores: [], equityAllowed: true, groupValues: { P4: { a: 1, b: 2 } } }).groups);
});

test('buildQtrRequest expands label-keyed group n to per-indicator n (missing n → 0, never unfiltered)', () => {
  const req = buildQtrRequest({
    scores: [], equityAllowed: true,
    groupValues: { P4: { 'sex:زن': 55, 'sex:مرد': 80 }, N1: { 'sex:زن': 40 } },
    groupNs: { 'sex:زن': 42 },
  });
  assert.deepEqual(req.group_n, { P4: { 'sex:زن': 42, 'sex:مرد': 0 }, N1: { 'sex:زن': 42 } });
  const noN = buildQtrRequest({ scores: [], equityAllowed: true, groupValues: { P4: { a: 1, b: 2 } } });
  assert.deepEqual(noN.group_n, { P4: { a: 0, b: 0 } }, 'بدون n هیچ گروهی نباید از فیلتر n≥30 عبور کند');
});

test('buildQtrRequest forwards monitoring inputs only when present', () => {
  const none = buildQtrRequest({ scores: [], equityAllowed: false, monitoring: {} });
  assert.equal(none.safeguard_inputs, undefined); assert.equal(none.learning, undefined); assert.equal(none.problem_series, undefined);
  const req = buildQtrRequest({ scores: [], equityAllowed: false, monitoring: {
    safeguard_inputs: { si: { before: 100, retained: 80 } }, learning: { G: { S: 80, I: 80, F: 30, A: 80, M: 80 } }, problem_series: [['1402', 10, 8]],
  } });
  assert.deepEqual(req.safeguard_inputs, { si: { before: 100, retained: 80 } });
  assert.deepEqual(req.problem_series, [['1402', 10, 8]]);
  assert.ok(req.learning?.G);
});

test('interpretQtr exposes learning gate, D(t) and kernel alerts; stop alerts reach the final statement', () => {
  const b = interpretQtr(fixture({
    learning: { G: R<string>('learning_gate:G', 'قفل یادگیری', 'OBSERVED', "critical=['F']"), S: R<string>('learning_gate:S', null, 'INSUFFICIENT_COVERAGE', 'missing') },
    problem_balance: R<{ D: number; dD: number | null; period: string }>('problem_balance', { D: 5, dD: 3, period: '1402' }, 'OBSERVED', 'روش باید تغییر کند'),
    alerts: [{ code: 'SI_STOP', severity: 'stop', message_fa: 'SI=0.8 زیر ۰٫۹', source: 'safeguards.SI' }, { code: 'K_PARTIAL', severity: 'info', message_fa: 'پیام اطلاعاتی آزمون', source: 'K' }],
  }), 'kernel');
  assert.equal(b.learning.G.gate, 'قفل یادگیری');
  assert.equal(b.learning.S.gate, null);
  assert.deepEqual([b.problemBalance.D, b.problemBalance.dD, b.problemBalance.period], [5, 3, '1402']);
  const out = rewriteFinalStatement('گلوگاه اصلی در **کالبدی**', b);
  assert.ok(out.includes('⛔ قاعدهٔ توقف: SI=0.8'));
  assert.ok(!out.includes('پیام اطلاعاتی آزمون'), 'هشدار info فقط در پنل است، نه جمله');
});

test('interpretQtr: no problem series → D(t) null, not 0', () => {
  const b = interpretQtr(fixture(), 'kernel');
  assert.equal(b.problemBalance.D, null);
  assert.deepEqual(b.alerts, []);
});

test('interpretQtr: partial K and estimated type are disclosed, never hidden', () => {
  const b = interpretQtr(fixture(), 'kernel');
  assert.deepEqual(b.triad, { Q: 77.5, T: 30, R: 30 });
  assert.equal(b.K, 95);
  assert.equal(b.kPartial, true);
  assert.deepEqual(b.kMissingCapitals, ['G']);
  assert.equal(b.diagnosticType, 'B');
  assert.equal(b.typeEstimated, true);
  assert.ok(b.abstentions.some((a) => a.section === 'qtr:K'));
  assert.ok(b.abstentions.some((a) => a.section === 'qtr:ktr_type'));
});

test('interpretQtr: abstained Q/T/R stay null and are listed as abstentions', () => {
  const b = interpretQtr(fixture({ T: R<number>('T', null, 'INSUFFICIENT_COVERAGE', 'coverage 22% < min 50%'), ktr_type: R<KtrTypeValue>('ktr_type', null, 'INSUFFICIENT_COVERAGE', "missing/unscored: ['T']") }), 'kernel');
  assert.equal(b.triad.T, null);
  assert.equal(b.diagnosticType, null);
  assert.ok(b.abstentions.find((a) => a.section === 'qtr:T')?.reason.includes('صادر نشد'));
  const lines = kernelStatementLines(b).join('\n');
  assert.ok(lines.includes('حکم سه‌گانهٔ کیفیت صادر نشد'));
  assert.ok(!/T=\d/.test(lines), 'عدد T نباید در جمله بیاید');
});

test('interpretQtr: undefined K-T-R pattern becomes UNCLASSIFIED, not B', () => {
  const b = interpretQtr(fixture({ ktr_type: R<KtrTypeValue>('ktr_type', null, 'PENDING_VALIDATION', "UNCLASSIFIED: pattern=('high', 'low', 'high') is not defined in spec §6; nearest defined type=E (informational only)") }), 'kernel');
  assert.equal(b.diagnosticType, 'UNCLASSIFIED');
  assert.ok(kernelStatementLines(b).join('\n').includes('UNCLASSIFIED'));
});

test('rewriteFinalStatement replaces only the Q/T/R and type lines', () => {
  const legacy = [
    'این محله از نظر **کیفیت محقق‌شده [Q=55.0]** در وضعیت 🟠 ضعیف،', 'از نظر **توان تبدیل [T=40.0]** در وضعیت 🟠 ضعیف و',
    'از نظر **بازتولید [R=30.0]** در وضعیت 🔴 بحرانی است.', '', 'تیپ تشخیصی: **A — کمبود پایه و توان حل مسئله**', '',
    'گلوگاه اصلی در **کالبدی** و', 'اقدام اولویت‌دار (هم‌راستا با گلوگاه): **روشنایی معابر**',
  ].join('\n');
  const out = rewriteFinalStatement(legacy, interpretQtr(fixture(), 'kernel'));
  assert.ok(out.includes('[Q=77.5]') && out.includes('[T=30.0]') && out.includes('[R=30.0]'));
  assert.ok(!out.includes('Q=55.0') && !out.includes('A — کمبود پایه'), 'اعداد و تیپ TS نباید باقی بمانند');
  assert.ok(out.includes('تیپ تشخیصی: **B — سرمایه محبوس**') && out.includes('K جزئی'));
  assert.ok(out.includes('اقدام اولویت‌دار (هم‌راستا با گلوگاه): **روشنایی معابر**'), 'بقیهٔ جمله دست‌نخورده می‌ماند');
});

test('unavailable kernel yields a full abstention with no numbers', () => {
  const u = unavailableQtr('kernel', 'ECONNREFUSED');
  assert.equal(u.available, false);
  assert.deepEqual(u.triad, { Q: null, T: null, R: null });
  assert.equal(u.diagnosticType, null);
  assert.equal(u.abstentions[0].section, 'qtr');
  assert.equal(shadowTypeMismatch('B', u), false, 'kernel خاموش اختلاف سایه حساب نمی‌شود');
});

test('shadow mismatch compares TS type with kernel type', () => {
  const b = interpretQtr(fixture(), 'shadow');
  assert.equal(shadowTypeMismatch('B', b), false);
  assert.equal(shadowTypeMismatch('A', b), true);
});

test('integration: real kernel /v1/qtr/assess (spawns Python kernel)', { timeout: 60_000 }, async (t) => {
  if (process.env.ARA_TEST_KERNEL === '0') { t.skip('ARA_TEST_KERNEL=0'); return; }
  const { kernelClient, stopKernelService } = await import('./kernelClient');
  let roleMap: Record<string, unknown>;
  try { roleMap = (await kernelClient.qtrRoleMap()).role_map; } catch (e) { t.skip(`kernel unavailable: ${(e as Error).message}`); return; }
  try {
    const roles = roleMap.indicator_roles as Record<string, string>;
    const codes = Object.keys(roles).filter((c) => c !== 'G4');
    const res = await kernelClient.qtrAssess({ measurements: codes.map((c) => ({ indicator_code: c, value: ['conversion', 'reproduction'].includes(roles[c]) ? 30 : 95, status: 'OBSERVED' })) });
    const b = interpretQtr(res, 'kernel');
    assert.equal(b.K, 95);
    assert.equal(b.kPartial, true);
    assert.equal(b.triad.T, 30);
    assert.equal(b.diagnosticType, 'B');
    const open = await kernelClient.qtrAssess({ measurements: ['P4', 'P5', 'N1', 'N3', 'R1'].map((c) => ({ indicator_code: c, value: 70, status: 'OBSERVED' })) });
    const ob = interpretQtr(open, 'kernel');
    assert.deepEqual(ob.triad, { Q: null, T: null, R: null }, 'دادهٔ باز به‌تنهایی Q/T/R نمی‌سازد');
    assert.equal(ob.diagnosticType, null);
  } finally {
    await stopKernelService();
  }
});

test('buildNoHarmInputs attaches the observed SI of the same stable intervention id, unknowns stay null', () => {
  const inputs = buildNoHarmInputs(
    [{ id: 'IV-P-ACCESS-USE', targetCapital: 'P', library: { owner: 'شهرداری ناحیه' } }, { id: 'IV-S-CAPACITY-ACCESS', targetCapital: 'S' }],
    (cap) => cap === 'P',
    { 'IV-P-ACCESS-USE': 0.82, 'IV-OTHER': 0.5 },
  );
  assert.deepEqual(inputs[0], { id: 'IV-P-ACCESS-USE', has_baseline: true, has_owner: true, si_observed: 0.82 });
  assert.deepEqual(inputs[1], { id: 'IV-S-CAPACITY-ACCESS', has_baseline: false, has_owner: null, si_observed: null });
});
