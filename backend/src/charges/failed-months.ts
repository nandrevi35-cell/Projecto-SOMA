import { calculateDaysOverdue } from '../notifications/fine-utils';
import { roundMoney } from '../common/money';

/**
 * Meses fallados (normativa del grupo, docs/meses-fallados.md).
 *
 * Un mes queda FALLADO cuando alguna cuota o cuota de préstamo que vence en él no se pagó
 * completa hasta su fecha de vencimiento: se pagó después (aunque sea un día, con multa) o
 * todavía se debe y la fecha ya pasó. Varios atrasos en el mismo mes son UN fallo. Los meses
 * fallados se suman en todo el ciclo; al llegar al límite del grupo el socio queda "para
 * suspender" y la administración decide (nunca se suspende solo).
 *
 * Nada de esto se guarda: se recalcula siempre desde los cargos (fecha de vencimiento y
 * `paid_at`, la fecha del pago que cerró el cargo), así un pago registrado tarde con su
 * fecha real corrige el fallo solo.
 */

/** Conceptos que cuentan: la cuota de ahorro y las cuotas de préstamo. */
export const FAILED_MONTH_TYPES = ['fee', 'loan_capital', 'loan_interest', 'loan_payment'] as const;

/** Límite con que nacen los grupos desde 2027 (y el de la migración para los existentes). */
export const DEFAULT_FAILED_MONTHS_LIMIT = 3;
export const FAILED_MONTHS_FROM_YEAR = 2027;
export const MAX_FAILED_MONTHS_LIMIT = 12;

/** Marca de `consolidateLoanCapital`: ese capital no tiene vencimiento propio (como el agasajo). */
const CONSOLIDATED_MARK = 'Capital consolidado';

export interface FailureCharge {
  id?: string;
  type: string;
  period: string;
  amount: number | string;
  status: string;
  due_date: string | Date;
  paid_at?: string | Date | null;
  notes?: string | null;
  interest_waived?: boolean | null;
}

export interface FailedItem {
  type: string;
  amount: number;
  dueDate: string;
  /** Fecha en que se terminó de pagar; null si todavía se debe. */
  paidAt: string | null;
  daysLate: number;
}

export interface FailedMonth {
  period: string;
  items: FailedItem[];
}

const iso = (value: string | Date): string => new Date(value).toISOString();

/** ¿Este cargo cuenta para el control de meses fallados? */
export function countsForFailures(charge: FailureCharge): boolean {
  if (!(FAILED_MONTH_TYPES as readonly string[]).includes(charge.type)) return false;
  if (!(Number(charge.amount) > 0)) return false;
  if (charge.interest_waived) return false;
  if ((charge.notes || '').includes(CONSOLIDATED_MARK)) return false;
  return true;
}

/**
 * El atraso de un cargo, o null si se pagó a tiempo (o todavía no vence). Un cargo pagado
 * cuyo `paid_at` falta (registros muy viejos) se da por pagado a tiempo: sin la fecha no hay
 * cómo afirmar un fallo, y un fallo falso podría terminar en una suspensión.
 */
export function lateItem(charge: FailureCharge, now: Date): FailedItem | null {
  if (!countsForFailures(charge)) return null;
  const due = new Date(charge.due_date);
  if (charge.status === 'paid') {
    if (!charge.paid_at) return null;
    const daysLate = calculateDaysOverdue(due, new Date(charge.paid_at));
    return daysLate > 0
      ? { type: charge.type, amount: roundMoney(Number(charge.amount)), dueDate: iso(due), paidAt: iso(charge.paid_at), daysLate }
      : null;
  }
  const daysLate = calculateDaysOverdue(due, now);
  return daysLate > 0
    ? { type: charge.type, amount: roundMoney(Number(charge.amount)), dueDate: iso(due), paidAt: null, daysLate }
    : null;
}

/** Meses fallados de UN socio, en orden. */
export function failedMonths(charges: FailureCharge[], now: Date): FailedMonth[] {
  const byPeriod = new Map<string, FailedItem[]>();
  for (const charge of charges) {
    const item = lateItem(charge, now);
    if (!item) continue;
    const list = byPeriod.get(charge.period) || [];
    list.push(item);
    byPeriod.set(charge.period, list);
  }
  return [...byPeriod.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, items]) => ({ period, items: items.sort((a, b) => a.type.localeCompare(b.type)) }));
}

/** Límite efectivo: 0 (o vacío) = el control está apagado. */
export function failedMonthsLimit(value: unknown): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= MAX_FAILED_MONTHS_LIMIT ? n : 0;
}

export interface MemberFailures {
  count: number;
  limit: number;
  months: FailedMonth[];
  /** Llegó al límite y sigue activo: la administración debe revisar su suspensión. */
  toSuspend: boolean;
  /** Le queda un solo fallo antes del límite. */
  lastWarning: boolean;
}

export function summarizeFailures(months: FailedMonth[], limitValue: unknown, status: string): MemberFailures {
  const limit = failedMonthsLimit(limitValue);
  const count = months.length;
  const active = status !== 'suspended' && status !== 'settled';
  return {
    count,
    limit,
    months,
    toSuspend: limit > 0 && active && count >= limit,
    lastWarning: limit > 1 && active && count === limit - 1,
  };
}

/**
 * Meses cuyo fallo es reciente y merece aviso por WhatsApp: el primer atraso de ese mes venció
 * hace a lo sumo `windowDays`. Fallos más viejos (encender el control a mitad de año, o el
 * servidor caído un tiempo) se cuentan pero no se avisan de golpe.
 */
export function recentlyFailed(months: FailedMonth[], now: Date, windowDays = 31): FailedMonth[] {
  return months.filter((month) => {
    const firstDue = month.items.reduce((min, item) => (item.dueDate < min ? item.dueDate : min), month.items[0].dueDate);
    return calculateDaysOverdue(new Date(firstDue), now) <= windowDays;
  });
}
