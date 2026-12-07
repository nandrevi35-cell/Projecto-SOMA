/**
 * Historial de solicitudes de préstamo del panel de administración (Caja → Préstamos →
 * Solicitudes → Historial). Lógica pura sobre lo que devuelve `GET /loan-requests/group/:id/history`:
 * cifras del ciclo, barras por mes, filtros, línea de tiempo de cada solicitud y CSV.
 */
import { formatMemberName } from './memberName';
import { fromCents, toCents } from '@/utils/money';
import type { AdminLoanRequest, LoanRequestStatus } from './loanRequests';

export interface RequestNotice {
    kind: 'new' | 'rejected' | 'adjusted' | string;
    status: string;
    at: string;
}

export interface HistoryRequest extends AdminLoanRequest {
    loan_notified_at: string | null;
    loan_total: number | null;
    loan_paid: number | null;
    loan_overdue: number;
    loan_next_due: string | null;
    loan_installments: number;
    loan_settled: number;
    notices: RequestNotice[];
}

export type InquiryOutcome = 'replied' | 'already_pending' | 'repeated' | 'unknown_sender';

export interface LoanInquiry {
    id: string;
    user_id: string | null;
    outcome: InquiryOutcome;
    created_at: string;
    first_name: string | null;
    middle_name: string | null;
    last_name: string | null;
    second_last_name: string | null;
    delivery_status: string | null;
}

export interface LoanRequestHistory {
    requests: HistoryRequest[];
    inquiries: LoanInquiry[];
}

const ECUADOR_YMD = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' });
const ECUADOR_DATE = new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: 'short', year: 'numeric' });
const ECUADOR_DATE_TIME = new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

export const MONTH_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/** «YYYY-MM» del día de Ecuador. */
export function ecuadorMonthKey(value: string | Date): string {
    return ECUADOR_YMD.format(new Date(value)).slice(0, 7);
}

export const ecDate = (value: string | Date): string => ECUADOR_DATE.format(new Date(value));
export const ecDateTime = (value: string | Date): string => ECUADOR_DATE_TIME.format(new Date(value));

// Mismo formato que la bandeja y los mensajes: $1234.56.
export const money = (value: number | null | undefined): string => `$${fromCents(toCents(Number(value) || 0)).toFixed(2)}`;

export const months = (n: number | null | undefined): string => `${Number(n) || 0} ${Number(n) === 1 ? 'mes' : 'meses'}`;

export function memberName(row: Pick<AdminLoanRequest, 'first_name' | 'middle_name' | 'last_name' | 'second_last_name'>): string {
    return formatMemberName(row) || 'Socio sin nombre';
}

// ── Cifras ───────────────────────────────────────────────────────────────

export interface HistoryStats {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    cancelled: number;
    /** Aprobadas sobre las que la administración decidió (aprobadas + rechazadas), 0–1; null sin decisiones. */
    approvalRate: number | null;
    requestedAmount: number;
    approvedAmount: number;
    /** Mediana de horas entre pedir y la respuesta de la administración; null sin respuestas. */
    medianResponseHours: number | null;
    /** Préstamos creados desde solicitudes que hoy tienen cuotas vencidas. */
    loansWithOverdue: number;
    whatsappReplied: number;
    whatsappTotal: number;
}

export function historyStats(history: LoanRequestHistory): HistoryStats {
    const { requests, inquiries } = history;
    const count = (status: LoanRequestStatus) => requests.filter((r) => r.status === status).length;
    const approved = count('approved');
    const rejected = count('rejected');
    const sumCents = (values: number[]) => values.reduce((total, value) => total + toCents(value), 0);
    const hours = requests
        .filter((r) => (r.status === 'approved' || r.status === 'rejected') && r.resolved_at)
        .map((r) => (new Date(r.resolved_at as string).getTime() - new Date(r.created_at).getTime()) / 3_600_000)
        .filter((h) => Number.isFinite(h) && h >= 0)
        .sort((a, b) => a - b);
    const median = hours.length === 0 ? null
        : hours.length % 2 ? hours[(hours.length - 1) / 2]
            : (hours[hours.length / 2 - 1] + hours[hours.length / 2]) / 2;
    return {
        total: requests.length,
        pending: count('pending'),
        approved,
        rejected,
        cancelled: count('cancelled'),
        approvalRate: approved + rejected === 0 ? null : approved / (approved + rejected),
        requestedAmount: fromCents(sumCents(requests.map((r) => Number(r.amount) || 0))),
        approvedAmount: fromCents(sumCents(requests.filter((r) => r.status === 'approved').map((r) => Number(r.approved_amount ?? r.amount) || 0))),
        medianResponseHours: median,
        loansWithOverdue: requests.filter((r) => r.status === 'approved' && r.loan_id && r.loan_overdue > 0).length,
        whatsappReplied: inquiries.filter((i) => i.outcome === 'replied' || i.outcome === 'already_pending').length,
        whatsappTotal: inquiries.filter((i) => i.outcome !== 'unknown_sender').length,
    };
}

