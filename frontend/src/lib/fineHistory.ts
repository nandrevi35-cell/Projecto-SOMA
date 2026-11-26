import { calculateFineFromDays, getFineConfig } from '@/utils/financialUtils';
import type { ReportCharge, ReportLoan, ReportPayment } from './memberReport';

const money = (value: number) => new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(value);

export const chargeName = (type: string): string => ({
  fee: 'Cuota de ahorro', agasajo: 'Agasajo', adminFee: 'Administración', admin_fee: 'Administración',
  loan_capital: 'Capital de préstamo', loan_interest: 'Interés de préstamo', loan_payment: 'Cuota de préstamo',
  fine: 'Multa', extra_activity: 'Actividad adicional', extra_savings: 'Ahorro extra',
} as Record<string, string>)[type] || 'Otro cargo';

export function periodName(period: string | null | undefined): string | null {
  if (!period || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return null;
  const months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return `${months[Number(period.slice(5)) - 1]} de ${period.slice(0, 4)}`;
}

// Los dos valores son fechas contables de PostgreSQL: comparar solo el día evita
// cambios de huso horario del navegador para pagos y vencimientos históricos.
export function calendarDaysLate(due: string | null | undefined, settled: string | null | undefined): number | null {
  if (!due || !settled) return null;
  const parse = (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : NaN;
  };
  const start = parse(due);
  const end = parse(settled);
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, Math.round((end - start) / 86400000)) : null;
}

export function readableChargeNote(note: string | null | undefined): string | null {
  if (!note) return null;
  const installment = /(?:Interés|Capital|Cuota)\s+(\d+)\/(\d+)/i.exec(note);
  if (installment) return `Cuota ${installment[1]} de ${installment[2]} del préstamo`;
  // Los UUID de préstamos son referencias internas y no explican la multa.
  const cleaned = note.replace(/\s*[-–]\s*Préstamo\s+[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '').trim();
  return cleaned && !/[0-9a-f]{8}-[0-9a-f-]{27,}/i.test(cleaned) ? cleaned : null;
}

export function legacyFineOrigin(note: string | null | undefined): { type: string; period: string | null } | null {
  const match = /Multa congelada al pagar cargo vencido\s*\(([a-z_]+),\s*(\d{4}-\d{2})?\)/i.exec(note || '');
  return match ? { type: match[1], period: match[2] || null } : null;
}

export interface StoredFineAssessment {
  base: number;
  days: number;
  fineType: string;
  rule: Record<string, unknown>;
  calculatedTotal: number;
  alreadyPaid: number;
  outstanding: number;
  paidNow: number;
  frozenNow: number;
  sourceType: string;
  sourceAmount: number;
  sourceDueDate: string;
  sourcePeriod: string | null;
  asOf: string;
  frozenPeriod?: string;
}

export function storedFineAssessment(payment: ReportPayment): StoredFineAssessment | null {
  try {
    const raw = JSON.parse(payment.voucher_notes || '{}')?.fineAssessments?.[payment.charge_id];
    if (!raw || typeof raw !== 'object' || !['fixed', 'percentage_fixed', 'daily_simple', 'step_cumulative'].includes(raw.fineType) || !raw.rule || typeof raw.rule !== 'object' || !Number.isFinite(Number(raw.base)) || !Number.isFinite(Number(raw.days)) || !Number.isFinite(Number(raw.calculatedTotal)) || !Number.isFinite(Number(raw.paidNow)) || !Number.isFinite(Number(raw.frozenNow)) || typeof raw.sourceType !== 'string' || typeof raw.asOf !== 'string') return null;
    return raw as StoredFineAssessment;
  } catch {
    return null;
  }
}

export function storedFineRule(audit: StoredFineAssessment): string | null {
  const rate = (value: unknown) => `${Number(value || 0)} %`;
  const config = audit.rule || {};
  switch (audit.fineType) {
    case 'fixed': return `Monto fijo: ${money(Number(config.fineAmount || 0))}`;
    case 'percentage_fixed': return `${money(audit.base)} × ${rate(config.finePercentage)}`;
    case 'daily_simple': return `${money(audit.base)} × ${rate(config.fineDailyPercentage)} diario × ${audit.days} días`;
    case 'step_cumulative': return `${money(audit.base)} × ${rate(config.fineInitialPercentage)} inicial + ${money(audit.base)} × ${rate(config.fineDailyPercentageStep)} diario × ${Math.max(0, audit.days - 1)} días`;
    default: return null;
  }
}

export function currentFineReconstruction({
  charge, loans, groupConfig, asOf, recorded,
}: { charge: Pick<ReportCharge, 'type' | 'amount' | 'loan_id' | 'due_date' | 'rules_config'>; loans: ReportLoan[]; groupConfig?: Record<string, unknown> | null; asOf: string | null | undefined; recorded: number }) {
  const days = calendarDaysLate(charge.due_date, asOf);
  if (days === null || !groupConfig || days === 0) return null;
  const config = getFineConfig(charge.type, charge.rules_config ?? groupConfig);
  if (!config.fineType || config.fineType === 'none') return null;
  let base = Number(charge.amount);
  if (charge.type === 'loan_payment') {
    const loan = loans.find(item => item.id === charge.loan_id);
    if (!loan) return null;
    base = Number(loan.amount) * Number(loan.interest_rate) / 100;
  }
  if (!Number.isFinite(base) || base <= 0) return null;
  const expected = Math.round(calculateFineFromDays(base, days, config) * 100) / 100;
  if (!Number.isFinite(expected) || Math.abs(expected - recorded) > 0.009) return null;
  const number = (value: unknown) => Number(value || 0);
  const rate = (value: unknown) => `${number(value)} %`;
  let rule: string;
  switch (config.fineType) {
    case 'fixed': rule = `Monto fijo configurado: ${money(number(config.fineAmount))}`; break;
    case 'percentage_fixed': rule = `${money(base)} × ${rate(config.finePercentage)}`; break;
    case 'daily_simple': rule = `${money(base)} × ${rate(config.fineDailyPercentage)} diario × ${days} días`; break;
    case 'step_cumulative': rule = `${money(base)} × ${rate(config.fineInitialPercentage)} inicial + ${money(base)} × ${rate(config.fineDailyPercentageStep)} diario × ${Math.max(0, days - 1)} días`; break;
    default: return null;
  }
  return { base, days, rule, expected };
}
