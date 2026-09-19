import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { AllocationService, AllocationResult } from '../charges/allocation.service';
import { OcrService } from '../charges/ocr.service';
import { classifyReceipt, parseReceiptText } from '../charges/receipt-parser';
import { PhoneResolutionService, PhoneMatch } from './phone-resolution.service';
import { findMentionedDependents, normalize } from './dependent-mention';
import { getContextText } from './context-text';
import { resolveMultiUserAllocation } from './multi-user-allocation';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { HumanizationService } from '../humanization/humanization.service';
import { AutoApplyService } from './auto-apply.service';
import { GroupsService } from '../groups/groups.service';
import { ecuadorPeriodKey } from '../notifications/fine-utils';

// Modo sombra: corre el pipeline completo (OCR -> parseo -> resolución de teléfono ->
// asignación propuesta) para un comprobante ya ingerido, pero SOLO registra la decisión
// en shadow_voucher_decisions -- nunca escribe en charges/vouchers ni dispara un mensaje
// de WhatsApp. Es la manera de medir qué tan bien funcionaría el registro automático
// antes de dejarlo mover dinero real.
// El OCR extrae "De"/"A" puramente por posición en el texto del comprobante, sin
// entender de qué lado está el dinero -- ver receipt-parser.ts. Cuando el REMITENTE de
// WhatsApp (ya identificado por teléfono) es en realidad el DESTINATARIO de la
// transferencia, es porque el admin le envió dinero a ese socio (ej. desembolso de un
// préstamo) y reenvió el comprobante por el mismo canal -- no un pago del socio hacia
// el grupo. Caso real: comprobante de $399.59 con "A Ponce Mendoza Johanna Elizabeth /
// De Andrade Velez Nixon Josue" enviado desde el teléfono de Johanna, tratado como si
// ella hubiera pagado. Requerir que AMBOS nombre y apellido aparezcan (no uno solo)
// evita falsos positivos por coincidencia de un nombre común.
function looksLikeOwnDestination(destinationName: string | undefined, member: PhoneMatch): boolean {
    if (!destinationName) return false;
    const normalized = normalize(destinationName);
    const first = normalize(member.firstName || '');
    const last = normalize(member.lastName || '');
    if (!first || !last) return false;
    return normalized.includes(first) && normalized.includes(last);
}

@Injectable()
export class ShadowModeService implements OnApplicationBootstrap {
    private readonly logger = new Logger(ShadowModeService.name);
    private reconciling = false;

    constructor(
        private readonly db: DatabaseService,
        private readonly ocr: OcrService,
        private readonly phoneResolution: PhoneResolutionService,
        private readonly allocation: AllocationService,
        private readonly notificationQueue: NotificationQueueService,
        private readonly humanization: HumanizationService,
        private readonly autoApply: AutoApplyService,
        private readonly groups: GroupsService,
    ) { }

    // El webhook dispara processIntake fire-and-forget (no bloquea la respuesta a n8n) y
    // NO hay reintento: si processIntake se cae a mitad -- el OCR revienta, un timeout, o
    // el proceso muere en un redeploy -- el intake queda con processed_at IS NULL para
    // siempre y el comprobante del socio se pierde en silencio. Al arrancar (y cada 15
    // min) se reprocesan los pendientes. Mismo patrón que reconcileStuckMessages de la
    // cola de notificaciones.
    async onApplicationBootstrap(): Promise<void> {
        this.reconcileUnprocessedIntakes().catch((err) => {
            this.logger.error('Fallo al reconciliar intakes sin procesar al arrancar', err);
        });
    }

    // Cada 15 min cubre el caso raro en que processIntake se cae mientras el proceso sigue
    // vivo (no un redeploy, que ya lo cubre el bootstrap). Usa hora real (no TimeService):
    // es un efecto de mundo real, ver la nota del reloj simulado en CLAUDE.md.
    @Cron('*/15 * * * *')
    async reconcileCron(): Promise<void> {
        await this.reconcileUnprocessedIntakes();
    }

