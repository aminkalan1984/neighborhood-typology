// ============================================================
// پنل هستهٔ Q/T/R — اعداد kernel/engine/qtr_typology.py با وضعیت و دلیل امتناع
// K، Q، T و R همیشه جدا نمایش داده می‌شوند؛ هر جزء بی‌پوشش «صادر نشد» است، نه ۰.
// ============================================================
import { AlertTriangle, Ban, Cpu, Info, ShieldCheck } from 'lucide-react';
import type { NoHarmSummary, QtrCardBlock } from '../algorithm/neighborhoodApi';
import { CAPITAL_FA, DIAGNOSTIC_TYPES, type CapitalKey, type DiagnosticType } from '../algorithm/types';

const KEY_LABEL: Record<'K' | 'Q' | 'T' | 'R', string> = { K: 'K — سرمایهٔ پایه', Q: 'Q — کیفیت محقق‌شده', T: 'T — توان تبدیل', R: 'R — توان بازتولید' };
const SOURCE_FA: Record<string, string> = {
  kernel: 'منبع عدد: هستهٔ محاسبات (kernel)',
  shadow: 'حالت سایه — اعداد kernel فقط برای مقایسه؛ کارت هنوز از لایهٔ TS است',
  legacy: 'حالت legacy — kernel فراخوانی نشد',
};
const STATUS_FA: Record<string, string> = {
  OBSERVED: 'سنجیده', ESTIMATED: 'جزئی', PROXY: 'جانشین', INSUFFICIENT_COVERAGE: 'پوشش ناکافی', WAITING_FOR_DATA: 'در انتظار داده',
  PENDING_VALIDATION: 'در انتظار تأیید روش', SOURCE_UNAVAILABLE: 'kernel در دسترس نیست', MISSING: 'بدون داده', INVALID: 'نامعتبر',
};
const fa = (v: number | null | undefined, d = 1) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('fa-IR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');

const GATE_TONE: Record<string, string> = { 'عادی': 'text-ok-700', 'هشدار': 'text-warn-700', 'قفل یادگیری': 'text-danger', 'اختلال چرخه': 'text-danger' };
const NOHARM_FA: Record<NoHarmSummary['status'], string> = { PASS: 'بیخطر', REVIEW: 'نیازمند بررسی', REJECT: 'رد (فیلتر عدممداخله)' };

export interface PanelIntervention { id: string; name: string; noHarm?: NoHarmSummary }

