/**
 * API هستهٔ Q/T/R زیر /api/decision-support/qtr — دروازهٔ نازک روی kernel (هیچ محاسبهای در TS).
 *   GET  /qtr/status         حالت ARA_QTR_SOURCE + سلامت kernel
 *   GET  /qtr/role-map       نقشهٔ نقش نسخهدار ۴۰ شاخص
 *   POST /qtr/assess         K/Q/T/R، تیپ، زنجیره، عدالت، SI/GI/IRI، یادگیری، D(t)، هشدارها (+ تفسیر پل)
 *   POST /qtr/no-harm        پنج فیلتر عدممداخله
 *   POST /qtr/stability      بوتاسترپ / آستانه / leave-one-out / حساسیت L/U
 *   GET  /qtr/shadow-report  گزارش حالت سایه (JSON یا ?format=md)
 */
import { type NextFunction, type Request, type Response, Router } from 'express';
import { KernelServiceError, kernelClient } from './kernelClient';
import type { KernelNoHarmInput, KernelQtrAssessRequest } from './kernelQtrTypes';
import { interpretQtr, qtrSource } from './qtrBridge';
import { shadowReportFromDisk, shadowReportMarkdown } from './qtrShadowReport';

const asyncRoute = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };
const ok = (res: Response, data: unknown, status = 200) => res.status(status).json({ success: true, data });
const fail = (res: Response, status: number, code: string, message: string, details?: unknown) => res.status(status).json({ success: false, error: { code, message, details } });

/** خطای kernel: خطای قرارداد همان کد را نگه میدارد؛ نبودِ سرویس = 503 (نه عدد جایگزین) */
function kernelFail(res: Response, error: unknown): void {
  if (error instanceof KernelServiceError) { fail(res, error.status >= 400 && error.status < 600 ? error.status : 502, error.code, error.message, error.detail); return; }
  fail(res, 503, 'KERNEL_UNAVAILABLE', `هستهٔ محاسبات در دسترس نیست: ${error instanceof Error ? error.message : String(error)}`);
}

export function createQtrRouter(): Router {
  const router = Router();

  router.get('/status', asyncRoute(async (_req, res) => {
    let kernel: { available: boolean; version?: unknown; error?: string };
    try {
      const h = await kernelClient.health();
      kernel = { available: h.status === 200, version: (h.payload.engine as { qtr_version?: string } | undefined)?.qtr_version };
    } catch (e) { kernel = { available: false, error: e instanceof Error ? e.message : String(e) }; }
    ok(res, { source: qtrSource(), kernel });
  }));

  router.get('/role-map', asyncRoute(async (_req, res) => {
    try { ok(res, await kernelClient.qtrRoleMap()); } catch (e) { kernelFail(res, e); }
  }));

  router.post('/assess', asyncRoute(async (req, res) => {
    const body = (req.body ?? {}) as KernelQtrAssessRequest;
    if (!Array.isArray(body.measurements) || !body.measurements.length) { fail(res, 400, 'INVALID_INPUT', 'measurements (آرایهٔ ناتهی) لازم است'); return; }
    if (body.measurements.length > 500) { fail(res, 413, 'INVALID_INPUT', 'حداکثر ۵۰۰ اندازهگیری در هر درخواست'); return; }
    try {
      const raw = await kernelClient.qtrAssess(body);
      ok(res, { raw, interpreted: interpretQtr(raw, 'kernel') });
    } catch (e) { kernelFail(res, e); }
  }));

  router.post('/no-harm', asyncRoute(async (req, res) => {
    const list = (req.body?.interventions ?? null) as KernelNoHarmInput[] | null;
    if (!Array.isArray(list) || !list.length) { fail(res, 400, 'INVALID_INPUT', 'interventions (آرایهٔ ناتهی) لازم است'); return; }
    try { ok(res, { results: await kernelClient.qtrNoHarm(list) }); } catch (e) { kernelFail(res, e); }
  }));

  router.post('/stability', asyncRoute(async (req, res) => {
    try {
      const r = await kernelClient.qtrStability((req.body ?? {}) as Record<string, unknown>);
      if (r.status !== 200) { const err = (r.payload as { error?: { code?: string; message?: string } }).error; fail(res, r.status, err?.code ?? 'KERNEL_ERROR', err?.message ?? 'خطای kernel'); return; }
      ok(res, r.payload);
    } catch (e) { kernelFail(res, e); }
  }));

  router.get('/shadow-report', (req: Request, res: Response) => {
    const since = typeof req.query.since === 'string' && /^\d{4}-\d{2}-\d{2}/.test(req.query.since) ? req.query.since : undefined;
    const min = Number(req.query.min);
    const report = shadowReportFromDisk({ since, minComparable: Number.isFinite(min) && min > 0 ? min : undefined });
    if (req.query.format === 'md') { res.type('text/markdown; charset=utf-8').send(shadowReportMarkdown(report)); return; }
    ok(res, report);
  });

  return router;
}