    // Reprocesa intakes atascados, acotado a la ventana [2 días, 2 min]: el borde inferior
    // evita reintentar para siempre un intake permanentemente roto (imagen corrupta que el
    // OCR nunca podrá leer); el superior evita pisar uno que justo se está procesando.
    // processIntake es idempotente (relee WHERE processed_at IS NULL), así que un doble
    // disparo -- bootstrap + cron -- no duplica nada. Se procesan de a uno para no saturar
    // el OCR. `reconciling` evita que dos corridas se solapen.
    private async reconcileUnprocessedIntakes(): Promise<void> {
        if (this.reconciling) return;
        this.reconciling = true;
        try {
            const stuck = await this.db.query(
                `SELECT id FROM whatsapp_receipt_intakes
                 WHERE processed_at IS NULL AND dismissed_at IS NULL
                   AND received_at < NOW() - INTERVAL '2 minutes'
                   AND received_at > NOW() - INTERVAL '2 days'
                 ORDER BY received_at ASC`,
            );
            if (stuck.rows.length === 0) return;
            this.logger.warn(`${stuck.rows.length} comprobante(s) quedaron sin procesar (probable caída a mitad) -- reprocesando.`);
            for (const row of stuck.rows) {
                try {
                    await this.processIntake(row.id);
                } catch (err) {
                    this.logger.error(`No se pudo reprocesar el intake ${row.id}`, err as Error);
                }
            }
        } finally {
            this.reconciling = false;
        }
    }