/** «3 h», «1 día y 4 h», «5 días»: cuánto tardó la respuesta. */
export function durationLabel(hours: number | null): string {
    if (hours === null) return '—';
    if (hours < 1) return 'menos de 1 h';
    if (hours < 24) return `${Math.round(hours)} h`;
    const days = Math.floor(hours / 24);
    const rest = Math.round(hours - days * 24);
    const dayText = `${days} ${days === 1 ? 'día' : 'días'}`;
    return rest && days < 3 ? `${dayText} y ${rest} h` : dayText;
}

// ── Barras por mes ───────────────────────────────────────────────────────

export interface MonthBar {
    key: string;          // YYYY-MM
    label: string;        // Ene, Feb…
    approved: number;
    rejected: number;
    cancelled: number;
    pending: number;
    whatsapp: number;
    total: number;
}

/** Solicitudes de cada mes del ciclo (Ene–Dic), por cómo terminaron, y pedidos por WhatsApp. */
export function monthlyBars(history: LoanRequestHistory, cycleYear: number): MonthBar[] {
    const bars = MONTH_SHORT.map((label, index) => ({
        key: `${cycleYear}-${String(index + 1).padStart(2, '0')}`,
        label, approved: 0, rejected: 0, cancelled: 0, pending: 0, whatsapp: 0, total: 0,
    }));
    const byKey = new Map(bars.map((bar) => [bar.key, bar]));
    for (const r of history.requests) {
        const bar = byKey.get(ecuadorMonthKey(r.created_at));
        if (!bar) continue;
        bar[r.status] += 1;
        bar.total += 1;
    }
    for (const inquiry of history.inquiries) {
        if (inquiry.outcome === 'unknown_sender') continue;
        const bar = byKey.get(ecuadorMonthKey(inquiry.created_at));
        if (bar) bar.whatsapp += 1;
    }
    return bars;
}

// ── Filtros ──────────────────────────────────────────────────────────────

export type StatusFilter = 'all' | LoanRequestStatus;

const plain = (text: string): string => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function filterHistory(requests: HistoryRequest[], filter: { status: StatusFilter; query: string; month: string | null }): HistoryRequest[] {
    const words = plain(filter.query.trim()).split(/\s+/).filter(Boolean);
    return requests.filter((r) => {
        if (filter.status !== 'all' && r.status !== filter.status) return false;
        if (filter.month && ecuadorMonthKey(r.created_at) !== filter.month) return false;
        if (!words.length) return true;
        const haystack = plain(`${memberName(r)} ${r.reason ?? ''} ${r.resolution_note ?? ''}`);
        return words.every((word) => haystack.includes(word));
    });
}

// ── Préstamo que salió de la solicitud ───────────────────────────────────

export type LoanHealth = 'paid' | 'on_track' | 'overdue' | 'voided' | 'none';

export interface LoanProgress {
    health: LoanHealth;
    label: string;
    /** 0–1 de lo pagado del préstamo (capital + interés, sin multas). */
    ratio: number;
    paid: number;
    total: number;
}

export function loanProgress(r: HistoryRequest): LoanProgress {
    if (r.status !== 'approved') return { health: 'none', label: '', ratio: 0, paid: 0, total: 0 };
    if (!r.loan_id) return { health: 'voided', label: 'El préstamo se eliminó después', ratio: 0, paid: 0, total: 0 };
    const total = Number(r.loan_total) || 0;
    const paid = Math.min(Number(r.loan_paid) || 0, total);
    const ratio = total > 0 ? paid / total : 0;
    if (total > 0 && toCents(paid) >= toCents(total)) return { health: 'paid', label: 'Pagado completo', ratio: 1, paid, total };
    if (r.loan_overdue > 0) {
        return { health: 'overdue', label: `${r.loan_overdue} ${r.loan_overdue === 1 ? 'cuota vencida' : 'cuotas vencidas'}`, ratio, paid, total };
    }
    return {
        health: 'on_track',
        label: r.loan_next_due ? `Al día · próxima cuota ${ecDate(r.loan_next_due)}` : 'Al día',
        ratio, paid, total,
    };
}

// ── Línea de tiempo ──────────────────────────────────────────────────────

export type StepTone = 'neutral' | 'good' | 'bad' | 'muted' | 'waiting';

export interface TimelineStep {
    key: string;
    title: string;
    at: string | null;
    detail: string | null;
    tone: StepTone;
}

const DELIVERY: Record<string, string> = {
    queued: 'en cola', processing: 'enviándose', retry: 'reintentando', review: 'no se pudo enviar',
    accepted: 'enviado', sent: 'enviado', delivered: 'entregado', read: 'leído', failed: 'no se pudo enviar',
};
export const deliveryLabel = (status: string | null | undefined): string => DELIVERY[String(status)] ?? 'sin envío';

