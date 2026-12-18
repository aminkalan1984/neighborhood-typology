import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Loader2, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { getQtrMonitoring, submitQtrMonitoring, voidQtrMonitoring, type MonitoringKind, type MonitoringSubmission, type MonitoringSummaryDto } from '../../algorithm/dataCollectionApi';
import { CAPITAL_FA, type CapitalKey } from '../../algorithm/types';
import { Card, Notice, fa, ghostBtn, inputCls, primaryBtn } from './ui';

const KINDS: Record<MonitoringKind, { title: string; hint: string }> = {
  si: { title: 'ماندگاری اجتماعی SI', hint: 'خانوار هدف پیش و پس از مداخله — قاعدهٔ توقف: SI < ۰٫۹' },
  gi: { title: 'حضور برابر GI', hint: 'شمارش میدانی زنان/دختران و مردان + خوانشهای همزمان' },
  iri: { title: 'بازآفرینی درونی IRI', hint: 'proxy: مسائل حلشده با سرمایهٔ درونی ÷ کل حلشده (در انتظار تأیید)' },
  learning: { title: 'یادگیری S-I-F-A-M', hint: 'ارزیابی خبرهٔ پنج توان یادگیری هر سرمایه (۰..۱۰۰)' },
  problems: { title: 'ناترازی D(t)', hint: 'مسائل تولیدشده و حلشده در هر دوره' },
};
const CO_READS: Array<{ key: 'perceived_safety' | 'hours' | 'age' | 'access'; label: string }> = [
  { key: 'perceived_safety', label: 'امنیت ادراکی' }, { key: 'hours', label: 'ساعت شمارش' }, { key: 'age', label: 'گروه سنی' }, { key: 'access', label: 'دسترسی' },
];
const LEARN: Array<{ key: 'S' | 'I' | 'F' | 'A' | 'M'; label: string }> = [
  { key: 'S', label: 'حسگری' }, { key: 'I', label: 'تفسیر' }, { key: 'F', label: 'بازخورد' }, { key: 'A', label: 'انطباق' }, { key: 'M', label: 'حافظه' },
];
const CAPS: CapitalKey[] = ['H', 'S', 'E', 'P', 'N', 'C', 'G', 'R'];
const num = (s: string) => (s.trim() === '' ? undefined : Number(s));

