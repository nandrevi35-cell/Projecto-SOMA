// Desenlace de un comprobante de WhatsApp y nombre de su causa: lo usan «Revisar Pagos» en la
// web (app/admin/receipt-review) y la pantalla nativa de comprobantes de la app
// (lib/mobileReceiptsView.ts), así las dos dicen lo mismo de cada comprobante.

export type ReceiptOutcomeTone = 'green' | 'blue' | 'amber' | 'rose' | 'slate';
export type ReceiptOutcome = { label: string; tone: ReceiptOutcomeTone };

export interface ReceiptOutcomeInput {
    voucher_source: string | null;
    voucher_id: string | null;
    dismissed_by: string | null;
    dismissed_at: string | null;
    phone_match_count: number | null;
    diagnosis: { category: string } | null;
}

// Desenlace real de cada comprobante (ya no es solo "modo sombra": la autonomía aplica
// pagos de verdad). Se deriva de las columnas del intake + el voucher asociado.
export function outcomeOf(row: ReceiptOutcomeInput): ReceiptOutcome {
    if (row.voucher_source === 'auto_applied') return { label: 'Auto-aplicado', tone: 'green' };
    if (row.voucher_id) return { label: 'Registrado a mano', tone: 'blue' };
    if (row.dismissed_by === 'auto') return { label: 'Duplicado', tone: 'slate' };
    if (row.dismissed_at) return { label: 'Descartado', tone: 'slate' };
    if (row.diagnosis?.category === 'not_incoming') return { label: 'No es un pago', tone: 'slate' };
    if (row.diagnosis?.category === 'system') return { label: 'Fallo técnico', tone: 'rose' };
    if (row.phone_match_count === 1) return { label: 'Pendiente', tone: 'amber' };
    return { label: 'Sin identificar', tone: 'rose' };
}

export const RECEIPT_CAUSE_LABELS: Record<string, string> = {
    none: 'Sin anomalía detectada',
    duplicate: 'Duplicado verificado',
    not_incoming: 'No es un ingreso',
    identity: 'Identidad por resolver',
    extraction: 'Extracción por revisar',
    allocation: 'Asignación por revisar',
    document_review: 'Documento por verificar',
    operational: 'Límite operativo',
    system: 'Fallo del sistema',
    legacy: 'Sin diagnóstico histórico',
};

/** Reintentar la lectura solo tiene sentido si falló la lectura o el sistema, y nada lo resolvió. */
export function canRetryReceipt(row: ReceiptOutcomeInput): boolean {
    return !!row.diagnosis && ['system', 'extraction', 'document_review'].includes(row.diagnosis.category) && !row.voucher_id && !row.dismissed_at;
}

export const DISMISS_REASON_OPTIONS = ['Comprobante duplicado', 'Comprobante ilegible', 'No corresponde a este grupo', 'Otro motivo'];
