import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { AllocationService } from '../charges/allocation.service';
import { OcrService } from '../charges/ocr.service';
import { classifyReceipt, parseReceiptText } from '../charges/receipt-parser';
import { PhoneResolutionService } from './phone-resolution.service';

// Modo sombra: corre el pipeline completo (OCR -> parseo -> resolución de teléfono ->
// asignación propuesta) para un comprobante ya ingerido, pero SOLO registra la decisión
// en shadow_voucher_decisions -- nunca escribe en charges/vouchers ni dispara un mensaje
// de WhatsApp. Es la manera de medir qué tan bien funcionaría el registro automático
// antes de dejarlo mover dinero real.
@Injectable()
export class ShadowModeService {
    private readonly logger = new Logger(ShadowModeService.name);

    constructor(
        private readonly db: DatabaseService,
        private readonly ocr: OcrService,
        private readonly phoneResolution: PhoneResolutionService,
        private readonly allocation: AllocationService,
    ) { }

    async processIntake(intakeId: string): Promise<void> {
        const intakeRes = await this.db.query(
            `SELECT id, phone, image_path FROM whatsapp_receipt_intakes WHERE id = $1 AND processed_at IS NULL`,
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

        // Solo se propone una asignación si el teléfono resuelve a EXACTAMENTE un
        // miembro (no ambiguo) y se pudo extraer un monto del comprobante -- en
        // cualquier otro caso queda registrado como "no se pudo proponer nada" en vez
        // de adivinar.
        if (matches.length === 1 && parsed.amount !== undefined) {
            matchedUserId = matches[0].userId;
            matchedGroupId = matches[0].groupId;
            const allocationResult = await this.allocation.buildAllocation(matchedUserId, matchedGroupId, parsed.amount);
            allocationStrategy = allocationResult.strategy;
            proposedAllocations = allocationResult.allocations;
            leftoverAmount = allocationResult.leftoverAmount;
        }

        await this.db.query(
            `INSERT INTO shadow_voucher_decisions (
                intake_id, phone_match_count, matched_user_id, matched_group_id,
                receipt_type, confidence_score, parsed_amount, parsed_date,
                parsed_bank_name, parsed_transaction_id, allocation_strategy,
                proposed_allocations, leftover_amount, raw_ocr_text
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [
                intake.id,
                matches.length,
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
                text || null,
            ],
        );

        await this.db.query('UPDATE whatsapp_receipt_intakes SET processed_at = NOW() WHERE id = $1', [intake.id]);

        this.logger.log(
            `Modo sombra: intake ${intake.id} -> ${matches.length} match(es) de teléfono, ` +
            `confianza ${classification.confidenceScore}, estrategia ${allocationStrategy || 'ninguna'}`,
        );
    }
}
