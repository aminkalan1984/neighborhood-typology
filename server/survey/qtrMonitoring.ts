/**
 * پایش ایمنی و یادگیری (QTR Monitoring) — دادهٔ ورودی بخشهای §۱۰ و §۱۳ مشخصات که هیچ منبع باز ندارند:
 *   SI  ماندگاری اجتماعی   = خانوار هدفِ ماندگار ÷ خانوار هدف پیش از مداخله      (به ازای هر مداخله)
 *   GI  حضور برابر          = شمار زنان و دختران ÷ شمار مردان در شمارش میدانی (+ خوانشهای همزمان الزامی)
 *   IRI بازآفرینی درونی     = مسائل حلشده با سرمایهٔ درونی ÷ کل مسائل حلشده (proxy، در انتظار تأیید Q-09)
 *   S-I-F-A-M               = ارزیابی خبرهٔ حسگری، تفسیر، بازخورد، انطباق و حافظهٔ هر سرمایه (۰..۱۰۰)
 *   D(t) = P(t) − S(t)      = مسائل تولیدشده و حلشده در هر دوره
 *
 * همان الگوی ثبتهای محلی: JSONL افزایشی، ابطال بهجای حذف، ارجاع سند اختیاری.
 * هیچ عددی اینجا ساخته نمیشود؛ این ماژول فقط ورودی kernel (QTREngine.assess) را آماده میکند.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { serverDataDir } from '../paths';

export const MONITORING_VERSION = 'QMON-v1';
export const MONITORING_KINDS = ['si', 'gi', 'iri', 'learning', 'problems'] as const;
export type MonitoringKind = (typeof MONITORING_KINDS)[number];
export const LEARNING_CAPITALS = ['H', 'S', 'E', 'P', 'N', 'C', 'G', 'R'] as const;
export const CO_READ_KEYS = ['perceived_safety', 'hours', 'age', 'access'] as const;

export const MONITORING_SCHEMA: Record<MonitoringKind, { label: string; fields: string[]; rule: string }> = {
  si: { label: 'ماندگاری اجتماعی (SI)', fields: ['interventionId', 'period', 'before', 'retained'], rule: 'retained ≤ before؛ before > 0' },
  gi: { label: 'حضور برابر (GI)', fields: ['period', 'women', 'men', 'coReads?', 'site?'], rule: 'men > 0؛ خوانشهای همزمان: perceived_safety, hours, age, access' },
  iri: { label: 'بازآفرینی درونی (IRI، proxy)', fields: ['period', 'internal', 'total'], rule: 'internal ≤ total؛ total > 0' },
  learning: { label: 'یادگیری S-I-F-A-M', fields: ['capital', 'period', 'S', 'I', 'F', 'A', 'M'], rule: 'هر مؤلفه ۰..۱۰۰؛ هر پنج مؤلفه الزامی' },
  problems: { label: 'ناترازی حل مسئله D(t)', fields: ['period', 'generated', 'solved'], rule: 'اعداد صحیح ≥ ۰' },
};

export interface MonitoringInput {
  kind: MonitoringKind;
  period: string;
  recordedBy: string;
  evidenceRef?: string;
  note?: string;
  interventionId?: string; before?: number; retained?: number;
  women?: number; men?: number; site?: string; coReads?: Partial<Record<(typeof CO_READ_KEYS)[number], string | number>>;
  internal?: number; total?: number;
  capital?: string; S?: number; I?: number; F?: number; A?: number; M?: number;
  generated?: number; solved?: number;
}

type Line =
  | ({ type: 'record'; id: string; neighborhoodId: string; receivedAt: string } & MonitoringInput)
  | { type: 'void'; id: string; targetId: string; receivedAt: string; by: string };

function file(neighborhoodId: string): string {
  const dir = path.join(serverDataDir(), 'qtr-monitoring');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${neighborhoodId.replace(/[^\w.-]/g, '_')}.jsonl`);
}
function load(neighborhoodId: string): Line[] {
  const f = file(neighborhoodId);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Line) : [];
}
function append(neighborhoodId: string, lines: Line[]): void {
  if (lines.length) fs.appendFileSync(file(neighborhoodId), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
}

const clean = (s: unknown, max = 200) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
const isInt = (v: unknown, min = 0) => typeof v === 'number' && Number.isInteger(v) && v >= min;
const in100 = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
/** دوره: سال شمسی/میلادی (YYYY)، ماه (YYYY-MM) یا روز (YYYY-MM-DD) — ترتیب رشتهای = ترتیب زمانی */
const PERIOD = /^\d{4}(-\d{2}(-\d{2})?)?$/;

