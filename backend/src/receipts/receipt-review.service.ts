import { plausibleReceiptDate, receiptAllocationDate } from '../charges/payment-date';
import { amountConfirmedByOcr } from '../charges/ocr.service';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AllocationService } from '../charges/allocation.service';
import { parseReceiptText } from '../charges/receipt-parser';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { buildReceiptDismissedMessage } from '../messaging/message-catalog';
import { AutoApplyService, AutoApplyOutcome } from './auto-apply.service';
import { PhoneResolutionService } from './phone-resolution.service';
import { getContextText } from './context-text';
import { resolveMultiUserAllocation } from './multi-user-allocation';
import { buildFamilyResidualAllocation } from './multi-user-allocation';
import { roundCents } from '../charges/charges.service';
import { looksLikeOwnDestination } from './payment-direction';
import { diagnoseReceipt } from './receipt-diagnosis';
import { resolveOwnTypeHint } from './single-user-intent';
import { fullNameSql } from '../common/member-name';

export interface PendingReceiptSummary {
    userId: string;
    intakeId: string;
    confidenceScore: number | null;
    parsedAmount: number | null;
    receiptType: string | null;
}

export interface PendingReceiptDetail {
    intakeId: string;
    imagePath: string;
    parsed: {
        amount: number | null;
        /** Las dos lecturas del monto, cuando no coinciden (amount queda en null). */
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

// Vista de lo que el modo sombra decidiría para cada comprobante recibido -- hoy es
// puramente informativa (nada de esto se aplica solo, ver ShadowModeService), pensada
// para que el admin compare contra lo que termina registrando a mano en Pagos y así se
// pueda calibrar el umbral de confianza antes de activar la autonomía real (Fase 8).
@Injectable()
export class ReceiptReviewService {
    private readonly logger = new Logger(ReceiptReviewService.name);
    constructor(
        private readonly db: DatabaseService,
        private readonly allocation: AllocationService,
        private readonly autoApply: AutoApplyService,
        private readonly phoneResolution: PhoneResolutionService,
        private readonly notificationQueue?: NotificationQueueService,
    ) { }

    // "Sin resolver" = matcheó a exactamente un miembro (no ambiguo) y todavía no se
    // aplicó ningún voucher para ese intake (voucher_id IS NULL) -- una vez que
    // processBatchPayment marca voucher_id, deja de aparecer acá.
    async listPendingForGroup(groupId: string): Promise<PendingReceiptSummary[]> {
        const res = await this.db.query(
            `SELECT d.matched_user_id, i.id AS intake_id, d.confidence_score, d.parsed_amount, d.receipt_type,
                    d.diagnosis->'evidence'->'amountSecondReading' AS amount_second_reading
             FROM shadow_voucher_decisions d
             JOIN whatsapp_receipt_intakes i ON i.id = d.intake_id
             WHERE d.matched_group_id = $1 AND d.phone_match_count = 1
               AND i.voucher_id IS NULL AND i.dismissed_at IS NULL
               -- Defensa: nunca listar como "disponible" un comprobante cuyo N° de
               -- transacción ya está registrado como voucher (mismo criterio de duplicado
               -- que applyVoucherWithClient: transaction_id + bank_name). Cubre los intakes
               -- duplicados que ya existían antes del auto-descarte, y cualquiera que se
               -- cuele -- aplicarlo a mano duplicaría el cobro.
               AND NOT (d.parsed_transaction_id IS NOT NULL AND EXISTS (
                   SELECT 1 FROM vouchers v
                   WHERE v.transaction_id = d.parsed_transaction_id
                     AND COALESCE(v.bank_name, '') = COALESCE(d.parsed_bank_name, '')
               ))
             ORDER BY i.received_at DESC`,
            [groupId],
        );
        return res.rows.map((row: any) => {
            const parsedAmount = row.parsed_amount !== null ? Number(row.parsed_amount) : null;
            const secondReading: unknown = row.amount_second_reading;
            return {
            userId: row.matched_user_id,
            intakeId: row.intake_id,
            confidenceScore: row.confidence_score !== null ? Number(row.confidence_score) : null,
            // Sin monto si las dos lecturas no coincidieron: el listado no debe sugerir uno.
            parsedAmount: parsedAmount !== null
                && (typeof secondReading !== 'number' || amountConfirmedByOcr(parsedAmount, secondReading))
                ? parsedAmount : null,
            receiptType: row.receipt_type,
            };
        });
    }

    // Devuelve TODOS los comprobantes sin resolver de ese miembro (no solo el más
    // reciente) -- un miembro puede mandar 2 comprobantes de WhatsApp antes de que el
    // admin resuelva el primero, y ambos deben quedar visibles en el panel de pago, no
    // solo el último. Orden ascendente (el más viejo primero) para no dejar
    // comprobantes envejeciendo sin resolver si el admin siempre atiende el primero de
    // la lista.
    async getPendingForMember(groupId: string, userId: string): Promise<PendingReceiptDetail[]> {
        const res = await this.db.query(
            `SELECT d.raw_ocr_text, d.diagnosis->'evidence'->'amountSecondReading' AS amount_second_reading,
                    i.id AS intake_id, i.image_path, i.phone, i.received_at
             FROM shadow_voucher_decisions d
             JOIN whatsapp_receipt_intakes i ON i.id = d.intake_id
             WHERE d.matched_group_id = $1 AND d.matched_user_id = $2
               AND d.phone_match_count = 1 AND i.voucher_id IS NULL AND i.dismissed_at IS NULL
               -- Ver listPendingForGroup: excluye un comprobante ya registrado (mismo
               -- N° de transacción + banco) para no ofrecerlo a re-aplicar y duplicar el cobro.
               AND NOT (d.parsed_transaction_id IS NOT NULL AND EXISTS (
                   SELECT 1 FROM vouchers v
                   WHERE v.transaction_id = d.parsed_transaction_id
                     AND COALESCE(v.bank_name, '') = COALESCE(d.parsed_bank_name, '')
               ))
             ORDER BY i.received_at ASC`,
            [groupId, userId],
        );

        return Promise.all(res.rows.map((row: any) => this.buildPendingReceiptDetail(userId, groupId, row)));
    }

    private async buildPendingReceiptDetail(userId: string, groupId: string, row: any): Promise<PendingReceiptDetail> {
        // Se re-parsea el texto crudo en vez de confiar en las columnas ya guardadas en
        // shadow_voucher_decisions -- esas solo tienen un subconjunto de campos (no
        // origin/destination name/account), y así se evita duplicar el almacenamiento.
        const parsed = parseReceiptText(row.raw_ocr_text || '');
        if (row.received_at) parsed.date = plausibleReceiptDate(parsed.date, new Date(row.received_at));
        // Las dos lecturas del monto no coincidieron (docs/ocr-banco-de-pruebas.md): no se
        // precarga ninguno ni se propone un reparto; el panel muestra los dos para mirar la imagen.
        const secondReading: unknown = row.amount_second_reading;
        const amountReadings = parsed.amount !== undefined && typeof secondReading === 'number'
            && !amountConfirmedByOcr(parsed.amount, secondReading)
            ? [parsed.amount, secondReading] : undefined;
        if (amountReadings) parsed.amount = undefined;

        const allocationDate = receiptAllocationDate(parsed.date, row.received_at ? new Date(row.received_at) : new Date());
        const ownAllocation = parsed.amount !== undefined
            ? await this.allocation.buildAllocation(userId, groupId, parsed.amount, allocationDate)
            : { strategy: 'none' as const, allocations: [], leftoverAmount: 0, fullyCoveredChargeIds: [], partiallyCoveredChargeId: null };
        let allocationResult = ownAllocation;
        let familyBreakdown: PendingReceiptDetail['allocation']['familyBreakdown'];
        if (parsed.amount !== undefined && ownAllocation.leftoverAmount > 0.005 && row.phone) {
            const matches = await this.phoneResolution.findByPhone(row.phone);
            const match = matches.find((item) => item.userId === userId && item.groupId === groupId);
            const formalIds = match?.formalDependentUserIds || [];
            if (formalIds.length > 0) {
                const family = await buildFamilyResidualAllocation(
                    this.allocation, userId, formalIds, groupId, parsed.amount, allocationDate,
                );
                if (family.strategy === 'exact_match') allocationResult = family;
                // amount ya incluye la multa; sumarla otra vez inflaría el desglose.
                const leaderCurrent = roundCents(ownAllocation.allocations.reduce((sum, item) => sum + item.amount, 0));
                const familyCurrent = family.strategy === 'exact_match' ? roundCents(ownAllocation.leftoverAmount) : 0;
                familyBreakdown = {
                    leaderCurrent,
                    familyCurrent,
                    unassigned: roundCents(parsed.amount - leaderCurrent - familyCurrent),
                };
            }
        }

        return {
            intakeId: row.intake_id,
            imagePath: row.image_path,
            parsed: {
                amount: parsed.amount ?? null,
                date: parsed.date || null,
                bankName: parsed.bankName || null,
                transactionId: parsed.transactionId || null,
                originName: parsed.originName || null,
                originAccount: parsed.originAccount || null,
                destinationName: parsed.destinationName || null,
                destinationAccount: parsed.destinationAccount || null,
                ...(amountReadings ? { amountReadings } : {}),
            },
            allocation: {
                strategy: allocationResult.strategy,
                allocations: allocationResult.allocations,
                leftoverAmount: allocationResult.leftoverAmount,
                ...(familyBreakdown ? { familyBreakdown } : {}),
            },
        };
    }

    async listRecent(limit = 50) {
        const res = await this.db.query(
            `SELECT
                i.id AS intake_id, i.phone, i.caption, i.mimetype, i.received_at,
                i.processed_at, i.voucher_id, i.dismissed_at, i.dismissed_by,
                d.id AS decision_id, d.phone_match_count, d.matched_user_id, d.matched_group_id,
                d.receipt_type, d.confidence_score, d.parsed_amount, d.parsed_date,
                d.parsed_bank_name, d.parsed_transaction_id, d.allocation_strategy,
                d.proposed_allocations, d.leftover_amount, d.decided_at,
                CASE WHEN i.processing_error IS NOT NULL THEN jsonb_build_object(
                    'category','system','code','processing_failure','summary','SOMA no pudo completar el procesamiento',
                    'action','Reintentar este comprobante; no solicitar otro pago.','evidence',jsonb_build_object('attempts',i.processing_attempts))
                ELSE COALESCE(d.diagnosis, (
                    SELECT jsonb_build_object(
                        'category', 'system', 'code', 'ocr_service_failure',
                        'summary', 'El motor OCR falló antes de extraer datos',
                        'action', 'Revisar el servicio y reintentar; no atribuir el fallo al comprobante.',
                        'evidence', e.evidence
                    )
                    FROM receipt_diagnostic_events e
                    WHERE e.intake_id = i.id AND e.reason_code = 'ocr_service_failure'
                    ORDER BY e.created_at DESC LIMIT 1
                )) END AS diagnosis,
                d.auto_apply_reason, d.reviewed_cause, d.reviewed_note, d.reviewed_by, d.reviewed_at,
                d.raw_ocr_text,
                (SELECT COALESCE(json_agg(json_build_object(
                    'stage', e.stage, 'outcome', e.outcome, 'reasonCode', e.reason_code,
                    'evidence', e.evidence, 'createdAt', e.created_at
                ) ORDER BY e.created_at), '[]'::json)
                 FROM receipt_diagnostic_events e WHERE e.intake_id = i.id) AS diagnostic_events,
                u.first_name AS matched_first_name, u.second_name AS matched_last_name, ${fullNameSql('u')} AS matched_full_name,
                g.name AS matched_group_name,
                v.source AS voucher_source, v.created_at AS voucher_created_at
             FROM whatsapp_receipt_intakes i
             LEFT JOIN shadow_voucher_decisions d ON d.intake_id = i.id
             LEFT JOIN users u ON u.id = d.matched_user_id
             LEFT JOIN savings_groups g ON g.id = d.matched_group_id
             LEFT JOIN vouchers v ON v.id = i.voucher_id
             ORDER BY i.received_at DESC
             LIMIT $1`,
            [limit],
        );
        return res.rows;
    }

    // Salud del pipeline de recibos (global, todos los grupos) en dos ventanas: últimas
    // 24h y últimos 7 días. Cuenta por desenlace real -- auto-aplicados, resueltos a mano,
    // pendientes de revisión, sin identificar (teléfono que no matchea a un único miembro),
    // duplicados auto-descartados y casos sin monto detectado (sin culpar al documento). Sirve para
    // que el admin vea de un vistazo si la autonomía está trabajando bien y detectar rachas
    // raras (ej. muchos "sin identificar" = un número de socio quedó sin registrar).
    async getHealthMetrics() {
        const windowCounts = async (interval: string) => {
            const res = await this.db.query(
                `SELECT
                    count(*) AS ingested,
                    count(*) FILTER (WHERE v.source = 'auto_applied') AS auto_applied,
                    count(*) FILTER (WHERE i.voucher_id IS NOT NULL AND v.source IS DISTINCT FROM 'auto_applied') AS manual,
                    count(*) FILTER (WHERE i.voucher_id IS NULL AND i.dismissed_at IS NULL AND d.phone_match_count = 1
                                     AND COALESCE(d.diagnosis->>'category', '') NOT IN ('not_incoming', 'duplicate')) AS pending,
                    count(*) FILTER (WHERE i.voucher_id IS NULL AND i.dismissed_at IS NULL AND (d.phone_match_count IS NULL OR d.phone_match_count <> 1)
                                     AND i.processing_error IS NULL AND (d.id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM receipt_diagnostic_events e WHERE e.intake_id = i.id AND e.reason_code = 'ocr_service_failure'))) AS unidentified,
                    count(*) FILTER (WHERE i.dismissed_by = 'auto' AND COALESCE(d.diagnosis->>'category', '') <> 'not_a_receipt') AS duplicates,
                    count(*) FILTER (WHERE i.dismissed_by = 'auto' AND d.diagnosis->>'category' = 'not_a_receipt') AS not_receipts,
                    count(*) FILTER (WHERE i.voucher_id IS NULL AND i.dismissed_at IS NULL AND d.phone_match_count = 1 AND d.parsed_amount IS NULL) AS unreadable,
                    count(*) FILTER (WHERE i.voucher_id IS NULL AND i.dismissed_at IS NULL AND d.diagnosis->>'category' = 'allocation') AS allocation_review,
                    count(*) FILTER (WHERE i.voucher_id IS NULL AND i.dismissed_at IS NULL AND d.diagnosis->>'category' = 'operational') AS operational,
                    count(*) FILTER (WHERE i.voucher_id IS NULL AND i.dismissed_at IS NULL AND
                                     (i.processing_error IS NOT NULL OR d.diagnosis->>'category' = 'system' OR (d.id IS NULL AND EXISTS (
                                        SELECT 1 FROM receipt_diagnostic_events e WHERE e.intake_id = i.id AND e.reason_code = 'ocr_service_failure'
                                     )))) AS system_failures
                 FROM whatsapp_receipt_intakes i
                 LEFT JOIN shadow_voucher_decisions d ON d.intake_id = i.id
                 LEFT JOIN vouchers v ON v.id = i.voucher_id
                 WHERE i.received_at >= NOW() - $1::interval`,
                [interval],
            );
            const r = res.rows[0];
            return {
                ingested: Number(r.ingested),
                autoApplied: Number(r.auto_applied),
                manual: Number(r.manual),
                pending: Number(r.pending),
                unidentified: Number(r.unidentified),
                duplicates: Number(r.duplicates),
                notReceipts: Number(r.not_receipts ?? 0),
                unreadable: Number(r.unreadable),
                allocationReview: Number(r.allocation_review ?? 0),
                operational: Number(r.operational ?? 0),
                systemFailures: Number(r.system_failures ?? 0),
            };
        };
        return { last24h: await windowCounts('1 day'), last7d: await windowCounts('7 days') };
    }

    // Calibración de la autonomía (ventana configurable, default 90 días). Responde dos
    // preguntas que hoy no se ven: ¿cuánto trabajo está ahorrando la autonomía, y qué tan
    // confiable es?
    //  - coverage: de los comprobantes que se RESOLVIERON, qué fracción aplicó la máquina
    //    sola (auto_applied / (auto_applied + manual)).
    //  - proposalAccuracy: de los comprobantes que un HUMANO resolvió a mano pero para los
    //    que la máquina TENÍA una propuesta inequívoca (exact_match, o sequential_fill sin
    //    sobrante), ¿cuántas veces la asignación final del humano coincidió EXACTO con lo
    //    que la máquina proponía? Es la métrica de confianza directa: si es alta, la
    //    máquina "acertaba" y se puede ampliar la autonomía; los que coinciden son además
    //    el "trabajo que la máquina podría haber hecho sola" (untapped). Nota: es una
    //    aproximación -- shadow_voucher_decisions no guarda partiallyCoveredChargeId, así
    //    que "inequívoco" acá es exact_match | sequential_fill con leftover≈0.
    async getCalibration(days = 90) {
        const interval = `${Math.max(1, Math.min(365, Math.floor(days)))} days`;

        const funnelRes = await this.db.query(
            `SELECT
                count(*) FILTER (WHERE v.source = 'auto_applied') AS auto_applied,
                count(*) FILTER (WHERE i.voucher_id IS NOT NULL AND v.source IS DISTINCT FROM 'auto_applied') AS manual
             FROM whatsapp_receipt_intakes i
             LEFT JOIN vouchers v ON v.id = i.voucher_id
             WHERE i.received_at >= NOW() - $1::interval`,
            [interval],
        );
        const autoApplied = Number(funnelRes.rows[0].auto_applied);
        const manual = Number(funnelRes.rows[0].manual);
        const resolved = autoApplied + manual;

        // Resueltos a mano con propuesta de la máquina + la asignación real del voucher,
        // para comparar propuesta vs decisión humana.
        const rows = await this.db.query(
            `SELECT d.allocation_strategy, d.leftover_amount, d.proposed_allocations,
                    (SELECT json_agg(json_build_object('chargeId', va.charge_id, 'amount', va.amount))
                     FROM voucher_allocations va WHERE va.voucher_id = i.voucher_id) AS actual_allocations
             FROM shadow_voucher_decisions d
             JOIN whatsapp_receipt_intakes i ON i.id = d.intake_id
             LEFT JOIN vouchers v ON v.id = i.voucher_id
             WHERE i.voucher_id IS NOT NULL
               AND v.source IS DISTINCT FROM 'auto_applied'
               AND d.phone_match_count = 1
               AND d.parsed_transaction_id IS NOT NULL
               AND i.received_at >= NOW() - $1::interval`,
            [interval],
        );

        const norm = (arr: any[]): string =>
            (arr || [])
                .map((a) => `${a.chargeId}:${Number(a.amount).toFixed(2)}`)
                .sort()
                .join('|');

        let eligible = 0;
        let matched = 0;
        for (const row of rows.rows) {
            const strategy = row.allocation_strategy;
            const leftover = Math.abs(Number(row.leftover_amount ?? 0));
            const unambiguous = strategy === 'exact_match' || (strategy === 'sequential_fill' && leftover < 0.005);
            if (!unambiguous) continue;
            const proposed = typeof row.proposed_allocations === 'string' ? JSON.parse(row.proposed_allocations) : row.proposed_allocations;
            if (!proposed || proposed.length === 0) continue;
            eligible++;
            if (norm(proposed) === norm(row.actual_allocations)) matched++;
        }

        return {
            windowDays: Math.floor(days),
            resolved,
            autoApplied,
            manual,
            coverage: resolved > 0 ? autoApplied / resolved : null,
            proposalAccuracy: {
                eligible,
                matched,
                rate: eligible > 0 ? matched / eligible : null,
            },
        };
    }

    // Descarte auditable (comprobante duplicado, ilegible, o de otro grupo) -- nunca se
    // borra la fila, solo se marca para que deje de aparecer como "pendiente" en
    // cualquier vista. Si el intake ya estaba resuelto (voucher_id) o ya descartado, no
    // hace nada (WHERE con guardas) para no pisar un estado ya definitivo.
    async dismissIntake(intakeId: string, adminUserId: string, reason: string): Promise<boolean> {
        const res = await this.db.query(
            `WITH updated AS (
                UPDATE whatsapp_receipt_intakes
                SET dismissed_at = NOW(), dismissed_by = $2, dismissed_reason = $3
                WHERE id = $1 AND dismissed_at IS NULL AND voucher_id IS NULL
                RETURNING id
             )
             INSERT INTO receipt_diagnostic_events (intake_id, stage, outcome, reason_code, evidence)
             SELECT id, 'human_resolution', 'dismissed', 'manual_dismissal',
                    jsonb_build_object('reviewedBy', $2, 'note', $3)
             FROM updated RETURNING id`,
            [intakeId, adminUserId, reason],
        );
        const dismissed = (res.rowCount ?? 0) > 0;
        if (dismissed) {
            this.notifyDismissal(intakeId, reason).catch((err) =>
                this.logger.error(`No se pudo avisar el descarte del comprobante ${intakeId}`, err as Error));
        }
        return dismissed;
    }

    // Al socio se le dijo "te escribiremos cuando quede revisado" (aviso de revisión o
    // de comprobante ilegible escalado). Si la administración lo descarta, ese aviso es
    // el cierre; si nunca se le prometió nada, no se le escribe.
    private async notifyDismissal(intakeId: string, reason: string): Promise<void> {
        if (!this.notificationQueue) return;
        const promised = await this.db.query(
            `SELECT n.group_id, n.user_id, n.phone, u.first_name, g.name AS group_name, d.parsed_amount
             FROM notification_logs n
             LEFT JOIN users u ON u.id = n.user_id
             LEFT JOIN savings_groups g ON g.id = n.group_id
             LEFT JOIN shadow_voucher_decisions d ON d.intake_id = $1
             WHERE n.receipt_key IN ('review:' || $1, 'escalated:' || $1)
             ORDER BY n.created_at LIMIT 1`,
            [intakeId],
        );
        const row = promised.rows[0] as
            | { group_id: string | null; user_id: string | null; phone: string | null; first_name: string | null; group_name: string | null; parsed_amount: string | null }
            | undefined;
        if (!row?.phone) return;
        const text = buildReceiptDismissedMessage({
            firstName: row.first_name || 'socio',
            groupName: row.group_name || undefined,
            amount: row.parsed_amount != null ? Number(row.parsed_amount) : null,
            reason,
        });
        const log = await this.db.query(
            `INSERT INTO notification_logs (group_id, user_id, phone, member_name, category, subtype, message, status, receipt_key)
             VALUES ($1, $2, $3, $4, 'receipt_status', 'receipt_dismissed', $5, 'queued', $6)
             ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
            [row.group_id, row.user_id, row.phone, row.first_name, text, `dismissed:${intakeId}`],
        );
        const logId = (log.rows[0] as { id: string } | undefined)?.id;
        if (logId)
            await this.notificationQueue.enqueue(row.phone, text, () => Promise.resolve(), { priority: 'high', logIds: [logId] });
    }

    async reviewDiagnosis(intakeId: string, adminUserId: string, cause: string, note: string): Promise<boolean> {
        const res = await this.db.query(
            `WITH updated AS (
                UPDATE shadow_voucher_decisions
                SET reviewed_cause = $2, reviewed_note = $3, reviewed_by = $4, reviewed_at = NOW()
                WHERE intake_id = $1 RETURNING intake_id
             )
             INSERT INTO receipt_diagnostic_events (intake_id, stage, outcome, reason_code, evidence)
             SELECT intake_id, 'human_review', 'classified', $2,
                    jsonb_build_object('reviewedBy', $4, 'note', $3)
             FROM updated RETURNING id`,
            [intakeId, cause, note, adminUserId],
        );
        return (res.rowCount ?? 0) > 0;
    }

    async canRetryProcessing(intakeId: string): Promise<boolean> {
        const res = await this.db.query(`SELECT 1 FROM whatsapp_receipt_intakes
            WHERE id=$1 AND voucher_id IS NULL AND dismissed_at IS NULL
              AND (processing_lease_until IS NULL OR processing_lease_until < NOW())`, [intakeId]);
        return res.rows.length > 0;
    }

    // Reintenta la autonomía real (Fase 8B) sobre un comprobante que quedó "sin
    // resolver" -- pensado para el caso en que un bug del parser/OCR causó el rechazo
    // (ej. no reconoció el N° de comprobante que sí estaba impreso) y ya se corrigió:
    // no hace falta que el socio vuelva a mandar la imagen, se re-parsea el mismo
    // texto crudo ya guardado con el parser actualizado y se le da otra oportunidad
    // al gate de autonomía. Mismas guardas que listPendingForGroup (no ambiguo, sin
    // voucher todavía, no descartado) para no tocar nada ya resuelto.
    async retryAutoApply(intakeId: string): Promise<AutoApplyOutcome> {
        const res = await this.db.query(
            `SELECT d.matched_user_id, d.matched_group_id, d.raw_ocr_text, i.phone, i.caption, i.received_at
             FROM shadow_voucher_decisions d
             JOIN whatsapp_receipt_intakes i ON i.id = d.intake_id
             WHERE i.id = $1 AND d.phone_match_count = 1
               AND i.voucher_id IS NULL AND i.dismissed_at IS NULL`,
            [intakeId],
        );
        if (res.rows.length === 0) {
            throw new NotFoundException('Comprobante no encontrado, ya resuelto o descartado');
        }

        const { matched_user_id: userId, matched_group_id: groupId, raw_ocr_text: rawText, phone, caption, received_at: receivedAt } = res.rows[0] as {
            matched_user_id: string; matched_group_id: string; raw_ocr_text: string | null;
            phone: string; caption: string | null; received_at: Date;
        };
        const parsed = parseReceiptText(rawText || '');
        const allocationDate=receiptAllocationDate(parsed.date, receivedAt ? new Date(receivedAt) : new Date());
        if (parsed.amount === undefined) {
            await this.recordRetryDiagnosis(intakeId, parsed, rawText || '', null, { applied: false, reason: 'no_amount_parsed' });
            return { applied: false, reason: 'no_amount_parsed' };
        }

        const phoneMatches = phone ? await this.phoneResolution.findByPhone(phone) : [];
        const matchedPhone = phoneMatches.find((m) => m.groupId === groupId && m.userId === userId);
        if (phone && !matchedPhone) {
            await this.recordRetryDiagnosis(intakeId, parsed, rawText || '', null, { applied: false, reason: 'identity_changed' }, false, phoneMatches.length);
            return { applied: false, reason: 'identity_changed' };
        }
        if (matchedPhone && looksLikeOwnDestination(parsed.destinationName, matchedPhone)
            && !await this.autoApply.isVerifiedGroupDestination(groupId, parsed)) {
            await this.recordRetryDiagnosis(intakeId, parsed, rawText || '', null, { applied: false, reason: 'reversed_direction' }, true);
            return this.autoApply.requestReview({ intakeId, userId, groupId, amount: parsed.amount, transactionId: parsed.transactionId }, 'reversed_direction');
        }

        // Mismo criterio que ShadowModeService.processIntake: si el pago propio no
        // calza exacto, reintentar considerando a los dependientes (group_members.
        // family_head_id) antes de resignarse -- sin esto, reprocesar un comprobante
        // como el de Carolina Vera (paga la suya + la de un dependiente) seguiría
        // fallando igual que la primera vez. Ver resolveMultiUserAllocation para el
        // orden de prioridad de las pistas de texto (caption o mensaje aparte).
        let allocationResult = await this.allocation.buildAllocation(userId, groupId, parsed.amount,allocationDate);
        let candidateUserIds = [userId];
        let typeFilterByUser: Record<string, string[]> | undefined;
        let familyResidualDependentIds: string[] | undefined;
        const match = phoneMatches.find((m) => m.groupId === groupId);
        const dependents = match?.dependents || [];
        const needsContext = dependents.length > 0 || allocationResult.strategy !== 'exact_match' || allocationResult.ambiguousExactMatch;
        const contextText = needsContext ? await getContextText(this.db, phone, receivedAt, caption) : '';

        if (allocationResult.strategy !== 'exact_match' || allocationResult.ambiguousExactMatch) {
            const ownIntent = await resolveOwnTypeHint(this.allocation, userId, groupId, parsed.amount, contextText, allocationDate);
            if (ownIntent) {
                allocationResult = ownIntent.allocationResult;
                typeFilterByUser = ownIntent.typeFilterByUser;
            }
        }

        if (allocationResult.strategy !== 'exact_match' || allocationResult.ambiguousExactMatch) {
            if (dependents.length > 0) {
                const outcome = await resolveMultiUserAllocation(
                    this.allocation, userId, groupId, parsed.amount, dependents, contextText,
                    match?.formalDependentUserIds || [], allocationResult,allocationDate,
                );
                if (outcome.allocationResult.strategy === 'exact_match' && !outcome.allocationResult.ambiguousExactMatch) {
                    allocationResult = outcome.allocationResult;
                    candidateUserIds = outcome.candidateUserIds;
                    typeFilterByUser = outcome.typeFilterByUser;
                    familyResidualDependentIds = outcome.familyResidualDependentIds;
                }
            }
        }

        const result = await this.autoApply.tryApply({
            intakeId,
            userId,
            candidateUserIds,
            typeFilterByUser,
            familyResidualDependentIds,
            groupId,
            amount: parsed.amount,
            transactionId: parsed.transactionId || undefined,
            bankName: parsed.bankName || undefined,
            originName: parsed.originName || undefined,
            originAccount: parsed.originAccount || undefined,
            destinationName: parsed.destinationName || undefined,
            destinationAccount: parsed.destinationAccount || undefined,
            receiptDate: parsed.date || undefined,
            receivedAt,
            allocationResult,
        });
        await this.recordRetryDiagnosis(intakeId, parsed, rawText || '', allocationResult, result);
        return result;
    }

    private async recordRetryDiagnosis(
        intakeId: string, parsed: ReturnType<typeof parseReceiptText>, rawText: string,
        allocation: Awaited<ReturnType<AllocationService['buildAllocation']>> | null,
        outcome: AutoApplyOutcome, reversedDirection = false, phoneMatchCount = 1,
    ): Promise<void> {
        const diagnosis = diagnoseReceipt({ parsed, ocrText: rawText, phoneMatchCount, reversedDirection, allocation, autoApply: outcome });
        try {
            await this.db.query(
                'UPDATE shadow_voucher_decisions SET diagnosis = $2, auto_apply_reason = $3 WHERE intake_id = $1',
                [intakeId, JSON.stringify(diagnosis), outcome.applied ? null : outcome.reason],
            );
            await this.db.query(
                `INSERT INTO receipt_diagnostic_events (intake_id, stage, outcome, reason_code, evidence)
                 VALUES ($1, 'retry', $2, $3, $4)`,
                [intakeId, outcome.applied ? 'applied' : 'review', diagnosis.code, JSON.stringify(diagnosis.evidence)],
            );
        } catch (error) {
            this.logger.error(`No se pudo registrar el diagnóstico del reintento ${intakeId}`, error as Error);
        }
    }

    async getImagePath(intakeId: string): Promise<{ imagePath: string; mimetype: string }> {
        const res = await this.db.query(
            'SELECT image_path, mimetype FROM whatsapp_receipt_intakes WHERE id = $1',
            [intakeId],
        );
        if (res.rows.length === 0) {
            throw new NotFoundException('Comprobante no encontrado');
        }
        return { imagePath: res.rows[0].image_path, mimetype: res.rows[0].mimetype };
    }
}
