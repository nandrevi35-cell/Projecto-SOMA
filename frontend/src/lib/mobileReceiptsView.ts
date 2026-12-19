// Comprobantes de WhatsApp para la app nativa (docs/app-nativa.md → «Comprobantes nativos»).
// Solo el administrador de SOMA (el backend lo exige en /receipt-review/pending). La app dibuja;
// el desenlace y la causa salen de lib/receiptOutcome.ts, lo mismo que «Revisar Pagos» en la web.
import { canRetryReceipt, outcomeOf, RECEIPT_CAUSE_LABELS, type ReceiptOutcomeInput, type ReceiptOutcomeTone } from './receiptOutcome';

export interface ReceiptRowInput extends ReceiptOutcomeInput {
    intake_id: string;
    phone: string | null;
    caption: string | null;
    mimetype: string | null;
    received_at: string;
    parsed_amount: string | number | null;
    parsed_date: string | null;
    parsed_bank_name: string | null;
    parsed_transaction_id: string | null;
    matched_user_id: string | null;
    matched_group_id: string | null;
    matched_full_name?: string | null;
    matched_group_name: string | null;
    auto_apply_reason?: string | null;
    diagnosis: { category: string; summary?: string; action?: string } | null;
}

export interface MobileReceipt {
    id: string;
    outcome: { label: string; tone: ReceiptOutcomeTone };
    open: boolean;
    receivedAt: string;
    amount: number | null;
    paidDay: string | null;
    bank: string | null;
    transactionId: string | null;
    caption: string | null;
    phoneEnd: string | null;
    member: { id: string; name: string } | null;
    group: { id: string; name: string; slug: string | null } | null;
    cause: string;
    summary: string | null;
    action: string | null;
    hasImage: boolean;
    canRetry: boolean;
    canDismiss: boolean;
    /** Hay un socio y un grupo claros: el pago se registra en su panel de pago. */
    canPay: boolean;
}

export interface MobileReceiptsView {
    counts: { open: number; unidentified: number; failures: number };
    open: MobileReceipt[];
    recent: MobileReceipt[];
}

const RECENT_LIMIT = 25;
const NO_PAY = new Set(['duplicate', 'not_incoming']);

export function buildReceiptsView(rows: ReceiptRowInput[], groups: Array<{ id: string; slug: string }>): MobileReceiptsView {
    const slugOf = new Map(groups.map((g) => [g.id, g.slug]));
    const receipts = rows.map((row): MobileReceipt => {
        const outcome = outcomeOf(row);
        const open = !row.voucher_id && !row.dismissed_at;
        const amount = row.parsed_amount == null || row.parsed_amount === '' ? null : Number(row.parsed_amount);
        const digits = (row.phone ?? '').replace(/\D/g, '');
        const group = row.matched_group_id
            ? { id: row.matched_group_id, name: row.matched_group_name ?? 'Grupo', slug: slugOf.get(row.matched_group_id) ?? null }
            : null;
        const member = row.matched_user_id && row.matched_full_name ? { id: row.matched_user_id, name: row.matched_full_name } : null;
        return {
            id: row.intake_id,
            outcome,
            open,
            receivedAt: row.received_at,
            amount: amount === null || Number.isNaN(amount) ? null : amount,
            paidDay: row.parsed_date ? String(row.parsed_date).slice(0, 10) : null,
            bank: row.parsed_bank_name,
            transactionId: row.parsed_transaction_id,
            caption: row.caption?.trim() || null,
            phoneEnd: digits.length >= 4 ? digits.slice(-4) : null,
            member,
            group,
            cause: RECEIPT_CAUSE_LABELS[row.diagnosis?.category ?? 'legacy'] ?? RECEIPT_CAUSE_LABELS.legacy,
            summary: row.diagnosis?.summary ?? null,
            action: row.diagnosis?.action ?? null,
            hasImage: (row.mimetype ?? '').startsWith('image/'),
            canRetry: canRetryReceipt(row),
            canDismiss: open,
            // Un duplicado o algo que no es un pago nunca ofrece registrar (se cobraría dos veces).
            canPay: open && row.phone_match_count === 1 && !!member && !!group?.slug && !NO_PAY.has(row.diagnosis?.category ?? ''),
        };
    });
    const open = receipts.filter((r) => r.open);
    return {
        counts: {
            open: open.length,
            unidentified: open.filter((r) => r.outcome.label === 'Sin identificar').length,
            failures: open.filter((r) => r.outcome.label === 'Fallo técnico').length,
        },
        open,
        recent: receipts.filter((r) => !r.open).slice(0, RECENT_LIMIT),
    };
}