export function validateMonitoring(r: MonitoringInput): string[] {
  const e: string[] = [];
  if (!r || !MONITORING_KINDS.includes(r.kind)) return ['نوع ثبت نامعتبر است (si | gi | iri | learning | problems)'];
  if (!PERIOD.test(String(r.period ?? ''))) e.push('دوره باید YYYY، YYYY-MM یا YYYY-MM-DD باشد');
  if (!clean(r.recordedBy)) e.push('ثبتکننده (recordedBy) لازم است');
  switch (r.kind) {
    case 'si':
      if (!clean(r.interventionId, 80)) e.push('شناسهٔ مداخله (interventionId) لازم است');
      if (!isInt(r.before, 1)) e.push('before باید عدد صحیح > ۰ باشد');
      if (!isInt(r.retained, 0)) e.push('retained باید عدد صحیح ≥ ۰ باشد');
      else if (isInt(r.before, 1) && (r.retained as number) > (r.before as number)) e.push('retained نمیتواند از before بیشتر باشد');
      break;
    case 'gi':
      if (!isInt(r.women, 0)) e.push('women باید عدد صحیح ≥ ۰ باشد');
      if (!isInt(r.men, 1)) e.push('men باید عدد صحیح > ۰ باشد (تقسیم بر صفر ممنوع)');
      if (r.coReads && (typeof r.coReads !== 'object' || Object.keys(r.coReads).some((k) => !(CO_READ_KEYS as readonly string[]).includes(k)))) e.push(`کلیدهای coReads فقط: ${CO_READ_KEYS.join(', ')}`);
      break;
    case 'iri':
      if (!isInt(r.total, 1)) e.push('total باید عدد صحیح > ۰ باشد');
      if (!isInt(r.internal, 0)) e.push('internal باید عدد صحیح ≥ ۰ باشد');
      else if (isInt(r.total, 1) && (r.internal as number) > (r.total as number)) e.push('internal نمیتواند از total بیشتر باشد');
      break;
    case 'learning':
      if (!(LEARNING_CAPITALS as readonly string[]).includes(String(r.capital))) e.push('capital باید یکی از H,S,E,P,N,C,G,R باشد');
      for (const k of ['S', 'I', 'F', 'A', 'M'] as const) if (!in100(r[k])) e.push(`مؤلفهٔ ${k} باید عددی در بازهٔ ۰..۱۰۰ باشد`);
      break;
    case 'problems':
      if (!isInt(r.generated, 0)) e.push('generated باید عدد صحیح ≥ ۰ باشد');
      if (!isInt(r.solved, 0)) e.push('solved باید عدد صحیح ≥ ۰ باشد');
      break;
  }
  return e;
}

function sanitize(r: MonitoringInput): MonitoringInput {
  const base: MonitoringInput = { kind: r.kind, period: String(r.period), recordedBy: clean(r.recordedBy, 80) };
  if (clean(r.evidenceRef)) base.evidenceRef = clean(r.evidenceRef);
  if (clean(r.note, 500)) base.note = clean(r.note, 500);
  switch (r.kind) {
    case 'si': return { ...base, interventionId: clean(r.interventionId, 80), before: r.before, retained: r.retained };
    case 'gi': {
      const co = r.coReads ? Object.fromEntries(Object.entries(r.coReads).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => [k, typeof v === 'string' ? clean(v, 80) : v])) : undefined;
      return { ...base, women: r.women, men: r.men, site: clean(r.site, 120) || undefined, coReads: co && Object.keys(co).length ? co : undefined };
    }
    case 'iri': return { ...base, internal: r.internal, total: r.total };
    case 'learning': return { ...base, capital: r.capital, S: r.S, I: r.I, F: r.F, A: r.A, M: r.M };
    case 'problems': return { ...base, generated: r.generated, solved: r.solved };
  }
}

