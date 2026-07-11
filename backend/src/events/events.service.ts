import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database.service';

export interface GroupEvent {
    id: string;
    type: 'payment_full' | 'payment_partial' | 'receipt_processing_failed' | 'receipt_escalated' | 'admin_alert' | 'voucher_deleted';
    occurredAt: string;
    title: string;
    subtitle: string;
    amount?: number;
}

// Feed de lo que el sistema (automático o el admin) hizo en un grupo, agrupado por mes
// -- puramente de lectura, no toca charges/vouchers ni recalcula nada de multas o
// vencimientos (esa lógica sigue viviendo intacta en fine-utils.ts y
// notification-automation.service.ts). Une 3 fuentes que otras fases de este mismo
// plan ya generan: vouchers/voucher_allocations (pagos), notification_logs (fallas y
// escalados) y voucher_deletions (borrados con motivo).
@Injectable()
export class EventsService {
    constructor(private readonly db: DatabaseService) { }

    async listForGroupPeriod(groupId: string, period: string): Promise<GroupEvent[]> {
        const [payments, notifications, deletions] = await Promise.all([
            this.getPaymentEvents(groupId, period),
            this.getNotificationEvents(groupId, period),
            this.getDeletionEvents(groupId, period),
        ]);

        return [...payments, ...notifications, ...deletions].sort(
            (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
        );
    }

    // "Se registraron los pagos de tal y tal con el comprobante tal -- quedaron
    // pendientes tal valores" -- para TODO pago (manual del admin o auto-aplicado, ambos
    // pasan por `vouchers`), agrupado por voucher. El "queda pendiente" se recalcula acá
    // (mismo criterio que ya usa ChargesService.notifyReceiptStatus: cargos pendientes
    // del período actual o anterior), en una sola consulta batch para todos los
    // vouchers del período, no una por voucher.
    private async getPaymentEvents(groupId: string, period: string): Promise<GroupEvent[]> {
        const voucherRes = await this.db.query(
            `SELECT v.id, v.date, v.created_at, v.amount, v.transaction_id, v.bank_name, v.source,
                    array_agg(DISTINCT u.id) AS user_ids,
                    array_agg(DISTINCT (u.first_name || ' ' || u.second_name)) AS member_names,
                    count(DISTINCT va.charge_id)::int AS charge_count
             FROM vouchers v
             JOIN voucher_allocations va ON va.voucher_id = v.id
             JOIN charges c ON c.id = va.charge_id
             JOIN users u ON u.id = c.user_id
             WHERE v.group_id = $1 AND to_char(v.date, 'YYYY-MM') = $2
             GROUP BY v.id
             ORDER BY v.created_at DESC`,
            [groupId, period],
        );
        if (voucherRes.rows.length === 0) return [];

        const allUserIds = [...new Set(voucherRes.rows.flatMap((r: any) => r.user_ids))];
        const pendingRes = await this.db.query(
            // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
            // finalizeSource en charges.service.ts) -- restar fine_amount evita subestimar
            // lo pendiente de un cargo tocado por una liquidación.
            `SELECT user_id, COALESCE(SUM(amount - (COALESCE(paid_amount, 0) - COALESCE(fine_amount, 0))), 0) AS pending
             FROM charges
             WHERE group_id = $1 AND user_id = ANY($2) AND status IN ('pending', 'partial') AND period <= $3
             GROUP BY user_id`,
            [groupId, allUserIds, period],
        );
        const pendingByUser = new Map<string, number>(pendingRes.rows.map((r: any) => [r.user_id, Number(r.pending)]));

        return voucherRes.rows.map((row: any) => {
            const leftoverTotal = row.user_ids.reduce((sum: number, uid: string) => sum + (pendingByUser.get(uid) || 0), 0);
            const isAuto = row.source === 'auto_applied';
            const memberList = row.member_names.join(', ');
            const receiptLabel = row.transaction_id ? `comprobante N° ${row.transaction_id}` : 'registro manual';

            return {
                id: `voucher-${row.id}`,
                type: leftoverTotal > 0 ? 'payment_partial' : 'payment_full',
                occurredAt: row.created_at,
                title: `Se registr${row.member_names.length > 1 ? 'aron' : 'ó'} el pago de ${memberList}`,
                subtitle: `$${Number(row.amount).toFixed(2)} -- ${receiptLabel}${isAuto ? ' (automático)' : ''} -- ${leftoverTotal > 0 ? `queda pendiente $${leftoverTotal.toFixed(2)}` : 'sin pendientes'}`,
                amount: Number(row.amount),
            };
        });
    }

    // Solo los subtipos que NO están ya representados por otra fuente: los pagos
    // registrados/parciales ya se muestran vía voucher (arriba), y el borrado ya se
    // muestra vía voucher_deletions (abajo) -- mostrar ambos de nuevo acá sería
    // duplicar el mismo hecho dos veces en el feed.
    private async getNotificationEvents(groupId: string, period: string): Promise<GroupEvent[]> {
        const res = await this.db.query(
            `SELECT id, created_at, member_name, message, subtype
             FROM notification_logs
             WHERE group_id = $1 AND period = $2 AND category = 'receipt_status'
               AND subtype IN ('receipt_processing_failed', 'receipt_escalated', 'admin_alert')
             ORDER BY created_at DESC`,
            [groupId, period],
        );
        return res.rows.map((row: any) => ({
            id: `notification-${row.id}`,
            type: row.subtype,
            occurredAt: row.created_at,
            title: row.subtype === 'admin_alert'
                ? 'Alerta al administrador'
                : row.subtype === 'receipt_escalated'
                    ? 'Comprobante escalado (2da falla)'
                    : 'Comprobante no procesado',
            subtitle: row.member_name ? `${row.member_name}: ${row.message}` : row.message,
        }));
    }

    private async getDeletionEvents(groupId: string, period: string): Promise<GroupEvent[]> {
        const res = await this.db.query(
            `SELECT vd.id, vd.deleted_at, vd.amount, vd.reason, u.first_name, u.second_name
             FROM voucher_deletions vd
             LEFT JOIN users u ON u.id = vd.user_id
             WHERE vd.group_id = $1 AND to_char(vd.deleted_at, 'YYYY-MM') = $2
             ORDER BY vd.deleted_at DESC`,
            [groupId, period],
        );
        return res.rows.map((row: any) => ({
            id: `deletion-${row.id}`,
            type: 'voucher_deleted',
            occurredAt: row.deleted_at,
            title: 'Comprobante eliminado',
            subtitle: `${row.first_name ? `${row.first_name} ${row.second_name || ''}`.trim() : 'Miembro'} -- $${Number(row.amount || 0).toFixed(2)} -- motivo: ${row.reason}`,
        }));
    }
}
