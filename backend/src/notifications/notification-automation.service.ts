import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { TimeService } from '../time/time.service';
import { NotificationQueueService } from './notification-queue.service';
import { checkOverdue, calculateDaysOverdue, calculateFineFromDays, getFineConfig, buildFineBreakdownLine, computeFineBase, ChargeLike } from './fine-utils';
import { buildFamilyMessage, DebtLine, DayContext } from './message-builder';

const getTypeLabel = (type: string): string => {
    switch (type) {
        case 'fee': case 'Cuota': return 'Aporte';
        case 'agasajo': case 'Agasajo': return 'Agasajo';
        case 'adminFee': case 'admin_fee': case 'Gestión': return 'Gestión';
        // Mismo label "Préstamo" para capital e interés (ahora cargos independientes,
        // ver plan "Valores Independientes") -- renderDebtList agrupa por concept y las
        // suma, así el mensaje de WhatsApp sigue mostrando una sola línea "Préstamo" como
        // antes, en vez de dos líneas separadas que confundirían al socio.
        case 'loan_payment': case 'loan_capital': case 'loan_interest': return 'Préstamo';
        default: return type;
    }
};

const formatDueShort = (dueDate: string | Date | null): string => {
    if (!dueDate) return '';
    const d = new Date(dueDate);
    if (isNaN(d.getTime())) return '';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return ` (venc. ${dd}/${mm})`;
};

interface ResolvedContributorInfo { debtorUserId: string; debtorFirstName: string; label: string; noticeKind: string; }
interface ResolvedMessage { recipientUserId: string; recipientName: string; phone: string; message: string; contributors: ResolvedContributorInfo[]; }

export interface AutomationConfig {
    group_id: string;
    enabled: boolean;
    day1_reminder_enabled: boolean;
    day15_reminder_enabled: boolean;
    payment_days: number[];
    fine_notice_enabled: boolean;
    fine_notice_interval_days: number;
    dry_run: boolean;
}

@Injectable()
export class NotificationAutomationService {
    private readonly logger = new Logger(NotificationAutomationService.name);

    constructor(
        private db: DatabaseService,
        private time: TimeService,
        private queue: NotificationQueueService,
    ) { }