    async processIntake(intakeId: string): Promise<void> {
        const intakeRes = await this.db.query(
            `SELECT id, phone, image_path, caption, received_at FROM whatsapp_receipt_intakes WHERE id = $1 AND processed_at IS NULL`,
            [intakeId],
        );
        if (intakeRes.rows.length === 0) return; // ya procesado, o no existe -- no hay nada que hacer

        const intake = intakeRes.rows[0];

        const text = await this.ocr.extractText(intake.image_path);
        const parsed = parseReceiptText(text);
        const classification = classifyReceipt(text, parsed);

        const matches = await this.phoneResolution.findByPhone(intake.phone);

        let matchedUserId: string | null = null;
        let matchedGroupId: string | null = null;
        let allocationStrategy: string | null = null;
        let proposedAllocations: unknown[] = [];
        let leftoverAmount: number | null = null;
        let autoApplyOutcome: { applied: boolean; reason?: string } | null = null;
        let shadowDecisionSaved = false;
        let duplicateOfIntakeId: string | null = null;

        // Comprobante con el destinatario y el remitente al revés (ver
        // looksLikeOwnDestination) -- no es un pago entrante de este socio, así que ni
        // siquiera entra a la búsqueda de asignación/autonomía. Se loguea aparte para
        // distinguirlo de un intake que simplemente no matcheó nada.
        const reversedDirection = matches.length === 1 && looksLikeOwnDestination(parsed.destinationName, matches[0]);
        if (reversedDirection) {
            this.logger.log(`Modo sombra: intake ${intake.id} -> comprobante con dirección invertida (destinatario = remitente de WhatsApp), no se trata como pago entrante`);
        }

        // Solo se propone una asignación si el teléfono resuelve a EXACTAMENTE un
        // miembro (no ambiguo), se pudo extraer un monto del comprobante, y la
        // dirección del dinero no está invertida -- en cualquier otro caso queda
        // registrado como "no se pudo proponer nada" en vez de adivinar.
        if (matches.length === 1 && parsed.amount !== undefined && !reversedDirection) {
            matchedUserId = matches[0].userId;
            matchedGroupId = matches[0].groupId;
            const dependents = matches[0].dependents || [];

            let allocationResult: AllocationResult =
                await this.allocation.buildAllocation(matchedUserId, matchedGroupId, parsed.amount);
            let candidateUserIds = [matchedUserId];

            // Una mención explícita de un dependiente prevalece sobre un match propio:
            // antes el aporte futuro del jefe podía ganar solo porque coincidía primero.
            // Sin evidencia en el texto, solo se amplía a la familia si el pago propio
            // no calza, para no repartir dinero entre familiares a ciegas.
            if (dependents.length > 0) {
                const contextText = await getContextText(this.db, intake.phone, intake.received_at, intake.caption);
                const hasNamedDependent = findMentionedDependents(contextText, dependents).length > 0;
                if (allocationResult.strategy !== 'exact_match' || hasNamedDependent) {
                    const outcome = await resolveMultiUserAllocation(
                        this.allocation, matchedUserId, matchedGroupId, parsed.amount, dependents, contextText,
                    );
                    if (outcome.allocationResult.strategy === 'exact_match') {
                        allocationResult = outcome.allocationResult;
                        candidateUserIds = outcome.candidateUserIds;
                    }
                }
            }

            allocationStrategy = allocationResult.strategy;
            proposedAllocations = allocationResult.allocations;
            leftoverAmount = allocationResult.leftoverAmount;

            // La fila de shadow_voucher_decisions se guarda ACÁ, antes de intentar la
            // autonomía real -- tryApply() dispara notifyReceiptStatus en segundo plano
            // (sin esperar su promesa) apenas confirma el voucher, y esa función resuelve
            // la identidad del remitente leyendo justo esta fila por intake_id. Si el
            // INSERT quedara para el final de processIntake (como antes), quedaba en
            // carrera contra notifyReceiptStatus: la fila podía no existir todavía cuando
            // se leía, y la notificación se perdía en silencio (sin error, sin fila en
            // notification_logs) -- caso real: comprobante de Nixon Andrade.
            await this.insertShadowDecision(intake, classification, parsed, matches.length, matchedUserId, matchedGroupId, allocationStrategy, proposedAllocations, leftoverAmount, text);
            shadowDecisionSaved = true;

            // Se consulta antes de la autonomía: un reenvío idéntico no debe llegar a
            // aplicar dinero ni siquiera si el primero todavía espera revisión.
            duplicateOfIntakeId = await this.findEquivalentPendingIntake(intake, parsed);

            // Autonomía real (Fase 8B): si califica, se aplica el pago de verdad acá
            // mismo -- ver AutoApplyService para los criterios concretos y el blindaje
            // de concurrencia (advisory lock por usuario).
            if (!duplicateOfIntakeId) {
                const result = await this.autoApply.tryApply({
                intakeId: intake.id,
                userId: matchedUserId,
                candidateUserIds,
                groupId: matchedGroupId,
                amount: parsed.amount,
                transactionId: parsed.transactionId || undefined,
                bankName: parsed.bankName || undefined,
                originName: parsed.originName || undefined,
                originAccount: parsed.originAccount || undefined,
                destinationName: parsed.destinationName || undefined,
                destinationAccount: parsed.destinationAccount || undefined,
                receiptDate: parsed.date || undefined,
                allocationResult,
                });
                autoApplyOutcome = result.applied
                    ? { applied: true }
                    : { applied: false, reason: result.reason };
            }
        } else if (matches.length === 1 && parsed.amount === undefined) {
            // El teléfono SÍ resuelve a un único miembro pero el OCR no logró extraer
            // un monto -- falla de procesamiento genuina (no un problema de identidad,
            // así que hay a quién avisarle). Si un número no matchea a nadie o es
            // ambiguo, deliberadamente no se notifica nada -- no hay una identidad
            // clara y evita filtrarle información de la app a un número desconocido.
            await this.notifyProcessingFailure(intake.phone, matches[0].userId, matches[0].groupId);
        }

        if (!shadowDecisionSaved) {
            await this.insertShadowDecision(intake, classification, parsed, matches.length, matchedUserId, matchedGroupId, allocationStrategy, proposedAllocations, leftoverAmount, text);
            duplicateOfIntakeId = await this.findEquivalentPendingIntake(intake, parsed);
        }

        // El message_id evita reintentos del mismo webhook, pero no cubre que una persona
        // reenvíe la misma imagen y WhatsApp le asigne otro identificador. Solo se descarta
        // automáticamente cuando las cuatro pistas objetivas coinciden: mismo remitente,
        // banco, número de transacción y monto. Nunca toca vouchers ni cargos; los casos
        // con una sola pista igual siguen en revisión humana.
        if (duplicateOfIntakeId) {
            await this.db.query(
                `UPDATE whatsapp_receipt_intakes
                 SET dismissed_at = NOW(), dismissed_by = 'auto',
                     dismissed_reason = $2, processed_at = NOW()
                 WHERE id = $1 AND voucher_id IS NULL AND dismissed_at IS NULL`,
                [intake.id, `Reenvío duplicado del comprobante ${duplicateOfIntakeId}`],
            );
            this.logger.log(`Intake ${intake.id} descartado como reenvío del intake ${duplicateOfIntakeId}`);
            return;
        }

        await this.db.query('UPDATE whatsapp_receipt_intakes SET processed_at = NOW() WHERE id = $1', [intake.id]);

        const autoApplyLog = autoApplyOutcome
            ? autoApplyOutcome.applied
                ? ', auto-aplicado: sí'
                : `, auto-aplicado: no (${autoApplyOutcome.reason})`
            : '';
        this.logger.log(
            `Modo sombra: intake ${intake.id} -> ${matches.length} match(es) de teléfono, ` +
            `confianza ${classification.confidenceScore}, estrategia ${allocationStrategy || 'ninguna'}${autoApplyLog}`,
        );
    }

