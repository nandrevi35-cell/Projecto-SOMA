import { AnnualPolicyDto } from './dto/annual-policy.dto';
import { policyForCycle } from './annual-policy';
import { Injectable, BadRequestException, ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { TimeService } from '../time/time.service';
import { ChargesService } from '../charges/charges.service';
import { configuredGroupCharges, plannedCycleCharges, validateGroupConfig, type CycleChargePlan, type GroupConfig } from './group-config';
import { auditActorId } from '../common/audit-actor';
import { roundMoney } from '../common/money';
import { distributeLiquidityPayment, type PendingMovement } from './liquidity-payment';
import { buildChargeTemplate, COPYABLE_TYPES, type TemplateSourceRow } from './member-charges';
import { fullNameSql, greetingNameSql } from '../common/member-name';
import { randomBytes } from 'crypto';
import { extraAccountNames, normalizeAccountLabel } from './extra-account';

@Injectable()
export class GroupsService {
    private readonly logger = new Logger(GroupsService.name);

    constructor(
        private db: DatabaseService,
        private timeService: TimeService,
        private chargesService: ChargesService,
    ) { }

    private slugify(text: string): string {
        return text
            .toString()
            .toLowerCase()
            .trim()
            .replace(/\s+/g, '-')        // Replace spaces with -
            .replace(/[^\w-]+/g, '')    // Remove all non-word chars
            .replace(/--+/g, '-')      // Replace multiple - with single -
            .replace(/^-+/, '')          // Trim - from start
            .replace(/-+$/, '');         // Trim - from end
    }

    async createGroup(name: string, memberIds: string[], icon?: string, cycleYear?: number) {
        if (!name?.trim()) throw new BadRequestException('El nombre del grupo es obligatorio');
        if (cycleYear === undefined || !Number.isInteger(cycleYear) || cycleYear < 2000 || cycleYear > 2100) {
            throw new BadRequestException('El año del ciclo debe estar entre 2000 y 2100');
        }

        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const slug = `${this.slugify(name)}-${Math.random().toString(36).substring(2, 8)}`;
            const result = await client.query(
                // Un grupo nuevo empieza con bolsas de capital; se pueden apagar en Ajustes hasta
                // su primer préstamo, actividad o depósito de ahorro extra. También empieza sin
                // cuota en diciembre (el ahorro se devuelve en el cierre); se cambia en Cuotas.
                'INSERT INTO savings_groups (name, icon, slug, cycle_year, modules_config, capital_books) VALUES ($1, $2, $3, $4, $5, true) RETURNING *',
                [name.trim(), icon || 'PiggyBank', slug, cycleYear, {
                    receipts: { destinationAccount: '' },
                    fees: { enabled: false, skipDecember: true },
                }],
            );
            const group = result.rows[0];
            for (const userId of new Set(memberIds || [])) {
                await client.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [group.id, userId]);
            }
            await client.query('INSERT INTO auto_payment_config (group_id, enabled) VALUES ($1, false)', [group.id]);
            await client.query('INSERT INTO notification_automation_config (group_id, enabled, dry_run) VALUES ($1, false, true)', [group.id]);
            await client.query('COMMIT');
            return { success: true, group };
        } catch {
            await client.query('ROLLBACK');
            throw new BadRequestException('No se pudo crear el grupo y sus miembros');
        } finally {
            client.release();
        }
    }

    async addMembers(slugOrId: string, memberIds: string[]) {
        if (!memberIds || memberIds.length === 0) return { count: 0 };

        // Resolve Group ID if slug is passed
        let groupId = slugOrId;
        // Simple check if it's a UUID (length 36, contains dashes)
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);

        if (!isUuid) {
            const groupRes = await this.db.query('SELECT id FROM savings_groups WHERE slug = $1', [slugOrId]);
            if (groupRes.rows.length === 0) {
                throw new BadRequestException('Grupo no encontrado para añadir miembros');
            }
            groupId = groupRes.rows[0].id;
        }

        const values: string[] = [];
        const params: any[] = [groupId];

        memberIds.forEach((uid, index) => {
            params.push(uid);
            // ($1, $2), ($1, $3), ...
            values.push(`($1, $${index + 2})`);
        });

        const query = `
            INSERT INTO group_members (group_id, user_id) 
            VALUES ${values.join(', ')}
            ON CONFLICT DO NOTHING
        `;

        await this.db.query(query, params);
        return { success: true };
    }

    async getAllGroups() {
        // Get groups with member count and list of members
        const query = `
            SELECT 
                g.id, 
                g.name, 
                g.icon,
                g.slug,
                g.created_at,
                g.cycle_year,
                g.link_code,
                COALESCE(
                    json_agg(
                        json_build_object(
                            'id', u.id,
                            'first_name', u.first_name,
                            'last_name', u.second_name
                        )
                    ) FILTER (WHERE u.id IS NOT NULL), 
                    '[]'
                ) as members,
                COUNT(gm.user_id)::int as member_count
            FROM savings_groups g
            LEFT JOIN group_members gm ON g.id = gm.group_id
            LEFT JOIN users u ON gm.user_id = u.id
            GROUP BY g.id
            ORDER BY g.created_at DESC
        `;
        const result = await this.db.query(query);
        return result.rows;
    }

    async getGroup(slugOrId: string) {
        // Allow querying by slug or ID for backward compat if needed, but primarily slug.
        // If it looks like a UUID, checking both OR prioritizing UUID might be tricky if slugs can look like UUIDs (unlikely).
        // Let's prioritize Slug search, if not found, maybe ID? 
        // For now, Strict Slug based on route param.

        const query = `
            SELECT 
                g.id, 
                g.name, 
                g.icon,
                g.slug,
                g.slug,
                g.created_at,
                g.cycle_year,
                g.capital_books,
                g.failed_months_limit,
                g.link_code,
                -- Desde cuándo la opción quedó fija: el primer préstamo, actividad o depósito extra.
                LEAST(
                    (SELECT MIN(l.created_at) FROM loans l WHERE l.group_id = g.id),
                    (SELECT MIN(ea.created_at) FROM extra_activities ea WHERE ea.group_id = g.id),
                    (SELECT MIN(c.created_at) FROM charges c WHERE c.group_id = g.id AND c.type = 'extra_savings')
                ) AS capital_books_locked_since,
                g.modules_config,
                COALESCE(
                    json_agg(
                        json_build_object(
                            'id', u.id,
                            'first_name', u.first_name,
                            'middle_name', u.middle_name,
                            'last_name', u.second_name,
                            'second_last_name', u.second_last_name,
                            'cedula', u.cedula,
                            'email', u.email,
                            'telefono', u.telefono,
                            'whatsapp_verified', u.whatsapp_verified,
                            'is_active', u.is_active,
                            'is_soma', u.is_soma,
                            'is_extra_account', u.account_owner_id IS NOT NULL,
                            'family_head_phone', u_head.telefono,
                            'fecha_nacimiento', u.fecha_nacimiento,
                            'created_at', u.created_at,
                            'joined_at', gm.joined_at,
                            'family_head_id', gm.family_head_id,
                            'family_head_name', CASE WHEN gm.family_head_id IS NOT NULL THEN ${fullNameSql('u_head')} ELSE NULL END,
                            'notification_mode', gm.notification_mode,
                            'is_group_admin', gm.is_group_admin,
                            'status', gm.status,
                            'suspended_at', gm.suspended_at,
                            'suspended_reason', gm.suspended_reason
                        ) ORDER BY u.second_name ASC
                    ) FILTER (WHERE u.id IS NOT NULL), 
                    '[]'
                ) as members,
                COUNT(gm.user_id)::int as member_count
            FROM savings_groups g
            LEFT JOIN group_members gm ON g.id = gm.group_id
            LEFT JOIN users u ON gm.user_id = u.id
            LEFT JOIN users u_head ON gm.family_head_id = u_head.id
            WHERE g.slug = $1 OR g.id::text = $1
            GROUP BY g.id
        `;
        const result = await this.db.query(query, [slugOrId]);
        return result.rows[0];
    }

    // Versión acotada al miembro: mismos metadatos del grupo + config, pero el roster
    // NO expone datos sensibles de otros miembros (cédula, email, teléfono, fecha de
    // nacimiento, relaciones de familia, etc.) -- solo nombre, estado y fecha de ingreso.
    // Devuelve null si el grupo no existe; el controller valida la pertenencia.
    async getGroupForMember(slugOrId: string) {
        const query = `
            SELECT
                g.id,
                g.name,
                g.icon,
                g.slug,
                g.created_at,
                g.cycle_year,
                g.capital_books,
                g.failed_months_limit,
                g.modules_config,
                COALESCE(
                    json_agg(
                        json_build_object(
                            'id', u.id,
                            'first_name', u.first_name,
                            'middle_name', u.middle_name,
                            'last_name', u.second_name,
                            'second_last_name', u.second_last_name,
                            'is_active', u.is_active,
                            'status', gm.status,
                            'created_at', u.created_at
                        ) ORDER BY u.second_name ASC
                    ) FILTER (WHERE u.id IS NOT NULL),
                    '[]'
                ) as members,
                COUNT(gm.user_id)::int as member_count
            FROM savings_groups g
            LEFT JOIN group_members gm ON g.id = gm.group_id
            LEFT JOIN users u ON gm.user_id = u.id
            WHERE g.slug = $1 OR g.id::text = $1
            GROUP BY g.id
        `;
        const result = await this.db.query(query, [slugOrId]);
        return result.rows[0] || null;
    }

    // ¿El usuario pertenece a este grupo (por slug o id)?
    async isGroupMember(slugOrId: string, userId: string): Promise<boolean> {
        const res = await this.db.query(
            `SELECT 1
             FROM group_members gm
             JOIN savings_groups g ON g.id = gm.group_id
             WHERE (g.slug = $1 OR g.id::text = $1) AND gm.user_id = $2
             LIMIT 1`,
            [slugOrId, userId],
        );
        return (res.rowCount ?? 0) > 0;
    }

    /**
     * Cuenta adicional de un socio (docs/cuenta-adicional.md): una cuenta más en el grupo para
     * la misma persona, sin un segundo registro. Es una fila de `users` sin teléfono ni inicio de
     * sesión, con el socio como dueño, responsable fijo y único destinatario de sus avisos.
     * Lleva sus propias cuotas, préstamos y reparto como cualquier socio.
     */
    async createExtraAccount(slugOrId: string, ownerId: string, name?: string | null) {
        const groupRes = await this.db.query('SELECT id FROM savings_groups WHERE id::text = $1 OR slug = $1', [slugOrId]);
        const group = groupRes.rows[0] as { id: string } | undefined;
        if (!group) throw new BadRequestException('Grupo no encontrado');
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`extra-account:${ownerId}`]);
            const ownerRes = await client.query(
                `SELECT u.id, u.first_name, u.middle_name, u.second_name, u.second_last_name, u.is_soma, u.account_owner_id, gm.status
                 FROM users u JOIN group_members gm ON gm.user_id = u.id AND gm.group_id = $1
                 WHERE u.id = $2`,
                [group.id, ownerId],
            );
            const owner = ownerRes.rows[0] as {
                id: string; first_name: string; middle_name: string | null; second_name: string; second_last_name: string | null;
                is_soma: boolean; account_owner_id: string | null; status: string | null;
            } | undefined;
            if (!owner) throw new BadRequestException('El dueño tiene que ser socio de este grupo');
            if (owner.is_soma) throw new BadRequestException('SOMA no puede tener cuentas adicionales');
            if (owner.account_owner_id) throw new BadRequestException('Una cuenta adicional no puede tener otra cuenta adicional');
            if (owner.status === 'suspended' || owner.status === 'settled') {
                throw new BadRequestException('El socio está suspendido: no se le puede abrir otra cuenta');
            }
            const countRes = await client.query('SELECT count(*)::int AS n FROM users WHERE account_owner_id = $1', [ownerId]);
            const number = Number((countRes.rows[0] as { n: number }).n) + 2;
            const label = this.accountLabel(name);
            const names = extraAccountNames(owner, number, label);
            await this.assertAccountNameFree(client, ownerId, names.firstName);
            const token = randomBytes(6).toString('hex').toUpperCase();
            // Cédula interna: empieza con «C», nunca son 10 dígitos, así que nadie puede
            // registrarse, activarla ni entrar con ella. La contraseña '!' no es un hash.
            const created = await client.query(
                `INSERT INTO users (first_name, middle_name, second_name, second_last_name, cedula, email, password,
                                    is_active, whatsapp_verified, password_set_at, account_owner_id)
                 VALUES ($1, $2, $3, $4, $5, $6, '!', true, true, NOW(), $7)
                 RETURNING id, ${fullNameSql('users')} AS full_name`,
                [names.firstName, names.middleName, names.lastName, names.secondLastName,
                    `C${token.slice(0, 9)}`, `cuenta-${token.toLowerCase()}@cuentas.bancasoma.online`, ownerId],
            );
            const account = created.rows[0] as { id: string; full_name: string };
            await client.query(
                `INSERT INTO group_members (group_id, user_id, family_head_id, notification_mode)
                 VALUES ($1, $2, $3, 'head_only')`,
                [group.id, account.id, ownerId],
            );
            await client.query('COMMIT');
            return { success: true, userId: account.id, fullName: account.full_name, number };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    private accountLabel(name: string | null | undefined): string | null {
        try {
            return normalizeAccountLabel(name);
        } catch (error) {
            throw new BadRequestException((error as Error).message);
        }
    }

    /** Dos cuentas del mismo dueño no pueden llamarse igual: el dueño elige entre ellas en su panel. */
    private async assertAccountNameFree(client: { query: DatabaseService['query'] }, ownerId: string, firstName: string, exceptId?: string) {
        const taken = await client.query(
            `SELECT 1 FROM users WHERE account_owner_id = $1 AND lower(first_name) = lower($2) AND ($3::uuid IS NULL OR id <> $3::uuid) LIMIT 1`,
            [ownerId, firstName, exceptId ?? null],
        );
        if (taken.rows.length) throw new BadRequestException(`Ya tiene una cuenta llamada «${firstName}»`);
    }

    /**
     * Cambia el nombre de una cuenta adicional («Cuenta 2» → «Cuenta Mateo»). Vacío = vuelve
     * a su número. Solo cambia el primer nombre: sigue «de <nombres del dueño>» y sus apellidos.
     */
    async renameExtraAccount(slugOrId: string, accountId: string, name: string | null | undefined) {
        const label = this.accountLabel(name);
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const res = await client.query(
                `SELECT u.id, u.account_owner_id, u.first_name
                 FROM users u
                 JOIN group_members gm ON gm.user_id = u.id
                 JOIN savings_groups g ON g.id = gm.group_id
                 WHERE (g.slug = $1 OR g.id::text = $1) AND u.id = $2 AND u.account_owner_id IS NOT NULL
                 FOR UPDATE OF u`,
                [slugOrId, accountId],
            );
            const account = res.rows[0] as { id: string; account_owner_id: string; first_name: string } | undefined;
            if (!account) throw new BadRequestException('No es una cuenta adicional de este grupo');
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`extra-account:${account.account_owner_id}`]);
            let firstName: string;
            if (label) {
                firstName = `Cuenta ${label}`;
            } else {
                // Sin nombre: el número que le toca por orden de creación entre las cuentas del dueño.
                const order = await client.query(
                    `SELECT id FROM users WHERE account_owner_id = $1 ORDER BY created_at, id`, [account.account_owner_id]);
                const index = (order.rows as Array<{ id: string }>).findIndex((row) => row.id === account.id);
                firstName = `Cuenta ${index + 2}`;
            }
            await this.assertAccountNameFree(client, account.account_owner_id, firstName, account.id);
            const updated = await client.query(
                `UPDATE users SET first_name = $2, updated_at = NOW() WHERE id = $1 RETURNING ${fullNameSql('users')} AS full_name`,
                [account.id, firstName],
            );
            await client.query('COMMIT');
            return { success: true, userId: account.id, label: firstName, fullName: (updated.rows[0] as { full_name: string }).full_name };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /** Las cuentas adicionales de `ownerId` en el grupo, para que las vea en su panel. */
    async listOwnExtraAccounts(slugOrId: string, ownerId: string): Promise<Array<{ id: string; label: string; fullName: string }>> {
        const res = await this.db.query(
            `SELECT u.id, u.first_name AS label, ${fullNameSql('u')} AS full_name
             FROM users u
             JOIN group_members gm ON gm.user_id = u.id
             JOIN savings_groups g ON g.id = gm.group_id
             WHERE (g.slug = $1 OR g.id::text = $1) AND u.account_owner_id::text = $2
             ORDER BY u.created_at`,
            [slugOrId, ownerId],
        );
        return (res.rows as Array<{ id: string; label: string; full_name: string }>).map((r) => ({ id: r.id, label: r.label, fullName: r.full_name }));
    }

    async removeMember(groupId: string, userId: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`member:${groupId}:${userId}`]);
            const extraOfOwner = await client.query(
                `SELECT 1 FROM group_members gm JOIN users u ON u.id = gm.user_id
                 WHERE gm.group_id = $1 AND u.account_owner_id = $2 LIMIT 1`,
                [groupId, userId],
            );
            if (extraOfOwner.rows.length) {
                throw new ConflictException('Este socio tiene una cuenta adicional en el grupo: quítala primero.');
            }
            // Quitar la fila de group_members dejaba sus cargos, pagos y préstamos en el grupo
            // pero fuera de toda lista (y fuera del cierre anual). Con historial se suspende.
            const history = await client.query(
                `SELECT 1 WHERE EXISTS (
                     SELECT 1 FROM charges c
                      WHERE c.group_id = $1 AND c.user_id = $2
                        AND (COALESCE(c.paid_amount, 0) > 0
                             OR EXISTS (SELECT 1 FROM voucher_allocations va WHERE va.charge_id = c.id)
                             OR EXISTS (SELECT 1 FROM internal_transfers it WHERE it.from_charge_id = c.id OR it.to_charge_id = c.id)
                             OR EXISTS (SELECT 1 FROM admin_fee_payout_items ap WHERE ap.charge_id = c.id)))
                  OR EXISTS (SELECT 1 FROM loans l WHERE l.group_id = $1 AND l.user_id = $2)`,
                [groupId, userId],
            );
            if (history.rows.length) {
                throw new ConflictException('Este socio ya tiene pagos o préstamos en el grupo y no se puede quitar. Usa la pestaña Suspensión.');
            }
            // Sin dinero: sus cuotas sin pagar se van con él, para no dejar deuda de alguien que ya no está.
            const removedCharges = await client.query('DELETE FROM charges WHERE group_id = $1 AND user_id = $2', [groupId, userId]);
            await client.query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, userId]);
            // Una cuenta adicional que ya no está en ningún grupo no le sirve a nadie: se borra
            // (si quedó algo que la referencia, se deja, sin estorbar: no aparece en ninguna lista).
            await client.query('SAVEPOINT extra_account');
            try {
                await client.query(
                    `DELETE FROM users u WHERE u.id = $1 AND u.account_owner_id IS NOT NULL
                       AND NOT EXISTS (SELECT 1 FROM group_members gm WHERE gm.user_id = u.id)
                       AND NOT EXISTS (SELECT 1 FROM charges c WHERE c.user_id = u.id)`,
                    [userId],
                );
                await client.query('RELEASE SAVEPOINT extra_account');
            } catch {
                await client.query('ROLLBACK TO SAVEPOINT extra_account');
            }
            await client.query('COMMIT');
            return { success: true, removedCharges: removedCharges.rowCount ?? 0 };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async deleteGroup(id: string) {
        if (!id) throw new BadRequestException('ID de grupo requerido');

        // El borrado arrastra en cascada cargos, comprobantes y préstamos de todo el año.
        // Solo se permite para un grupo creado por error, sin movimientos de dinero.
        const activity = await this.db.query(
            `SELECT 1 WHERE EXISTS (SELECT 1 FROM vouchers WHERE group_id = $1)
                         OR EXISTS (SELECT 1 FROM loans WHERE group_id = $1)
                         OR EXISTS (SELECT 1 FROM charges WHERE group_id = $1 AND COALESCE(paid_amount, 0) > 0)
                         OR EXISTS (SELECT 1 FROM liquidity_movements WHERE group_id = $1)
                         OR EXISTS (SELECT 1 FROM admin_fee_payouts WHERE group_id = $1)`,
            [id],
        );
        if (activity.rows.length) {
            throw new ConflictException('Este grupo ya tiene pagos, préstamos o movimientos y no se puede eliminar.');
        }
        try {
            await this.db.query('DELETE FROM savings_groups WHERE id = $1', [id]);
            return { success: true };
        } catch (error) {
            console.error('SERVER ERROR deleting group:', error);
            throw new BadRequestException('No se pudo eliminar el grupo: todavía tiene historial asociado.');
        }
    }
    async getUserGroups(userId: string) {
        const query = `
            SELECT 
                g.id, 
                g.name, 
                g.icon, 
                g.slug,
                g.created_at,
                g.cycle_year,
                (SELECT COUNT(*) FROM group_members WHERE group_id = g.id)::int as member_count,
                -- Administra el grupo desde el panel (docs/admin-de-grupo.md): la misma regla
                -- que isActiveGroupAdmin, que es la que de verdad abre las rutas.
                (gm.is_group_admin = true AND COALESCE(gm.status, 'active') = 'active'
                    AND COALESCE((to_jsonb(u) ->> 'is_soma')::boolean, false) = false
                    AND (to_jsonb(u) ->> 'account_owner_id') IS NULL) AS can_manage
            FROM savings_groups g
            JOIN group_members gm ON g.id = gm.group_id
            JOIN users u ON u.id = gm.user_id
            WHERE gm.user_id = $1
            ORDER BY g.created_at DESC
        `;
        const result = await this.db.query(query, [userId]);
        return result.rows;
    }
    async getReceiptAutomation(slugOrId: string) {
        const group = await this.getGroup(slugOrId);
        if (!group) throw new BadRequestException('Grupo no encontrado');
        // SELECT *: max_amount llega con la migración 1789200000000 (sin ella, null = sin tope).
        const result = await this.db.query('SELECT * FROM auto_payment_config WHERE group_id = $1', [group.id]);
        const config = (result.rows[0] as { enabled: boolean; daily_cap: number; max_amount?: string | number | null } | undefined)
            ?? { enabled: false, daily_cap: 30, max_amount: null };
        const maxAmount = config.max_amount === null || config.max_amount === undefined ? null : Number(config.max_amount);
        return { enabled: config.enabled, dailyCap: config.daily_cap, maxAmount, destinationAccount: group.modules_config?.receipts?.destinationAccount ?? '', destinationName: group.modules_config?.receipts?.destinationName ?? '' };
    }

    async updateReceiptAutomation(slugOrId: string, config: { enabled: boolean; dailyCap: number; maxAmount?: number | null; destinationAccount?: string; destinationName?: string }, actorId?: string) {
        const group = await this.getGroup(slugOrId);
        if (!group) throw new BadRequestException('Grupo no encontrado');
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actorId)]);
            await client.query('SELECT id FROM savings_groups WHERE id = $1 FOR UPDATE', [group.id]);
            await client.query(
                `INSERT INTO auto_payment_config (group_id, enabled, daily_cap) VALUES ($1, $2, $3)
                 ON CONFLICT (group_id) DO UPDATE SET enabled = EXCLUDED.enabled, daily_cap = EXCLUDED.daily_cap, updated_at = NOW()`,
                [group.id, config.enabled, config.dailyCap],
            );
            if (config.maxAmount !== undefined) {
                // En un savepoint: si la columna aún no existe (migración sin aplicar) se omite
                // sin abortar el resto de la configuración.
                await client.query('SAVEPOINT receipt_max_amount');
                try {
                    await client.query('UPDATE auto_payment_config SET max_amount = $2 WHERE group_id = $1', [group.id, config.maxAmount]);
                    await client.query('RELEASE SAVEPOINT receipt_max_amount');
                } catch (error) {
                    if ((error as { code?: string }).code !== '42703') throw error;
                    await client.query('ROLLBACK TO SAVEPOINT receipt_max_amount');
                }
            }
            if (config.destinationAccount !== undefined || config.destinationName !== undefined) {
                const receiptPatch = {
                    ...(config.destinationAccount !== undefined ? { destinationAccount: config.destinationAccount } : {}),
                    ...(config.destinationName !== undefined ? { destinationName: config.destinationName.trim() } : {}),
                };
                await client.query(`UPDATE savings_groups SET modules_config = jsonb_set(COALESCE(modules_config, '{}'::jsonb), '{receipts}', COALESCE(modules_config->'receipts', '{}'::jsonb) || $2::jsonb) WHERE id = $1`, [group.id, JSON.stringify(receiptPatch)]);
            }
            await client.query('COMMIT');
            return { success: true };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async updateGroupConfig(slugOrId: string, config: any, actorId?: string) {
        if (!slugOrId) throw new BadRequestException('ID de grupo requerido');
        validateGroupConfig(config);

        let groupId = slugOrId;
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
        if (!isUuid) {
            const groupRes = await this.db.query('SELECT id FROM savings_groups WHERE slug = $1', [slugOrId]);
            if (groupRes.rows.length === 0) throw new BadRequestException('Grupo no encontrado');
            groupId = groupRes.rows[0].id;
        }

        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actorId)]);
            await client.query(
                // receipts, extraSavings, adminFeePayout, loanSuggestions y finesToSomaFund tienen su propio formulario y
                // endpoint: el guardado general de módulos los conserva tal como están en la base.
                `UPDATE savings_groups SET modules_config = ($1::jsonb - 'receipts' - 'extraSavings' - 'adminFeePayout' - 'loanSuggestions' - 'finesToSomaFund')
                    || jsonb_build_object('receipts', COALESCE(modules_config->'receipts', '{}'::jsonb))
                    || CASE WHEN modules_config ? 'extraSavings' THEN jsonb_build_object('extraSavings', modules_config->'extraSavings') ELSE '{}'::jsonb END
                    || CASE WHEN modules_config ? 'adminFeePayout' THEN jsonb_build_object('adminFeePayout', modules_config->'adminFeePayout') ELSE '{}'::jsonb END
                    || CASE WHEN modules_config ? 'loanSuggestions' THEN jsonb_build_object('loanSuggestions', modules_config->'loanSuggestions') ELSE '{}'::jsonb END
                    || CASE WHEN modules_config ? 'finesToSomaFund' THEN jsonb_build_object('finesToSomaFund', modules_config->'finesToSomaFund') ELSE '{}'::jsonb END
                 WHERE id = $2`,
                [config, groupId]
            );
            await client.query('COMMIT');
            return { success: true };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /**
     * Activa o apaga las bolsas de capital del grupo (docs/ahorro-extra.md §9). Solo mientras el
     * grupo no tenga préstamos, actividades ni depósitos de ahorro extra; después queda fija (el
     * trigger guard_capital_books lo vuelve a exigir en la base).
     */
    async setCapitalBooks(slugOrId: string, enabled: boolean, actorId: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actorId)]);
            const res = await client.query(
                'SELECT id, capital_books FROM savings_groups WHERE id::text = $1 OR slug = $1 FOR UPDATE',
                [slugOrId],
            );
            const group = res.rows[0] as { id: string; capital_books: boolean } | undefined;
            if (!group) throw new NotFoundException('Grupo no encontrado');
            if (group.capital_books !== enabled) {
                const used = await client.query(
                    `SELECT EXISTS (SELECT 1 FROM loans WHERE group_id = $1)
                         OR EXISTS (SELECT 1 FROM extra_activities WHERE group_id = $1)
                         OR EXISTS (SELECT 1 FROM charges WHERE group_id = $1 AND type = 'extra_savings') AS used`,
                    [group.id],
                );
                if ((used.rows[0] as { used: boolean }).used) {
                    throw new ConflictException('Las bolsas de capital quedan fijas desde el primer préstamo, actividad o depósito de ahorro extra');
                }
                await client.query('UPDATE savings_groups SET capital_books = $2 WHERE id = $1', [group.id, enabled]);
            }
            await client.query('COMMIT');
            return { success: true, capitalBooks: enabled };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async getAnnualPolicy(slugOrId: string) {
        const result = await this.db.query(
            'SELECT annual_rules AS policy, annual_rules_locked AS locked, cycle_year AS year, capital_books FROM savings_groups WHERE id::text = $1 OR slug = $1', [slugOrId]);
        if (!result.rows.length) throw new BadRequestException('Grupo no encontrado');
        const { capital_books: capitalBooks, ...row } = result.rows[0] as { policy: AnnualPolicyDto; locked: boolean; year: number; capital_books: boolean };
        return {
            ...row,
            policy: policyForCycle(row.policy, capitalBooks),
            // El panel muestra el campo de premios solo cuando el grupo los admite.
            supportsRewards: capitalBooks === true,
        };
    }

    async updateAnnualPolicy(slugOrId: string, policy: AnnualPolicyDto, actorId: string) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actorId)]);
            const group = await client.query('SELECT id, cycle_year, capital_books FROM savings_groups WHERE id::text = $1 OR slug = $1', [slugOrId]);
            if (!group.rows.length) throw new BadRequestException('Grupo no encontrado');
            const capitalBooks = (group.rows[0] as { capital_books: boolean }).capital_books === true;
            if (!capitalBooks && Number(policy.rewardPercent || 0) > 0) {
                throw new BadRequestException('Los premios por desempeño necesitan las bolsas de capital activadas en el grupo');
            }
            const stored = policyForCycle(policy, capitalBooks);
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`annual-closeout:${group.rows[0].id}:${group.rows[0].cycle_year}`]);
            const result = await client.query('SELECT id, annual_rules_locked FROM savings_groups WHERE id = $1 FOR UPDATE', [group.rows[0].id]);
            if (result.rows[0].annual_rules_locked) throw new BadRequestException('El cierre ya fue aprobado; sus reglas se conservan');
            await client.query('UPDATE savings_groups SET annual_rules = $1 WHERE id = $2', [stored, result.rows[0].id]);
            await client.query('COMMIT');
            return { success: true };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally { client.release(); }
    }

    async getConfigurationHistory(slugOrId: string) {
        const group = await this.getGroup(slugOrId);
        if (!group) throw new BadRequestException('Grupo no encontrado');
        const result = await this.db.query(
            `SELECT h.*, concat_ws(' ', u.second_name, u.second_last_name) || ' - ' || concat_ws(' ', u.first_name, u.middle_name) AS actor_name
             FROM group_configuration_history h LEFT JOIN users u ON u.id = h.actor_id
             WHERE h.group_id = $1 ORDER BY h.changed_at DESC, h.id DESC LIMIT 100`, [group.id]);
        return result.rows;
    }

    async assignFamilyHead(slugOrId: string, userId: string, headId: string | null) {
        if (!slugOrId || !userId) throw new BadRequestException('Datos incompletos');
        if (userId === headId) throw new BadRequestException('No puedes asignarte a ti mismo como cabeza.');

        let groupId = slugOrId;
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
        if (!isUuid) {
            const groupRes = await this.db.query('SELECT id FROM savings_groups WHERE slug = $1', [slugOrId]);
            if (groupRes.rows.length === 0) throw new BadRequestException('Grupo no encontrado');
            groupId = groupRes.rows[0].id;
        }

        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const somaRes = await client.query(
                `SELECT id, is_soma, (to_jsonb(users) ->> 'account_owner_id') IS NOT NULL AS is_extra_account
                 FROM users WHERE id = ANY($1::uuid[])`, [[userId, headId].filter(Boolean)]);
            const special = (somaRes?.rows ?? []) as Array<{ id: string; is_soma?: boolean; is_extra_account?: boolean }>;
            const soma = special.filter((row) => row.is_soma === true);
            if (soma.some((row) => row.id === userId)) {
                throw new BadRequestException('El responsable de SOMA se cambia desde «SOMA como socio».');
            }
            if (soma.length > 0) throw new BadRequestException('SOMA no puede ser responsable de otro socio.');
            // Cuenta adicional (docs/cuenta-adicional.md): siempre a cargo de su dueño.
            const extra = special.filter((row) => row.is_extra_account === true);
            if (extra.some((row) => row.id === userId)) throw new BadRequestException('Los avisos de una cuenta adicional van siempre a su dueño.');
            if (extra.length > 0) throw new BadRequestException('Una cuenta adicional no puede ser responsable de otro socio.');
            const result = await client.query('SELECT user_id, family_head_id FROM group_members WHERE group_id = $1 FOR UPDATE', [groupId]);
            const members = new Map<string, string | null>(result.rows.map(row => [row.user_id, row.family_head_id]));
            if (!members.has(userId) || (headId && !members.has(headId))) {
                throw new BadRequestException('El socio y su responsable deben pertenecer al mismo grupo');
            }
            const visited = new Set<string>([userId]);
            let current = headId;
            while (current) {
                if (visited.has(current)) throw new BadRequestException('La relación familiar no puede formar un ciclo');
                visited.add(current);
                current = members.get(current) || null;
            }
            await client.query('UPDATE group_members SET family_head_id = $1 WHERE group_id = $2 AND user_id = $3', [headId, groupId, userId]);
            await client.query('COMMIT');
            return { success: true };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /**
     * SOMA como socio ahorrador (docs/soma-socio.md): lo agrega al grupo con su responsable, o
     * cambia de responsable si ya es socio. El responsable puede ser cualquier persona
     * registrada (socia o no de este grupo) con WhatsApp: recibe los avisos de SOMA y sus
     * comprobantes se reconocen como pagos de SOMA. Los avisos de SOMA van solo a él.
     */
    async setSomaMember(slugOrId: string, responsibleId: string) {
        const groupRes = await this.db.query('SELECT id FROM savings_groups WHERE id::text = $1 OR slug = $1', [slugOrId]);
        const group = groupRes.rows[0] as { id: string } | undefined;
        if (!group) throw new BadRequestException('Grupo no encontrado');
        const somaRes = await this.db.query('SELECT id FROM users WHERE is_soma');
        const soma = somaRes.rows[0] as { id: string } | undefined;
        if (!soma) throw new BadRequestException('La cuenta de SOMA todavía no existe');
        const personRes = await this.db.query('SELECT id, is_soma, is_active, telefono FROM users WHERE id = $1', [responsibleId]);
        const person = personRes.rows[0] as { id: string; is_soma: boolean; is_active: boolean; telefono: string | null } | undefined;
        if (!person) throw new BadRequestException('Esa persona no está registrada');
        if (person.is_soma) throw new BadRequestException('SOMA no puede ser su propio responsable');
        if (!person.is_active) throw new BadRequestException('Esa persona todavía no está aprobada');
        if (!(person.telefono || '').trim()) throw new BadRequestException('El responsable necesita un WhatsApp registrado para recibir los avisos');
        await this.db.query(
            `INSERT INTO group_members (group_id, user_id, family_head_id, notification_mode)
             VALUES ($1, $2, $3, 'head_only')
             ON CONFLICT (group_id, user_id) DO UPDATE SET family_head_id = EXCLUDED.family_head_id, notification_mode = 'head_only'`,
            [group.id, soma.id, person.id],
        );
        return { success: true, somaId: soma.id };
    }

    /**
     * Grupo de WhatsApp vinculado (docs/comprobantes-varios-grupos.md): se vincula enviando el
     * código del grupo (link_code) dentro del grupo de WhatsApp desde el número de SOMA o del
     * administrador; aquí solo se consulta y se quita.
     */
    async getWhatsappChat(slugOrId: string) {
        const res = await this.db.query(
            `SELECT g.whatsapp_chat_jid, g.link_code,
                    (SELECT count(*)::int FROM whatsapp_receipt_intakes i WHERE g.whatsapp_chat_jid IS NOT NULL AND i.chat_jid = g.whatsapp_chat_jid) AS receipts,
                    (SELECT max(i.received_at) FROM whatsapp_receipt_intakes i WHERE g.whatsapp_chat_jid IS NOT NULL AND i.chat_jid = g.whatsapp_chat_jid) AS last_receipt_at
             FROM savings_groups g WHERE g.id::text = $1 OR g.slug = $1`, [slugOrId]);
        const row = res.rows[0] as { whatsapp_chat_jid: string | null; link_code: string | null; receipts: number; last_receipt_at: Date | null } | undefined;
        if (!row) throw new BadRequestException('Grupo no encontrado');
        return { linked: !!row.whatsapp_chat_jid, linkCode: row.link_code, receipts: row.receipts, lastReceiptAt: row.last_receipt_at };
    }

    async unlinkWhatsappChat(slugOrId: string) {
        await this.db.query('UPDATE savings_groups SET whatsapp_chat_jid = NULL WHERE id::text = $1 OR slug = $1', [slugOrId]);
        return { success: true };
    }

    // 'head_only'/'both' solo tienen sentido si ya hay un jefe de familia asignado -- si no,
    // no hay a dónde enrutar y se trataría igual que 'own'.
    async setNotificationMode(slugOrId: string, userId: string, mode: 'own' | 'head_only' | 'both') {
        if (!slugOrId || !userId) throw new BadRequestException('Datos incompletos');

        let groupId = slugOrId;
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
        if (!isUuid) {
            const groupRes = await this.db.query('SELECT id FROM savings_groups WHERE slug = $1', [slugOrId]);
            if (groupRes.rows.length === 0) throw new BadRequestException('Grupo no encontrado');
            groupId = groupRes.rows[0].id;
        }

        const somaRes = await this.db.query(
            `SELECT is_soma, (to_jsonb(users) ->> 'account_owner_id') IS NOT NULL AS is_extra_account FROM users WHERE id = $1`, [userId]);
        const special = somaRes.rows[0] as { is_soma?: boolean; is_extra_account?: boolean } | undefined;
        if (special?.is_soma === true) throw new BadRequestException('Los avisos de SOMA siempre van a su responsable.');
        if (special?.is_extra_account === true) throw new BadRequestException('Los avisos de una cuenta adicional van siempre a su dueño.');

        if (mode !== 'own') {
            const memberRes = await this.db.query(
                `SELECT family_head_id FROM group_members WHERE group_id = $1 AND user_id = $2`,
                [groupId, userId]
            );
            if (memberRes.rows.length === 0 || !memberRes.rows[0].family_head_id) {
                throw new BadRequestException('Este socio no tiene un jefe de familia asignado.');
            }
        }

        try {
            await this.db.query(
                `UPDATE group_members SET notification_mode = $1 WHERE group_id = $2 AND user_id = $3`,
                [mode, groupId, userId]
            );
            return { success: true };
        } catch (error) {
            console.error('Error setting notification mode:', error);
            throw new BadRequestException('Error al configurar el modo de notificación');
        }
    }

    // "Administrador del grupo" (Fase 8C): en vez de un número de WhatsApp fijo por
    // variable de entorno, cualquier miembro ya existente puede marcarse como
    // encargado de recibir las alertas de casos dudosos de ESE grupo -- la misma
    // persona puede ser admin en un grupo y miembro normal en otro.
    async setGroupAdmin(slugOrId: string, userId: string, isGroupAdmin: boolean) {
        if (!slugOrId || !userId) throw new BadRequestException('Datos incompletos');

        let groupId = slugOrId;
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
        if (!isUuid) {
            const groupRes = await this.db.query('SELECT id FROM savings_groups WHERE slug = $1', [slugOrId]);
            if (groupRes.rows.length === 0) throw new BadRequestException('Grupo no encontrado');
            groupId = groupRes.rows[0].id;
        }

        try {
            await this.db.query(
                `UPDATE group_members SET is_group_admin = $1 WHERE group_id = $2 AND user_id = $3`,
                [isGroupAdmin, groupId, userId]
            );
            return { success: true };
        } catch (error) {
            console.error('Error setting group admin:', error);
            throw new BadRequestException('Error al asignar administrador de grupo');
        }
    }

    // Suspensión de socio: estado persistente (no borra membresía ni historial) que
    // sirve de freno explícito para generación de cuotas (generateFees / el route
    // Next.js de fees) y notificaciones (resolveMessages en
    // notification-automation.service.ts) -- ambos deben excluir status='suspended'.
    async setMemberSuspension(slugOrId: string, userId: string, suspended: boolean, reason?: string) {
        if (!slugOrId || !userId) throw new BadRequestException('Datos incompletos');

        let groupId = slugOrId;
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
        if (!isUuid) {
            const groupRes = await this.db.query('SELECT id FROM savings_groups WHERE slug = $1', [slugOrId]);
            if (groupRes.rows.length === 0) throw new BadRequestException('Grupo no encontrado');
            groupId = groupRes.rows[0].id;
        }

        try {
            // El booleano `suspended` va en su propio parámetro ($5) en vez de reusar
            // $1 dentro del CASE WHEN -- reusar un parámetro tanto en SET status = $1
            // (tipado varchar por la columna) como en una comparación CASE WHEN $1 =
            // 'texto' le hace perder a Postgres el tipo consistente y tira
            // "inconsistent types deduced for parameter $1" (mismo bug real que dejó
            // notification_logs atascado en 'queued', ver PRs #36-38).
            await this.db.query(
                `UPDATE group_members
                 SET status = $1,
                     suspended_at = CASE WHEN $5 THEN NOW() ELSE NULL END,
                     suspended_reason = CASE WHEN $5 THEN $2 ELSE NULL END
                 WHERE group_id = $3 AND user_id = $4`,
                [suspended ? 'suspended' : 'active', reason || null, groupId, userId, suspended]
            );

            // El resumen de cierre (cuotas condonadas, interés perdonado, lo pagado con
            // el ahorro, lo que sigue pendiente) solo tiene sentido cuando ya se corrieron
            // las acciones de cierre del panel -- el flujo esperado es: primero delete
            // pending fees / waive interest / settle savings, y suspender al final. Fire-
            // and-forget: un fallo en el envío de WhatsApp nunca debe tumbar la suspensión.
            if (suspended) {
                this.chargesService.sendClosureReport(groupId, userId).catch((err) => {
                    this.logger.error(`No se pudo enviar el resumen de cierre a ${userId} en grupo ${groupId}`, err as Error);
                });
            }

            return { success: true };
        } catch (error) {
            console.error('Error setting member suspension:', error);
            throw new BadRequestException('Error al actualizar el estado de suspensión');
        }
    }

    // Reusado por AutoApplyService/ShadowModeService para saber a quién alertar por
    // WhatsApp cuando un caso queda dudoso -- puede devolver 0, 1 o varios teléfonos.
    async getGroupAdminPhones(groupId: string): Promise<string[]> {
        const res = await this.db.query(
            `SELECT u.telefono FROM group_members gm
             JOIN users u ON u.id = gm.user_id
             WHERE gm.group_id = $1 AND gm.is_group_admin = true AND u.telefono IS NOT NULL AND u.telefono != ''`,
            [groupId],
        );
        return res.rows.map((r: any) => r.telefono);
    }

    async generateConfiguredFees(slugOrId: string, data: { memberIds: string[]; months: string[] }) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const result = await client.query('SELECT id, cycle_year, modules_config FROM savings_groups WHERE id::text = $1 OR slug = $1 FOR UPDATE', [slugOrId]);
            const group = result.rows[0] as { id: string; cycle_year: number; modules_config: GroupConfig | null } | undefined;
            if (!group) throw new BadRequestException('Grupo no encontrado');
            const members = await client.query<{ user_id: string; status: string; is_soma: boolean }>(
                `SELECT gm.user_id, gm.status, u.is_soma FROM group_members gm JOIN users u ON u.id = gm.user_id
                 WHERE gm.group_id = $1 AND gm.user_id = ANY($2::uuid[]) FOR UPDATE OF gm`, [group.id, data.memberIds]);
            const requestedIds = new Set(data.memberIds);
            if (members.rows.length !== requestedIds.size) throw new BadRequestException('Todos los socios deben pertenecer al grupo');
            const activeIds = members.rows.filter(member => !['suspended', 'settled'].includes(member.status)).map(member => member.user_id);
            if (!activeIds.length) throw new BadRequestException('Selecciona socios activos');
            // SOMA paga cuota y agasajo, pero no gestión: sería pagarse a sí mismo.
            const somaIds = new Set(members.rows.filter(member => member.is_soma).map(member => member.user_id));
            const charges = configuredGroupCharges(group.modules_config || {}, group.cycle_year, activeIds, data.months)
                .filter(charge => !(charge.type === 'adminFee' && somaIds.has(charge.userId)));
            let created = 0;
            for (const charge of charges) {
                const inserted = await client.query(
                    `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
                     VALUES ($1, $2, $3, $4, $5, $6, 'pending')
                     ON CONFLICT (group_id, user_id, period, type) DO NOTHING RETURNING id`,
                    [group.id, charge.userId, charge.type, charge.amount, charge.dueDate, charge.period],
                );
                created += inserted.rows.length;
            }
            await client.query('COMMIT');
            return { success: true, count: created, message: `${created} cargos nuevos generados` };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /**
     * «Crear valores del año»: cuota, gestión y agasajo en un solo paso, cada concepto con sus
     * meses y cada socio con sus conceptos (`plannedCycleCharges`). Lo que ya existe se salta
     * (mismo `ON CONFLICT` que la generación de siempre) y los socios suspendidos o liquidados
     * no reciben nada.
     */
    async createCycleCharges(slugOrId: string, plan: CycleChargePlan) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const result = await client.query('SELECT id, cycle_year, modules_config FROM savings_groups WHERE id::text = $1 OR slug = $1 FOR UPDATE', [slugOrId]);
            const group = result.rows[0] as { id: string; cycle_year: number; modules_config: GroupConfig | null } | undefined;
            if (!group) throw new BadRequestException('Grupo no encontrado');
            const requestedIds = [...new Set(plan.members.map((member) => member.userId))];
            const members = await client.query<{ user_id: string; status: string; is_soma: boolean }>(
                `SELECT gm.user_id, gm.status, u.is_soma FROM group_members gm JOIN users u ON u.id = gm.user_id
                 WHERE gm.group_id = $1 AND gm.user_id = ANY($2::uuid[]) FOR UPDATE OF gm`, [group.id, requestedIds]);
            if (members.rows.length !== requestedIds.length) throw new BadRequestException('Todos los socios deben pertenecer al grupo');
            const inactive = new Set(members.rows.filter((member) => ['suspended', 'settled'].includes(member.status)).map((member) => member.user_id));
            const somaIds = new Set(members.rows.filter((member) => member.is_soma).map((member) => member.user_id));
            const activePlan = { ...plan, members: plan.members.filter((member) => !inactive.has(member.userId)) };
            if (!activePlan.members.length) throw new BadRequestException('Selecciona socios activos');
            const charges = plannedCycleCharges(group.modules_config || {}, group.cycle_year, activePlan, somaIds);
            const created: Record<string, number> = { fee: 0, adminFee: 0, agasajo: 0 };
            for (const charge of charges) {
                const inserted = await client.query(
                    `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
                     VALUES ($1, $2, $3, $4, $5, $6, 'pending')
                     ON CONFLICT (group_id, user_id, period, type) DO NOTHING RETURNING id`,
                    [group.id, charge.userId, charge.type, charge.amount, charge.dueDate, charge.period],
                );
                created[charge.type] += inserted.rows.length;
            }
            await client.query('COMMIT');
            const total = created.fee + created.adminFee + created.agasajo;
            return { success: true, created: total, byType: created, existing: charges.length - total, inactive: inactive.size };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /**
     * Cuotas para un socio que entra con el ciclo ya en marcha: lo que tienen los demás socios
     * (cuota, gestión y agasajo por mes), marcando lo que este socio ya tiene.
     */
    async getMemberChargeTemplate(slugOrId: string, userId: string) {
        const group = await this.groupForMemberCharges(this.db, slugOrId, userId);
        const template = await this.memberChargeTemplate(this.db, group.id, userId, group.isSoma);
        const own = await this.db.query(
            'SELECT type, period FROM charges WHERE group_id = $1 AND user_id = $2', [group.id, userId]);
        const has = new Set((own.rows as { type: string; period: string }[]).map((r) => `${r.type}|${r.period}`));
        return {
            member: { id: userId, firstName: group.firstName, lastName: group.lastName, isSoma: group.isSoma },
            items: template.map((item) => ({ ...item, alreadyHas: has.has(`${item.type}|${item.period}`) })),
        };
    }

    /** Crea para el socio los cargos elegidos, con el monto y vencimiento de los demás. */
    async assignMemberCharges(slugOrId: string, userId: string, items: { type: string; period: string }[]) {
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const group = await this.groupForMemberCharges(client, slugOrId, userId, true);
            const template = new Map((await this.memberChargeTemplate(client, group.id, userId, group.isSoma))
                .map((item) => [`${item.type}|${item.period}`, item]));
            let created = 0;
            for (const wanted of items) {
                const item = template.get(`${wanted.type}|${wanted.period}`);
                if (!item) throw new BadRequestException('Ese cargo no lo tiene ningún otro socio del grupo');
                const inserted = await client.query(
                    `INSERT INTO charges (group_id, user_id, type, amount, due_date, period, status)
                     VALUES ($1, $2, $3, $4, $5, $6, 'pending')
                     ON CONFLICT (group_id, user_id, period, type) DO NOTHING RETURNING id`,
                    // Como Date (igual que generateConfiguredFees): due_date es timestamp sin zona y
                    // node-pg lo escribe y lo lee en la hora local del proceso; un texto con «Z» se
                    // guardaría corrido según la zona del servidor.
                    [group.id, userId, item.type, item.amount, new Date(item.dueDate), item.period]);
                created += inserted.rows.length;
            }
            await client.query('COMMIT');
            return { success: true, created, skipped: items.length - created };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    private async groupForMemberCharges(
        db: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> },
        slugOrId: string, userId: string, lock = false,
    ) {
        const groupRes = await db.query(
            `SELECT id FROM savings_groups WHERE id::text = $1 OR slug = $1 ${lock ? 'FOR UPDATE' : ''}`, [slugOrId]);
        const group = groupRes.rows[0] as { id: string } | undefined;
        if (!group) throw new BadRequestException('Grupo no encontrado');
        const memberRes = await db.query(
            `SELECT gm.status, ${greetingNameSql('u')} AS first_name, u.second_name AS last_name, u.is_soma, ${fullNameSql('u')} AS full_name
               FROM group_members gm JOIN users u ON u.id = gm.user_id
              WHERE gm.group_id = $1 AND gm.user_id::text = $2 ${lock ? 'FOR UPDATE OF gm' : ''}`, [group.id, userId]);
        const member = memberRes.rows[0] as { status: string; first_name: string; last_name: string; is_soma: boolean; full_name: string | null } | undefined;
        if (!member) throw new BadRequestException('La persona no es socia de este grupo');
        if (['suspended', 'settled'].includes(member.status)) throw new BadRequestException('El socio está suspendido o liquidado');
        return { id: group.id, firstName: member.first_name, lastName: member.last_name, fullName: member.full_name || member.first_name, isSoma: !!member.is_soma };
    }

    private async memberChargeTemplate(
        db: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> },
        groupId: string, userId: string, isSoma: boolean,
    ) {
        const rows = await db.query(
            `SELECT c.user_id, c.type, c.period, c.amount, c.due_date
               FROM charges c JOIN users u ON u.id = c.user_id
              WHERE c.group_id = $1 AND c.user_id::text <> $2 AND NOT u.is_soma
                AND c.type = ANY($3::text[])`, [groupId, userId, [...COPYABLE_TYPES]]);
        // SOMA paga cuota y agasajo, pero no gestión (docs/soma-socio.md).
        return buildChargeTemplate(rows.rows as TemplateSourceRow[]).filter((item) => !(isSoma && item.type === 'adminFee'));
    }

    async generateFees(slugOrId: string, data: { year: number, months: string[], members: string[], baseAmount: number, adminFee: number, agasajoAmount: number, dueDateDay: number }) {
        const group = await this.getGroup(slugOrId);
        if (!group || data.year !== group.cycle_year) throw new BadRequestException('Los cargos deben pertenecer al año del ciclo del grupo');
        const names = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
        const months = data.months.map(month => {
            if (/^\d{4}-\d{2}$/.test(month)) return month;
            const index = names.indexOf(month.split(' ')[0]);
            if (index < 0) throw new BadRequestException('Mes inválido');
            return `${data.year}-${String(index + 1).padStart(2, '0')}`;
        });
        return this.generateConfiguredFees(slugOrId, { memberIds: data.members, months });
    }

    async getGroupFees(slugOrId: string) {
        let groupId = slugOrId;
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
        if (!isUuid) {
            const groupRes = await this.db.query('SELECT id FROM savings_groups WHERE slug = $1', [slugOrId]);
            if (groupRes.rows.length === 0) throw new BadRequestException('Grupo no encontrado');
            groupId = groupRes.rows[0].id;
        }

        // We need to inject ChargesService or replicate the query. 
        // Circular dependency risk if we inject ChargesService.
        // Best to duplicate the query or move query to a shared location.
        // For speed, I'll replicate the query here, ensuring voucher_url is included.
        const result = await this.db.query(
            `SELECT c.*, 
                    u.first_name, 
                    u.middle_name as second_name,
                    u.second_name as last_name, 
                    u.second_last_name, 
                    u.telefono,
                    (SELECT json_agg(json_build_object(
                        'id', v.id, 
                        'url', v.url, 
                        'amount', va.amount, 
                        'fine_amount', va.fine_amount,
                        'allocation_id', va.id,
                        'date', v.date,
                        'notes', v.notes
                     )) 
                     FROM vouchers v 
                     JOIN voucher_allocations va ON v.id = va.voucher_id 
                     WHERE va.charge_id = c.id) as vouchers
             FROM charges c
             LEFT JOIN users u ON c.user_id = u.id
             WHERE c.group_id = $1
             ORDER BY c.due_date DESC, u.second_name, u.first_name`,
            [groupId]
        );
        return { fees: result.rows };
    }

    async getLiquidityMovements(slugOrId: string, period?: string) {
        const group = await this.getGroup(slugOrId);
        if (!group) throw new BadRequestException('Group not found');

        // savings_payments: abonos hechos con el ahorro de un socio (docs/pago-de-egreso-con-ahorro.md).
        const select = `SELECT m.*, COALESCE((
                SELECT json_agg(json_build_object('id', p.id, 'amount', p.amount, 'paid_at', p.paid_at,
                        'user_id', p.savings_user_id, 'full_name', ${fullNameSql('u')}) ORDER BY p.paid_at)
                  FROM liquidity_movement_payments p JOIN users u ON u.id = p.savings_user_id
                 WHERE p.movement_id = m.id AND p.savings_user_id IS NOT NULL), '[]'::json) AS savings_payments
            FROM liquidity_movements m`;
        const query = period
            ? `${select} WHERE m.group_id = $1 AND m.period = $2 ORDER BY m.date DESC, m.created_at DESC`
            : `${select} WHERE m.group_id = $1 ORDER BY m.date DESC, m.created_at DESC`;
        const params = period ? [group.id, period] : [group.id];
        const res = await this.db.query(query, params);
        return res.rows;
    }

    async addLiquidityMovement(slugOrId: string, data: { type: 'in' | 'out', amount: number, description: string, period: string, date?: string }) {
        const group = await this.getGroup(slugOrId);
        if (!group) throw new BadRequestException('Group not found');

        const query = `
            INSERT INTO liquidity_movements (group_id, type, amount, paid_amount, description, period, date)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING *
        `;
        const res = await this.db.query(query, [
            group.id,
            data.type,
            data.amount,
            0, // Initial paid_amount
            data.description,
            data.period,
            data.date ? new Date(data.date) : new Date()
        ]);
        return res.rows[0];
    }

    async deleteLiquidityMovement(id: string) {
        const query = `DELETE FROM liquidity_movements WHERE id = $1 RETURNING id`;
        const res = await this.db.query(query, [id]);
        return { success: res.rows.length > 0 };
    }

    /**
     * Un pago sobre el total de varios egresos de la misma persona (Detalle de Capital): se
     * reparte del más antiguo al más nuevo (`distributeLiquidityPayment`). Una sola transacción
     * con los egresos bloqueados, así que un doble clic no abona dos veces más de lo que se debe.
     * Cada egreso tocado registra su abono en `liquidity_movement_payments`, igual que el pago
     * individual, para que el capital se recupere en el mes del pago.
     */
    async payLiquidityMovements(slugOrId: string, movementIds: string[], payAmount?: number) {
        const group = (await this.getGroup(slugOrId)) as { id: string } | null;
        if (!group) throw new BadRequestException('Grupo no encontrado');
        const ids = [...new Set(movementIds)];
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const res = await client.query(
                `SELECT id, type, amount, paid_amount, date, created_at
                 FROM liquidity_movements
                 WHERE group_id = $1 AND id = ANY($2::uuid[])
                 ORDER BY date, created_at, id
                 FOR UPDATE`,
                [group.id, ids],
            );
            const rows = res.rows as Array<PendingMovement & { type: string }>;
            if (rows.length !== ids.length) throw new BadRequestException('Algún egreso no existe o es de otro grupo');
            if (rows.some((r) => r.type !== 'out')) throw new BadRequestException('Solo se pagan egresos');
            const plan = distributeLiquidityPayment(rows, payAmount ?? 0);
            if (plan.pending <= 0) throw new BadRequestException('Estos egresos ya están pagados');
            if (plan.excess > 0) {
                throw new BadRequestException(`El pago pasa de lo pendiente: se deben $${plan.pending.toFixed(2)}`);
            }
            const byId = new Map(rows.map((r) => [r.id, r]));
            for (const share of plan.shares) {
                const finalPaid = roundMoney(Number(byId.get(share.id)!.paid_amount) + share.amount);
                await client.query('UPDATE liquidity_movements SET paid_amount = $1 WHERE id = $2', [finalPaid, share.id]);
                await client.query(
                    'INSERT INTO liquidity_movement_payments (movement_id, amount, paid_at) VALUES ($1, $2, NOW())',
                    [share.id, share.amount],
                );
            }
            await client.query('COMMIT');
            return { applied: plan.applied, pendingBefore: plan.pending, shares: plan.shares };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async payLiquidityMovement(id: string, payAmount: number) {
        // Transacción con FOR UPDATE y centavos: antes eran dos queries sueltas, así que un
        // doble clic registraba dos abonos aunque paid_amount quedara topado, y la resta en
        // flotante podía guardar abonos de 0.30000000000000004.
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            const moveRes = await client.query('SELECT amount, paid_amount FROM liquidity_movements WHERE id = $1 FOR UPDATE', [id]);
            if (moveRes.rows.length === 0) throw new BadRequestException('Movimiento no encontrado');
            const move = moveRes.rows[0] as { amount: string; paid_amount: string };
            const currentPaid = roundMoney(Number(move.paid_amount));
            const totalAmount = roundMoney(Number(move.amount));
            const remaining = roundMoney(totalAmount - currentPaid);

            // Sin monto (o 0) se paga el total restante; nunca más que lo que falta.
            const toPay = payAmount > 0 ? roundMoney(payAmount) : remaining;
            const appliedAmount = Math.min(toPay, remaining);
            const finalPaid = roundMoney(currentPaid + appliedAmount);

            const res = await client.query(
                'UPDATE liquidity_movements SET paid_amount = $1 WHERE id = $2 RETURNING *',
                [finalPaid, id]
            );
            if (appliedAmount > 0) {
                await client.query(
                    'INSERT INTO liquidity_movement_payments (movement_id, amount, paid_at) VALUES ($1, $2, NOW())',
                    [id, appliedAmount]
                );
            }
            await client.query('COMMIT');
            return res.rows[0] as Record<string, unknown>;
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }
}
