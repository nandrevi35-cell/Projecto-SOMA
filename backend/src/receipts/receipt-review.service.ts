import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database.service';

// Vista de lo que el modo sombra decidiría para cada comprobante recibido -- hoy es
// puramente informativa (nada de esto se aplica solo, ver ShadowModeService), pensada
// para que el admin compare contra lo que termina registrando a mano en Pagos y así se
// pueda calibrar el umbral de confianza antes de activar la autonomía real (Fase 8).
@Injectable()
export class ReceiptReviewService {
    constructor(private readonly db: DatabaseService) { }

    async listRecent(limit = 50) {
        const res = await this.db.query(
            `SELECT
                i.id AS intake_id, i.phone, i.caption, i.mimetype, i.received_at,
                d.id AS decision_id, d.phone_match_count, d.matched_user_id, d.matched_group_id,
                d.receipt_type, d.confidence_score, d.parsed_amount, d.parsed_date,
                d.parsed_bank_name, d.parsed_transaction_id, d.allocation_strategy,
                d.proposed_allocations, d.leftover_amount, d.decided_at,
                u.first_name AS matched_first_name, u.second_name AS matched_last_name,
                g.name AS matched_group_name
             FROM whatsapp_receipt_intakes i
             LEFT JOIN shadow_voucher_decisions d ON d.intake_id = i.id
             LEFT JOIN users u ON u.id = d.matched_user_id
             LEFT JOIN savings_groups g ON g.id = d.matched_group_id
             ORDER BY i.received_at DESC
             LIMIT $1`,
            [limit],
        );
        return res.rows;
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
