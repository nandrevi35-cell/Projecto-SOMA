// El cierre del año en el panel del socio: qué le toca, de dónde sale, qué ya recibió.
// Puro: el backend manda solo los montos del propio socio (después de aprobar el cierre).
import { roundMoney } from '@/utils/money';
import { CONCEPTS } from './memberFinance';
import { BRAND, BUCKET_STYLE } from './capitalBooks';
import type { MemberCapitalDetail } from './closeoutCapital';

export interface MemberCloseout {
    groupId: string;
    year: number;
    status: 'pending' | 'frozen';
    frozenAt?: string;
    thresholdPercent?: number;
    member?: {
        feeRefund: number; interestRefund: number; agasajoRefund: number; agasajoEligible: number;
        extraRefund: number; rewardAmount: number; recoveryAmount: number; suspensionWithheld: number;
        capital: MemberCapitalDetail | null;
        entitlement: number; paid: number; remaining: number; paymentStatus: 'none' | 'pending' | 'partial' | 'paid';
    };
    interestLines?: string[];
    payouts?: Array<{ amount: number; paidAt: string; method: 'cash' | 'transfer' | 'other' | 'fund' }>;
}

export interface CloseoutLine { key: string; label: string; amount: number; color: string }

/** Cada concepto que el socio recibe, una vez cada uno, en su color de siempre. */
export function closeoutLines(m: NonNullable<MemberCloseout['member']>): CloseoutLine[] {
    return [
        { key: 'fee', label: 'Tus cuotas ahorradas', amount: m.feeRefund, color: CONCEPTS.fee.color },
        { key: 'agasajo', label: 'Tu agasajo', amount: m.agasajoRefund, color: CONCEPTS.agasajo.color },
        { key: 'extra', label: 'Tu ahorro extra, con lo que ganó', amount: m.extraRefund, color: BUCKET_STYLE.extra.color },
        { key: 'interest', label: 'Tu parte de los intereses', amount: m.interestRefund, color: CONCEPTS.interest.color },
        { key: 'reward', label: 'Premio por buen desempeño', amount: m.rewardAmount, color: BRAND.gold },
        { key: 'recovery', label: 'Cobrado después del cierre', amount: m.recoveryAmount, color: BRAND.forest },
    ].filter((line) => line.amount > 0.004);
}

/** Aviso si su agasajo no se devuelve (el grupo decidió usarlo). */
export function agasajoNote(m: NonNullable<MemberCloseout['member']>): string | null {
    const kept = roundMoney(m.agasajoEligible - m.agasajoRefund);
    return m.agasajoRefund <= 0.004 && kept > 0.004
        ? `Tu aporte al agasajo (${moneyEs(kept)}) no se devuelve este año: así lo decidió el grupo.`
        : null;
}

/** Barra de lo recibido sobre lo que le toca, en %. */
export function deliveredShare(m: NonNullable<MemberCloseout['member']>): number {
    if (m.entitlement <= 0.004) return 0;
    return Math.min(100, Math.max(0, (m.paid / m.entitlement) * 100));
}

export const METHOD_LABEL = { cash: 'En efectivo', transfer: 'Por transferencia', other: 'Otro medio', fund: 'Pagó valores pendientes' } as const;

export const moneyEs = (n: number): string => {
    const v = roundMoney(Number(n) || 0);
    return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
