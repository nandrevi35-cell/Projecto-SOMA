// Pago mensual de la gestión al administrador (docs/pago-de-gestion.md). Puro y en centavos:
// lo usan AdminFeePayoutService (corte real) y sus pruebas.

export interface AdminFeePayoutConfig {
    enabled: boolean;
    /** Cuenta personal (personal_profiles.user_id) que recibe la gestión. */
    recipientUserId: string | null;
    /** Primer mes que se liquida (AAAA-MM). Lo anterior nunca se toca. */
    since: string | null;
}

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `modules_config.adminFeePayout`, con valores seguros si falta o está mal. */
export function adminFeePayoutConfig(modulesConfig: unknown): AdminFeePayoutConfig {
    const raw = (modulesConfig as { adminFeePayout?: Record<string, unknown> } | null)?.adminFeePayout ?? {};
    const recipient = typeof raw.recipientUserId === 'string' && UUID.test(raw.recipientUserId) ? raw.recipientUserId : null;
    const since = typeof raw.since === 'string' && PERIOD.test(raw.since) ? raw.since : null;
    return { enabled: raw.enabled === true && !!recipient && !!since, recipientUserId: recipient, since };
}

export interface ChargeToSettle {
    chargeId: string;
    userId: string;
    period: string;
    /** Monto de la gestión. */
    amountCents: number;
    /** Base ya pagada (sin multa: la gestión no tiene). */
    paidCents: number;
}

export interface SavingsAvailable {
    fee: number;
    agasajo: number;
}

export interface SettledItem {
    chargeId: string;
    userId: string;
    period: string;
    amountCents: number;
    paidBeforeCents: number;
    fromFeeCents: number;
    fromAgasajoCents: number;
    fromFundCents: number;
}

/**
 * Cómo se cubre cada gestión del corte: lo pagado va tal cual; lo que falta se toma del ahorro
 * de cuota del socio, luego del de agasajo, y el resto lo pone el grupo. `available` es el
 * ahorro libre de cada socio en centavos y se va gastando (un socio con varios meses en el mismo
 * corte no usa dos veces el mismo dinero). No modifica el mapa recibido.
 */
export function planAdminFeeCover(charges: ChargeToSettle[], available: Map<string, SavingsAvailable>): SettledItem[] {
    const left = new Map<string, SavingsAvailable>();
    for (const [userId, value] of available) left.set(userId, { fee: Math.max(0, value.fee), agasajo: Math.max(0, value.agasajo) });
    const ordered = [...charges].sort((a, b) => a.period.localeCompare(b.period) || a.userId.localeCompare(b.userId) || a.chargeId.localeCompare(b.chargeId));
    return ordered
        .filter((c) => c.amountCents > 0)
        .map((c) => {
            const paid = Math.min(c.amountCents, Math.max(0, c.paidCents));
            const missing = c.amountCents - paid;
            const savings = left.get(c.userId) ?? { fee: 0, agasajo: 0 };
            const fromFee = Math.min(missing, savings.fee);
            const fromAgasajo = Math.min(missing - fromFee, savings.agasajo);
            const fromFund = missing - fromFee - fromAgasajo;
            left.set(c.userId, { fee: savings.fee - fromFee, agasajo: savings.agasajo - fromAgasajo });
            return {
                chargeId: c.chargeId,
                userId: c.userId,
                period: c.period,
                amountCents: c.amountCents,
                paidBeforeCents: paid,
                fromFeeCents: fromFee,
                fromAgasajoCents: fromAgasajo,
                fromFundCents: fromFund,
            };
        });
}

export interface PayoutTotals {
    totalCents: number;
    paidCents: number;
    savingsCents: number;
    fundCents: number;
    paidCount: number;
    coveredCount: number;
}

export function payoutTotals(items: SettledItem[]): PayoutTotals {
    return items.reduce((t, i) => ({
        totalCents: t.totalCents + i.amountCents,
        paidCents: t.paidCents + i.paidBeforeCents,
        savingsCents: t.savingsCents + i.fromFeeCents + i.fromAgasajoCents,
        fundCents: t.fundCents + i.fromFundCents,
        paidCount: t.paidCount + (i.paidBeforeCents >= i.amountCents ? 1 : 0),
        coveredCount: t.coveredCount + (i.paidBeforeCents < i.amountCents ? 1 : 0),
    }), { totalCents: 0, paidCents: 0, savingsCents: 0, fundCents: 0, paidCount: 0, coveredCount: 0 });
}

export interface AdvanceOutstanding {
    deficit: number;
    fee: number;
    agasajo: number;
    fund: number;
}

/**
 * Anticipo abierto de un cargo liquidado, igual que la vista `admin_fee_advances`: lo que falta
 * pagar de la gestión. Al pagarla vuelve primero el ahorro de cuota, luego el de agasajo y al
 * final lo del grupo; un faltante mayor a lo anticipado lo pone el grupo.
 */
export function advanceOutstanding(
    item: Pick<SettledItem, 'amountCents' | 'fromFeeCents' | 'fromAgasajoCents' | 'fromFundCents'>,
    paidNowCents: number,
): AdvanceOutstanding {
    const deficit = Math.max(0, item.amountCents - Math.max(0, paidNowCents));
    const fundFirst = Math.min(deficit, item.fromFundCents);
    const agasajo = Math.min(deficit - fundFirst, item.fromAgasajoCents);
    const fee = Math.min(deficit - fundFirst - agasajo, item.fromFeeCents);
    return { deficit, fee, agasajo, fund: deficit - agasajo - fee };
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "2027-01" → "enero 2027". */
export const periodLabel = (period: string): string => `${MONTHS[Number(period.slice(5, 7)) - 1] ?? period} ${period.slice(0, 4)}`;

/** "2027-01" → "enero". */
export const periodMonth = (period: string): string => MONTHS[Number(period.slice(5, 7)) - 1] ?? period;