export function addMonitoringRecords(neighborhoodId: string, records: MonitoringInput[]): { stored: number; ids: string[]; errors: Array<{ index: number; errors: string[] }> } {
  const lines: Line[] = []; const ids: string[] = []; const errors: Array<{ index: number; errors: string[] }> = [];
  const now = new Date().toISOString();
  records.forEach((r, index) => {
    const errs = validateMonitoring(r);
    if (errs.length) { errors.push({ index, errors: errs }); return; }
    const id = `QM-${crypto.randomUUID().slice(0, 12)}`;
    lines.push({ type: 'record', id, neighborhoodId, receivedAt: now, ...sanitize(r) });
    ids.push(id);
  });
  append(neighborhoodId, lines);
  return { stored: lines.length, ids, errors };
}

export function voidMonitoringEntry(neighborhoodId: string, targetId: string, by: string): boolean {
  if (!clean(by)) return false;
  const exists = load(neighborhoodId).some((l) => l.type === 'record' && l.id === targetId);
  if (!exists) return false;
  append(neighborhoodId, [{ type: 'void', id: `QV-${crypto.randomUUID().slice(0, 12)}`, targetId, receivedAt: new Date().toISOString(), by: clean(by, 80) }]);
  return true;
}

type Rec = Extract<Line, { type: 'record' }>;
function activeRecords(neighborhoodId: string): Rec[] {
  const lines = load(neighborhoodId);
  const voided = new Set(lines.filter((l): l is Extract<Line, { type: 'void' }> => l.type === 'void').map((l) => l.targetId));
  return lines.filter((l): l is Rec => l.type === 'record' && !voided.has(l.id));
}
/** آخرین ثبت هر کلید: دورهٔ جدیدتر برنده است؛ در دورهٔ یکسان، دریافت دیرتر */
function latestBy<T extends Rec>(rows: T[], key: (r: T) => string): T[] {
  const m = new Map<string, T>();
  for (const r of rows) {
    const k = key(r); const prev = m.get(k);
    if (!prev || r.period > prev.period || (r.period === prev.period && r.receivedAt >= prev.receivedAt)) m.set(k, r);
  }
  return [...m.values()];
}

export interface KernelMonitoringInputs {
  safeguard_inputs?: { si?: { before: number; retained: number }; gi?: { women: number; men: number; co_reads?: Record<string, unknown> }; iri?: { internal: number; total: number } };
  learning?: Record<string, { S: number; I: number; F: number; A: number; M: number }>;
  problem_series?: Array<[string, number, number]>;
}

export interface MonitoringSummary {
  neighborhoodId: string; version: string;
  counts: Record<MonitoringKind, number>;
  si: { period: string | null; before: number; retained: number; interventions: Array<{ interventionId: string; period: string; before: number; retained: number; ratio: number }> } | null;
  gi: { period: string; women: number; men: number; sites: number; coReads: string[] } | null;
  iri: { period: string; internal: number; total: number } | null;
  learning: Array<{ capital: string; period: string; S: number; I: number; F: number; A: number; M: number }>;
  problems: Array<{ period: string; generated: number; solved: number; D: number }>;
  recent: Array<{ id: string; kind: MonitoringKind; period: string; recordedBy: string; receivedAt: string; text: string }>;
  kernelInputs: KernelMonitoringInputs;
}

function describe(r: Rec): string {
  switch (r.kind) {
    case 'si': return `${r.interventionId}: ${r.retained}/${r.before} خانوار ماند`;
    case 'gi': return `${r.site ? `${r.site}: ` : ''}زن ${r.women} / مرد ${r.men}`;
    case 'iri': return `حل درونی ${r.internal} از ${r.total}`;
    case 'learning': return `${r.capital}: S${r.S} I${r.I} F${r.F} A${r.A} M${r.M}`;
    case 'problems': return `تولید ${r.generated} / حل ${r.solved}`;
  }
}