/** Qué pasó con una solicitud, en orden, contado para la administración. */
export function requestTimeline(r: HistoryRequest): TimelineStep[] {
    const notice = (kind: string) => r.notices.find((n) => n.kind === kind);
    const steps: TimelineStep[] = [{
        key: 'created',
        title: `Pidió ${money(r.amount)} a ${months(r.term_months)}`,
        at: r.created_at,
        detail: r.reason ? `«${r.reason}»` : `Tasa vigente al pedir: ${Number(r.interest_rate) || 0}% mensual`,
        tone: 'neutral',
    }];
    const adminNotice = notice('new');
    if (adminNotice) {
        steps.push({ key: 'admin-notice', title: 'Aviso a la administración por WhatsApp', at: adminNotice.at, detail: deliveryLabel(adminNotice.status), tone: 'muted' });
    }
    if (r.status === 'pending') {
        steps.push({ key: 'waiting', title: 'Esperando tu respuesta', at: null, detail: null, tone: 'waiting' });
        return steps;
    }
    if (r.status === 'cancelled') {
        steps.push({ key: 'cancelled', title: 'El socio la canceló', at: r.resolved_at, detail: null, tone: 'muted' });
        return steps;
    }
    if (r.status === 'rejected') {
        const sent = notice('rejected');
        steps.push({ key: 'rejected', title: 'Rechazada', at: r.resolved_at, detail: r.resolution_note ? `Motivo: ${r.resolution_note}` : null, tone: 'bad' });
        if (sent) steps.push({ key: 'rejected-notice', title: 'Se le avisó el motivo por WhatsApp', at: sent.at, detail: deliveryLabel(sent.status), tone: 'muted' });
        return steps;
    }
    const adjusted = Number(r.approved_amount) !== Number(r.amount) || Number(r.approved_term_months) !== Number(r.term_months);
    steps.push({
        key: 'approved',
        title: adjusted ? `Aprobada con cambios: ${money(r.approved_amount)} a ${months(r.approved_term_months)}` : 'Aprobada tal como la pidió',
        at: r.resolved_at,
        detail: r.resolution_note ? `Nota: ${r.resolution_note}` : null,
        tone: 'good',
    });
    const adjustedNotice = notice('adjusted');
    if (adjustedNotice) steps.push({ key: 'adjusted-notice', title: 'Se le explicaron los cambios por WhatsApp', at: adjustedNotice.at, detail: deliveryLabel(adjustedNotice.status), tone: 'muted' });
    if (r.loan_notified_at) steps.push({ key: 'plan', title: 'Recibió su plan de pago por WhatsApp', at: r.loan_notified_at, detail: null, tone: 'muted' });
    const progress = loanProgress(r);
    if (progress.health === 'voided') {
        steps.push({ key: 'loan', title: progress.label, at: null, detail: null, tone: 'bad' });
    } else if (progress.health !== 'none') {
        steps.push({
            key: 'loan',
            title: `Préstamo: ${r.loan_settled} de ${r.loan_installments} cuotas pagadas`,
            at: null,
            detail: `${money(progress.paid)} de ${money(progress.total)} · ${progress.label}`,
            tone: progress.health === 'overdue' ? 'bad' : 'good',
        });
    }
    return steps;
}

// ── Pedidos por WhatsApp ─────────────────────────────────────────────────

export const INQUIRY_OUTCOME: Record<InquiryOutcome, string> = {
    replied: 'Se le envió el enlace y el video',
    already_pending: 'Se le recordó su solicitud en revisión',
    repeated: 'Volvió a escribir (ya tenía la respuesta)',
    unknown_sender: 'Número que no es de un socio',
};

// ── CSV ──────────────────────────────────────────────────────────────────

const STATUS_LABEL: Record<LoanRequestStatus, string> = {
    pending: 'Pendiente', approved: 'Aprobada', rejected: 'Rechazada', cancelled: 'Cancelada por el socio',
};

/** Celda segura para hojas de cálculo: comillas escapadas y sin fórmulas (=, +, -, @). */
export function csvCell(value: unknown): string {
    let text = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function historyCsv(requests: HistoryRequest[]): string {
    const header = ['Fecha', 'Socio', 'Monto pedido', 'Meses pedidos', 'Motivo', 'Estado', 'Monto aprobado', 'Meses aprobados',
        'Respuesta', 'Nota o motivo', 'Pagado del préstamo', 'Total del préstamo', 'Cuotas vencidas'];
    const amount = (value: number | null) => (value === null || value === undefined ? '' : fromCents(toCents(Number(value))).toFixed(2));
    const rows = requests.map((r) => [
        ECUADOR_YMD.format(new Date(r.created_at)),
        memberName(r),
        amount(r.amount),
        r.term_months,
        r.reason ?? '',
        STATUS_LABEL[r.status],
        r.status === 'approved' ? amount(r.approved_amount) : '',
        r.status === 'approved' ? r.approved_term_months ?? '' : '',
        r.resolved_at ? ECUADOR_YMD.format(new Date(r.resolved_at)) : '',
        r.resolution_note ?? '',
        r.status === 'approved' && r.loan_id ? amount(r.loan_paid) : '',
        r.status === 'approved' && r.loan_id ? amount(r.loan_total) : '',
        r.status === 'approved' && r.loan_id ? r.loan_overdue : '',
    ]);
    // BOM para que Excel abra bien las tildes.
    return '﻿' + [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}