export default function QtrMonitoringPanel({ neighborhoodId, onSubmitted, interventions = [] }: { neighborhoodId: string; onSubmitted: () => void; interventions?: Array<{ id: string; name: string }> }) {
  const [kind, setKind] = useState<MonitoringKind>('si');
  const [summary, setSummary] = useState<MonitoringSummaryDto | null>(null);
  const [f, setF] = useState<Record<string, string>>({ period: '', recordedBy: '', capital: 'G' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  const refresh = useCallback(async () => {
    try { setSummary(await getQtrMonitoring(neighborhoodId)); } catch (e) { setMsg({ tone: 'danger', text: e instanceof Error ? e.message : 'خلاصهٔ پایش دریافت نشد' }); }
  }, [neighborhoodId]);
  useEffect(() => { void refresh(); }, [refresh]);

  const build = (): MonitoringSubmission => {
    const base: MonitoringSubmission = { kind, period: f.period.trim(), recordedBy: f.recordedBy.trim(), evidenceRef: f.evidenceRef?.trim() || undefined, note: f.note?.trim() || undefined };
    if (kind === 'si') return { ...base, interventionId: f.interventionId?.trim(), before: num(f.before ?? ''), retained: num(f.retained ?? '') };
    if (kind === 'gi') {
      const coReads = Object.fromEntries(CO_READS.filter((c) => (f[`co_${c.key}`] ?? '').trim()).map((c) => [c.key, f[`co_${c.key}`].trim()]));
      return { ...base, women: num(f.women ?? ''), men: num(f.men ?? ''), site: f.site?.trim() || undefined, coReads: Object.keys(coReads).length ? coReads : undefined };
    }
    if (kind === 'iri') return { ...base, internal: num(f.internal ?? ''), total: num(f.total ?? '') };
    if (kind === 'learning') return { ...base, capital: f.capital, ...Object.fromEntries(LEARN.map((l) => [l.key, num(f[l.key] ?? '')])) };
    return { ...base, generated: num(f.generated ?? ''), solved: num(f.solved ?? '') };
  };

  const submit = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await submitQtrMonitoring(neighborhoodId, [build()]);
      if (r.errors.length) setMsg({ tone: 'danger', text: r.errors.flatMap((e) => e.errors).join('؛ ') });
      else { setMsg({ tone: 'ok', text: 'ثبت شد؛ برای اثر در کارت «بازمحاسبه» را بزنید.' }); setF((p) => ({ period: p.period, recordedBy: p.recordedBy, capital: p.capital })); onSubmitted(); void refresh(); }
    } catch (e) { setMsg({ tone: 'danger', text: e instanceof Error ? e.message : 'ثبت ناموفق بود' }); }
    finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    if (!f.recordedBy.trim()) { setMsg({ tone: 'danger', text: 'برای ابطال، نام ثبتکننده را وارد کنید' }); return; }
    try { await voidQtrMonitoring(neighborhoodId, id, f.recordedBy.trim()); void refresh(); onSubmitted(); } catch (e) { setMsg({ tone: 'danger', text: e instanceof Error ? e.message : 'ابطال ناموفق بود' }); }
  };

  const listId = `qtr-iv-${neighborhoodId.replace(/[^\w-]/g, '_')}`;
  const field = (k: string, label: string, type: 'text' | 'number' = 'number', placeholder = '') => (
    <label className="block text-[10px] font-bold text-ink-500">{label}<input className={`${inputCls} mt-1`} type={type} inputMode={type === 'number' ? 'decimal' : undefined} value={f[k] ?? ''} onChange={set(k)} placeholder={placeholder} list={k === 'interventionId' && interventions.length ? listId : undefined} /></label>
  );

  return (
    <div className="space-y-4">
      <Notice tone="info">این دادهها هیچ منبع باز ندارند و فقط از پایش مداخله، شمارش میدانی و ارزیابی خبره میآیند. عدد نهایی (SI، GI، IRI، دروازهٔ یادگیری و D(t)) را هستهٔ محاسبات میسازد؛ نبود داده = «در انتظار داده»، نه صفر.</Notice>
      <div className="flex flex-wrap gap-2" role="tablist">
        {(Object.keys(KINDS) as MonitoringKind[]).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
            className={`rounded-2xl border px-3 py-2 text-right text-xs font-black transition ${kind === k ? 'border-brand-700 bg-brand-50 dark:border-signal-400 dark:bg-wall-850' : 'border-line hover:border-brand-300 dark:border-wall-700'}`}>
            {KINDS[k].title} <span className="font-mono text-[10px] text-ink-400">({fa(summary?.counts[k] ?? 0)})</span>
          </button>
        ))}
      </div>

      <Card title={KINDS[kind].title} icon={<ShieldCheck size={14} />}>
        <p className="mb-3 text-[11px] text-ink-500">{KINDS[kind].hint}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {field('period', 'دوره (YYYY، YYYY-MM یا YYYY-MM-DD)', 'text', '1403-06')}
          {field('recordedBy', 'ثبتکننده', 'text')}
          {kind === 'si' && <>{field('interventionId', 'شناسهٔ پایدار اقدام (از کارت تصمیم)', 'text', 'IV-P-ACCESS-USE')}{field('before', 'خانوار هدف پیش از مداخله')}{field('retained', 'خانوار هدفِ ماندگار')}</>}
          {kind === 'gi' && <>{field('site', 'نقطهٔ شمارش', 'text')}{field('women', 'زنان و دختران')}{field('men', 'مردان')}{CO_READS.map((c) => <React.Fragment key={c.key}>{field(`co_${c.key}`, `خوانش همزمان: ${c.label}`, 'text')}</React.Fragment>)}</>}
          {kind === 'iri' && <>{field('internal', 'حلشده با سرمایهٔ درونی')}{field('total', 'کل مسائل حلشده')}</>}
          {kind === 'learning' && <>
            <label className="block text-[10px] font-bold text-ink-500">سرمایه<select className={`${inputCls} mt-1`} value={f.capital} onChange={set('capital')}>{CAPS.map((c) => <option key={c} value={c}>{c} — {CAPITAL_FA[c]}</option>)}</select></label>
            {LEARN.map((l) => <React.Fragment key={l.key}>{field(l.key, `${l.key} — ${l.label} (۰..۱۰۰)`)}</React.Fragment>)}
          </>}
          {kind === 'problems' && <>{field('generated', 'مسائل تولیدشده P(t)')}{field('solved', 'مسائل حلشده S(t)')}</>}
          {field('evidenceRef', 'ارجاع سند (اختیاری)', 'text')}
        </div>
        {kind === 'si' && interventions.length > 0 && (
          <>
            <datalist id={listId}>{interventions.map((iv) => <option key={iv.id} value={iv.id}>{iv.name}</option>)}</datalist>
            <p className="mt-2 text-[10px] text-ink-400">شناسهٔ پایدار اقدامهای همین کارت پیشنهاد میشود؛ SI ثبتشده در اجرای بعدی مستقیماً به فیلتر عدممداخلهٔ همان اقدام میرسد (SI &lt; ۰٫۹ ⇒ رد).</p>
          </>
        )}
        <div className="mt-3 flex items-center gap-2">
          <button type="button" className={primaryBtn} onClick={() => void submit()} disabled={busy}>{busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} ثبت</button>
        </div>
        {msg && <div className="mt-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
      </Card>

      {summary && (
        <Card title="خلاصهٔ ورودی هستهٔ محاسبات" icon={<Activity size={14} />}>
          <div className="grid gap-2 text-[11px] text-ink-600 dark:text-slate-300 md:grid-cols-2">
            <p><strong>SI:</strong> {summary.si ? `${fa(summary.si.retained)} از ${fa(summary.si.before)} خانوار (${fa(summary.si.interventions.length)} مداخله، آخرین دوره ${summary.si.period})` : 'در انتظار داده'}</p>
            <p><strong>GI:</strong> {summary.gi ? `زن ${fa(summary.gi.women)} / مرد ${fa(summary.gi.men)} — ${summary.gi.period}${summary.gi.coReads.length < 4 ? ` · خوانش همزمان ناقص (${fa(summary.gi.coReads.length)}/۴)` : ''}` : 'در انتظار داده'}</p>
            <p><strong>IRI:</strong> {summary.iri ? `${fa(summary.iri.internal)} از ${fa(summary.iri.total)} — ${summary.iri.period}` : 'در انتظار داده'}</p>
            <p><strong>یادگیری:</strong> {summary.learning.length ? summary.learning.map((l) => l.capital).join('، ') : 'در انتظار داده'}</p>
            <p className="md:col-span-2"><strong>D(t):</strong> {summary.problems.length ? summary.problems.map((p) => `${p.period}: ${fa(p.D)}`).join(' · ') : 'در انتظار داده'}</p>
          </div>
          {summary.recent.length > 0 && (
            <ul className="mt-3 divide-y divide-line text-[11px] dark:divide-wall-700">
              {summary.recent.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                  <span><span className="font-mono text-[10px] text-ink-400">{r.kind}</span> · {r.period} · {r.text} <span className="text-ink-400">({r.recordedBy})</span></span>
                  <button type="button" className={ghostBtn} onClick={() => void remove(r.id)} aria-label="ابطال"><Trash2 size={12} /></button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
