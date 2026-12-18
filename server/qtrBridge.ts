// ============================================================
// پل Q/T/R: orchestrator ⇄ هستهٔ Python (kernel = تنها منبع عدد)
// ------------------------------------------------------------
// توابع خالص (بدون شبکه) برای ساخت درخواست، تفسیر پاسخ، امتناع‌ها و جملهٔ نهایی.
// حالت‌ها با ARA_QTR_SOURCE:
//   shadow (پیش‌فرض) — کارت مثل قبل از لایهٔ TS؛ اعداد kernel کنار آن ثبت و اختلاف تیپ شمرده می‌شود
//   kernel           — Q/T/R، تیپ و جملهٔ نهایی فقط از kernel؛ هر عدد بی‌پوشش = امتناع صریح
//   legacy           — kernel فراخوانی نمی‌شود (فقط برای بازگشت اضطراری)
// اگر kernel در دسترس نباشد هرگز به عدد TS «نمی‌افتیم»؛ کارت با امتناع کامل می‌شود.
// ============================================================
import type { DiagnosticType } from '../src/algorithm/types';
import { DIAGNOSTIC_TYPES } from '../src/algorithm/types';
import type { KernelAlert, KernelMeasurementIn, KernelNoHarmInput, KernelQtrAssess, KernelQtrAssessRequest, KernelResult, QtrKey } from './kernelQtrTypes';
import type { KernelMonitoringInputs } from './survey/qtrMonitoring';

export type QtrSource = 'kernel' | 'shadow' | 'legacy';
export type QtrAbstentionSection = 'qtr' | 'qtr:K' | 'qtr:Q' | 'qtr:T' | 'qtr:R' | 'qtr:ktr_type';

const NUMERIC = new Set(['OBSERVED', 'ESTIMATED', 'PROXY']);
const KEY_FA: Record<QtrKey, string> = { K: 'K — سرمایهٔ پایه', Q: 'Q — کیفیت محقق‌شده', T: 'T — توان تبدیل', R: 'R — توان بازتولید' };

export function qtrSource(env: Record<string, string | undefined> = process.env): QtrSource {
  const v = String(env.ARA_QTR_SOURCE ?? 'shadow').trim().toLowerCase();
  return v === 'kernel' || v === 'legacy' ? v : 'shadow';
}

/** عدد فقط وقتی وضعیت عددی است؛ در غیر این صورت null (گمشده ≠ صفر) */
export function numOrNull(r: KernelResult<unknown> | null | undefined): number | null {
  if (!r || !NUMERIC.has(String(r.status))) return null;
  return typeof r.value === 'number' && Number.isFinite(r.value) ? r.value : null;
}

export interface QtrRequestInput {
  /** امتیاز استانداردشدهٔ «بالاتر = بهتر» هر شاخص قابل‌استفاده (خروجی evidence/normalize.ts) */
  scores: Array<{ code: string; score: number | null | undefined; proxy?: boolean }>;
  /** کد شاخص → برچسب گروه → امتیاز ۰..۱۰۰ */
  groupValues?: Record<string, Record<string, number>>;
  /** برچسب گروه → اندازهٔ نمونه (شکل موجود در channels.ts و perceptualSurvey.ts؛ مستقل از شاخص) */
  groupNs?: Record<string, number>;
  equityAllowed: boolean;
  /** ورودی پایش ایمنی/یادگیری (server/survey/qtrMonitoring.ts) — SI/GI/IRI، S-I-F-A-M، D(t) */
  monitoring?: KernelMonitoringInputs;
}

export function buildQtrRequest(input: QtrRequestInput): KernelQtrAssessRequest {
  const measurements: KernelMeasurementIn[] = [];
  for (const s of input.scores) {
    const ok = typeof s.score === 'number' && Number.isFinite(s.score) && s.score >= 0 && s.score <= 100;
    measurements.push(ok
      ? { indicator_code: s.code, value: Math.round((s.score as number) * 10_000) / 10_000, status: s.proxy ? 'PROXY' : 'OBSERVED', is_proxy: Boolean(s.proxy) }
      : { indicator_code: s.code, value: null, status: 'MISSING', missing_reason: 'no standardized score' });
  }
  const req: KernelQtrAssessRequest = { measurements };
  if (input.equityAllowed && input.groupValues && Object.keys(input.groupValues).length) {
    req.groups = input.groupValues;
    // kernel اندازهٔ نمونه را به تفکیک «شاخص → گروه» میخواهد. گروهِ بدون n صریحاً 0 میگیرد تا kernel آن را
    // حذف کند؛ نقشهٔ خالی برای یک شاخص یعنی «بدون فیلتر n» در kernel و نباید ارسال شود.
    const ns = input.groupNs ?? {};
    req.group_n = Object.fromEntries(Object.entries(input.groupValues).map(([code, groups]) =>
      [code, Object.fromEntries(Object.keys(groups).map((g) => [g, typeof ns[g] === 'number' && Number.isFinite(ns[g]) ? ns[g] : 0]))]));
  }
  const m = input.monitoring;
  if (m?.safeguard_inputs && Object.keys(m.safeguard_inputs).length) req.safeguard_inputs = m.safeguard_inputs;
  if (m?.learning && Object.keys(m.learning).length) req.learning = m.learning;
  if (m?.problem_series?.length) req.problem_series = m.problem_series;
  return req;
}

