import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { auditActorId } from '../common/audit-actor';
import { rowsOf } from '../capital/group-cash';
import { SOMA_FINES_KEY, SOMA_FINES_ROWS_SQL, somaFinesConfig } from '../capital/soma-fines';

/**
 * Tarjeta «Multas al Fondo SOMA» de la configuración del grupo (docs/multas-al-fondo-soma.md).
 * La opción solo cambia de dónde se cuenta el dinero: nada se escribe en cargos ni comprobantes.
 */
@Injectable()
export class SomaFinesService {
    constructor(private readonly db: DatabaseService) {}

    /** Estado de la opción y cuánto se ha cobrado en multas en el grupo (esté o no encendida). */
    async overview(groupId: string) {
        const group = await this.db.query('SELECT id, modules_config FROM savings_groups WHERE id = $1', [groupId]);
        const row = rowsOf<{ id: string; modules_config: unknown }>(group)[0];
        if (!row) throw new BadRequestException('Grupo no encontrado');
        const totals = await this.db.query(
            `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*)::int AS count, COUNT(DISTINCT user_id)::int AS members
               FROM (${SOMA_FINES_ROWS_SQL}) s`, [groupId]);
        const t = rowsOf<{ total: string; count: number; members: number }>(totals)[0];
        return { ...somaFinesConfig(row.modules_config), collected: Number(t?.total || 0), count: t?.count ?? 0, members: t?.members ?? 0 };
    }

    async setConfig(groupId: string, enabled: boolean, actor?: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actor)]);
            const res = await client.query(
                `UPDATE savings_groups SET modules_config = jsonb_set(COALESCE(modules_config, '{}'::jsonb), '{${SOMA_FINES_KEY}}', $2::jsonb)
                  WHERE id = $1 RETURNING id`,
                [groupId, JSON.stringify({ enabled })]);
            if (res.rows.length === 0) throw new BadRequestException('Grupo no encontrado');
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
        return this.overview(groupId);
    }
}
