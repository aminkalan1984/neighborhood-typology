// ============================================================
// قرارداد پاسخ موتور Q/T/R هسته (kernel/engine/qtr_typology.py)
// ------------------------------------------------------------
// فقط «شکل» داده را مدل می‌کند؛ هیچ محاسبه‌ای در TypeScript انجام نمی‌شود.
// مرجع: POST /v1/qtr/assess در kernel/service/kernel_service.py
// ============================================================
import type { KernelStatus } from './kernelTypes';

export type QtrKey = 'K' | 'Q' | 'T' | 'R';
export type KtrTypeValue = 'A' | 'B' | 'C' | 'D' | 'E';

/** همان شکل engine.provenance.Result.as_dict() */
export interface KernelResult<V = number | string | null> {
  name: string;
  value: V | null;
  status: KernelStatus;
  formula_id: string;
  inputs: string[];
  sources: string[];
  versions: Record<string, string>;
  note: string;
}

/** ورودی هر اندازه‌گیری؛ value همیشه امتیاز استانداردشدهٔ ۰..۱۰۰ و «بالاتر = بهتر» است */
export interface KernelMeasurementIn {
  indicator_code: string;
  value: number | null;
  status: KernelStatus;
  is_proxy?: boolean;
  missing_reason?: string;
}

export interface KernelQtrAssessRequest {
  measurements: KernelMeasurementIn[];
  /** کد شاخص → گروه → امتیاز ۰..۱۰۰ */
  groups?: Record<string, Record<string, number>>;
  /** کد شاخص → گروه → اندازهٔ نمونه */
  group_n?: Record<string, Record<string, number>>;
  safeguard_inputs?: {
    si?: { before?: number; retained?: number };
    gi?: { women?: number; men?: number; co_reads?: Record<string, unknown> };
    iri?: { internal?: number; total?: number };
  };
  learning?: Record<string, { S?: number; I?: number; F?: number; A?: number; M?: number }>;
  problem_series?: Array<[string, number, number]>;
}

export interface KernelChainProfile {
  stages: Record<'C' | 'A' | 'U' | 'E' | 'O', KernelResult<number>>;
  gaps: Record<'G_CA' | 'G_AU' | 'G_UE' | 'G_EO', KernelResult<number>>;
  bottleneck: {
    status: string;
    primary_bottleneck: null | { type: 'base_deficiency' | 'chain_gap'; stage?: string; gap?: string; from?: string; to?: string; value: number; stage_name?: string; rule: string };
    base_deficiency: { flagged: boolean; value?: number | null; threshold?: number; note?: string; reason?: string };
    needed_data?: string[];
    note?: string;
    [k: string]: unknown;
  };
}

export interface KernelQtrAssess {
  K: KernelResult<number>;
  Q: KernelResult<number>;
  T: KernelResult<number>;
  R: KernelResult<number>;
  ktr_type: KernelResult<KtrTypeValue>;
  capitals: Record<string, KernelResult<number>>;
  capitals_for_K: Record<string, KernelResult<number>>;
  bands: Record<QtrKey, string | null>;
  levels: Record<QtrKey, 'low' | 'medium' | 'high' | null>;
  chain: KernelChainProfile;
  equity?: Record<string, KernelResult<number>>;
  safeguards: { SI: KernelResult<number>; GI: KernelResult<number>; IRI: KernelResult<number> };
  learning?: Record<string, KernelResult<string>>;
  problem_balance: KernelResult<{ D: number; dD: number | null; period: string }>;
  /** هشدارهای قاعدهمحور kernel روی خروجیهای خودش (QTREngine.alerts) */
  alerts?: KernelAlert[];
  versions: Record<string, string>;
  computed_at?: string;
}

export interface KernelAlert {
  code: 'SI_STOP' | 'GI_LOW' | 'GI_CO_READS' | 'LEARNING_GATE' | 'PROBLEM_IMBALANCE' | 'K_PARTIAL' | 'TYPE_PARTIAL' | string;
  severity: 'stop' | 'warn' | 'info';
  message_fa: string;
  source: string;
}

export interface KernelNoHarmInput {
  id: string;
  capital_deltas?: Record<string, number | null>;
  si_forecast?: number | null;
  /** SI سنجیدهٔ همین مداخله از پایش (qtrMonitoring)؛ بر پیشبینی مقدم است */
  si_observed?: number | null;
  affordability_delta?: number | null;
  displacement_risk?: boolean | null;
  has_baseline?: boolean | null;
  has_owner?: boolean | null;
  is_major_physical?: boolean | null;
  has_social_impact_assessment?: boolean | null;
}

export interface KernelNoHarmResult {
  intervention_id: string | null;
  status: 'PASS' | 'REVIEW' | 'REJECT';
  rules: Array<{ id: 'F1' | 'F2' | 'F3' | 'F4' | 'F5'; name_fa: string; status: 'PASS' | 'REVIEW' | 'REJECT'; reason: string }>;
  reasons: string[];
  version: string;
}