export interface QtrBridgeResult {
  source: QtrSource;
  available: boolean;
  triad: { Q: number | null; T: number | null; R: number | null };
  K: number | null;
  kPartial: boolean;
  kMissingCapitals: string[];
  status: Record<QtrKey | 'ktr_type', string>;
  notes: Record<QtrKey | 'ktr_type', string>;
  bands: Record<QtrKey, string | null>;
  /** A..E، «UNCLASSIFIED» برای ترکیب تعریف‌نشده، یا null وقتی ورودی کافی نیست */
  diagnosticType: DiagnosticType | null;
  typeEstimated: boolean;
  capitals: Record<string, { score: number | null; status: string; note: string }>;
  bottleneck: KernelQtrAssess['chain']['bottleneck'] | null;
  safeguards: Record<'SI' | 'GI' | 'IRI', { value: number | null; status: string; note: string }>;
  /** دروازهٔ یادگیری هر سرمایه (§۱۰): عادی | هشدار | قفل یادگیری | اختلال چرخه؛ null = مؤلفهٔ ناقص */
  learning: Record<string, { gate: string | null; status: string; note: string }>;
  /** D(t)=P−S و dD/dt (§۱۰)؛ null تا وقتی سری دورهای ثبت نشده */
  problemBalance: { D: number | null; dD: number | null; period: string | null; status: string; note: string };
  alerts: KernelAlert[];
  abstentions: Array<{ section: QtrAbstentionSection; reason: string }>;
  versions: Record<string, string>;
  error?: string;
}