    /**
     * Convierte una fecha real a las partes de calendario en hora de Ecuador
     * (America/Guayaquil, UTC-5 sin horario de verano). Se usa SIEMPRE para decidir
     * qué día es "hoy" en la automatización, de modo que el reloj simulado (this.time)
     * jamás influya en los envíos reales.
     */
    private ecuadorParts(d: Date): { year: number; month0: number; day: number } {
        const fmt = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
        });
        const parts = fmt.formatToParts(d);
        const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
        return { year: get('year'), month0: get('month') - 1, day: get('day') };
    }

    /**
     * Días del mes en que salen los avisos de multa. La grilla se ancla en cada uno de
     * los días fijos elegidos (`anchors`): desde cada ancla se avanza +intervalo hasta el
     * siguiente ancla (o el fin de mes). Así cada día fijo cae siempre exacto y el intervalo
     * rellena los huecos, sin importar si el mes tiene 28/29/30/31 días.
     */
    private computeFineDays(year: number, month0: number, interval: number, anchors: number[]): Set<number> {
        const lastDay = new Date(year, month0 + 1, 0).getDate();
        const step = Math.max(1, interval);
        const sorted = [...new Set(anchors)].filter(d => d >= 1 && d <= lastDay).sort((a, b) => a - b);
        const days = new Set<number>();
        for (let i = 0; i < sorted.length; i++) {
            const start = sorted[i];
            const end = i + 1 < sorted.length ? sorted[i + 1] : lastDay + 1; // límite superior exclusivo
            for (let d = start; d < end && d <= lastDay; d += step) days.add(d);
        }
        return days;
    }

    @Cron('0 9 * * *', { name: 'notifications-daily-automation', timeZone: 'America/Guayaquil' })
    async handleDailyCron() {
        this.logger.log('Running daily notification automation check...');
        const res = await this.db.query(`SELECT * FROM notification_automation_config WHERE enabled = true`);
        for (const config of res.rows as AutomationConfig[]) {
            try {
                await this.evaluateGroup(config.group_id, config);
            } catch (err) {
                this.logger.error(`Automation failed for group ${config.group_id}:`, err);
            }
        }
    }

    async getConfig(groupId: string): Promise<AutomationConfig> {
        const res = await this.db.query(`SELECT * FROM notification_automation_config WHERE group_id = $1`, [groupId]);
        if (res.rows.length > 0) return res.rows[0];
        const inserted = await this.db.query(
            `INSERT INTO notification_automation_config (group_id, fine_notice_interval_days) VALUES ($1, 2) RETURNING *`,
            [groupId]
        );
        return inserted.rows[0];
    }

    async updateConfig(groupId: string, patch: Partial<AutomationConfig>) {
        await this.getConfig(groupId); // ensure row exists
        const fields = ['enabled', 'day1_reminder_enabled', 'day15_reminder_enabled', 'payment_days', 'fine_notice_enabled', 'fine_notice_interval_days', 'dry_run'];
        const updates: string[] = [];
        const params: any[] = [];
        fields.forEach((f) => {
            if (patch[f as keyof AutomationConfig] !== undefined) {
                params.push(patch[f as keyof AutomationConfig]);
                updates.push(`${f} = $${params.length}`);
            }
        });
        if (updates.length === 0) return this.getConfig(groupId);
        params.push(groupId);
        const res = await this.db.query(
            `UPDATE notification_automation_config SET ${updates.join(', ')}, updated_at = NOW() WHERE group_id = $${params.length} RETURNING *`,
            params
        );
        return res.rows[0];
    }

    /**
     * Corre la evaluación de un grupo ahora mismo (botón "Ejecutar ahora").
     * force=true ignora el gate de día del calendario para poder PROBAR el envío en
     * cualquier fecha; el cron diario en cambio respeta la grilla (force=false).
     *
     * Si se pasa `userIds`, solo se evalúan y notifican esos socios -- permite probar el
     * comportamiento real de la automatización (estructura del mensaje, dedup, etc.) sin
     * disparar envíos reales al resto del grupo.
     *
     * `clearTodayDuplicates` borra, antes de evaluar, los registros de HOY (calendario
     * Ecuador) de esos socios -- así el modo prueba no queda bloqueado por el dedup diario
     * cuando se quiere repetir la prueba varias veces en el mismo día.
     */
    async runNow(groupId: string, userIds?: string[], clearTodayDuplicates?: boolean) {
        const config = await this.getConfig(groupId);
        if (clearTodayDuplicates && userIds && userIds.length > 0) {
            await this.clearTodayLogs(groupId, userIds);
        }
        return this.evaluateGroup(groupId, config, true, userIds);
    }

    /**
     * Calcula qué mensajes se generarían para `userIds` AHORA MISMO (misma lógica real:
     * gatillos, dedup, enrutamiento a cabeza de familia) pero sin insertar en
     * notification_logs ni encolar ningún envío -- para el botón "Vista previa".
     *
     * `ignoreDedup` simula "Ignorar duplicados de hoy" SIN borrar nada de verdad (a
     * diferencia de `clearTodayDuplicates` en el envío real) -- la vista previa nunca debe
     * tocar la base de datos, así que si el checkbox está marcado, el chequeo de dedup
     * simplemente se salta al calcular, en vez de borrar el registro y luego calcular.
     */
    async previewGroup(groupId: string, userIds: string[], ignoreDedup = false) {
        const config = await this.getConfig(groupId);
        const { messages } = await this.resolveMessages(groupId, config, true, userIds, ignoreDedup);
        return messages.map(m => ({
            recipientName: m.recipientName,
            phone: m.phone,
            message: m.message,
            contributors: m.contributors.map(c => c.debtorFirstName),
        }));
    }

    private async clearTodayLogs(groupId: string, userIds: string[]) {
        const ec = this.ecuadorParts(new Date());
        const dayStart = new Date(Date.UTC(ec.year, ec.month0, ec.day, 5, 0, 0));
        const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
        await this.db.query(
            `DELETE FROM notification_logs WHERE group_id = $1 AND user_id = ANY($2) AND category = 'consolidated' AND created_at >= $3 AND created_at < $4`,
            [groupId, userIds, dayStart, dayEnd]
        );
    }

    private async evaluateGroup(groupId: string, config: AutomationConfig, force = false, userIds?: string[]) {
        const { evaluated, currentMonthKey, messages } = await this.resolveMessages(groupId, config, force, userIds);

        let sent = 0;
        for (const m of messages) {
            const logIds: string[] = [];
            for (const contributor of m.contributors) {
                const logRes = await this.db.query(
                    `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, period, message, status, notice_kind)
                     VALUES ($1, $2, $3, $4, 'consolidated', $5, $6, 'queued', $7) RETURNING id`,
                    [groupId, contributor.debtorUserId, contributor.debtorFirstName, m.phone, currentMonthKey, m.message, contributor.noticeKind]
                );
                logIds.push(logRes.rows[0].id);
            }

            this.queue.enqueue(m.phone, m.message, async (success, error) => {
                for (const logId of logIds) {
                    await this.db.query(
                        `UPDATE notification_logs SET status = $1, error = $2, sent_at = NOW() WHERE id = $3`,
                        [success ? 'sent' : 'failed', error || null, logId]
                    );
                }
            });
            sent += m.contributors.length;
        }

        this.logger.log(`Automation evaluated group ${groupId}: ${evaluated} members with debt, ${sent} notifications queued.`);
        return { evaluated, sent };
    }

    /**
     * Calcula candidatos con deuda, resuelve el destinatario final de cada uno (propio o
     * cabeza de familia según `notification_mode`) y arma el mensaje combinado por
     * destinatario -- SIN tocar la base de datos ni la cola de envío. Reutilizado tanto por
     * el envío real (`evaluateGroup`) como por la vista previa (`previewGroup`).
     */
    private async resolveMessages(groupId: string, config: AutomationConfig, force = false, userIds?: string[], ignoreDedup = false) {
        // Hora REAL de Ecuador, nunca el reloj simulado: así al simular fechas para otras
        // pruebas no se disparan envíos de WhatsApp sin querer.
        const currentTime = new Date();
        const ec = this.ecuadorParts(currentTime);
        const dayOfMonth = ec.day;
        const currentMonthKey = `${ec.year}-${String(ec.month0 + 1).padStart(2, '0')}`;
        const interval = Math.max(1, config.fine_notice_interval_days || 1);
        const anchors = Array.isArray(config.payment_days) && config.payment_days.length > 0
            ? config.payment_days
            : [1, 15];
        const fineDays = this.computeFineDays(ec.year, ec.month0, interval, anchors);
        const isFineDay = config.fine_notice_enabled && (force || fineDays.has(dayOfMonth));
        // El bloque de recordatorio de pago sale en cualquiera de los días fijos elegidos.
        const includePaymentBlock = force || anchors.includes(dayOfMonth);

        const groupRes = await this.db.query(`SELECT modules_config FROM savings_groups WHERE id = $1`, [groupId]);
        if (groupRes.rows.length === 0) return { evaluated: 0, currentMonthKey, messages: [] as ResolvedMessage[] };
        const groupConfig = groupRes.rows[0].modules_config || {};

        const chargesRes = await this.db.query(
            `SELECT c.id, c.user_id, c.type, c.amount, c.paid_amount, c.fine_amount, c.due_date, c.period, c.status, c.notes, c.loan_id,
                    u.first_name, u.telefono,
                    l.amount as loan_amount, l.interest_rate as loan_interest_rate
             FROM charges c
             JOIN users u ON u.id = c.user_id
             LEFT JOIN loans l ON l.id = c.loan_id
             WHERE c.group_id = $1 AND c.status != 'paid' AND c.status != 'omitted' AND c.period <= $2`,
            [groupId, currentMonthKey]
        );

        const byUser = new Map<string, any[]>();
        for (const c of chargesRes.rows) {
            // paid_amount puede ser solo multa preservada de un reclamo de ahorro (ver
            // finalizeSource en charges.service.ts) -- restar fine_amount evita omitir del
            // recordatorio una cuota que en realidad sigue debiendo su base.
            const pending = Number(c.amount) - (Number(c.paid_amount || 0) - Number(c.fine_amount || 0));
            if (pending <= 0) continue;
            if (!byUser.has(c.user_id)) byUser.set(c.user_id, []);
            byUser.get(c.user_id)!.push(c);
        }

        // Tipos que SÍ generan multa y disparan notificación por sí solos.
        const isNotifiableType = (t: string) => t === 'fee' || t === 'loan_payment' || t === 'loan_capital' || t === 'loan_interest';

        const userIdFilter = userIds && userIds.length > 0 ? new Set(userIds) : null;

        // Info de cada socio del grupo (teléfono, jefe de familia y modo de notificación) en
        // una sola consulta -- se necesita tanto para el dueño de la deuda como para su
        // eventual jefe de familia (que puede no tener cargos propios este mes).
        const membersRes = await this.db.query(
            `SELECT gm.user_id, u.first_name, u.telefono, gm.family_head_id, gm.notification_mode,
                    EXISTS(SELECT 1 FROM member_closures mc WHERE mc.group_id = gm.group_id AND mc.user_id = gm.user_id AND mc.status = 'active') as is_closed
             FROM group_members gm JOIN users u ON u.id = gm.user_id
             WHERE gm.group_id = $1`,
            [groupId]
        );
        interface MemberInfo { firstName: string; phone: string; familyHeadId: string | null; mode: 'own' | 'head_only' | 'both'; isClosed: boolean; }
        const memberInfo = new Map<string, MemberInfo>();
        for (const row of membersRes.rows) {
            memberInfo.set(row.user_id, {
                firstName: (row.first_name || '').trim() || 'Socio',
                phone: row.telefono || '',
                familyHeadId: row.family_head_id,
                mode: row.notification_mode || 'own',
                isClosed: row.is_closed,
            });
        }

        interface Candidate { userId: string; firstName: string; items: DebtLine[]; noticeKind: string; }
        const candidates: Candidate[] = [];

        for (const [userId, charges] of byUser) {
            if (userIdFilter && !userIdFilter.has(userId)) continue;
            // Un socio con cierre de cuenta activo no genera recordatorios -- se retiró
            // del grupo (ver closeout.service.ts / CloseoutService.getClosedUserIds).
            if (memberInfo.get(userId)?.isClosed) continue;
            const paymentItems: DebtLine[] = [];   // aporte/préstamo aún no vencido
            const fineFresh: DebtLine[] = [];       // multa del período actual (recién vencida)
            const fineCarried: DebtLine[] = [];     // multa arrastrada de períodos anteriores
            const infoItems: DebtLine[] = [];       // Gestión/Agasajo (informativo, sin multa)

            for (const c of charges) {
                const pending = Number(c.amount) - (Number(c.paid_amount || 0) - Number(c.fine_amount || 0));
                const line: DebtLine = {
                    concept: getTypeLabel(c.type),
                    pending,
                    fine: 0,
                    period: c.period || undefined,
                };

                // Gestión/Agasajo: nunca disparan, solo se listan como informativo.
                if (!isNotifiableType(c.type)) {
                    infoItems.push(line);
                    continue;
                }

                const chargeLike: ChargeLike = { type: c.type, status: c.status, due_date: c.due_date };
                if (!checkOverdue(chargeLike, currentTime)) {
                    paymentItems.push(line);
                    continue;
                }

                // Fórmula única: ver fine-utils.ts computeFineBase
                const base = computeFineBase(c, (c.loan_amount && Number(c.loan_amount) > 0) ? { amount: c.loan_amount, interest_rate: c.loan_interest_rate } : null);
                const days = calculateDaysOverdue(new Date(c.due_date), currentTime);
                const fineConfig = getFineConfig(c.type, groupConfig);
                const fine = calculateFineFromDays(base, days, fineConfig);

                if (fine <= 0) {
                    paymentItems.push(line);
                    continue;
                }

                const fineLine: DebtLine = {
                    ...line,
                    fine,
                    dueShort: formatDueShort(c.due_date),
                    breakdownLine: buildFineBreakdownLine(base, days, fineConfig, fine),
                };
                // Arrastrada = el cargo vencido es de un período anterior al mes en curso.
                if ((c.period || '') < currentMonthKey) fineCarried.push(fineLine);
                else fineFresh.push(fineLine);
            }

            const sendPaymentBlock = includePaymentBlock && paymentItems.length > 0;
            const sendFineBlock = isFineDay && (fineFresh.length + fineCarried.length) > 0;
            // Gestión/Agasajo solos (infoItems) nunca disparan una notificación.
            if (!sendPaymentBlock && !sendFineBlock) continue;

            // Evitar duplicados de envíos el mismo día (en calendario de Ecuador, no el del
            // servidor -- Ecuador es UTC-5 fijo, sin horario de verano). Se sigue chequeando
            // por el DUEÑO de la deuda, sin importar a qué teléfono termine yendo el mensaje.
            // `ignoreDedup` (vista previa con "Ignorar duplicados" marcado) se salta este
            // chequeo sin borrar nada -- solo el envío real (`clearTodayDuplicates`) borra.
            if (!ignoreDedup) {
                const dayStart = new Date(Date.UTC(ec.year, ec.month0, ec.day, 5, 0, 0));
                const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
                const dupRes = await this.db.query(
                    `SELECT 1 FROM notification_logs WHERE group_id = $1 AND user_id = $2 AND category = 'consolidated' AND created_at >= $3 AND created_at < $4 LIMIT 1`,
                    [groupId, userId, dayStart, dayEnd]
                );
                if (dupRes.rows.length > 0) continue;
            }

            const info = memberInfo.get(userId);
            if (!info) continue;

            const dayContext: DayContext = dayOfMonth === 15 ? 'day15' : dayOfMonth === 1 ? 'day1' : 'other';
            const kinds: string[] = [];
            if (sendPaymentBlock) kinds.push(dayContext === 'day15' ? 'day15' : 'day1');
            if (sendFineBlock) kinds.push('fine');

            // sendPaymentBlock/sendFineBlock deciden SOLO si se notifica hoy (el gatillo).
            // Una vez que se decide escribirle a la persona, el mensaje siempre lleva TODO lo
            // pendiente (vencido y no vencido) en UNA sola lista agrupada, con la misma
            // estructura fija que el envío manual (ver message-builder.ts).
            candidates.push({
                userId,
                firstName: info.firstName,
                items: [...paymentItems, ...fineFresh, ...fineCarried, ...infoItems],
                noticeKind: kinds.join('+'),
            });
        }

        // Resolver destinatario final de cada candidato según su modo de notificación. Esto NO
        // es automático por tener family_head_id asignado (ese vínculo puede existir solo para
        // Préstamos, con dependientes adultos que quieren seguir recibiendo lo suyo) -- solo se
        // redirige si el modo es explícitamente 'head_only' o 'both'.
        interface RecipientContributor { debtorUserId: string; label: string; items: DebtLine[]; }
        interface RecipientGroup { phone: string; contributors: RecipientContributor[]; }
        const groups = new Map<string, RecipientGroup>(); // key = recipientUserId

        const addToGroup = (recipientUserId: string, debtorUserId: string, label: string, items: DebtLine[]) => {
            const recipientInfo = memberInfo.get(recipientUserId);
            if (!recipientInfo || !recipientInfo.phone) return;
            if (!groups.has(recipientUserId)) groups.set(recipientUserId, { phone: recipientInfo.phone, contributors: [] });
            groups.get(recipientUserId)!.contributors.push({ debtorUserId, label, items });
        };

        for (const c of candidates) {
            const info = memberInfo.get(c.userId)!;
            if (info.mode === 'head_only' && info.familyHeadId) {
                addToGroup(info.familyHeadId, c.userId, c.firstName, c.items);
            } else if (info.mode === 'both' && info.familyHeadId) {
                addToGroup(info.familyHeadId, c.userId, c.firstName, c.items);
                addToGroup(c.userId, c.userId, 'Tu cuenta', c.items);
            } else {
                addToGroup(c.userId, c.userId, 'Tu cuenta', c.items);
            }
        }

        const messages: ResolvedMessage[] = [];
        for (const [recipientUserId, group] of groups) {
            const recipientInfo = memberInfo.get(recipientUserId)!;

            // Nº de envíos previos este mes a ESTE destinatario -> avanza la variante para no
            // repetir el texto (mismo criterio de antes, solo que ahora es por destinatario
            // final en vez de por dueño de la deuda).
            //
            // Si `ignoreDedup` está activo (vista previa con "Ignorar duplicados" marcado), el
            // envío real que sigue va a BORRAR el registro de hoy antes de contar (vía
            // clearTodayDuplicates) -- para que la vista previa muestre exactamente el mismo
            // texto que se va a enviar, acá se excluye el registro de hoy del conteo también,
            // sin borrar nada de verdad.
            let variantQuery = `SELECT count(*)::int AS n FROM notification_logs WHERE group_id = $1 AND user_id = $2 AND category = 'consolidated' AND period = $3`;
            const variantParams: any[] = [groupId, recipientUserId, currentMonthKey];
            if (ignoreDedup) {
                const dayStart = new Date(Date.UTC(ec.year, ec.month0, ec.day, 5, 0, 0));
                const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
                variantQuery += ` AND (created_at < $4 OR created_at >= $5)`;
                variantParams.push(dayStart, dayEnd);
            }
            const priorRes = await this.db.query(variantQuery, variantParams);
            const variant = Number(priorRes.rows[0]?.n) || 0;
            const seed = recipientUserId.split('').reduce((acc: number, ch: string) => acc + ch.charCodeAt(0), 0) + ec.day;

            // El aportante propio del destinatario (si está incluido) va primero.
            const contributors = [...group.contributors].sort((a, b) =>
                (a.debtorUserId === recipientUserId ? -1 : 0) - (b.debtorUserId === recipientUserId ? -1 : 0)
            );

            const message = buildFamilyMessage({
                recipientFirstName: recipientInfo.firstName,
                contributors: contributors.map(c => ({ label: c.label, items: c.items })),
                seed,
                variant,
            });

            messages.push({
                recipientUserId,
                recipientName: recipientInfo.firstName,
                phone: group.phone,
                message,
                contributors: contributors.map(c => {
                    const debtor = candidates.find(cand => cand.userId === c.debtorUserId)!;
                    return { debtorUserId: c.debtorUserId, debtorFirstName: debtor.firstName, label: c.label, noticeKind: debtor.noticeKind };
                }),
            });
        }

        const evaluated = userIdFilter
            ? [...byUser.keys()].filter(id => userIdFilter.has(id)).length
            : byUser.size;
        return { evaluated, currentMonthKey, messages };
    }
}