    private async insertShadowDecision(
        intake: { id: string },
        classification: { receiptType: string; confidenceScore: number },
        parsed: { amount?: number; date?: string; bankName?: string; transactionId?: string },
        phoneMatchCount: number,
        matchedUserId: string | null,
        matchedGroupId: string | null,
        allocationStrategy: string | null,
        proposedAllocations: unknown[],
        leftoverAmount: number | null,
        rawText: string,
    ): Promise<void> {
        await this.db.query(
            `INSERT INTO shadow_voucher_decisions (
                intake_id, phone_match_count, matched_user_id, matched_group_id,
                receipt_type, confidence_score, parsed_amount, parsed_date,
                parsed_bank_name, parsed_transaction_id, allocation_strategy,
                proposed_allocations, leftover_amount, raw_ocr_text
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [
                intake.id,
                phoneMatchCount,
                matchedUserId,
                matchedGroupId,
                classification.receiptType,
                classification.confidenceScore,
                parsed.amount ?? null,
                parsed.date || null,
                parsed.bankName || null,
                parsed.transactionId || null,
                allocationStrategy,
                JSON.stringify(proposedAllocations),
                leftoverAmount,
                rawText || null,
            ],
        );
    }

    private async findEquivalentPendingIntake(
        intake: { id: string; phone: string; received_at?: Date },
        parsed: { amount?: number; bankName?: string; transactionId?: string },
    ): Promise<string | null> {
        if (!parsed.transactionId || parsed.amount === undefined) return null;

        const res = await this.db.query(
            `SELECT i.id
             FROM whatsapp_receipt_intakes i
             JOIN shadow_voucher_decisions d ON d.intake_id = i.id
             WHERE i.id <> $1
               AND i.phone = $2
               AND i.voucher_id IS NULL
               AND i.dismissed_at IS NULL
               AND d.parsed_transaction_id = $3
               AND COALESCE(d.parsed_bank_name, '') = COALESCE($4, '')
               AND d.parsed_amount = $5
             ORDER BY i.received_at ASC
             LIMIT 1`,
            [intake.id, intake.phone, parsed.transactionId, parsed.bankName || null, parsed.amount],
        );
        return res.rows[0]?.id || null;
    }

    // Se llama ANTES de insertar la decisión de este intake, para que
    // countConsecutiveFailures solo vea el historial previo -- así la 1ra falla manda
    // "reenviá" y recién la 2da (o más) consecutiva escala a un administrador. Nunca
    // lanza: un problema notificando no debe afectar el resto del pipeline.
    private async notifyProcessingFailure(phone: string, userId: string, groupId: string): Promise<void> {
        try {
            const userRes = await this.db.query('SELECT first_name, second_name FROM users WHERE id = $1', [userId]);
            const firstName = userRes.rows[0]?.first_name || 'Usuario';
            const fullName = userRes.rows[0]
                ? `${userRes.rows[0].first_name} ${userRes.rows[0].second_name || ''}`.trim()
                : firstName;

            const priorFailures = await this.countConsecutiveFailures(phone);
            const isEscalation = priorFailures >= 1;
            const subtype = isEscalation ? 'receipt_escalated' : 'receipt_processing_failed';
            const { text, delaySeconds } = this.humanization.getResponse(subtype, { firstName });
            const currentPeriodKey = ecuadorPeriodKey();

            const logRes = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, phone, member_name, category, message, status, subtype, period)
                 VALUES ($1, $2, $3, $4, 'receipt_status', $5, 'queued', $6, $7) RETURNING id`,
                [groupId, userId, phone, firstName, text, subtype, currentPeriodKey],
            );
            const logId = logRes.rows[0].id;

            this.notificationQueue.enqueue(phone, text, async (success, error) => {
                try {
                    // $1 no se puede reusar en SET status = $1 y en CASE WHEN $1 = 'sent' --
                    // Postgres deduce dos tipos distintos para el mismo parámetro (varchar
                    // de la columna vs. text del literal). El booleano `success` va aparte.
                    await this.db.query(
                        `UPDATE notification_logs
                         SET status = $1, error = $2, sent_at = CASE WHEN $4 THEN NOW() ELSE sent_at END
                         WHERE id = $3`,
                        [success ? 'sent' : 'failed', error || null, logId, success],
                    );
                } catch (err) {
                    this.logger.error(`No se pudo actualizar notification_logs ${logId}`, err as Error);
                }
            }, { priority: 'high', delaySeconds: Math.min(45, delaySeconds) });

            // 2da falla consecutiva -- ya no alcanza con avisarle al miembro que un
            // humano lo va a atender, hay que avisarle a un humano de verdad.
            if (isEscalation) {
                await this.escalateToAdmin(groupId, userId, fullName);
            }
        } catch (error) {
            this.logger.error(`notifyProcessingFailure falló para ${phone}`, error as Error);
        }
    }

    private async escalateToAdmin(groupId: string, userId: string, memberName: string): Promise<void> {
        const adminPhones = await this.groups.getGroupAdminPhones(groupId);
        if (adminPhones.length === 0) {
            this.logger.warn(`Grupo ${groupId} no tiene ningún administrador asignado -- no se pudo alertar la falla repetida de OCR de ${memberName}`);
            return;
        }

        const message = `⚠️ ${memberName} volvió a mandar un comprobante que no se pudo leer (2da vez seguida). Revísalo en el panel de Pagos.`;
        const currentPeriodKey = ecuadorPeriodKey();
        for (const phone of adminPhones) {
            const logRes = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, phone, member_name, category, message, status, subtype, period)
                 VALUES ($1, $2, $3, $4, 'receipt_status', $5, 'queued', 'admin_alert', $6) RETURNING id`,
                [groupId, userId, phone, memberName, message, currentPeriodKey],
            );
            const logId = logRes.rows[0].id;
            this.notificationQueue.enqueue(phone, message, async (success, error) => {
                try {
                    // $1 no se puede reusar en SET status = $1 y en CASE WHEN $1 = 'sent' --
                    // Postgres deduce dos tipos distintos para el mismo parámetro (varchar
                    // de la columna vs. text del literal). El booleano `success` va aparte.
                    await this.db.query(
                        `UPDATE notification_logs
                         SET status = $1, error = $2, sent_at = CASE WHEN $4 THEN NOW() ELSE sent_at END
                         WHERE id = $3`,
                        [success ? 'sent' : 'failed', error || null, logId, success],
                    );
                } catch (err) {
                    this.logger.error(`No se pudo actualizar notification_logs ${logId}`, err as Error);
                }
            }, { priority: 'high' });
        }
    }

    // Cuenta fallas de OCR consecutivas para este teléfono, empezando por la más
    // reciente, hasta toparse con un comprobante que sí se registró con éxito
    // (voucher_id) o con uno que sí tuvo un monto legible (aunque no se haya aplicado)
    // -- cualquiera de los dos corta la racha de "no se puede leer nada de este número".
    private async countConsecutiveFailures(phone: string): Promise<number> {
        const res = await this.db.query(
            `SELECT d.parsed_amount, i.voucher_id
             FROM shadow_voucher_decisions d
             JOIN whatsapp_receipt_intakes i ON i.id = d.intake_id
             WHERE i.phone = $1
             ORDER BY i.received_at DESC`,
            [phone],
        );

        let count = 0;
        for (const row of res.rows) {
            if (row.voucher_id) break;
            if (row.parsed_amount === null) count++;
            else break;
        }
        return count;
    }
}
