import { toCents } from '../common/money';
import { receiptAllocationDate } from '../charges/payment-date';
import { BadRequestException, ConflictException, Injectable, Logger, Optional } from '@nestjs/common';
import { AdminChannelService } from '../notifications/admin-channel.service';
import { DatabaseService } from '../database.service';
import { AllocationService, AllocationResult } from '../charges/allocation.service';
import { ChargesService, BatchPaymentInput } from '../charges/charges.service';
import { GroupsService } from '../groups/groups.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { ecuadorPeriodKey, ecuadorYMD } from '../notifications/fine-utils';
import { buildAdminReceiptAlertMessage, buildReceiptPendingReviewMessage } from '../messaging/message-catalog';
import { buildFamilyResidualAllocation } from './multi-user-allocation';
import { toLocalEcuadorPhone } from './phone-resolution.service';
import { ExtraSavingsService } from '../capital/extra-savings.service';
import { VoluntarySavingsService } from '../charges/voluntary-savings.service';
import { VOLUNTARY_MIN_SURPLUS } from '../charges/voluntary-savings';
import { editDistance } from '../charges/receipt-parser';

const REASON_LABELS: Record<string, string> = {
    strategy_not_exact_match: 'SOMA no pudo determinar una asignación inequívoca; el importe puede ser correcto',
    ambiguous_exact_match: 'el importe coincide con más de una combinación de cargos; falta confirmar el destino',
    strategy_changed_on_recheck: 'los saldos cambiaron durante el proceso y la propuesta debe recalcularse',
    missing_transaction_id: 'SOMA no pudo identificar el N° de transacción; puede ser un formato no reconocido',
    missing_receipt_date: 'el sistema no pudo identificar la fecha impresa en el comprobante',
    date_out_of_range: 'la fecha bancaria está fuera del margen de acreditación o de la ventana histórica permitida',
    family_link_changed: 'el vínculo familiar cambió y debe verificarse antes de asignar el pago',
    destination_account_unverified: 'la cuenta o el titular receptor no pudieron verificarse contra la configuración del grupo',
    amount_unconfirmed: 'dos lecturas del monto en la imagen no coinciden; confirma el importe en el comprobante',
    possible_duplicate: 'se parece a un pago ya registrado del mismo socio (mismo monto y fecha, N° de comprobante casi igual); puede ser el mismo comprobante reenviado',
    daily_cap_reached: 'se alcanzó el tope diario de pagos automáticos del grupo',
    amount_above_auto_cap: 'el monto supera el tope por comprobante del registro automático; confirma la transferencia en el banco',
    duplicate_receipt: 'el N° de comprobante ya fue usado antes',
    reversed_direction: 'el destinatario coincide con quien envió el comprobante, pero la cuenta receptora del grupo no pudo verificarse',
    extra_savings_mixed: 'el socio pidió ahorro extra junto con otro pago; hay que repartirlo a mano',
    extra_savings_has_overdue: 'el socio pidió ahorro extra pero tiene cargos vencidos; conviene aplicar primero a su deuda',
    extra_savings_not_accepted: 'el socio pidió ahorro extra pero el grupo no lo recibe ahora (desactivado, en pausa, fuera de fecha, socio suspendido o monto bajo el mínimo)',
    extra_savings_unavailable: 'el socio pidió ahorro extra pero el registro automático no está disponible',
    voluntary_savings_not_applicable: 'el comprobante cubre lo que debe y sobra dinero, pero no se pudo guardar como ahorro de diciembre (revisa sus cargos de diciembre)',
};

interface AutoPaymentConfigRow {
    enabled?: boolean;
    daily_cap?: number;
    max_amount?: string | number | null;
}

/**
 * ¿El comprobante pasa del monto máximo que el grupo deja registrar solo? Las compuertas
 * validan lo que dice la imagen, no el banco: con un tope, una captura editada no puede
 * marcar como pagado un monto grande sin que la administración lo confirme.
 */
export function exceedsAutoAmountCap(config: AutoPaymentConfigRow | undefined, amount: number): boolean {
    const raw = config?.max_amount;
    if (raw === null || raw === undefined || raw === '') return false;
    const cap = Number(raw);
    return Number.isFinite(cap) && cap > 0 && Number(amount) > cap;
}

export interface AutoApplyInput {
    intakeId: string;
    userId: string;
    // Todos los usuarios cuyos cargos pudo haber cubierto este comprobante (remitente +
    // dependientes a su cargo, ver group_members.family_head_id). Por default es solo
    // [userId] -- se usa para releer la asignación con el MISMO criterio dentro del lock
    // (single-user vs. multi-user) y para tomar el advisory lock de cada uno.
    candidateUserIds?: string[];
    // Filtro respaldado por una indicación explícita del socio; se debe aplicar
    // tanto en la propuesta como en la relectura bajo lock.
    typeFilterByUser?: Record<string, string[]>;
    // Solo dependientes con family_head_id = userId; la relación se revalida
    // transaccionalmente antes de escribir cualquier pago.
    familyResidualDependentIds?: string[];
    groupId: string;
    amount: number;
    transactionId?: string;
    bankName?: string;
    originName?: string;
    originAccount?: string;
    destinationName?: string;
    destinationAccount?: string;
    receiptDate?: string;
    receivedAt?: Date | string;
    // Dos lecturas independientes del monto coincidieron (OcrService.extractReceipt). false →
    // revisión. undefined = el llamador no lee imágenes (ej. una prueba): no se exige.
    amountConfirmed?: boolean;
    // Asignación ya calculada por ShadowModeService SIN lock, solo para un pre-chequeo
    // rápido que evita tomar el advisory lock cuando ya es obvio que no calificaría
    // (ej. estrategia sequential_fill). La decisión real se vuelve a calcular adentro
    // de la transacción, con el lock ya tomado -- nunca se confía en este valor para
    // aplicar el pago de verdad.
    allocationResult: AllocationResult;
}

export type AutoApplyOutcome =
    | { applied: true; voucherId: string }
    | { applied: false; reason: string };

