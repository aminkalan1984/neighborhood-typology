/**
 * کلاینت API «تحلیل فقط با نام محله» (ARA-NB-2.0)
 * هیچ شاخصی در مرورگر ساخته نمی‌شود؛ همهٔ شواهد در سرور با منبع، تاریخ و پایایی تولید می‌شوند.
 */
import type { CapitalKey, DecisionCard } from './types';
import { apiUrl } from './realDataConnectors';

export type PublicationLevel = 'PUBLISHABLE' | 'PROVISIONAL' | 'EXPLORATORY' | 'INSUFFICIENT';

export interface NeighborhoodCandidate {
  neighborhoodId: string; nameFa: string; nameEn?: string | null; cityFa: string; districtFa?: string | null; provinceFa: string;
  centroid: { lat: number; lng: number }; boundaryTier: string; boundaryIsProxy: boolean; areaKm2: number; confidence?: number;
}

export interface MissingDataItem {
  code: string; name: string; capital: CapitalKey; reason: string; nextAction: string; owner: string; template?: string;
}

export interface DecisionCardV2Indicator {
  code: string; name: string; capital: CapitalKey; raw: number | null; unit: string; score: number | null; percentile: number | null;
  reliability: number; tier: string; channel: string; source: string; observedAt: string | null; method: string; scoringMethod: string;
  conflict: boolean; missingReason?: string; nextAction?: string; notes?: string[];
}

// ---------- لایه‌های محله‌ای تهران (روشنایی، استطاعت مسکن، اشتغال پایدار، تحصیلات) ----------
export type LayerKey = 'lighting' | 'housing' | 'employment' | 'education';
export interface LayerMeasure { key: LayerKey; title: string; value: number | null; unit: string; percentileInTehran: number | null; band: string | null; quality: string | null; level: 'neighborhood' | 'district'; observedAt: string; note?: string; extra: Array<{ label: string; value: string }> }
export interface LayerFinding { id: string; layer: LayerKey; severity: 'high' | 'medium' | 'low' | 'info'; title: string; evidence: string[]; capital: CapitalKey; indicator?: string; friction?: string[]; confidence: 'high' | 'medium' | 'low'; corroboration?: string[] }
export interface LayerPrescription {
  libraryId: string; name: string; owner: string; costBnRial: number | null; months: number | null; capital: CapitalKey; transition: [string, string]; findingIds: string[];
  rationale: string; steps: string[]; prerequisite?: string; kpi: string; spatialTargets?: Array<{ name: string; lengthKm: number | null; lat: number | null; lng: number | null; mapUrl: string | null }>;
  alignedWithBottleneck?: boolean; priority: number;
}
export interface HypothesisTest { frictionType: string; test: string; result: 'supports' | 'contradicts' | 'neutral'; detail: string }
export interface NeighborhoodLayersAssessment { version: string; rules: string; neighborhoodId: string; measures: LayerMeasure[]; findings: LayerFinding[]; prescriptions: LayerPrescription[]; hypothesisTests: HypothesisTest[]; caveats: string[] }

export interface DecisionCardV2 {
  schema: 'ara.decision-card.v2';
  generatedAt: string;
  publication: { level: PublicationLevel; reasons: string[] };
  neighborhood: NeighborhoodCandidate & { boundaryVersion: string; boundaryHash: string; boundarySource: string };
  context: { areaKm2: number; population: number | null; populationSource: string; populationYear: number | null; populationTier: string; density: number | null; gridWeighting: string; warnings: string[] };
  coverage: { total: number; scored: number; reliable: number; usable: number; proxyShare: number; byCapital: Record<CapitalKey, { scored: number; reliable: number; level: PublicationLevel }> };
  capitals: Array<{ capital: CapitalKey; level: PublicationLevel; score: number | null; indicatorsUsed: string[] }>;
  indicators: DecisionCardV2Indicator[];
  abstentions: Array<{ section: string; reason: string }>;
  engine: null | { runId: string; diagnosticType: string | null; causalLevel: string; finalStatement: string; equityDataStatus: string; qualityVerdict: NullableTriad; bottleneck: DecisionCard['bottleneck']; interventions: Array<DecisionCard['interventions'][number] & { noHarm?: NoHarmSummary }>; hypotheses?: Array<DecisionCard['hypotheses'][number] & { layerTests?: HypothesisTest[] }>; qtrSource?: QtrSourceMode; kernelQtr?: QtrCardBlock | null };
  /** نتیجهٔ هستهٔ محاسبات (kernel) — در هر سه حالت shadow/kernel/legacy وجودش اختیاری است */
  qtr?: QtrCardBlock | null;
  dataVintage: { oldest: string | null; newest: string | null; staleIndicators: string[] };
  benchmarks: Array<{ code: string; level: 'city'; value: number; source: string }>;
  whatWouldChangeThis: MissingDataItem[];
  survey: { nAccepted: number; adequacy: string; alpha: number | null; marginOfError: number | null; weighting: string } | null;
  fieldAudit: { points: number; kappa: number | null; adequacy: string } | null;
  localRegister?: { records: number; indicators: string[]; networkActors: number } | null;
  localLayers?: NeighborhoodLayersAssessment | null;
  anomalies: Array<{ code: string; previousMean: number; current: number; z: number }>;
  reproducibilityKey: Record<string, string>;
  fingerprint: string;
}

