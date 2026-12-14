
// Tipos y constantes del panel de pago compartidos por MemberPaymentPanel y sus subcomponentes.

export interface ExtractedReceiptData {
    transactionId: string;
    amount: number | undefined;
    date: string;
    originName: string;
    originAccount: string;
    destinationName: string;
    destinationAccount: string;
    bankName: string;
    rawText: string;
}

export interface PendingReceiptDetail {
    intakeId: string;
    imagePath: string;
    parsed: {
        amount: number | null;
        /** Las dos lecturas del OCR dieron montos distintos: no se precarga ninguno. */
        amountReadings?: number[];
        date: string | null;
        bankName: string | null;
        transactionId: string | null;
        originName: string | null;
        originAccount: string | null;
        destinationName: string | null;
        destinationAccount: string | null;
    };
    allocation: {
        strategy: string;
        allocations: Array<{ chargeId: string; amount: number; fine: number }>;
        leftoverAmount: number;
        familyBreakdown?: { leaderCurrent: number; familyCurrent: number; unassigned: number };
    };
}

// Un color fijo por posición para distinguir visualmente cada comprobante pendiente de
// un mismo miembro -- no hace falta que sea estable entre refetch, solo diferenciable
// en el momento (se cicla si por algún motivo hay más de 4 a la vez, caso raro).
export const RECEIPT_COLORS = [
    { dot: 'bg-indigo-500', ring: 'ring-indigo-400', border: 'border-indigo-300', bg: 'bg-indigo-50', text: 'text-indigo-700' },
    { dot: 'bg-amber-500', ring: 'ring-amber-400', border: 'border-amber-300', bg: 'bg-amber-50', text: 'text-amber-700' },
    { dot: 'bg-violet-500', ring: 'ring-violet-400', border: 'border-violet-300', bg: 'bg-violet-50', text: 'text-violet-700' },
    { dot: 'bg-cyan-500', ring: 'ring-cyan-400', border: 'border-cyan-300', bg: 'bg-cyan-50', text: 'text-cyan-700' },
];

export interface PaymentAllocation {
    feeId: string;
    amount: number;
    maxAmount: number;
}