type PendingReviewInput = Pick<AutoApplyInput, 'intakeId' | 'userId' | 'groupId' | 'amount' | 'transactionId'>;

export function matchesDestinationAccount(detected: string | undefined, expected: string, context?: {
    bankName?: string; destinationName?: string; expectedName?: string;
}): boolean {
    const account = (detected || '').replace(/\s|-/g, '');
    const normalizedExpected = expected.replace(/\s|-/g, '');
    if (/^\d{4}$/.test(account) && normalizedExpected.length > 4) {
        // Pichincha may print only four digits, or OCR may omit the pale mask.
        // Confirm the account holder as well; never treat a different full account as a suffix.
        const nameTokens = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z]+/g) || [];
        const expectedTokens = nameTokens(context?.expectedName || '');
        const printedName = context?.destinationName || '';
        const printedTokens = nameTokens(printedName);
        if (context?.bankName !== 'Banco Pichincha' || expectedTokens.length < 3 || !normalizedExpected.endsWith(account)) return false;
        if ([...expectedTokens].sort().join(' ') === [...printedTokens].sort().join(' ')) return true;
        // La app muestra el último nombre abreviado con puntos suspensivos. Exigir
        // tres palabras completas y que el fragmento final sea el único nombre
        // restante del titular evita aceptar una simple coincidencia de apellido.
        if (!/(?:\.{2,}|…)$/.test(printedName) || printedTokens.length < 4 || printedTokens.length !== expectedTokens.length) return false;
        const remaining = [...expectedTokens];
        for (const token of printedTokens.slice(0, -1)) {
            const index = remaining.indexOf(token);
            if (index < 0) return false;
            remaining.splice(index, 1);
        }
        return remaining.length === 1 && remaining[0].startsWith(printedTokens[printedTokens.length - 1]);
    }
    if (/^\d+$/.test(account)) return account === normalizedExpected;
    // Una cuenta explícitamente enmascarada permite contrastar su sufijo visible.
    const masked = /^[*xX•]+(\d{4,})$/.exec(account);
    return !!masked && normalizedExpected.endsWith(masked[1]);
}

// Ventana histórica para la fecha impresa respecto de la recepción original.
const DATE_PROXIMITY_MONTHS = 1;
// La fecha de acreditación puede avanzar por fines de semana y feriados, incluidos
// feriados locales. Una semana de margen evita depender de un calendario incompleto.
const BANK_SETTLEMENT_FORWARD_DAYS = 7;

// AllocationService.buildAllocation busca combinación exacta solo entre cargos del
// período actual o anteriores (a propósito, ver periodKeyOf/exactMatchCandidates ahí --
// evita que la búsqueda combinatoria explote con meses generados por adelantado). Un
// socio que paga varios meses de una sola vez (ej. adelanta 4 meses completos) nunca
// entra a esa búsqueda, así que cae siempre a sequential_fill -- pero si ese reparto
// terminó cubriendo cargos completos sin dejar ninguno en partial NI sobrante, es
// matemáticamente tan inequívoco como un exact_match (cada centavo fue a un cargo real,
// nada se dejó "a discreción"). Caso real: comprobante de Johanna Ponce ($399.59, 18
// cargos completos entre julio y varios meses futuros, leftover $0.00) rechazado como
// "no hay combinación exacta" cuando en realidad no había ninguna ambigüedad.
function isUnambiguousMatch(result: AllocationResult): boolean {
    if (result.ambiguousExactMatch) return false;
    if (result.strategy === 'exact_match') return true;
    return result.strategy === 'sequential_fill'
        && result.allocations.length > 0
        && result.partiallyCoveredChargeId === null
        && Math.abs(result.leftoverAmount) < 0.005;
}

function allocationFingerprint(result: AllocationResult): string {
    return result.allocations
        .map((a) => `${a.chargeId}:${toCents(a.amount)}:${toCents(a.fine)}`)
        .sort()
        .join('|');
}

// Autonomía real (Fase 8B): si un comprobante cumple TODOS los criterios concretos de
// abajo, se aplica el pago sin esperar al admin. No se basa en un score de confianza
// (con apenas 3 decisiones históricas en shadow_voucher_decisions no hay base
// estadística para calibrar un número) -- se basa en hechos verificables: identidad
// sin ambigüedad, combinación exacta (nunca un reparto por antigüedad, que ya implica
// una decisión de criterio), comprobante no duplicado, y fecha con sentido.
@Injectable()
export class AutoApplyService {
    private readonly logger = new Logger(AutoApplyService.name);

    constructor(
        private readonly db: DatabaseService,
        private readonly allocation: AllocationService,
        private readonly charges: ChargesService,
        private readonly groups: GroupsService,
        private readonly notificationQueue: NotificationQueueService,
        // Depósito automático de ahorro extra (fase 2). Opcional para los tests que construyen
        // el servicio a mano; Nest siempre lo inyecta (ReceiptsModule importa ExtraSavingsModule).
        @Optional() private readonly extraSavings?: ExtraSavingsService,
        @Optional() private readonly adminChannel?: AdminChannelService,
        // Ahorro voluntario de diciembre (docs/ahorro-voluntario-diciembre.md). Opcional por los
        // tests que construyen el servicio a mano.
        @Optional() private readonly voluntarySavings?: VoluntarySavingsService,
    ) { }