export default function KernelQtrPanel({ qtr, interventions = [] }: { qtr: QtrCardBlock | null | undefined; interventions?: PanelIntervention[] }) {
  if (!qtr) return null;
  const alerts = qtr.alerts ?? [];
  const learning = Object.entries(qtr.learning ?? {});
  const pb = qtr.problemBalance;
  const screened = interventions.filter((iv) => iv.noHarm);
  const keys = ['K', 'Q', 'T', 'R'] as const;
  const typeValue = qtr.diagnosticType as DiagnosticType | null;
  const typeText = typeValue && DIAGNOSTIC_TYPES[typeValue]
    ? (typeValue === 'UNCLASSIFIED' ? `UNCLASSIFIED — ${DIAGNOSTIC_TYPES.UNCLASSIFIED.interpretation}` : `${typeValue} — ${DIAGNOSTIC_TYPES[typeValue].interpretation}`)
    : 'صادر نشد';
  const bn = qtr.bottleneck?.primary_bottleneck;
  return (
    <section aria-label="هستهٔ محاسبات Q/T/R" className="rounded-2xl border border-line bg-surface p-4 dark:border-wall-700 dark:bg-wall-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-black text-ink-900 dark:text-white"><Cpu size={16} /> هستهٔ محاسبات Q/T/R و تیپ K-T-R</h3>
        <span className={`chip ${qtr.source === 'kernel' ? 'bg-ok-soft text-ok-700' : 'bg-paper text-ink-500'}`}>{SOURCE_FA[qtr.source] ?? qtr.source}</span>
      </div>
      {!qtr.available && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-warn-soft p-3 text-[11px] font-bold text-warn-700"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{qtr.error ?? 'kernel در دسترس نیست'} — هیچ عددی جایگزین نشد.</p>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-4">
        {keys.map((k) => {
          const value = k === 'K' ? qtr.K : qtr.triad[k];
          const status = qtr.status[k];
          return (
            <article key={k} className="rounded-xl border border-line p-3 dark:border-wall-700" title={qtr.notes[k]}>
              <p className="text-[10px] font-black text-ink-500 dark:text-slate-400">{KEY_LABEL[k]}</p>
              <p className="mt-1 text-2xl font-black tabular-nums text-ink-900 dark:text-white">{fa(value)}</p>
              <p className="mt-1 text-[10px] font-bold text-ink-400">{value === null ? `صادر نشد · ${STATUS_FA[status] ?? status}` : `${qtr.bands[k] ?? '—'} · ${STATUS_FA[status] ?? status}`}</p>
              {k === 'K' && qtr.kPartial && <p className="mt-1 text-[10px] font-bold text-warn-700">K جزئی؛ غایب: {qtr.kMissingCapitals.map((c) => CAPITAL_FA[c as CapitalKey] ?? c).join('، ') || '—'}</p>}
            </article>
          );
        })}
      </div>
      <div className="mt-3 grid gap-2 text-[11px] font-semibold text-ink-600 dark:text-slate-300 md:grid-cols-2">
        <p><strong>تیپ K-T-R:</strong> {typeText}{qtr.typeEstimated ? ' (با ورودی جزئی)' : ''}{qtr.shadowTypeMismatch ? ' — با تیپ لایهٔ TS متفاوت است' : ''}</p>
        <p><strong>گلوگاه زنجیره (قاعدهٔ کمبود پایه اول):</strong> {bn ? `${bn.stage_name ?? bn.stage ?? bn.gap ?? ''} (${fa(bn.value)})` : (qtr.bottleneck?.note ?? 'قابل تعیین نیست')}</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-bold">
        {(['SI', 'GI', 'IRI'] as const).map((k) => (
          <span key={k} className="inline-flex items-center gap-1 rounded-full bg-paper px-2.5 py-1 text-ink-500 dark:bg-wall-850 dark:text-slate-400" title={qtr.safeguards[k].note}>
            <ShieldCheck size={11} /> {k}: {qtr.safeguards[k].value === null ? (STATUS_FA[qtr.safeguards[k].status] ?? qtr.safeguards[k].status) : fa(qtr.safeguards[k].value, 2)}
          </span>
        ))}
      </div>
      {alerts.length > 0 && (
        <ul className="mt-3 space-y-1 text-[11px] font-bold" aria-label="هشدارهای هسته">
          {alerts.map((a, i) => (
            <li key={i} className={`flex items-start gap-2 rounded-lg px-2 py-1 ${a.severity === 'stop' ? 'bg-danger-soft text-danger-700' : a.severity === 'warn' ? 'bg-warn-soft text-warn-700' : 'bg-paper text-ink-500 dark:bg-wall-850'}`}>
              {a.severity === 'stop' ? <Ban size={12} className="mt-0.5 shrink-0" /> : a.severity === 'warn' ? <AlertTriangle size={12} className="mt-0.5 shrink-0" /> : <Info size={12} className="mt-0.5 shrink-0" />}
              <span>{a.message_fa}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 grid gap-2 text-[11px] text-ink-600 dark:text-slate-300 md:grid-cols-2">
        <div>
          <p className="font-black">دروازهٔ یادگیری S-I-F-A-M</p>
          {learning.length ? (
            <ul className="mt-1 space-y-0.5">{learning.map(([cap, l]) => <li key={cap}><span className="font-mono">{cap}</span>: <strong className={GATE_TONE[l.gate ?? ''] ?? ''}>{l.gate ?? (STATUS_FA[l.status] ?? l.status)}</strong></li>)}</ul>
          ) : <p className="mt-1 text-ink-400">در انتظار ارزیابی خبره (برگهٔ «پایش ایمنی و یادگیری»)</p>}
        </div>
        <div>
          <p className="font-black">ناترازی حل مسئله D(t)</p>
          <p className="mt-1">{pb && pb.D !== null ? `D=${fa(pb.D, 0)}${pb.dD !== null ? ` · dD=${fa(pb.dD, 0)}` : ''} (${pb.period}) — ${pb.note}` : 'در انتظار سری دورهای مسائل'}</p>
        </div>
      </div>
      {screened.length > 0 && (
        <div className="mt-3 text-[11px]">
          <p className="font-black text-ink-700 dark:text-slate-200">فیلتر عدممداخله (§۹.۴)</p>
          <ul className="mt-1 space-y-0.5">
            {screened.map((iv) => (
              <li key={iv.id} title={iv.noHarm!.reasons.join('\n')}>
                <span className={iv.noHarm!.status === 'REJECT' ? 'text-danger' : iv.noHarm!.status === 'REVIEW' ? 'text-warn-700' : 'text-ok-700'}>● {NOHARM_FA[iv.noHarm!.status]}</span> — {iv.name}
                {iv.noHarm!.status !== 'PASS' && iv.noHarm!.reasons[0] ? <span className="text-ink-400"> ({iv.noHarm!.reasons[0]})</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
      {qtr.abstentions.length > 0 && (
        <details className="mt-3 text-[11px] text-ink-500 dark:text-slate-400">
          <summary className="cursor-pointer font-black">امتناع‌ها و هشدارهای هسته ({qtr.abstentions.length.toLocaleString('fa-IR')})</summary>
          <ul className="mt-2 space-y-1">{qtr.abstentions.map((a, i) => <li key={i}>{a.reason}</li>)}</ul>
        </details>
      )}
      <p className="mt-3 text-[9px] text-ink-300 dark:text-slate-600">{Object.entries(qtr.versions).filter(([k]) => ['qtr_version', 'role_map', 'threshold_set'].includes(k)).map(([k, v]) => `${k}=${v}`).join(' · ')}</p>
    </section>
  );
}
