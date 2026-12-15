import { plausibleReceiptDate, receiptAllocationDate } from '../charges/payment-date';
import { Injectable, Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { AdminChannelService } from '../notifications/admin-channel.service';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { AllocationService, AllocationResult } from '../charges/allocation.service';
import { amountConfirmedByOcr, OcrService } from '../charges/ocr.service';
import { classifyReceipt, isUnverifiedDocument, parseReceiptText } from '../charges/receipt-parser';
import { PhoneResolutionService } from './phone-resolution.service';
import { findMentionedDependents } from './dependent-mention';
import { getContextText } from './context-text';
import { resolveMultiUserAllocation } from './multi-user-allocation';
import { NotificationQueueService } from '../notifications/notification-queue.service';
import { HumanizationService } from '../humanization/humanization.service';
import { AutoApplyService } from './auto-apply.service';
import { GroupsService } from '../groups/groups.service';
import { ecuadorPeriodKey } from '../notifications/fine-utils';
import { buildAdminReceiptAlertMessage, ecDate, safeInline, title } from '../messaging/message-catalog';
import { diagnoseReceipt, ReceiptDiagnosis } from './receipt-diagnosis';
import { looksLikeOwnDestination } from './payment-direction';
import { detectNotAReceipt, NotAReceiptVerdict } from './not-a-receipt';
import { WhatsAppService } from '../whatsapp.service';
import { resolveOwnTypeHint } from './single-user-intent';
import { detectExtraSavingsIntent, ExtraSavingsIntent } from './extra-savings-intent';
import { usesCapitalBooks } from '../capital/capital-funding';
import { ReceiptGroupChoiceService } from './receipt-group-choice.service';
import { fullNameSql } from '../common/member-name';

// Procesa OCR, identidad y asignación. Conserva la propuesta antes de intentar la
// autoaplicación real; los casos que no califican permanecen para revisión humana.
// El OCR extrae "De"/"A" puramente por posición en el texto del comprobante, sin
// entender de qué lado está el dinero -- ver receipt-parser.ts. Cuando el REMITENTE de
// WhatsApp (ya identificado por teléfono) es en realidad el DESTINATARIO de la
// transferencia, es porque el admin le envió dinero a ese socio (ej. desembolso de un
// préstamo) y reenvió el comprobante por el mismo canal -- no un pago del socio hacia
// el grupo. Caso real: comprobante de $399.59 con "A Ponce Mendoza Johanna Elizabeth /
// De Andrade Velez Nixon Josue" enviado desde el teléfono de Johanna, tratado como si
// ella hubiera pagado. Requerir que AMBOS nombre y apellido aparezcan (no uno solo)
// evita falsos positivos por coincidencia de un nombre común.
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
        private readonly groupChoice: ReceiptGroupChoiceService,
        @Optional() private readonly adminChannel?: AdminChannelService,
        @Optional() private readonly whatsapp?: WhatsAppService,
    ) { }

    // El webhook dispara processIntake fire-and-forget (no bloquea la respuesta a n8n) y
    // NO hay reintento: si processIntake se cae a mitad -- el OCR revienta, un timeout, o
    // el proceso muere en un redeploy -- el intake queda con processed_at IS NULL para
    // siempre y el comprobante del socio se pierde en silencio. Al arrancar (y cada 15
    // min) se reprocesan los pendientes. Mismo patrón que recoverPending de la cola de
    // notificaciones (NotificationQueueService).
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

    // Recupera comprobantes de cualquier antigüedad, con cinco intentos y espera entre
    // ellos. Las leases impiden que dos procesos trabajen sobre la misma recepción.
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
                   AND processing_attempts < 5
                   AND next_processing_at <= NOW()
                   AND (processing_lease_until IS NULL OR processing_lease_until < NOW())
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

    async processIntake(intakeId: string, manual = false): Promise<void> {
        const claim = await this.db.query(
            `UPDATE whatsapp_receipt_intakes SET processing_lease_until = NOW() + INTERVAL '5 minutes',
                 processing_attempts = CASE WHEN $2 THEN 1 ELSE processing_attempts + 1 END,
                 processed_at = CASE WHEN $2 THEN NULL ELSE processed_at END
             WHERE id = $1 AND (processed_at IS NULL OR $2) AND voucher_id IS NULL AND dismissed_at IS NULL
               AND (processing_lease_until IS NULL OR processing_lease_until < NOW())
               AND ($2 OR (processing_attempts < 5 AND next_processing_at <= NOW()))
             RETURNING id, processing_attempts`, [intakeId, manual],
        );
        if (!claim.rows.length) return;
        try {
            await this.processClaimedIntake(intakeId);
            await this.db.query(`UPDATE whatsapp_receipt_intakes SET processing_error = NULL, processing_lease_until = NULL WHERE id = $1`, [intakeId]);
        } catch (error) {
            const description = error instanceof Error ? error.message : 'Error de procesamiento';
            const retrySeconds = Math.min(3600, 60 * 2 ** Number(claim.rows[0].processing_attempts || 1));
            await this.db.query(`UPDATE whatsapp_receipt_intakes SET processing_error = $2,
                processing_lease_until = NULL, next_processing_at = NOW() + ($3 * INTERVAL '1 second')
                WHERE id = $1 AND voucher_id IS NULL`, [intakeId, description.slice(0, 1000), retrySeconds]);
            await this.recordDiagnosticEvent(intakeId, 'processing', 'failed', 'processing_failure', { retryable: true });
            await this.db.query(`UPDATE shadow_voucher_decisions SET diagnosis = $2 WHERE intake_id = $1`, [intakeId, JSON.stringify({
                category: 'system', code: 'processing_failure', summary: 'SOMA no pudo completar el procesamiento',
                action: 'Revisar el servicio y reintentar este comprobante; no pedir otro pago.', evidence: { retryable: true },
            })]);
            await this.notifySystemFailure(intakeId).catch(cause => this.logger.error('No se pudo notificar un fallo de comprobante', cause));
            throw error;
        }
    }

    /** Solo grupos con bolsas de capital (2027+) reconocen "ahorro extra" en el texto. */
    private async extraSavingsIntent(groupId: string, intake: { phone: string; received_at: Date; caption: string | null }): Promise<ExtraSavingsIntent> {
        const group = await this.db.query('SELECT capital_books FROM savings_groups WHERE id = $1', [groupId]);
        if (!usesCapitalBooks((group.rows[0] as { capital_books?: boolean } | undefined)?.capital_books)) return 'none';
        return detectExtraSavingsIntent(await getContextText(this.db, intake.phone, intake.received_at, intake.caption));
    }

    private async notifySystemFailure(intakeId: string): Promise<void> {
        const result = await this.db.query(`SELECT i.phone, i.received_at, d.matched_user_id, d.matched_group_id, d.parsed_bank_name, d.parsed_transaction_id,
                ${fullNameSql('u')} AS member_name
            FROM whatsapp_receipt_intakes i LEFT JOIN shadow_voucher_decisions d ON d.intake_id=i.id
            LEFT JOIN users u ON u.id = d.matched_user_id
            WHERE i.id=$1 AND i.voucher_id IS NULL`, [intakeId]);
        const row = result.rows[0];
        if (!row) return;
        const adminPhones = row.matched_group_id ? await this.groups.getGroupAdminPhones(row.matched_group_id) : [];
        if (process.env.ADMIN_WHATSAPP_PHONE) adminPhones.push(process.env.ADMIN_WHATSAPP_PHONE);
        // El administrador de SOMA recibe en su canal de administración, si lo tiene.
        const adminTargets = this.adminChannel ? await this.adminChannel.replaceAdminPhone(adminPhones) : [...new Set(adminPhones)];
        // Solo la administración: al socio no se le escribe que su comprobante quedó
        // pendiente (decisión del usuario, 2026-12-14: confundía).
        const destinations = adminTargets.map(phone => ({ phone }));
        const receiptKey = row.parsed_transaction_id
            ? `${row.matched_group_id}:${row.matched_user_id}:${row.parsed_bank_name || ''}:${row.parsed_transaction_id}`
            : intakeId;
        for (const destination of destinations) {
            // Sin identificadores internos: desde el celular el admin necesita saber de
            // quién es, no un UUID.
            const message = [title('Comprobante con error técnico'),
                `De: ${safeInline(row.member_name as string | null, `número ${String(row.phone)}`)}${row.received_at ? ` · recibido el ${ecDate(row.received_at as Date)}` : ''}`,
                'SOMA no pudo terminar de procesarlo. Ábrelo en Revisar Pagos y reintenta; no registres de nuevo un pago que ya esté aplicado.'].join('\n\n');
            const inserted = await this.db.query(`INSERT INTO notification_logs (group_id,user_id,phone,category,subtype,message,status,receipt_key)
                VALUES ($1,$2,$3,'receipt_status','processing_failure',$4,'queued',$5)
                ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
                [row.matched_group_id, row.matched_user_id, destination.phone, message, `processing:${receiptKey}:${destination.phone.replace(/\D/g, '').replace(/^0(?=9)/, '593')}`]);
            if (!inserted.rows.length) continue;
            await this.notificationQueue.enqueue(destination.phone, message, async () => {}, { priority: 'high', logIds: [inserted.rows[0].id] });
        }
    }

    private async processClaimedIntake(intakeId: string): Promise<void> {

        const intakeRes = await this.db.query(
            // chat_jid/chosen_group_id vía to_jsonb: así no falla en los minutos entre el
            // deploy y la migración que los agrega.
            `SELECT i.id, i.phone, i.image_path, i.caption, i.received_at, i.message_id,
                    to_jsonb(i) ->> 'chat_jid' AS chat_jid, to_jsonb(i) ->> 'chosen_group_id' AS chosen_group_id,
                    to_jsonb(i) ->> 'group_choice_source' AS group_choice_source
             FROM whatsapp_receipt_intakes i WHERE i.id = $1 AND i.processed_at IS NULL AND i.voucher_id IS NULL AND i.dismissed_at IS NULL`,
            [intakeId],
        );
        if (intakeRes.rows.length === 0) return; // ya procesado, o no existe -- no hay nada que hacer

        const intake = intakeRes.rows[0] as {
            id: string; phone: string; image_path: string; caption: string | null; received_at: Date;
            chat_jid: string | null; chosen_group_id: string | null; group_choice_source?: string | null; message_id?: string | null;
        };

        let text: string;
        let amountCheck: number | null = null;
        try {
            ({ text, amountCheck } = await this.ocr.extractReceipt(intake.image_path));
        } catch (error) {
            // A service/OCR exception is a system failure, not an illegible receipt.
            try {
                await this.recordDiagnosticEvent(intake.id, 'ocr', 'failed', 'ocr_service_failure', { retryable: true });
            } catch (auditError) {
                this.logger.error(`No se pudo auditar el fallo OCR del intake ${intake.id}`, auditError as Error);
            }
            throw error;
        }
        const parsed = parseReceiptText(text);
        // Un año imposible («2094» en un recibo térmico de 2026) no se usa ni se muestra.
        parsed.date = plausibleReceiptDate(parsed.date, new Date(intake.received_at));
        // Dos lecturas independientes del monto tienen que coincidir para registrarlo solo
        // (docs/ocr-banco-de-pruebas.md); si no, AutoApplyService lo manda a revisión.
        const amountConfirmed = amountConfirmedByOcr(parsed.amount, amountCheck);
        const allocationDate=receiptAllocationDate(parsed.date, new Date(intake.received_at));
        const classification = classifyReceipt(text, parsed);
        const unverifiedDocument = isUnverifiedDocument(text, parsed, classification);
        // Una captura de la propia app de SOMA (login, panel, tabla del reparto) no es un pago:
        // se descarta sola, sin preguntar el grupo, sin avisar a nadie y sin pasar a revisión
        // (docs/comprobantes-que-no-son-pago.md).
        const notAReceipt = detectNotAReceipt(text, parsed);

        const explicitGroups = [...String(intake.caption || '').matchAll(/#grupo:([a-z0-9-]+)/gi)].map(match => match[1].toLowerCase());
        const uniqueGroups = [...new Set(explicitGroups)];
        // A group must be explicit on this receipt and belong to the sender. Never guess between groups.
        let matches = uniqueGroups.length > 1 ? [] : uniqueGroups.length === 1
            ? await this.phoneResolution.findByPhone(intake.phone, uniqueGroups[0])
            : await this.phoneResolution.findByPhone(intake.phone);
        // El teléfono está en más de un grupo: la respuesta del socio, el grupo de WhatsApp
        // vinculado o lo que escribió deciden a cuál va (docs/comprobantes-varios-grupos.md).
        if (uniqueGroups.length === 0 && ReceiptGroupChoiceService.spansGroups(matches)) {
            try {
                const choice = await this.groupChoice.resolve(intake, matches, parsed.amount, allocationDate);
                if (choice) matches = matches.filter((match) => match.groupId === choice.groupId);
            } catch (error) {
                this.logger.error(`No se pudo elegir el grupo del intake ${intake.id}`, error as Error);
            }
        }

        let matchedUserId: string | null = null;
        let matchedGroupId: string | null = null;
        let allocationStrategy: string | null = null;
        let proposedAllocations: unknown[] = [];
        let leftoverAmount: number | null = null;
        let autoApplyOutcome: { applied: boolean; reason?: string } | null = null;
        let allocationForDiagnosis: AllocationResult | null = null;
        let shadowDecisionSaved = false;
        let duplicateOfIntakeId: string | null = null;

        // Ser destinatario no descarta el aporte propio del titular de la cuenta
        // del grupo. Exigir la cuenta configurada; los desembolsos a otras cuentas
        // siguen fuera de la asignación automática y quedan para revisión con aviso.
        const ownDestination = matches.length === 1 && looksLikeOwnDestination(parsed.destinationName, matches[0]);
        const reversedDirection = ownDestination && !await this.autoApply.isVerifiedGroupDestination(matches[0].groupId, parsed);
        // Identidad y dirección del dinero son hechos distintos. Conservar el socio
        // permite mostrar el comprobante y avisar incluso cuando exige revisión.
        if (matches.length === 1) {
            matchedUserId = matches[0].userId;
            matchedGroupId = matches[0].groupId;
        }
        // Save OCR and identity before allocation can fail. The intake remains visible.
        await this.insertShadowDecision(intake, classification, parsed, matches.length, matchedUserId, matchedGroupId,
            null, [], null, text, diagnoseReceipt({ parsed, ocrText: text, amountCheck, phoneMatchCount: matches.length, reversedDirection, notAReceipt }));

        if (notAReceipt) {
            await this.dismissNotAReceipt(intake.id, notAReceipt);
            return;
        }

        if (reversedDirection) {
            this.logger.log(`Modo sombra: intake ${intake.id} -> comprobante con dirección invertida (destinatario = remitente de WhatsApp), no se trata como pago entrante`);
        }

        // Solo se propone una asignación si el teléfono resuelve a EXACTAMENTE un
        // miembro (no ambiguo), se pudo extraer un monto del comprobante, y la
        // dirección del dinero no está invertida -- en cualquier otro caso queda
        // registrado como "no se pudo proponer nada" en vez de adivinar.
        // Fase 2 del ahorro extra (docs/ahorro-extra.md §4.4): en grupos 2027+, si el socio
        // escribió "ahorro extra", el comprobante completo es un depósito y no se reparte en
        // cargos. Un mensaje mixto ("la cuota y el resto ahorro extra") va siempre a revisión.
        const extraIntent: ExtraSavingsIntent = matches.length === 1 && parsed.amount !== undefined && !reversedDirection
            ? await this.extraSavingsIntent(matches[0].groupId, intake)
            : 'none';
        if (extraIntent !== 'none' && parsed.amount !== undefined) {
            matchedUserId = matches[0].userId;
            matchedGroupId = matches[0].groupId;
            allocationStrategy = extraIntent === 'mixed' ? 'extra_savings_mixed' : 'extra_savings';
            await this.insertShadowDecision(intake, classification, parsed, matches.length, matchedUserId, matchedGroupId, allocationStrategy, [], null, text,
                diagnoseReceipt({ parsed, ocrText: text, amountCheck, phoneMatchCount: matches.length, reversedDirection }));
            shadowDecisionSaved = true;
            duplicateOfIntakeId = await this.findEquivalentPendingIntake(intake, parsed);
            if (!duplicateOfIntakeId && !unverifiedDocument) {
                const request = {
                    intakeId: intake.id,
                    userId: matchedUserId,
                    groupId: matchedGroupId,
                    amount: parsed.amount,
                    transactionId: parsed.transactionId || undefined,
                    bankName: parsed.bankName || undefined,
                    originName: parsed.originName || undefined,
                    originAccount: parsed.originAccount || undefined,
                    destinationName: parsed.destinationName || undefined,
                    destinationAccount: parsed.destinationAccount || undefined,
                    receiptDate: parsed.date || undefined,
                    receivedAt: intake.received_at,
                    amountConfirmed,
                };
                const result = extraIntent === 'mixed'
                    ? await this.autoApply.requestReview(request, 'extra_savings_mixed')
                    : await this.autoApply.tryApplyExtraSavings(request);
                autoApplyOutcome = result.applied ? { applied: true } : { applied: false, reason: result.reason };
            } else if (unverifiedDocument) {
                autoApplyOutcome = { applied: false, reason: 'document_unverified' };
            }
        } else if (matches.length === 1 && parsed.amount !== undefined && !reversedDirection) {
            matchedUserId = matches[0].userId;
            matchedGroupId = matches[0].groupId;
            const dependents = matches[0].dependents || [];

            let allocationResult: AllocationResult =
                await this.allocation.buildAllocation(matchedUserId, matchedGroupId, parsed.amount,allocationDate);
            let candidateUserIds = [matchedUserId];
            let typeFilterByUser: Record<string, string[]> | undefined;
            let familyResidualDependentIds: string[] | undefined;
            const needsContext = dependents.length > 0 || allocationResult.strategy !== 'exact_match' || allocationResult.ambiguousExactMatch;
            const contextText = needsContext
                ? await getContextText(this.db, intake.phone, intake.received_at, intake.caption)
                : '';

            if (allocationResult.strategy !== 'exact_match' || allocationResult.ambiguousExactMatch) {
                const ownIntent = await resolveOwnTypeHint(
                    this.allocation, matchedUserId, matchedGroupId, parsed.amount, contextText, allocationDate,
                );
                if (ownIntent) {
                    allocationResult = ownIntent.allocationResult;
                    typeFilterByUser = ownIntent.typeFilterByUser;
                }
            }

            // Una mención explícita de un dependiente prevalece sobre un match propio:
            // antes el aporte futuro del jefe podía ganar solo porque coincidía primero.
            // Sin evidencia en el texto, solo se amplía a la familia si el pago propio
            // no calza, para no repartir dinero entre familiares a ciegas.
            if (dependents.length > 0) {
                const hasNamedDependent = findMentionedDependents(contextText, dependents).length > 0;
                if (allocationResult.strategy !== 'exact_match' || allocationResult.ambiguousExactMatch || hasNamedDependent) {
                    const outcome = await resolveMultiUserAllocation(
                        this.allocation, matchedUserId, matchedGroupId, parsed.amount, dependents, contextText,
                        matches[0].formalDependentUserIds || [], allocationResult,allocationDate,
                    );
                    if (outcome.allocationResult.strategy === 'exact_match' && !outcome.allocationResult.ambiguousExactMatch) {
                        allocationResult = outcome.allocationResult;
                        candidateUserIds = outcome.candidateUserIds;
                        typeFilterByUser = outcome.typeFilterByUser;
                        familyResidualDependentIds = outcome.familyResidualDependentIds;
                    }
                }
            }

            allocationStrategy = allocationResult.strategy;
            allocationForDiagnosis = allocationResult;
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
            await this.insertShadowDecision(intake, classification, parsed, matches.length, matchedUserId, matchedGroupId, allocationStrategy, proposedAllocations, leftoverAmount, text,
                diagnoseReceipt({ parsed, ocrText: text, amountCheck, phoneMatchCount: matches.length, reversedDirection, allocation: allocationForDiagnosis }));
            shadowDecisionSaved = true;

            // Se consulta antes de la autonomía: un reenvío idéntico no debe llegar a
            // aplicar dinero ni siquiera si el primero todavía espera revisión.
            duplicateOfIntakeId = await this.findEquivalentPendingIntake(intake, parsed);
            // Salvo que ESTA copia calce exacto y la anterior no: caso real del 14 dic 2026,
            // la primera copia llegó antes de que existieran las cuotas (y por un grupo de
            // WhatsApp que la llevó al grupo equivocado); el reenvío por privado calzaba exacto
            // y se descartaba por «duplicado». Una copia que se puede registrar le gana a una
            // que espera revisión. Si se registra, la vieja se descarta; si no, se descarta esta.
            const supersedesPending = !!duplicateOfIntakeId && allocationResult.strategy === 'exact_match'
                && !allocationResult.ambiguousExactMatch && allocationResult.allocations.length > 0;

            // Autonomía real (Fase 8B): si califica, se aplica el pago de verdad acá
            // mismo -- ver AutoApplyService para los criterios concretos y el blindaje
            // de concurrencia (advisory lock por usuario).
            if ((!duplicateOfIntakeId || supersedesPending) && !unverifiedDocument) {
                const result = await this.autoApply.tryApply({
                intakeId: intake.id,
                userId: matchedUserId,
                candidateUserIds,
                typeFilterByUser,
                familyResidualDependentIds,
                groupId: matchedGroupId,
                amount: parsed.amount,
                transactionId: parsed.transactionId || undefined,
                bankName: parsed.bankName || undefined,
                originName: parsed.originName || undefined,
                originAccount: parsed.originAccount || undefined,
                destinationName: parsed.destinationName || undefined,
                destinationAccount: parsed.destinationAccount || undefined,
                receiptDate: parsed.date || undefined,
                receivedAt: intake.received_at,
                amountConfirmed,
                allocationResult,
                });
                autoApplyOutcome = result.applied
                    ? { applied: true }
                    : { applied: false, reason: result.reason };
                if (result.applied && duplicateOfIntakeId) {
                    await this.dismissSupersededCopies(intake, parsed);
                    duplicateOfIntakeId = null;
                }
            } else if (unverifiedDocument) {
                // Capturas de estadísticas/conversaciones reales producían montos y
                // fechas OCR y alertas al admin, sin un solo indicio bancario. Se
                // conservan para revisión humana, pero no se notifican como pago.
                autoApplyOutcome = { applied: false, reason: 'document_unverified' };
            }
        } else if (unverifiedDocument) {
            // Tampoco se alerta por una captura ajena cuando el OCR ni siquiera
            // halló una cifra: no hay evidencia de que haya fallado un comprobante.
            autoApplyOutcome = { applied: false, reason: 'document_unverified' };
        } else if (reversedDirection && parsed.amount !== undefined) {
            autoApplyOutcome = await this.autoApply.requestReview({
                intakeId: intake.id, userId: matches[0].userId, groupId: matches[0].groupId,
                amount: parsed.amount, transactionId: parsed.transactionId,
            }, 'reversed_direction');
        } else if (matches.length >= 1 && parsed.amount === undefined) {
            // El teléfono SÍ resuelve a un miembro pero el OCR no logró extraer un monto --
            // falla de procesamiento genuina (no un problema de identidad, así que hay a quién
            // avisarle). También si está en dos grupos: es la misma persona, y antes no se le
            // decía nada (la pregunta «¿Para qué grupo?» necesita el monto, así que tampoco
            // salía). Si un número no matchea a nadie, deliberadamente no se notifica nada:
            // evita filtrarle información de la app a un número desconocido.
            await this.notifyProcessingFailure(intake.phone, matches[0].userId, matches[0].groupId);
        }

        if (!shadowDecisionSaved) {
            await this.insertShadowDecision(intake, classification, parsed, matches.length, matchedUserId, matchedGroupId, allocationStrategy, proposedAllocations, leftoverAmount, text,
                diagnoseReceipt({ parsed, ocrText: text, amountCheck, phoneMatchCount: matches.length, reversedDirection, allocation: allocationForDiagnosis }));
            duplicateOfIntakeId = await this.findEquivalentPendingIntake(intake, parsed);
        }

        const finalDiagnosis = diagnoseReceipt({
            parsed, ocrText: text, amountCheck, phoneMatchCount: matches.length, reversedDirection,
            allocation: allocationForDiagnosis, duplicateOfIntakeId, autoApply: autoApplyOutcome,
        });
        try {
            await this.db.query(
                'UPDATE shadow_voucher_decisions SET diagnosis = $2, auto_apply_reason = $3 WHERE intake_id = $1',
                [intake.id, JSON.stringify(finalDiagnosis), autoApplyOutcome?.reason || null],
            );
            await this.recordDiagnosticEvent(intake.id, 'decision', autoApplyOutcome?.applied ? 'applied' : 'review', finalDiagnosis.code, finalDiagnosis.evidence);
        } catch (auditError) {
            // A payment may already be committed. Never repeat financial processing
            // solely because a secondary audit write failed; the intake is finished below.
            this.logger.error(`No se pudo completar la auditoría del intake ${intake.id}`, auditError as Error);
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

        // Sigue sin saberse el grupo: se le pregunta al socio (una vez por comprobante). Su
        // respuesta reprocesa este mismo comprobante (ReceiptsTextWebhookService).
        if (ReceiptGroupChoiceService.spansGroups(matches) && !unverifiedDocument) {
            await this.groupChoice.ask(intake, matches, parsed).catch((error) =>
                this.logger.error(`No se pudo preguntar el grupo del intake ${intake.id}`, error as Error));
        }

        await this.db.query('UPDATE whatsapp_receipt_intakes SET processed_at = NOW() WHERE id = $1', [intake.id]);
        // Visto en el comprobante de un socio: SOMA ya lo leyó y le responde (o lo pasa a
        // revisión). Un número desconocido no recibe visto, como tampoco recibe respuesta.
        if (matches.length > 0) void this.whatsapp?.markAsRead(intake.chat_jid || intake.phone, intake.message_id);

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
        diagnosis: ReceiptDiagnosis,
    ): Promise<void> {
        await this.db.query(
            `INSERT INTO shadow_voucher_decisions (
                intake_id, phone_match_count, matched_user_id, matched_group_id,
                receipt_type, confidence_score, parsed_amount, parsed_date,
                parsed_bank_name, parsed_transaction_id, allocation_strategy,
                proposed_allocations, leftover_amount, raw_ocr_text, diagnosis
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
            ON CONFLICT (intake_id) DO UPDATE SET
                phone_match_count = EXCLUDED.phone_match_count,
                matched_user_id = EXCLUDED.matched_user_id,
                matched_group_id = EXCLUDED.matched_group_id,
                receipt_type = EXCLUDED.receipt_type,
                confidence_score = EXCLUDED.confidence_score,
                parsed_amount = EXCLUDED.parsed_amount,
                parsed_date = EXCLUDED.parsed_date,
                parsed_bank_name = EXCLUDED.parsed_bank_name,
                parsed_transaction_id = EXCLUDED.parsed_transaction_id,
                allocation_strategy = EXCLUDED.allocation_strategy,
                proposed_allocations = EXCLUDED.proposed_allocations,
                leftover_amount = EXCLUDED.leftover_amount,
                raw_ocr_text = EXCLUDED.raw_ocr_text,
                diagnosis = EXCLUDED.diagnosis`,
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
                JSON.stringify(diagnosis),
            ],
        );
    }

    // Descarte automático de una imagen que no es un pago. Sin visto ni mensaje: SOMA no le
    // contesta a esa imagen, así que el chat queda como estaba para que una persona responda.
    private async dismissNotAReceipt(intakeId: string, verdict: NotAReceiptVerdict): Promise<void> {
        const res = await this.db.query(
            `UPDATE whatsapp_receipt_intakes
             SET dismissed_at = NOW(), dismissed_by = 'auto', dismissed_reason = $2, processed_at = NOW()
             WHERE id = $1 AND voucher_id IS NULL AND dismissed_at IS NULL`,
            [intakeId, verdict.reason],
        );
        if (!res.rowCount) return;
        try {
            await this.recordDiagnosticEvent(intakeId, 'decision', 'dismissed', verdict.code, { markers: verdict.markers });
        } catch (auditError) {
            this.logger.error(`No se pudo auditar el descarte del intake ${intakeId}`, auditError as Error);
        }
        this.logger.log(`Intake ${intakeId} descartado: no es un comprobante (${verdict.markers.join(', ')})`);
    }

    private async recordDiagnosticEvent(
        intakeId: string, stage: string, outcome: string, reasonCode: string, evidence: Record<string, unknown>,
    ): Promise<void> {
        await this.db.query(
            `INSERT INTO receipt_diagnostic_events (intake_id, stage, outcome, reason_code, evidence)
             VALUES ($1, $2, $3, $4, $5)`,
            [intakeId, stage, outcome, reasonCode, JSON.stringify(evidence)],
        );
    }

    /**
     * Copias anteriores, todavía pendientes, del comprobante que este intake acaba de registrar
     * (mismo remitente, N.º, banco y monto): se descartan solas, sin avisar a nadie.
     */
    private async dismissSupersededCopies(
        intake: { id: string; phone: string },
        parsed: { amount?: number; bankName?: string; transactionId?: string },
    ): Promise<void> {
        if (!parsed.transactionId || parsed.amount === undefined) return;
        const res = await this.db.query(
            `UPDATE whatsapp_receipt_intakes i
             SET dismissed_at = NOW(), dismissed_by = 'auto', dismissed_reason = $6,
                 processed_at = COALESCE(i.processed_at, NOW())
             FROM shadow_voucher_decisions d
             WHERE d.intake_id = i.id AND i.id <> $1 AND i.phone = $2
               AND i.voucher_id IS NULL AND i.dismissed_at IS NULL
               AND d.parsed_transaction_id = $3
               AND COALESCE(d.parsed_bank_name, '') = COALESCE($4, '')
               AND d.parsed_amount = $5
             RETURNING i.id`,
            [intake.id, intake.phone, parsed.transactionId, parsed.bankName || null, parsed.amount,
                `Reemplazado por el reenvío ${intake.id}, que se registró solo`],
        );
        for (const row of res.rows as Array<{ id: string }>) {
            this.logger.log(`Intake ${row.id} descartado: lo reemplazó el reenvío ${intake.id}, que se registró solo`);
        }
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
               AND (i.received_at < $6 OR (i.received_at = $6 AND i.id < $1))
               AND i.voucher_id IS NULL
               AND i.dismissed_at IS NULL
               AND d.parsed_transaction_id = $3
               AND COALESCE(d.parsed_bank_name, '') = COALESCE($4, '')
               AND d.parsed_amount = $5
             ORDER BY i.received_at ASC
             LIMIT 1`,
            [intake.id, intake.phone, parsed.transactionId, parsed.bankName || null, parsed.amount, intake.received_at || new Date()],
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
            // 2da falla consecutiva: solo se avisa a la administración. Al socio ya no se
            // le escribe «Comprobante en revisión» (decisión del usuario, 2026-12-14).
            if (priorFailures >= 1) {
                await this.escalateToAdmin(groupId, userId, fullName);
                return;
            }
            const subtype = 'receipt_processing_failed';
            const { text, delaySeconds } = this.humanization.getResponse(subtype, { firstName });
            const currentPeriodKey = ecuadorPeriodKey();

            const logRes = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, phone, member_name, category, message, status, subtype, period, receipt_key)
                 VALUES ($1, $2, $3, $4, 'receipt_status', $5, 'queued', $6, $7, $8)
                 ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
                [groupId, userId, phone, firstName, text, subtype, currentPeriodKey, null],
            );
            if (!logRes.rows.length) return;
            const logId = logRes.rows[0].id;

            void this.notificationQueue.enqueue(phone, text, async (success, error) => {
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
            }, { priority: 'high', delaySeconds: Math.min(45, delaySeconds) , logIds: [logId]});

        } catch (error) {
            this.logger.error(`notifyProcessingFailure falló para ${phone}`, error as Error);
        }
    }

    private async escalateToAdmin(groupId: string, userId: string, memberName: string): Promise<void> {
        const groupAdminPhones = await this.groups.getGroupAdminPhones(groupId);
        const adminPhones = this.adminChannel ? await this.adminChannel.replaceAdminPhone(groupAdminPhones) : groupAdminPhones;
        if (adminPhones.length === 0) {
            this.logger.warn(`Grupo ${groupId} no tiene ningún administrador asignado -- no se pudo alertar la falla repetida de OCR de ${memberName}`);
            return;
        }

        const message = buildAdminReceiptAlertMessage({ memberName, reason: 'El comprobante no se pudo leer por segunda vez consecutiva.' });
        const currentPeriodKey = ecuadorPeriodKey();
        for (const phone of adminPhones) {
            const logRes = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, phone, member_name, category, message, status, subtype, period)
                 VALUES ($1, $2, $3, $4, 'receipt_status', $5, 'queued', 'admin_alert', $6) RETURNING id`,
                [groupId, userId, phone, memberName, message, currentPeriodKey],
            );
            const logId = logRes.rows[0].id;
            void this.notificationQueue.enqueue(phone, message, async (success, error) => {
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
            }, { priority: 'high' , logIds: [logId]});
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