// ---------- Q/T/R هستهٔ محاسبات (هم‌شکل server/qtrBridge.ts::QtrBridgeResult) ----------
export type QtrSourceMode = 'kernel' | 'shadow' | 'legacy';
export interface NullableTriad { Q: number | null; T: number | null; R: number | null }
export interface NoHarmSummary { status: 'PASS' | 'REVIEW' | 'REJECT'; reasons: string[] }
export interface QtrCardBlock {
  source: QtrSourceMode;
  available: boolean;
  triad: NullableTriad;
  K: number | null;
  kPartial: boolean;
  kMissingCapitals: string[];
  status: Record<'K' | 'Q' | 'T' | 'R' | 'ktr_type', string>;
  notes: Record<'K' | 'Q' | 'T' | 'R' | 'ktr_type', string>;
  bands: Record<'K' | 'Q' | 'T' | 'R', string | null>;
  diagnosticType: string | null;
  typeEstimated: boolean;
  capitals: Record<string, { score: number | null; status: string; note: string }>;
  bottleneck: { status: string; primary_bottleneck: null | { type: string; stage?: string; gap?: string; from?: string; to?: string; value: number; stage_name?: string; rule: string }; note?: string; needed_data?: string[] } | null;
  safeguards: Record<'SI' | 'GI' | 'IRI', { value: number | null; status: string; note: string }>;
  learning?: Record<string, { gate: string | null; status: string; note: string }>;
  problemBalance?: { D: number | null; dD: number | null; period: string | null; status: string; note: string };
  alerts?: Array<{ code: string; severity: 'stop' | 'warn' | 'info'; message_fa: string; source: string }>;
  abstentions: Array<{ section: string; reason: string }>;
  versions: Record<string, string>;
  error?: string;
  /** فقط در حالت shadow: آیا تیپ TS با تیپ kernel یکی نیست؟ */
  shadowTypeMismatch?: boolean;
}

export type AnalyzeByNameResponse =
  | { status: 'NEEDS_DISAMBIGUATION'; query: string; candidates: NeighborhoodCandidate[]; reason?: string }
  | { status: PublicationLevel; card: DecisionCardV2; engineCard: DecisionCard | null };

export class NeighborhoodApiError extends Error {
  constructor(message: string, public status = 0, public code = 'ERROR') { super(message); this.name = 'NeighborhoodApiError'; }
}

async function call<T>(path: string, init?: RequestInit, timeoutMs = 180_000): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), { ...init, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(init?.headers ?? {}) }, signal: init?.signal ?? AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new NeighborhoodApiError('سرویس تحلیل محله در دسترس نیست.');
  }
  const payload = await response.json().catch(() => null) as { success?: boolean; data?: T; error?: { code?: string; message?: string } } | null;
  if (!response.ok || !payload?.success) {
    throw new NeighborhoodApiError(payload?.error?.message ?? `درخواست با کد ${response.status} ناموفق بود.`, response.status, payload?.error?.code ?? 'HTTP_ERROR');
  }
  return payload.data as T;
}

export function resolveNeighborhoodName(name: string, city?: string) {
  const q = new URLSearchParams({ name });
  if (city) q.set('city', city);
  return call<{ query: string; requiresUserChoice: boolean; reason?: string; best: NeighborhoodCandidate | null; candidates: NeighborhoodCandidate[] }>(`/api/decision-support/neighborhoods/resolve?${q}`, undefined, 15_000);
}

export function analyzeNeighborhoodByName(input: { name?: string; city?: string; neighborhoodId?: string; purpose?: 'baseline' | 'monitoring' | 'intervention_priority' }, signal?: AbortSignal) {
  return call<AnalyzeByNameResponse>('/api/decision-support/neighborhoods/analyze', { method: 'POST', body: JSON.stringify(input), signal });
}

export function templateUrl(name: string): string {
  return apiUrl(`/api/decision-support/ingestion/templates/${encodeURIComponent(name)}`);
}

export const LEVEL_FA: Record<PublicationLevel, { label: string; tone: string; description: string }> = {
  PUBLISHABLE: { label: 'قابل انتشار', tone: 'emerald', description: 'شواهد کافی و پایا؛ قابل استفاده در تصمیم رسمی.' },
  PROVISIONAL: { label: 'موقت', tone: 'amber', description: 'قابل استفاده با احتیاط؛ برخی بخش‌ها به دادهٔ رسمی نیاز دارند.' },
  EXPLORATORY: { label: 'اکتشافی', tone: 'orange', description: 'فقط برای گفت‌وگو و برنامه‌ریزی گردآوری داده؛ مبنای تصمیم نیست.' },
  INSUFFICIENT: { label: 'شواهد ناکافی', tone: 'rose', description: 'سامانه از صدور حکم خودداری کرد؛ فهرست دادهٔ لازم را ببینید.' },
};

