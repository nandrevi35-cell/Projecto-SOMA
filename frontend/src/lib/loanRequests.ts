/**
 * Solicitudes de préstamo (docs/solicitudes-de-prestamo.md): tipos de lo que devuelve el
 * backend (`/loan-requests/...`) y los textos de estado que ven el socio y la administración.
 */
export type LoanRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface LoanRequestRecord {
    id: string;
    amount: number;
    term_months: number;
    interest_rate: number;
    reason: string | null;
    status: LoanRequestStatus;
    approved_amount: number | null;
    approved_term_months: number | null;
    resolution_note: string | null;
    resolved_at: string | null;
    loan_id: string | null;
    created_at: string;
}

/** Fila de la bandeja de la administración: la solicitud más el nombre del socio. */
export interface AdminLoanRequest extends LoanRequestRecord {
    user_id: string;
    resolved_by: string | null;
    first_name: string | null;
    middle_name: string | null;
    last_name: string | null;
    second_last_name: string | null;
    member_status: string | null;
}

export interface LoanRequestEligibility {
    canRequest: boolean;
    reason: string | null;
    minAmount: number;
    maxAmount: number;   // 0 = sin límite
    maxTerm: number;
    interestRate: number;
    paymentDay: number;
    firstPeriod: string;
    cycleYear: number;
}

export interface MemberLoanRequests {
    groupId: string;
    requests: LoanRequestRecord[];
    eligibility: LoanRequestEligibility;
}

/** Lo que la bandeja necesita de modules_config (tasa y monto máximo de préstamos). */
export interface LoanGroupConfig {
    loans?: { interestRate?: number | string; maxAmount?: number | string } | null;
}

export type StatusTone = 'amber' | 'emerald' | 'rose' | 'slate';

export interface LoanRequestStatusView {
    label: string;
    tone: StatusTone;
    detail: string | null;
}

export function wasAdjusted(r: Pick<LoanRequestRecord, 'status' | 'amount' | 'term_months' | 'approved_amount' | 'approved_term_months'>): boolean {
    return r.status === 'approved'
        && (Number(r.approved_amount) !== Number(r.amount) || Number(r.approved_term_months) !== Number(r.term_months));
}

/**
 * Estado de una solicitud contado al socio. Los montos del préstamo aprobado no se repiten
 * aquí: viven en su tarjeta de "Mi préstamo" (cada número en un solo lugar).
 */
export function memberStatusView(r: LoanRequestRecord): LoanRequestStatusView {
    switch (r.status) {
        case 'pending':
            return { label: 'En revisión', tone: 'amber', detail: 'La administración todavía no responde. Te avisaremos por WhatsApp cuando lo haga.' };
        case 'approved':
            return {
                label: wasAdjusted(r) ? 'Aprobada con cambios' : 'Aprobada',
                tone: 'emerald',
                detail: r.loan_id
                    ? `${wasAdjusted(r) ? 'Se aprobó con otro monto o plazo. ' : ''}Tu plan de pago está en "Mi préstamo".`
                    : 'El préstamo se anuló después de aprobarse; consulta con la administración.',
            };
        case 'rejected':
            return { label: 'Rechazada', tone: 'rose', detail: r.resolution_note ? `Motivo: ${r.resolution_note}` : null };
        case 'cancelled':
            return { label: 'Cancelada', tone: 'slate', detail: 'La cancelaste tú.' };
    }
}

export const STATUS_TONE_CLASSES: Record<StatusTone, string> = {
    amber: 'text-amber-700 bg-amber-50 border-amber-200',
    emerald: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    rose: 'text-rose-700 bg-rose-50 border-rose-200',
    slate: 'text-slate-600 bg-slate-50 border-slate-200',
};

export const monthsLabel = (n: number): string => `${n} ${Number(n) === 1 ? 'mes' : 'meses'}`;

/** Fecha corta en hora de Ecuador (dd/mm/aaaa). */
let shortDateFormatter: Intl.DateTimeFormat | null = null;
export function ecShortDate(value: string | Date): string {
    shortDateFormatter ??= new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric' });
    return shortDateFormatter.format(new Date(value));
}
