import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { TimeService } from '../time/time.service';
import { ChargesService } from '../charges/charges.service';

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
            .replace(/[^\w\-]+/g, '')    // Remove all non-word chars
            .replace(/\-\-+/g, '-')      // Replace multiple - with single -
            .replace(/^-+/, '')          // Trim - from start
            .replace(/-+$/, '');         // Trim - from end
    }

    async createGroup(name: string, memberIds: string[], icon?: string, cycleYear?: number) {
        if (!name) throw new BadRequestException('El nombre del grupo es obligatorio');
        if (cycleYear === undefined || !Number.isInteger(cycleYear) || cycleYear < 2000 || cycleYear > 2100) {
            throw new BadRequestException('El año del ciclo debe estar entre 2000 y 2100');
        }

        try {
            console.log(`SERVICE createGroup - Name: ${name}, Icon: ${icon}, Members: ${memberIds?.length}`);

            // Generate basic slug
            let baseSlug = this.slugify(name);
            let slug = baseSlug;

            // Ensure uniqueness (simple check, append timestamp if exists - basic collision handling)
            // A better approach would be to check DB, but for now let's just use timestamp if needed or append random chars if collision is likely. 
            // Actually, let's just append a short random string to guarantee uniqueness easily for now, or check via loop.
            // Let's do a simple append of 4 chars to ensure robustness without complex loop logic in this step.
            const uniqueSuffix = Math.random().toString(36).substring(2, 6);
            slug = `${baseSlug}-${uniqueSuffix}`;

            // 1. Create Group
            const groupRes = await this.db.query(
                'INSERT INTO savings_groups (name, icon, slug, cycle_year) VALUES ($1, $2, $3, $4) RETURNING *',
                [name, icon || 'PiggyBank', slug, cycleYear]
            );
            const group = groupRes.rows[0];
            console.log('Group created:', group.id, 'Slug:', group.slug);

            // 2. Add Members
            if (memberIds && memberIds.length > 0) {
                console.log('Adding members...');
                await this.addMembers(group.id, memberIds);
                console.log('Members added.');
            }

            return { success: true, group };
        } catch (error) {
            console.error('SERVER ERROR creating group:', error);
            throw new BadRequestException('Error al crear el grupo: ' + error.message);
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
                            'fecha_nacimiento', u.fecha_nacimiento,
                            'created_at', u.created_at,
                            'joined_at', gm.joined_at,
                            'family_head_id', gm.family_head_id,
                            'family_head_name', CASE WHEN gm.family_head_id IS NOT NULL THEN CONCAT(u_head.first_name, ' ', u_head.second_name) ELSE NULL END,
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

    async removeMember(groupId: string, userId: string) {
        await this.db.query(
            'DELETE FROM group_members WHERE group_id = $1 AND user_id = $2',
            [groupId, userId]
        );
        return { success: true };
    }

    async deleteGroup(id: string) {
        if (!id) throw new BadRequestException('ID de grupo requerido');

        try {
            // Delete group (Cascade will remove members)
            await this.db.query('DELETE FROM savings_groups WHERE id = $1', [id]);
            return { success: true };
        } catch (error) {
            console.error('SERVER ERROR deleting group:', error);
            throw new BadRequestException('Error al eliminar el grupo');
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
                (SELECT COUNT(*) FROM group_members WHERE group_id = g.id)::int as member_count
            FROM savings_groups g
            JOIN group_members gm ON g.id = gm.group_id
            WHERE gm.user_id = $1
            ORDER BY g.created_at DESC
        `;
        const result = await this.db.query(query, [userId]);
        return result.rows;
    }
    async updateGroupConfig(slugOrId: string, config: any) {
        if (!slugOrId) throw new BadRequestException('ID de grupo requerido');

        let groupId = slugOrId;
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
        if (!isUuid) {
            const groupRes = await this.db.query('SELECT id FROM savings_groups WHERE slug = $1', [slugOrId]);
            if (groupRes.rows.length === 0) throw new BadRequestException('Grupo no encontrado');
            groupId = groupRes.rows[0].id;
        }

        try {
            await this.db.query(
                `UPDATE savings_groups SET modules_config = $1 WHERE id = $2`,
                [config, groupId]
            );
            return { success: true };
        } catch (error) {
            console.error('Error updating group config:', error);
            throw new BadRequestException('Error al actualizar configuración');
        }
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

        try {
            await this.db.query(
                `UPDATE group_members SET family_head_id = $1 WHERE group_id = $2 AND user_id = $3`,
                [headId, groupId, userId]
            );
            return { success: true };
        } catch (error) {
            console.error('Error assigning family head:', error);
            throw new BadRequestException('Error al asignar cabeza de familia');
        }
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

    async generateFees(slugOrId: string, data: { year: number, months: string[], members: string[], baseAmount: number, adminFee: number, agasajoAmount: number, dueDateDay: number }) {
        const group = await this.getGroup(slugOrId);
        if (!group) throw new BadRequestException('Grupo no encontrado');
        if (data.year !== group.cycle_year) throw new BadRequestException('Los cargos deben pertenecer al año del ciclo del grupo');
        let groupId = slugOrId;
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
        if (!isUuid) {
            const groupRes = await this.db.query('SELECT id FROM savings_groups WHERE slug = $1', [slugOrId]);
            if (groupRes.rows.length === 0) throw new BadRequestException('Grupo no encontrado');
            groupId = groupRes.rows[0].id;
        }

        const { year, months, members, baseAmount, adminFee, agasajoAmount, dueDateDay } = data;

        try {
            await this.db.query('BEGIN');

            for (const monthName of months) {
                // Convert month name to index (Enero -> 0, etc) or use a map if necessary.
                // Assuming frontend sends month names? Or dates? 
                // Let's check frontend payload. 
                // Standardizing: Frontend likely sends full month names. 
                // Map: 'Enero' -> 0, 'Febrero' -> 1...
                const monthMap: { [key: string]: number } = {
                    'Enero': 0, 'Febrero': 1, 'Marzo': 2, 'Abril': 3, 'Mayo': 4, 'Junio': 5,
                    'Julio': 6, 'Agosto': 7, 'Septiembre': 8, 'Octubre': 9, 'Noviembre': 10, 'Diciembre': 11
                };

                // Handle case where month might be "Enero De 2026"
                const cleanMonthName = monthName.split(' ')[0];
                const monthIndex = monthMap[cleanMonthName];

                if (monthIndex === undefined) continue;

                const period = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
                // Correctly handle date overflow (e.g., Feb 30 -> Mar 2) if using direct sets, but we just need a valid date.
                // Using day 1 for due date calculation base is safer, then set day.
                // If dueDateDay is 30 and it's Feb, Date object auto-adjusts. Let's clamp or allowing auto-adjust? 
                // Users usually prefer "End of month" if day doesn't exist.
                const dueDate = new Date(year, monthIndex, dueDateDay);
                // Simple verify: if month changed, set to last day of previous month meant (which is correct month)
                if (dueDate.getMonth() !== monthIndex) {
                    // e.g. set to Feb 30 -> becomes Mar 2. We want Feb 28/29.
                    dueDate.setDate(0);
                }
                const dueDateStr = dueDate.toISOString().split('T')[0] + ' 23:59:59';

                for (const memberId of members) {
                    // Check existing fees to avoid dups? Unique constraint (group, user, period, type) should handle it or conflict.
                    // We'll use ON CONFLICT DO NOTHING to avoid errors if re-generating.

                    // 1. Fee
                    if (baseAmount > 0) {
                        await this.db.query(
                            `INSERT INTO charges (group_id, user_id, type, amount, period, due_date, status)
                              VALUES ($1, $2, 'fee', $3, $4, $5, 'pending')
                              ON CONFLICT (group_id, user_id, period, type) DO NOTHING`,
                            [groupId, memberId, baseAmount, period, dueDateStr]
                        );
                    }

                    // 2. Admin Fee
                    if (adminFee > 0) {
                        await this.db.query(
                            `INSERT INTO charges (group_id, user_id, type, amount, period, due_date, status)
                              VALUES ($1, $2, 'adminFee', $3, $4, $5, 'pending')
                              ON CONFLICT (group_id, user_id, period, type) DO NOTHING`,
                            [groupId, memberId, adminFee, period, dueDateStr]
                        );
                    }

                    // 3. Agasajo
                    if (agasajoAmount > 0) {
                        await this.db.query(
                            `INSERT INTO charges (group_id, user_id, type, amount, period, due_date, status)
                              VALUES ($1, $2, 'agasajo', $3, $4, $5, 'pending')
                              ON CONFLICT (group_id, user_id, period, type) DO NOTHING`,
                            [groupId, memberId, agasajoAmount, period, dueDateStr]
                        );
                    }
                }
            }

            await this.db.query('COMMIT');
            return { success: true, message: 'Cuotas generadas correctamente' };
        } catch (error) {
            await this.db.query('ROLLBACK');
            console.error('Error generating fees:', error);
            throw new BadRequestException('Error al generar cuotas');
        }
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

        const query = period
            ? `SELECT * FROM liquidity_movements WHERE group_id = $1 AND period = $2 ORDER BY date DESC, created_at DESC`
            : `SELECT * FROM liquidity_movements WHERE group_id = $1 ORDER BY date DESC, created_at DESC`;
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

    async payLiquidityMovement(id: string, payAmount: number) {
        // Obtenemos el movimiento actual para saber tipo y montos
        const moveRes = await this.db.query('SELECT * FROM liquidity_movements WHERE id = $1', [id]);
        if (moveRes.rows.length === 0) throw new BadRequestException('Movimiento no encontrado');

        const move = moveRes.rows[0];
        const currentPaid = Number(move.paid_amount);
        const totalAmount = Number(move.amount);

        // Si payAmount es 0 o null, pagamos el total restante
        const toPay = payAmount > 0 ? payAmount : (totalAmount - currentPaid);

        // No permitimos pagar más del total (opcional, pero buena práctica)
        const finalPaid = Math.min(totalAmount, currentPaid + toPay);
        const appliedAmount = finalPaid - currentPaid;

        const res = await this.db.query(
            'UPDATE liquidity_movements SET paid_amount = $1 WHERE id = $2 RETURNING *',
            [finalPaid, id]
        );
        if (appliedAmount > 0) {
            await this.db.query(
                'INSERT INTO liquidity_movement_payments (movement_id, amount, paid_at) VALUES ($1, $2, NOW())',
                [id, appliedAmount]
            );
        }
        return res.rows[0];
    }
}