export function summarizeMonitoring(neighborhoodId: string): MonitoringSummary {
  const rows = activeRecords(neighborhoodId);
  const of = (k: MonitoringKind) => rows.filter((r) => r.kind === k);
  const counts = Object.fromEntries(MONITORING_KINDS.map((k) => [k, of(k).length])) as Record<MonitoringKind, number>;

  // SI: آخرین ثبت هر مداخله؛ SI کل = Σماندگار ÷ Σهدف (نسبتها میانگین گرفته نمیشوند)
  const siRows = latestBy(of('si'), (r) => String(r.interventionId));
  const si = siRows.length ? {
    period: siRows.map((r) => r.period).sort().at(-1) ?? null,
    before: siRows.reduce((a, r) => a + (r.before as number), 0),
    retained: siRows.reduce((a, r) => a + (r.retained as number), 0),
    interventions: siRows.map((r) => ({ interventionId: String(r.interventionId), period: r.period, before: r.before as number, retained: r.retained as number, ratio: Math.round(((r.retained as number) / (r.before as number)) * 10_000) / 10_000 })),
  } : null;

  // GI: همهٔ شمارشهای آخرین دوره جمع میشوند (چند نقطه/ساعت شمارش)
  const giAll = of('gi');
  const giPeriod = giAll.map((r) => r.period).sort().at(-1);
  const giRows = giPeriod ? giAll.filter((r) => r.period === giPeriod) : [];
  const gi = giRows.length && giPeriod ? {
    period: giPeriod,
    women: giRows.reduce((a, r) => a + (r.women as number), 0),
    men: giRows.reduce((a, r) => a + (r.men as number), 0),
    sites: new Set(giRows.map((r) => r.site ?? '—')).size,
    coReads: [...new Set(giRows.flatMap((r) => Object.keys(r.coReads ?? {})))].sort(),
  } : null;

  const iriAll = of('iri');
  const iriPeriod = iriAll.map((r) => r.period).sort().at(-1);
  const iriRows = iriPeriod ? iriAll.filter((r) => r.period === iriPeriod) : [];
  const iri = iriRows.length && iriPeriod ? { period: iriPeriod, internal: iriRows.reduce((a, r) => a + (r.internal as number), 0), total: iriRows.reduce((a, r) => a + (r.total as number), 0) } : null;

  const learning = latestBy(of('learning'), (r) => String(r.capital))
    .map((r) => ({ capital: String(r.capital), period: r.period, S: r.S as number, I: r.I as number, F: r.F as number, A: r.A as number, M: r.M as number }))
    .sort((a, b) => a.capital.localeCompare(b.capital));
  const problems = latestBy(of('problems'), (r) => r.period)
    .map((r) => ({ period: r.period, generated: r.generated as number, solved: r.solved as number, D: (r.generated as number) - (r.solved as number) }))
    .sort((a, b) => a.period.localeCompare(b.period));

  const kernelInputs: KernelMonitoringInputs = {};
  const sg: NonNullable<KernelMonitoringInputs['safeguard_inputs']> = {};
  if (si) sg.si = { before: si.before, retained: si.retained };
  if (gi) {
    const co = Object.fromEntries(gi.coReads.map((k) => [k, true]));
    sg.gi = { women: gi.women, men: gi.men, ...(gi.coReads.length ? { co_reads: co } : {}) };
  }
  if (iri) sg.iri = { internal: iri.internal, total: iri.total };
  if (Object.keys(sg).length) kernelInputs.safeguard_inputs = sg;
  if (learning.length) kernelInputs.learning = Object.fromEntries(learning.map((l) => [l.capital, { S: l.S, I: l.I, F: l.F, A: l.A, M: l.M }]));
  if (problems.length) kernelInputs.problem_series = problems.map((p) => [p.period, p.generated, p.solved]);

  const recent = [...rows].sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : -1)).slice(0, 30)
    .map((r) => ({ id: r.id, kind: r.kind, period: r.period, recordedBy: r.recordedBy, receivedAt: r.receivedAt, text: describe(r) }));

  return { neighborhoodId, version: MONITORING_VERSION, counts, si, gi, iri, learning, problems, recent, kernelInputs };
}