function missingCapitals(note: string): string[] {
  const m = /missing: \[([^\]]*)\]/.exec(note ?? '');
  return m ? m[1].split(',').map((x) => x.replace(/['"\s]/g, '')).filter(Boolean) : [];
}

export function interpretQtr(res: KernelQtrAssess, source: QtrSource): QtrBridgeResult {
  const keys: QtrKey[] = ['K', 'Q', 'T', 'R'];
  const status = {} as QtrBridgeResult['status'];
  const notes = {} as QtrBridgeResult['notes'];
  for (const k of [...keys, 'ktr_type'] as const) { status[k] = String(res[k]?.status ?? 'MISSING'); notes[k] = String(res[k]?.note ?? ''); }
  const abstentions: QtrBridgeResult['abstentions'] = [];
  for (const k of keys) {
    const r = res[k];
    if (numOrNull(r) === null) abstentions.push({ section: `qtr:${k}`, reason: `${KEY_FA[k]} صادر نشد (${r?.status ?? 'MISSING'}): ${r?.note ?? ''}` });
    else if (r.status === 'ESTIMATED') abstentions.push({ section: `qtr:${k}`, reason: `${KEY_FA[k]} جزئی است (ESTIMATED): ${r.note}` });
  }
  const t = res.ktr_type;
  let diagnosticType: DiagnosticType | null = null;
  if (t && (t.status === 'OBSERVED' || t.status === 'ESTIMATED') && typeof t.value === 'string' && /^[A-E]$/.test(t.value)) {
    diagnosticType = t.value as DiagnosticType;
    if (t.status === 'ESTIMATED') abstentions.push({ section: 'qtr:ktr_type', reason: `تیپ با ورودی جزئی صادر شد (ESTIMATED): ${t.note}` });
  } else if (t && String(t.note).startsWith('UNCLASSIFIED')) {
    diagnosticType = 'UNCLASSIFIED';
    abstentions.push({ section: 'qtr:ktr_type', reason: `ترکیب K-T-R در جدول §۶ تعریف نشده است: ${t.note}` });
  } else {
    abstentions.push({ section: 'qtr:ktr_type', reason: `تیپ K-T-R صادر نشد (${t?.status ?? 'MISSING'}): ${t?.note ?? ''}` });
  }
  const capitals: QtrBridgeResult['capitals'] = {};
  for (const [c, r] of Object.entries(res.capitals ?? {})) capitals[c] = { score: numOrNull(r), status: String(r.status), note: String(r.note ?? '') };
  const sg = (r?: KernelResult<number>) => ({ value: numOrNull(r), status: String(r?.status ?? 'WAITING_FOR_DATA'), note: String(r?.note ?? '') });
  const learning: QtrBridgeResult['learning'] = {};
  for (const [cap, r] of Object.entries(res.learning ?? {})) {
    learning[cap] = { gate: r.status === 'OBSERVED' && typeof r.value === 'string' ? r.value : null, status: String(r.status), note: String(r.note ?? '') };
  }
  const pbr = res.problem_balance;
  const pbv = pbr && pbr.status === 'OBSERVED' && pbr.value && typeof pbr.value === 'object' ? pbr.value : null;
  const problemBalance: QtrBridgeResult['problemBalance'] = {
    D: pbv && typeof pbv.D === 'number' ? pbv.D : null, dD: pbv && typeof pbv.dD === 'number' ? pbv.dD : null,
    period: pbv ? String(pbv.period) : null, status: String(pbr?.status ?? 'WAITING_FOR_DATA'), note: String(pbr?.note ?? ''),
  };
  return {
    source, available: true,
    triad: { Q: numOrNull(res.Q), T: numOrNull(res.T), R: numOrNull(res.R) },
    K: numOrNull(res.K),
    kPartial: res.K?.status === 'ESTIMATED',
    kMissingCapitals: res.K?.status === 'ESTIMATED' ? missingCapitals(res.K.note) : [],
    status, notes,
    bands: { K: res.bands?.K ?? null, Q: res.bands?.Q ?? null, T: res.bands?.T ?? null, R: res.bands?.R ?? null },
    diagnosticType,
    typeEstimated: t?.status === 'ESTIMATED',
    capitals,
    bottleneck: res.chain?.bottleneck ?? null,
    safeguards: { SI: sg(res.safeguards?.SI), GI: sg(res.safeguards?.GI), IRI: sg(res.safeguards?.IRI) },
    learning, problemBalance,
    alerts: Array.isArray(res.alerts) ? res.alerts : [],
    abstentions,
    versions: res.versions ?? {},
  };
}

/** kernel در دسترس نیست: هیچ عددی صادر نمی‌شود (نه از TS، نه صفر) */
export function unavailableQtr(source: QtrSource, message: string): QtrBridgeResult {
  const none = { K: 'SOURCE_UNAVAILABLE', Q: 'SOURCE_UNAVAILABLE', T: 'SOURCE_UNAVAILABLE', R: 'SOURCE_UNAVAILABLE', ktr_type: 'SOURCE_UNAVAILABLE' };
  return {
    source, available: false, triad: { Q: null, T: null, R: null }, K: null, kPartial: false, kMissingCapitals: [],
    status: none, notes: { K: message, Q: message, T: message, R: message, ktr_type: message },
    bands: { K: null, Q: null, T: null, R: null }, diagnosticType: null, typeEstimated: false, capitals: {}, bottleneck: null,
    safeguards: { SI: { value: null, status: 'SOURCE_UNAVAILABLE', note: message }, GI: { value: null, status: 'SOURCE_UNAVAILABLE', note: message }, IRI: { value: null, status: 'SOURCE_UNAVAILABLE', note: message } },
    learning: {}, problemBalance: { D: null, dD: null, period: null, status: 'SOURCE_UNAVAILABLE', note: message }, alerts: [],
    abstentions: [{ section: 'qtr', reason: `kernel در دسترس نیست؛ Q/T/R و تیپ صادر نمی‌شود (${message})` }],
    versions: {}, error: message,
  };
}

const fmt = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** سطرهای Q/T/R و تیپ جملهٔ نهایی (قالب §۱۲) — فقط از اعداد kernel */
export function kernelStatementLines(b: QtrBridgeResult): string[] {
  const { Q, T, R } = b.triad;
  const lines: string[] = [];
  if (Q !== null && T !== null && R !== null) {
    lines.push(
      `این محله از نظر **کیفیت محقق‌شده [Q=${fmt(Q)}]** در وضعیت ${b.bands.Q ?? '—'}،`,
      `از نظر **توان تبدیل [T=${fmt(T)}]** در وضعیت ${b.bands.T ?? '—'} و`,
      `از نظر **بازتولید [R=${fmt(R)}]** در وضعیت ${b.bands.R ?? '—'} است.`,
    );
  } else {
    const parts = (['Q', 'T', 'R'] as const).map((k) => (b.triad[k] === null ? `${k}: ${b.status[k]}` : `${k}=${fmt(b.triad[k] as number)}`));
    lines.push(`حکم سه‌گانهٔ کیفیت صادر نشد — شواهد کافی برای همهٔ Q/T/R نیست (${parts.join('، ')}). جزئیات در بخش «امتناع‌ها».`);
  }
  lines.push('');
  if (b.diagnosticType && b.diagnosticType !== 'UNCLASSIFIED') {
    const partial = b.kPartial ? ` (K جزئی؛ سرمایه‌های غایب: ${b.kMissingCapitals.join('، ') || '—'})` : '';
    lines.push(`تیپ تشخیصی: **${b.diagnosticType} — ${DIAGNOSTIC_TYPES[b.diagnosticType].interpretation}**${partial}`);
  } else if (b.diagnosticType === 'UNCLASSIFIED') {
    lines.push('تیپ تشخیصی: **ترکیب K-T-R در جدول تیپ‌ها تعریف نشده است (UNCLASSIFIED)** — راهبرد تیپ صادر نمی‌شود');
  } else {
    lines.push('[تیپ تشخیصی صادر نشد: شواهد کافی برای K، T و R نیست]');
  }
  return lines;
}

const LEGACY_LINE = /^(این محله از نظر \*\*کیفیت محقق‌شده|از نظر \*\*توان تبدیل|از نظر \*\*بازتولید|تیپ تشخیصی:|\[تیپ تشخیصی صادر نشد)/;

/** سطرهای Q/T/R و تیپ لایهٔ TS حذف و نسخهٔ kernel جایگزین می‌شود؛ بقیهٔ جمله (گلوگاه، علت، اقدام) دست‌نخورده می‌ماند */
export function rewriteFinalStatement(statement: string, b: QtrBridgeResult): string {
  const rest = String(statement ?? '').split('\n').filter((l) => !LEGACY_LINE.test(l.trim()));
  while (rest.length && rest[0].trim() === '') rest.shift();
  const alerts = alertLines(b);
  return [...kernelStatementLines(b), '', ...rest, ...(alerts.length ? ['', ...alerts] : []), '', `(منبع اعداد Q/T/R و تیپ: هستهٔ محاسبات ${b.versions.qtr_version ?? ''} / ${b.versions.role_map ?? ''})`].join('\n');
}

/**
 * ورودی فیلتر عدممداخله برای اقدامهای کارت — خالص.
 * siByIntervention: نسبت SI سنجیده به ازای شناسهٔ پایدار اقدام (summarizeMonitoring().si.interventions).
 * هر ورودی ناشناخته null میماند تا kernel آن را REVIEW کند (هرگز PASS پیشفرض).
 */
export function buildNoHarmInputs(
  interventions: Array<{ id: string; targetCapital: string; library?: unknown }>,
  capitalHasBaseline: (capital: string) => boolean,
  siByIntervention: Record<string, number> = {},
): KernelNoHarmInput[] {
  return interventions.map((iv) => {
    const si = siByIntervention[iv.id];
    return {
      id: iv.id,
      has_baseline: capitalHasBaseline(iv.targetCapital),
      has_owner: (iv.library as { owner?: string } | undefined)?.owner ? true : null,
      si_observed: typeof si === 'number' && Number.isFinite(si) ? si : null,
    };
  });
}

/** سطر هشدارهای توقف/هشدار kernel برای پایان جملهٔ نهایی (فقط stop و warn؛ info در پنل نمایش داده میشود) */
export function alertLines(b: QtrBridgeResult): string[] {
  return b.alerts.filter((a) => a.severity !== 'info').map((a) => `${a.severity === 'stop' ? '⛔ قاعدهٔ توقف' : '⚠️ هشدار'}: ${a.message_fa}`);
}

/** اختلاف تیپ میان لایهٔ TS و kernel برای متریک حالت سایه */
export function shadowTypeMismatch(legacyType: string | null | undefined, b: QtrBridgeResult): boolean {
  if (!b.available) return false;
  return (legacyType ?? null) !== (b.diagnosticType ?? null);
}