    /**
     * El socio escribió "ahorro extra" (docs/ahorro-extra.md §4.4): el comprobante completo es un
     * depósito, sin repartir en cargos. Mismas compuertas que tryApply — N° de transacción,
     * duplicado, fecha, interruptor y tope diario del grupo, cuenta receptora — más las del ahorro
     * extra: el grupo lo recibe (2027+, activado, sin pausa, dentro de fecha, monto ≥ mínimo) y el
     * socio no tiene cargos vencidos. Si algo falla, queda en Revisar Pagos con su motivo.
     */
    async tryApplyExtraSavings(input: Omit<AutoApplyInput, 'allocationResult' | 'candidateUserIds' | 'typeFilterByUser' | 'familyResidualDependentIds'>): Promise<AutoApplyOutcome> {
        if (!this.extraSavings) return this.requestReview(input, 'extra_savings_unavailable');
        if (!input.transactionId) return this.reject(input as AutoApplyInput, 'missing_transaction_id');
        const existingVoucherId = await this.findExistingVoucher(this.db, input.transactionId, input.bankName);
        if (existingVoucherId) {
            await this.dismissDuplicateIntake(input.intakeId, existingVoucherId);
            return { applied: false, reason: 'duplicate_receipt' };
        }
        const ocrGate = await this.ocrSafetyGate(this.db, input, [input.userId]);
        if (ocrGate) return this.reject(input as AutoApplyInput, ocrGate);
        if (!input.receiptDate) return this.reject(input as AutoApplyInput, 'missing_receipt_date');
        if (!this.isDateWithinProximity(input.receiptDate, input.receivedAt)) return this.reject(input as AutoApplyInput, 'date_out_of_range');
        const configRes = await this.db.query('SELECT * FROM auto_payment_config WHERE group_id = $1', [input.groupId]);
        if (!(configRes.rows[0] as { enabled?: boolean } | undefined)?.enabled) {
            // Sin autonomía en el grupo: igual que un pago normal, queda para el admin sin alerta.
            return this.acknowledgeManual(input);
        }
        if (exceedsAutoAmountCap(configRes.rows[0] as AutoPaymentConfigRow, input.amount)) {
            return this.reject(input as AutoApplyInput, 'amount_above_auto_cap');
        }

        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.userId]);
            const duplicateAfterLock = await this.findExistingVoucher(client, input.transactionId, input.bankName);
            if (duplicateAfterLock) {
                await client.query('ROLLBACK');
                await this.dismissDuplicateIntake(input.intakeId, duplicateAfterLock);
                return { applied: false, reason: 'duplicate_receipt' };
            }
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`receipt-auto-cap:${input.groupId}`]);
            const groupRules = await client.query('SELECT modules_config FROM savings_groups WHERE id = $1 FOR SHARE', [input.groupId]);
            const receipts = (groupRules.rows[0] as { modules_config?: { receipts?: { destinationAccount?: string; destinationName?: string } } } | undefined)?.modules_config?.receipts;
            const expectedAccount = String(receipts?.destinationAccount ?? '').replace(/\s|-/g, '');
            if (!expectedAccount || !matchesDestinationAccount(input.destinationAccount, expectedAccount, {
                bankName: input.bankName, destinationName: input.destinationName, expectedName: receipts?.destinationName,
            })) {
                await client.query('ROLLBACK');
                return this.reject(input as AutoApplyInput, 'destination_account_unverified');
            }
            const freshConfig = await client.query('SELECT enabled, daily_cap FROM auto_payment_config WHERE group_id = $1 FOR SHARE', [input.groupId]);
            const cfg = (freshConfig.rows[0] as { enabled?: boolean; daily_cap?: number } | undefined) ?? { enabled: false, daily_cap: 30 };
            if (!cfg.enabled) { await client.query('ROLLBACK'); return { applied: false, reason: 'auto_apply_disabled' }; }
            const appliedToday = await client.query(
                `SELECT count(*)::int AS n FROM vouchers
                 WHERE group_id = $1 AND source = 'auto_applied' AND created_at >= (date_trunc('day', NOW() AT TIME ZONE 'America/Guayaquil') AT TIME ZONE 'America/Guayaquil')`,
                [input.groupId],
            );
            if (Number((appliedToday.rows[0] as { n: number }).n) >= Number(cfg.daily_cap ?? 30)) {
                await client.query('ROLLBACK');
                return this.reject(input as AutoApplyInput, 'daily_cap_reached');
            }
            if (await this.extraSavings.hasOverdueCharges(client, input.groupId, input.userId)) {
                await client.query('ROLLBACK');
                return this.requestReview(input, 'extra_savings_has_overdue');
            }
            const allocationDate = receiptAllocationDate(input.receiptDate, input.receivedAt ? new Date(input.receivedAt) : new Date());
            let voucherId: string;
            try {
                ({ voucherId } = await this.extraSavings.registerDepositWithClient(client, input.groupId, {
                    userId: input.userId,
                    amount: input.amount,
                    paidAt: allocationDate.toISOString(),
                    transactionId: input.transactionId,
                    bankName: input.bankName,
                    originName: input.originName,
                    originAccount: input.originAccount,
                    destinationName: input.destinationName,
                    destinationAccount: input.destinationAccount,
                    receiptDate: input.receiptDate,
                    intakeId: input.intakeId,
                    autoApplied: true,
                }));
            } catch (error) {
                // Reglas del ahorro extra (pausado, fuera de fecha, mínimo, socio suspendido):
                // no es un error del sistema, es un caso para el admin.
                if (error instanceof BadRequestException) {
                    await client.query('ROLLBACK');
                    return this.requestReview(input, 'extra_savings_not_accepted');
                }
                throw error;
            }
            await client.query('COMMIT');
            this.charges.notifyReceiptStatus(input.intakeId, input.groupId, voucherId).catch((err) => {
                this.logger.error('Fallo al notificar ahorro extra auto-aplicado', err);
            });
            this.logger.log(`Ahorro extra auto-aplicado: intake ${input.intakeId} -> voucher ${voucherId} ($${input.amount.toFixed(2)})`);
            return { applied: true, voucherId };
        } catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            if (error instanceof ConflictException || ((error as { code?: string })?.code === '23505' && String((error as Error)?.message).includes('referencia bancaria'))) {
                await this.dismissDuplicateIntake(input.intakeId);
                return { applied: false, reason: 'duplicate_receipt' };
            }
            this.logger.error(`Ahorro extra automático falló para intake ${input.intakeId}`, error as Error);
            throw error;
        } finally {
            client.release();
        }
    }

    async isVerifiedGroupDestination(groupId: string, destination: Pick<AutoApplyInput, 'destinationAccount' | 'destinationName' | 'bankName'>): Promise<boolean> {
        const result = await this.db.query('SELECT modules_config FROM savings_groups WHERE id = $1', [groupId]);
        const receiver = (result.rows[0] as { modules_config?: { receipts?: { destinationAccount?: string; destinationName?: string } } } | undefined)?.modules_config?.receipts;
        return !!receiver?.destinationAccount && matchesDestinationAccount(destination.destinationAccount, String(receiver.destinationAccount), {
            bankName: destination.bankName,
            destinationName: destination.destinationName,
            expectedName: receiver.destinationName,
        });
    }

    async requestReview(input: PendingReviewInput, reason: string): Promise<AutoApplyOutcome> {
        const results = await Promise.allSettled([
            this.notifyPendingReview(input, reason),
            this.escalateToAdmin(input, reason),
        ]);
        for (const result of results) {
            if (result.status === 'rejected') this.logger.error(`Fallo al notificar revisión del intake ${input.intakeId}`, result.reason);
        }
        return { applied: false, reason };
    }

    async tryApply(input: AutoApplyInput): Promise<AutoApplyOutcome> {
        // Con el registro automático apagado, TODO comprobante lo registra la administración:
        // el socio siempre recibe «Comprobante en revisión» (antes unos lo recibían y otros no,
        // según el orden de las comprobaciones) y no se alerta a la administración por cada uno.
        const enabled = await this.autoApplyEnabled(input.groupId);
        if (!input.transactionId) {
            return enabled ? this.reject(input, 'missing_transaction_id') : this.acknowledgeManual(input);
        }

        // Un mismo comprobante puede llegar por el chat privado y por el grupo. Antes
        // de examinar cargos, reconocer el N° de transacción ya aplicado evita que el
        // segundo envío parezca un pago de monto incorrecto porque el primero ya dejó
        // los cargos en cero.
        const existingVoucherId = await this.findExistingVoucher(this.db, input.transactionId, input.bankName);
        if (existingVoucherId) {
            await this.dismissDuplicateIntake(input.intakeId, existingVoucherId);
            this.logger.log(`Comprobante duplicado descartado antes de asignar: intake ${input.intakeId} -> voucher ${existingVoucherId}`);
            return { applied: false, reason: 'duplicate_receipt' };
        }
        if (!enabled) return this.acknowledgeManual(input);
        const ocrGate = await this.ocrSafetyGate(this.db, input, [...new Set([...(input.candidateUserIds ?? []), input.userId])]);
        if (ocrGate) return this.reject(input, ocrGate);

        // Sobra dinero después de cubrir todo lo que debe, en diciembre de un grupo sin cuota de
        // diciembre: lo que sobra se guarda como ahorro voluntario (mismas compuertas de abajo).
        const voluntary = !isUnambiguousMatch(input.allocationResult) && await this.voluntaryCandidate(input);
        if (!voluntary && !isUnambiguousMatch(input.allocationResult)) {
            return this.reject(input, input.allocationResult.ambiguousExactMatch ? 'ambiguous_exact_match' : 'strategy_not_exact_match');
        }
        if (!input.receiptDate) {
            return this.reject(input, 'missing_receipt_date');
        }
        if (!this.isDateWithinProximity(input.receiptDate, input.receivedAt)) {
            return this.reject(input, 'date_out_of_range');
        }

        // SELECT *: max_amount llega con la migración 1789200000000 (sin ella, sin tope).
        const configRes = await this.db.query(
            'SELECT * FROM auto_payment_config WHERE group_id = $1',
            [input.groupId],
        );
        const config = configRes.rows[0] || { enabled: false, daily_cap: 30 };
        if (!config.enabled) {
            // Interruptor de apagado deliberado -- no es un caso dudoso, no se alerta a nadie.
            return { applied: false, reason: 'auto_apply_disabled' };
        }
        if (exceedsAutoAmountCap(config as AutoPaymentConfigRow, input.amount)) {
            return this.reject(input, 'amount_above_auto_cap');
        }

        const candidateUserIds = input.candidateUserIds && input.candidateUserIds.length > 0
            ? input.candidateUserIds
            : [input.userId];

        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');

            // Serializa cualquier otro intento (auto o manual) para CADA usuario
            // involucrado (remitente y, si aplica, sus dependientes) -- un 2do
            // comprobante casi simultáneo de cualquiera de ellos espera acá hasta que
            // este COMMIT/ROLLBACK, y recién ahí lee cargos ya actualizados. Sin esto,
            // ambos podrían decidir aplicar al mismo cargo con datos viejos.
            for (const uid of [...new Set([...candidateUserIds,input.userId])].sort()) {
                await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [uid]);
            }

            const members = await client.query(`SELECT user_id, family_head_id, status FROM group_members
                WHERE group_id=$1 AND user_id=ANY($2::uuid[]) FOR UPDATE`, [input.groupId,[...new Set([...candidateUserIds,input.userId])]]);
            const byId = new Map(members.rows.map(row => [row.user_id, row]));
            const sender = byId.get(input.userId);
            const candidatesValid = !!sender && ['active','suspended'].includes(sender.status) && candidateUserIds.every(id => {
                const member = byId.get(id);
                if (!member || !['active', 'suspended'].includes(member.status)) return false;
                return id === input.userId || member.family_head_id === input.userId || sender?.family_head_id === id
                    || (!!sender?.family_head_id && sender.family_head_id === member.family_head_id);
            });
            if (!candidatesValid) {
                await client.query('ROLLBACK');
                return this.reject(input, 'family_link_changed');
            }

            if (input.familyResidualDependentIds?.length) {
                const linked = await client.query(
                    `SELECT user_id FROM group_members
                     WHERE group_id = $1 AND family_head_id = $2
                       AND user_id = ANY($3::uuid[])`,
                    [input.groupId, input.userId, input.familyResidualDependentIds],
                );
                const expected = new Set(input.familyResidualDependentIds);
                if (linked.rows.length !== expected.size || linked.rows.some((row: any) => !expected.has(row.user_id))) {
                    await client.query('ROLLBACK');
                    return this.reject(input, 'strategy_changed_on_recheck');
                }
            }

            // La comprobación se repite con el lock tomado. Así, si dos mensajes con
            // el mismo comprobante entran casi al mismo tiempo, el segundo espera al
            // primero y se descarta sin disparar una alerta manual.
            const duplicateAfterLock = await this.findExistingVoucher(client, input.transactionId, input.bankName);
            if (duplicateAfterLock) {
                await client.query('ROLLBACK');
                await this.dismissDuplicateIntake(input.intakeId, duplicateAfterLock);
                this.logger.log(`Comprobante duplicado descartado tras lock: intake ${input.intakeId} -> voucher ${duplicateAfterLock}`);
                return { applied: false, reason: 'duplicate_receipt' };
            }

            // El límite pertenece al grupo, no al remitente. Serializar antes del
            // conteo evita que dos socios consuman simultáneamente el último cupo.
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
                `receipt-auto-cap:${input.groupId}`,
            ]);
            const groupRules = await client.query(
                'SELECT modules_config FROM savings_groups WHERE id = $1 FOR SHARE',
                [input.groupId],
            );
            const expectedAccount = String(groupRules.rows[0]?.modules_config?.receipts?.destinationAccount ?? '').replace(/\s|-/g, '');
            if (!expectedAccount || !matchesDestinationAccount(input.destinationAccount, expectedAccount, {
                bankName: input.bankName, destinationName: input.destinationName,
                expectedName: groupRules.rows[0]?.modules_config?.receipts?.destinationName,
            })) {
                await client.query('ROLLBACK');
                return this.reject(input, 'destination_account_unverified');
            }
            const freshConfigRes = await client.query(
                'SELECT enabled, daily_cap FROM auto_payment_config WHERE group_id = $1 FOR SHARE',
                [input.groupId],
            );
            const freshConfig = freshConfigRes.rows[0] || { enabled: false, daily_cap: 30 };
            if (!freshConfig.enabled) {
                await client.query('ROLLBACK');
                return { applied: false, reason: 'auto_apply_disabled' };
            }

            const appliedTodayRes = await client.query(
                `SELECT count(*)::int AS n FROM vouchers
                 WHERE group_id = $1 AND source = 'auto_applied' AND created_at >= (date_trunc('day', NOW() AT TIME ZONE 'America/Guayaquil') AT TIME ZONE 'America/Guayaquil')`,
                [input.groupId],
            );
            if (Number(appliedTodayRes.rows[0].n) >= freshConfig.daily_cap) {
                await client.query('ROLLBACK');
                this.logger.warn(`Tope diario de auto-aplicación alcanzado para grupo ${input.groupId} (${freshConfig.daily_cap}/día)`);
                return this.reject(input, 'daily_cap_reached');
            }

            // Relectura protegida por el lock -- nunca se reusa el allocationResult
            // calculado antes de tomarlo, podría estar desactualizado si otro
            // comprobante de este mismo usuario (o de un dependiente) se aplicó
            // mientras tanto. Usa el mismo método (single vs. multi-usuario) que
            // produjo el exact_match original, para no rechazar de más un caso que
            // solo calzó al sumar los cargos de un dependiente.
            const allocationDate = receiptAllocationDate(input.receiptDate, input.receivedAt ? new Date(input.receivedAt) : new Date());
            if (voluntary && this.voluntarySavings) {
                // La relectura con el lock la hace el propio servicio: vuelve a cubrir TODO lo que
                // debe con los saldos de ahora y solo guarda lo que sobra.
                let voluntaryVoucherId: string;
                try {
                    ({ voucherId: voluntaryVoucherId } = await this.voluntarySavings.registerWithClient(client, input.groupId, {
                        userId: input.userId,
                        amount: input.amount,
                        paidAt: allocationDate,
                        transactionId: input.transactionId,
                        bankName: input.bankName,
                        originName: input.originName,
                        originAccount: input.originAccount,
                        destinationName: input.destinationName,
                        destinationAccount: input.destinationAccount,
                        receiptDate: input.receiptDate,
                        intakeId: input.intakeId,
                        autoApplied: true,
                    }));
                } catch (error) {
                    if (error instanceof BadRequestException
                        || (error instanceof ConflictException && /cuota de diciembre|ya fue resuelto/.test(error.message))) {
                        await client.query('ROLLBACK');
                        return this.reject(input, 'voluntary_savings_not_applicable');
                    }
                    throw error;
                }
                await client.query('COMMIT');
                this.charges.notifyReceiptStatus(input.intakeId, input.groupId, voluntaryVoucherId).catch((err) => {
                    this.logger.error('Fallo al notificar pago con ahorro voluntario', err);
                });
                this.logger.log(`Auto-aplicado con ahorro voluntario de diciembre: intake ${input.intakeId} -> voucher ${voluntaryVoucherId}`);
                return { applied: true, voucherId: voluntaryVoucherId };
            }
            const freshAllocation = input.familyResidualDependentIds?.length
                ? await buildFamilyResidualAllocation(
                    this.allocation, input.userId, input.familyResidualDependentIds,
                    input.groupId, input.amount, allocationDate, client,
                )
                : candidateUserIds.length > 1 || input.typeFilterByUser
                ? await this.allocation.buildAllocationForCandidates(
                    candidateUserIds, input.groupId, input.amount, allocationDate, client, input.typeFilterByUser,
                )
                : await this.allocation.buildAllocation(
                    input.userId, input.groupId, input.amount, allocationDate, client,
                );

            if (!isUnambiguousMatch(freshAllocation)) {
                await client.query('ROLLBACK');
                return this.reject(input, freshAllocation.ambiguousExactMatch ? 'ambiguous_exact_match' : 'strategy_changed_on_recheck');
            }
            if (allocationFingerprint(freshAllocation) !== allocationFingerprint(input.allocationResult)) {
                await client.query('ROLLBACK');
                return this.reject(input, 'strategy_changed_on_recheck');
            }

            const dto: BatchPaymentInput = {
                charges: freshAllocation.allocations.map((a) => ({ id: a.chargeId, amount: a.amount, fine: a.fine })),
                voucherUrl: '',
                notes: JSON.stringify({ method: 'auto_apply', recordedAt: new Date().toISOString() }),
                paidAt: allocationDate.toISOString(),
                transactionId: input.transactionId,
                originName: input.originName,
                originAccount: input.originAccount,
                destinationName: input.destinationName,
                destinationAccount: input.destinationAccount,
                bankName: input.bankName,
                groupId: input.groupId,
                intakeId: input.intakeId,
                receiptDate: input.receiptDate,
                autoApplied: true,
            };

            const { voucherId } = await this.charges.applyVoucherWithClient(client, dto);
            await client.query('COMMIT');

            const paidAmount = dto.charges.reduce((sum, c) => sum + Number(c.amount), 0);
            this.charges.notifyReceiptStatus(input.intakeId, input.groupId, voucherId).catch((err) => {
                this.logger.error('Fallo al notificar pago auto-aplicado', err);
            });

            this.logger.log(`Auto-aplicado: intake ${input.intakeId} -> voucher ${voucherId} ($${paidAmount.toFixed(2)})`);
            return { applied: true, voucherId };
        } catch (error) {
            await client.query('ROLLBACK');
            if (error instanceof ConflictException || (error?.code === '23505' && String(error?.message).includes('referencia bancaria'))) {
                // La comprobación temprana y la del lock cubren el flujo normal. Este
                // fallback protege una carrera con un registro manual: tampoco es un
                // caso dudoso para el administrador, sino un reenvío ya aplicado.
                this.logger.warn(`Auto-apply rechazado por comprobante duplicado (intake ${input.intakeId}): ${error.message}`);
                await this.dismissDuplicateIntake(input.intakeId);
                return { applied: false, reason: 'duplicate_receipt' };
            }
            // Error interno real (no un criterio del gate) -- se loggea pero no se
            // escala como "caso dudoso" al admin, para no confundir un bug con algo
            // que el admin tenga que decidir; queda igual disponible en Pagos.
            this.logger.error(`Auto-apply falló para intake ${input.intakeId}`, error as Error);
            throw error;
        } finally {
            client.release();
        }
    }

    /**
     * ¿Este comprobante cubre todo lo que vio la propuesta y le sobra al menos $1, de un solo socio,
     * en un día en que el grupo recibe ahorro voluntario? La decisión final (con saldos vivos,
     * multas incluidas) la toma VoluntarySavingsService dentro de la transacción.
     */
    private async voluntaryCandidate(input: AutoApplyInput): Promise<boolean> {
        const result = input.allocationResult;
        if (!this.voluntarySavings || !input.receiptDate || result.ambiguousExactMatch) return false;
        if (result.partiallyCoveredChargeId !== null || result.leftoverAmount < VOLUNTARY_MIN_SURPLUS) return false;
        if (input.familyResidualDependentIds?.length || input.typeFilterByUser) return false;
        if (input.candidateUserIds?.some((id) => id !== input.userId)) return false;
        const date = receiptAllocationDate(input.receiptDate, input.receivedAt ? new Date(input.receivedAt) : new Date());
        return this.voluntarySavings.acceptsOn(input.groupId, date);
    }

    private isDateWithinProximity(dateStr: string | undefined, receivedAt?: Date | string): boolean {
        if (!dateStr) return false;
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
        if (!match) return false;
        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const d = new Date(Date.UTC(year, month - 1, day));
        if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return false;
        const now = ecuadorYMD(receivedAt ? new Date(receivedAt) : new Date());
        const receivedDay = Date.UTC(now.y, now.m, now.day);
        if (d.getTime() > receivedDay) {
            // El cruce de mes o año no invalida una acreditación cercana.
            return d.getTime() <= receivedDay + BANK_SETTLEMENT_FORWARD_DAYS * 24 * 60 * 60 * 1000;
        }
        const monthDiff = Math.abs((now.y - year) * 12 + (now.m - (month - 1)));
        return monthDiff <= DATE_PROXIMITY_MONTHS;
    }

    // Un "caso dudoso" (falló alguno de los criterios 3-6, no 1-2) se sabe QUIÉN es
    // pero no CÓMO aplicar con confianza -- se avisa a cada administrador del grupo
    // por WhatsApp con el detalle concreto, en vez de dejarlo en silencio esperando
    // a que el admin lo note solo revisando el panel de Pagos.
    private async autoApplyEnabled(groupId: string): Promise<boolean> {
        const res = await this.db.query('SELECT enabled FROM auto_payment_config WHERE group_id = $1', [groupId]);
        return (res.rows[0] as { enabled?: boolean } | undefined)?.enabled === true;
    }

    /** Registro automático apagado: se le confirma al socio que llegó, sin alertar al admin. */
    private acknowledgeManual(input: PendingReviewInput): AutoApplyOutcome {
        this.notifyPendingReview(input, 'auto_apply_disabled').catch(err => this.logger.error('No se pudo confirmar la recepción para revisión', err));
        return { applied: false, reason: 'auto_apply_disabled' };
    }

    /**
     * Compuertas contra errores del OCR que parecen datos válidos (docs/ocr-banco-de-pruebas.md):
     * - el monto lo confirmaron dos lecturas independientes de la imagen;
     * - no hay ya un pago del mismo socio con el mismo monto, la misma fecha y un N° de
     *   comprobante a 1 o 2 dígitos de distancia. La fuente del banco confunde 5↔8 y 0↔6: el
     *   mismo comprobante reenviado (otra captura) puede leerse con otro número y pasar por
     *   pago nuevo. En los 230 pagos con número de 2026 esta regla no junta dos pagos distintos.
     */
    private async ocrSafetyGate(
        db: Pick<DatabaseService, 'query'>,
        input: Pick<AutoApplyInput, 'amountConfirmed' | 'groupId' | 'amount' | 'receiptDate' | 'transactionId'>,
        userIds: string[],
    ): Promise<string | null> {
        if (input.amountConfirmed === false) return 'amount_unconfirmed';
        if (!input.receiptDate || !input.transactionId) return null;
        const similar = await db.query(
            `SELECT DISTINCT v.transaction_id
             FROM vouchers v
             JOIN voucher_allocations va ON va.voucher_id = v.id
             JOIN charges c ON c.id = va.charge_id
             WHERE v.group_id = $1 AND v.amount = $2
               AND COALESCE(v.receipt_date, v.date::date) = $3::date
               AND v.transaction_id IS NOT NULL AND v.transaction_id <> $4
               AND c.user_id = ANY($5::uuid[])`,
            [input.groupId, input.amount, input.receiptDate, input.transactionId, userIds],
        );
        const tx = input.transactionId.trim();
        const close = (similar.rows as { transaction_id: string }[])
            .some((row) => editDistance(String(row.transaction_id).trim(), tx) <= 2);
        return close ? 'possible_duplicate' : null;
    }

    private reject(input: AutoApplyInput, reason: string): AutoApplyOutcome {
        this.notifyPendingReview(input, reason).catch(err => this.logger.error('No se pudo confirmar la recepción para revisión', err));
        this.escalateToAdmin(input, reason).catch((err) => {
            this.logger.error(`Fallo al escalar a administrador (intake ${input.intakeId})`, err);
        });
        return { applied: false, reason };
    }

    private async notifyPendingReview(input: PendingReviewInput, reason: string): Promise<void> {
        const intake = await this.db.query('SELECT phone FROM whatsapp_receipt_intakes WHERE id=$1 AND voucher_id IS NULL AND dismissed_at IS NULL', [input.intakeId]);
        const phone = (intake.rows[0] as { phone?: string } | undefined)?.phone;
        if (!phone) return;
        // Motivos en palabras de un socio: qué hay que confirmar, nunca el código interno.
        const explanations: Record<string, string> = {
            date_out_of_range: 'Hay que confirmar la fecha del comprobante.',
            destination_account_unverified: 'Hay que confirmar que la transferencia llegó a la cuenta del grupo.',
            amount_unconfirmed: 'Hay que confirmar el monto del comprobante.',
            possible_duplicate: 'Se parece a un pago tuyo que ya está registrado; la administración confirmará que no sea el mismo.',
            missing_transaction_id: 'No se ve el número del comprobante.',
            missing_receipt_date: 'No se ve la fecha del comprobante.',
            daily_cap_reached: 'Hoy ya se registraron varios pagos automáticos y este queda para la administración.',
            amount_above_auto_cap: 'Los pagos de este monto los confirma la administración antes de registrarlos.',
            reversed_direction: 'Parece una transferencia enviada por el grupo, no un pago hacia el grupo.',
            extra_savings_mixed: 'Pediste ahorro extra junto con otro pago; la administración lo va a repartir.',
            extra_savings_has_overdue: 'Tienes pagos atrasados: la administración decidirá si este dinero va primero a esa deuda o a tu ahorro extra.',
            extra_savings_not_accepted: 'Ahora el grupo no está recibiendo ahorro extra de forma automática; la administración lo revisará.',
            auto_apply_disabled: 'En este grupo la administración registra cada pago a mano.',
        };
        // Saludo a la persona dueña del teléfono (nunca a «SOMA») y el grupo, como los demás
        // avisos de comprobantes.
        const context = await this.db.query(
            `SELECT (SELECT name FROM savings_groups WHERE id = $1) AS group_name,
                    (SELECT first_name FROM users WHERE telefono = $2 AND NOT is_soma ORDER BY created_at LIMIT 1) AS first_name`,
            [input.groupId, toLocalEcuadorPhone(phone)]);
        const { group_name: groupName, first_name: firstName } = (context.rows[0] ?? {}) as { group_name?: string | null; first_name?: string | null };
        const message = buildReceiptPendingReviewMessage({
            amount: input.amount,
            reference: input.transactionId,
            detail: explanations[reason],
            firstName,
            groupName,
        });
        const log = await this.db.query(`INSERT INTO notification_logs(group_id,user_id,phone,category,subtype,message,status,receipt_key)
            VALUES ($1,$2,$3,'receipt_status','pending_review',$4,'queued',$5)
            ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
            // Una vez por transacción, no por intake: dos copias del mismo comprobante (otra
            // captura del mismo pago) no deben avisar dos veces al socio.
            [input.groupId,input.userId,phone,message,input.transactionId?.trim()
                ? `review:tx:${input.userId}:${input.transactionId.trim()}`
                : `review:${input.intakeId}`]);
        if (log.rows.length) await this.notificationQueue.enqueue(phone,message,async()=>{}, { priority:'high',logIds:[log.rows[0].id] });
    }

    private async escalateToAdmin(input: PendingReviewInput, reason: string): Promise<void> {
        const groupAdminPhones = await this.groups.getGroupAdminPhones(input.groupId);
        // El administrador de SOMA recibe en su canal de administración, si lo tiene.
        const adminPhones = this.adminChannel ? await this.adminChannel.replaceAdminPhone(groupAdminPhones) : groupAdminPhones;
        if (adminPhones.length === 0) {
            this.logger.warn(`Grupo ${input.groupId} no tiene ningún administrador asignado -- no se pudo alertar el caso dudoso del intake ${input.intakeId}`);
            return;
        }

        // El tope diario es un techo de seguridad del grupo entero, no un problema de
        // ESTE comprobante en particular -- sin este freno, cada recibo que llega
        // después del cupo (30/día por defecto) dispararía una alerta nueva y casi
        // idéntica, inundando al administrador en un día de alta recaudación. Alcanza
        // con un aviso por grupo por día.
        if (reason === 'daily_cap_reached') {
            const alreadyAlertedToday = await this.db.query(
                `SELECT 1 FROM notification_logs
                 WHERE group_id = $1 AND subtype = 'admin_alert' AND message LIKE '%tope diario%'
                   AND created_at >= (date_trunc('day', NOW() AT TIME ZONE 'America/Guayaquil') AT TIME ZONE 'America/Guayaquil')
                 LIMIT 1`,
                [input.groupId],
            );
            if (alreadyAlertedToday.rows.length > 0) return;
        }

        const userRes = await this.db.query('SELECT first_name, second_name FROM users WHERE id = $1', [input.userId]);
        const memberName = userRes.rows[0]
            ? `${userRes.rows[0].first_name} ${userRes.rows[0].second_name || ''}`.trim()
            : 'un socio';
        const reasonLabel = REASON_LABELS[reason] || reason;
        const message = buildAdminReceiptAlertMessage({ memberName, amount: input.amount, reason: reasonLabel });
        const currentPeriodKey = ecuadorPeriodKey();

        // Cualquier motivo de escalación sufre la misma clase de spam: un socio que
        // reenvía el mismo comprobante problemático N veces (duplicado, ilegible, fecha
        // fuera de rango...) genera N intakes y, sin freno, N alertas idénticas (caso
        // real: 4 alertas por un duplicado reenviado). Se deduplica SIEMPRE a una por
        // admin por mensaje idéntico dentro de las últimas 24h -- no solo para duplicados.
        for (const phone of adminPhones) {
            const logId = await this.insertAdminAlert(input, phone, message, currentPeriodKey, memberName);
            if (!logId) continue; // ya se había alertado este mismo mensaje hoy -- no se repite
            void this.notificationQueue.enqueue(phone, message, this.alertResultCallback(logId), { priority: 'high' , logIds: [logId]});
        }
    }

    // Inserta la fila de la alerta y devuelve su id, o null si ya existía una alerta
    // idéntica (mismo grupo/teléfono/mensaje) en las últimas 24h. El chequeo + inserción
    // van dentro de una transacción con un advisory lock por (grupo, teléfono, mensaje) --
    // el mismo primitivo que tryApply usa para serializar por usuario -- para que N
    // reenvíos casi simultáneos del mismo comprobante generen UNA sola alerta, sin la
    // carrera de un SELECT-then-INSERT suelto sobre el pool.
    private async insertAdminAlert(
        input: PendingReviewInput, phone: string, message: string, periodKey: string, memberName: string,
    ): Promise<string | null> {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`dupalert:${input.groupId}:${phone}:${message}`]);
            const existing = await client.query(
                `SELECT 1 FROM notification_logs
                 WHERE group_id = $1 AND phone = $2 AND subtype = 'admin_alert' AND message = $3
                   AND created_at >= NOW() - INTERVAL '1 day'
                 LIMIT 1`,
                [input.groupId, phone, message],
            );
            if (existing.rows.length > 0) {
                await client.query('COMMIT');
                return null;
            }
            const res = await client.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, message, status, subtype, period)
                 VALUES ($1, $2, $3, $4, 'receipt_status', $5, 'queued', 'admin_alert', $6) RETURNING id`,
                [input.groupId, input.userId, memberName, phone, message, periodKey],
            );
            await client.query('COMMIT');
            return res.rows[0].id;
        } catch (e) {
            await client.query('ROLLBACK');
            throw e;
        } finally {
            client.release();
        }
    }

    // Callback que corre la cola al terminar de enviar (o fallar) -- marca la fila de
    // notification_logs como sent/failed. $1 no se puede reusar en SET status = $1 y en
    // CASE WHEN $1 = 'sent': Postgres deduce dos tipos distintos para el mismo parámetro
    // (varchar de la columna vs. text del literal). El booleano `success` va aparte ($4).
    private alertResultCallback(logId: string) {
        return async (success: boolean, error?: string) => {
            try {
                await this.db.query(
                    `UPDATE notification_logs
                     SET status = $1, error = $2, sent_at = CASE WHEN $4 THEN NOW() ELSE sent_at END
                     WHERE id = $3`,
                    [success ? 'sent' : 'failed', error || null, logId, success],
                );
            } catch (err) {
                this.logger.error(`No se pudo actualizar notification_logs ${logId}`, err as Error);
            }
        };
    }

    // Un comprobante con N° de transacción ya registrado se auto-descarta para que no
    // reaparezca como "disponible" en Deudas Pendientes (listPendingForGroup /
    // getPendingForMember filtran dismissed_at IS NULL). dismissed_by es TEXT (no FK a
    // users), así que se marca con 'auto' -- queda el rastro para auditoría. Nunca lanza:
    // un fallo acá no debe romper el flujo de rechazo del gate.
    private async findExistingVoucher(
        executor: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<{ id: string }> }> },
        transactionId: string,
        bankName?: string,
    ): Promise<string | null> {
        const existing = await executor.query(
            `SELECT id FROM vouchers
             WHERE btrim(transaction_id) = btrim($1) AND lower(btrim(COALESCE(bank_name, ''))) = lower(btrim(COALESCE($2, '')))
             LIMIT 1`,
            [transactionId, bankName || null],
        );
        return existing.rows[0]?.id || null;
    }

    private async dismissDuplicateIntake(intakeId: string, voucherId?: string): Promise<void> {
        try {
            await this.db.query(
                `UPDATE whatsapp_receipt_intakes
                 SET dismissed_at = NOW(), dismissed_by = 'auto',
                     dismissed_reason = $2
                 WHERE id = $1 AND dismissed_at IS NULL AND voucher_id IS NULL`,
                [intakeId, voucherId
                    ? `Comprobante duplicado: la transacción ya fue aplicada en el voucher ${voucherId}`
                    : 'Comprobante duplicado: el N° de transacción ya estaba registrado'],
            );
        } catch (err) {
            this.logger.error(`No se pudo auto-descartar el intake duplicado ${intakeId}`, err as Error);
        }
    }
}
