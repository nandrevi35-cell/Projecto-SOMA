// Meses con atraso (docs/meses-fallados.md): tipos de la respuesta del backend y la geometría
// de la franja de 12 meses. El cálculo de qué mes es "fallado" vive SOLO en el backend.

export interface FailedItem { type: string; amount: number; dueDate: string; paidAt: string | null; daysLate: number }
export interface FailedMonth { period: string; items: FailedItem[] }
export interface MemberFailures {
  count: number;
  limit: number;
  months: FailedMonth[];
  toSuspend: boolean;
  lastWarning: boolean;
}
export interface MemberFailureView extends MemberFailures { userId: string; firstName: string; lastName: string; /** «Apellidos - Nombres». */ fullName?: string; status: string }
export interface GroupFailures { groupId: string; year: number; limit: number; members: MemberFailureView[] }

export const MONTH_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
export const MONTH_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const CONCEPT_LABEL: Record<string, string> = {
  fee: 'Cuota mensual',
  loan_capital: 'Préstamo (lo prestado)',
  loan_interest: 'Préstamo (interés)',
  loan_payment: 'Cuota de préstamo',
};

/** Las 12 casillas del año: cuál fue un mes con atraso y en qué orden (1.º, 2.º…). */
export function monthStrip(year: number, months: FailedMonth[]): { period: string; label: string; failed: boolean; order: number | null }[] {
  const order = new Map(months.map((m, i) => [m.period, i + 1]));
  return MONTH_SHORT.map((label, i) => {
    const period = `${year}-${String(i + 1).padStart(2, '0')}`;
    return { period, label, failed: order.has(period), order: order.get(period) ?? null };
  });
}

/** Texto corto del estado: "2 de 3", "Para suspender", "Sin atrasos". */
export function failureBadge(view: Pick<MemberFailures, 'count' | 'limit' | 'toSuspend'>): string {
  if (view.toSuspend) return 'Para suspender';
  if (!view.count) return 'Sin atrasos';
  return view.limit ? `${view.count} de ${view.limit}` : `${view.count} ${view.count === 1 ? 'mes' : 'meses'}`;
}
