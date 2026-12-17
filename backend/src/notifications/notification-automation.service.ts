import { roundMoney } from '../common/money';
import { AdminChannelService, adminTarget } from './admin-channel.service';
import { Injectable, Logger, OnApplicationBootstrap, Optional } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../database.service';
import { TimeService } from '../time/time.service';
import { NotificationQueueService } from './notification-queue.service';
import { checkOverdue, calculateDaysOverdue, calculateFineFromDays, getFineConfig, computeFineBase, ChargeLike, ecuadorYMD } from './fine-utils';
import { buildFamilyMessage, DebtLine, DayContext, buildSuspendedDebtReminderMessage, describeFine } from './message-builder';
import { money, payToFromConfig, safeInline, title } from '../messaging/message-catalog';
import { auditActorId } from '../common/audit-actor';
import { greetingFields, joinNames, noticeRecipientsFor, phoneKey } from '../messaging/recipients';
import { openGroupSql } from '../groups/group-closed';
import { greetingNameSql } from '../common/member-name';

// Mismo redondeo a centavos que ChargesService.roundCents -- no se importa de ahí para
// no crear un ciclo de módulos (ChargesModule ya importa NotificationsModule).
const roundCents = roundMoney;

const MONTH_NAMES = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/**
 * Mínimo de regularización para un socio suspendido. No crea ni modifica cuotas:
 * parte del capital pendiente real y lo distribuye dinámicamente hasta diciembre.
 * Si el socio no pagó el mes anterior, el divisor se reduce al entrar al nuevo mes.
 */
export function suspendedMonthlyMinimum(totalPending: number, now: Date): { amount: number; monthName: string } {
    const ec = ecuadorYMD(now);
    const monthsIncludingCurrent = Math.max(1, 12 - ec.m);
    return {
        amount: roundCents(totalPending / monthsIncludingCurrent),
        monthName: MONTH_NAMES[ec.m],
    };
}

/**
 * Días del mes en que salen los avisos de multa. La grilla se ancla en cada uno de los
 * días fijos elegidos (`anchors`, ej. los días de vencimiento [1,15]): desde el día
 * SIGUIENTE a cada ancla se avanza +intervalo hasta la próxima ancla (o el fin de mes).
 *
 * El día del ancla en sí NUNCA puede tener una multa viva (checkOverdue exige
 * currentDay > dueDay, y el ancla ES el dueDay) -- incluirlo en la grilla era un
 * no-op. El bug real estaba en arrancar el paso DESDE el ancla en vez de desde el día
 * siguiente: con anchors=[1,15] e interval=4, la grilla vieja daba {1,5,9,13,15,19,...}
 * -- el día 16, el PRIMER día en que una cuota vencida el 15 realmente genera multa,
 * quedaba afuera por completo, y el próximo aviso no salía hasta el 19. Caso real: un
 * socio sin pagar la cuota del 15 no recibió ningún aviso el día 16 -- el cron sí corrió
 * y sí lo detectó ("3 members with debt"), pero encoló 0 notificaciones porque el 16 no
 * era, según la grilla vieja, un "día de multa".
 */
export function computeFineDays(year: number, month0: number, interval: number, anchors: number[]): Set<number> {
    const lastDay = new Date(year, month0 + 1, 0).getDate();
    const step = Math.max(1, interval);
    const sorted = [...new Set(anchors)].filter(d => d >= 1 && d <= lastDay).sort((a, b) => a - b);
    const days = new Set<number>();
    for (let i = 0; i < sorted.length; i++) {
        const start = sorted[i] + 1; // el día del ancla mismo nunca tiene multa viva
        const end = i + 1 < sorted.length ? sorted[i + 1] : lastDay + 1; // límite superior exclusivo
        for (let d = start; d < end && d <= lastDay; d += step) days.add(d);
    }
    return days;
}

// Mismos nombres que ve el socio en la app (CONCEPTS en frontend/src/lib/memberFinance.ts),
// con "Gestión" y "Multa" dichos completos para quien no conoce la jerga del grupo.
const getTypeLabel = (type: string): string => {
    switch (type) {
        case 'fee': case 'Cuota': return 'Cuota mensual';
        case 'agasajo': case 'Agasajo': return 'Agasajo';
        case 'adminFee': case 'admin_fee': case 'Gestión': return 'Cuota de gestión';
        // Capital e interés son cargos independientes, pero se suman en una sola línea:
        // dos líneas separadas confundirían al socio.
        case 'loan_payment': case 'loan_capital': case 'loan_interest': return 'Cuota de préstamo';
        // Multa congelada al pagar la base de un cargo vencido (ver freezeFineCharge en
        // charges.service.ts): nunca acumula nueva multa sobre sí misma.
        case 'fine': return 'Multa por atraso';
        case 'extra_activity': return 'Actividad extra';
        default: return type;
    }
};

const formatDueShort = (dueDate: string | Date | null): string => {
    if (!dueDate) return '';
    const d = new Date(dueDate);
    if (isNaN(d.getTime())) return '';
    const ec = ecuadorYMD(d);
    const dd = String(ec.day).padStart(2, '0');
    const mm = String(ec.m + 1).padStart(2, '0');
    return `${dd}/${mm}`;
};

interface ResolvedContributorInfo { debtorUserId: string; debtorFirstName: string; label: string; noticeKind: string; }
interface ResolvedMessage { recipientUserId: string; recipientName: string; phone: string; message: string; contributors: ResolvedContributorInfo[]; }
interface FineSummaryEntry { firstName: string; totalFine: number; }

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
export class NotificationAutomationService implements OnApplicationBootstrap {
    private readonly logger = new Logger(NotificationAutomationService.name);

    constructor(
        private db: DatabaseService,
        private time: TimeService,
        private queue: NotificationQueueService,
        @Optional() private adminChannel?: AdminChannelService,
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

    async onApplicationBootstrap(): Promise<void> {
        await this.catchUpScheduledNotifications();
    }

    @Cron('*/5 * * * *', { name:'notification-schedule-catch-up',timeZone:'America/Guayaquil' })
    async catchUpScheduledNotifications(): Promise<void> {
        const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Guayaquil',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
        // Recover today's schedule after downtime or leaving simulation; avoid night sends.
        if (hour<9 || hour>=20) return;
        await this.runScheduled('catch_up');
        await this.handleWeeklySuspendedDebtReminder();
    }

    @Cron('0 9 * * *', { name:'notifications-daily-automation',timeZone:'America/Guayaquil' })
    async handleDailyCron() { await this.runScheduled('scheduled'); }

    private async runScheduled(origin:string):Promise<void> {
        try {
            // Un grupo cerrado (ciclo terminado o cierre anual congelado) ya no avisa nada.
            const res=await this.db.query(`SELECT c.* FROM notification_automation_config c JOIN savings_groups g ON g.id=c.group_id
                WHERE c.enabled=true AND ${openGroupSql('g')}`);
            for (const config of res.rows as AutomationConfig[]) {
                const job=await this.db.query(`INSERT INTO notification_automation_runs(group_id,run_day,origin,state,lease_until)
                    VALUES ($1,(NOW() AT TIME ZONE 'America/Guayaquil')::date,$2,'running',NOW()+INTERVAL '5 minutes')
                    ON CONFLICT(group_id,run_day,kind) DO UPDATE SET state='running',origin=EXCLUDED.origin,lease_until=EXCLUDED.lease_until
                    WHERE notification_automation_runs.state IN ('failed','simulated') OR
                      (notification_automation_runs.state='running' AND notification_automation_runs.lease_until<NOW()) RETURNING group_id`, [config.group_id,origin]);
                if (!job.rows.length) continue;
                try {
                    const result=await this.evaluateGroup(config.group_id,config);
                    // En simulación `queued` guarda cuántos mensajes HABRÍA enviado: el monitor solo
                    // avisa de una simulación que dejó mensajes reales sin salir (no de un grupo
                    // nuevo, todavía sin cobros, con los avisos en modo simulación).
                    const outcome=result as {sent?:number;preview?:unknown[]};
                    const queued=config.dry_run?(outcome.preview?.length??0):Number(outcome.sent??0);
                    await this.db.query(`UPDATE notification_automation_runs SET state=$2,evaluated=$3,queued=$4,
                        completed_at=NOW(),lease_until=NULL,error=NULL WHERE group_id=$1 AND kind='daily'
                        AND run_day=(NOW() AT TIME ZONE 'America/Guayaquil')::date`,
                        [config.group_id,config.dry_run?'simulated':'completed',result.evaluated,queued]);
                } catch (cause) {
                    await this.db.query(`UPDATE notification_automation_runs SET state='failed',error=$2,lease_until=NULL
                        WHERE group_id=$1 AND kind='daily' AND run_day=(NOW() AT TIME ZONE 'America/Guayaquil')::date`,
                        [config.group_id,cause instanceof Error?cause.message:'Error de automatización']);
                }
            }
        } catch (cause) { this.logger.error('Falló la evaluación de avisos programados',cause); }
    }

    // Lunes-a-lunes en hora de Ecuador, como instante UTC -- mismo patrón que dayStart/
    // dayEnd (Date.UTC(..., 5, 0, 0), UTC-5 fijo) pero recorrido hacia atrás hasta el
    // lunes de la semana que contiene "hoy" (getUTCDay(): 0=domingo..6=sábado, así que
    // (dow+6)%7 = días transcurridos desde el lunes).
    private ecuadorWeekWindow(now: Date): { weekStart: Date; weekEnd: Date } {
        const ec = this.ecuadorParts(now);
        const todayStart = new Date(Date.UTC(ec.year, ec.month0, ec.day, 5, 0, 0));
        const daysSinceMonday = (todayStart.getUTCDay() + 6) % 7;
        const weekStart = new Date(todayStart.getTime() - daysSinceMonday * 24 * 60 * 60 * 1000);
        const weekEnd = new Date(weekStart.getTime() + 7 * 24 * 60 * 60 * 1000);
        return { weekStart, weekEnd };
    }

    // Socios SUSPENDIDOS (group_members.status='suspended') de grupos abiertos que todavía
    // deben algo. Se suma TODO lo pendiente, con la multa viva de lo vencido, igual que la
    // confirmación de pago de un suspendido (ChargesService.notifyReceiptStatus): antes solo
    // contaba el capital de préstamo, y si al suspender quedaban cuotas o multas los dos
    // mensajes daban totales distintos. La automatización diaria excluye a los suspendidos a
    // propósito, así que este es su único recordatorio.
    private async getSuspendedDebtCandidates(): Promise<Array<{
        groupId: string; userId: string; firstName: string; phone: string;
        totalPending: number; finePending: number; onlyCapital: boolean; modulesConfig: unknown;
    }>> {
        const res = await this.db.query(
            `SELECT gm.group_id, gm.user_id, ${greetingNameSql('u')} AS first_name, g.modules_config,
                    c.id AS charge_id, c.type, c.amount, c.paid_amount, c.fine_amount, c.due_date, c.status,
                    c.interest_waived, c.rules_config, l.amount AS loan_amount, l.interest_rate AS loan_interest_rate
             FROM group_members gm
             JOIN users u ON u.id = gm.user_id
             JOIN charges c ON c.user_id = gm.user_id AND c.group_id = gm.group_id
             JOIN savings_groups g ON g.id = gm.group_id
             LEFT JOIN loans l ON l.id = c.loan_id
             LEFT JOIN notification_automation_config automation ON automation.group_id = gm.group_id
             WHERE gm.status = 'suspended' AND ${openGroupSql('g')}
               AND COALESCE(automation.enabled, true) = true
               AND COALESCE(automation.dry_run, false) = false
               AND c.status IN ('pending', 'partial')
             ORDER BY gm.user_id, c.due_date ASC`,
        );

        type Candidate = { groupId: string; userId: string; firstName: string; phone: string; totalPending: number; finePending: number; onlyCapital: boolean; modulesConfig: unknown };
        type Row = {
            group_id: string; user_id: string; first_name: string; modules_config: Record<string, unknown> | null;
            type: string; amount: string; paid_amount: string | undefined; fine_amount: string | undefined; due_date: string; status: string;
            interest_waived: boolean | null; rules_config: Record<string, unknown> | null; loan_amount: string | null; loan_interest_rate: string;
        };
        const byUser = new Map<string, Candidate>();
        const now = new Date();
        for (const row of res.rows as Row[]) {
            const base = roundCents(Number(row.amount) - (Number(row.paid_amount || 0) - Number(row.fine_amount || 0)));
            let fine = 0;
            if (!row.interest_waived && checkOverdue({ type: row.type, status: row.status, due_date: row.due_date, interest_waived: row.interest_waived ?? false }, now)) {
                const fineConfig = getFineConfig(row.type, row.rules_config ?? row.modules_config ?? {});
                const fineBase = computeFineBase(row, (row.loan_amount && Number(row.loan_amount) > 0) ? { amount: row.loan_amount, interest_rate: row.loan_interest_rate } : null);
                fine = Math.max(0, roundCents(calculateFineFromDays(fineBase, calculateDaysOverdue(new Date(row.due_date), now), fineConfig) - Number(row.fine_amount || 0)));
            }
            if (base <= 0 && fine <= 0) continue;
            const key = `${row.group_id}:${row.user_id}`;
            const entry: Candidate = byUser.get(key) || { groupId: row.group_id, userId: row.user_id, firstName: row.first_name, phone: '', totalPending: 0, finePending: 0, onlyCapital: true, modulesConfig: row.modules_config };
            entry.totalPending = roundCents(entry.totalPending + Math.max(0, base) + fine);
            entry.finePending = roundCents(entry.finePending + fine);
            if (row.type !== 'loan_capital') entry.onlyCapital = false;
            byUser.set(key, entry);
        }
        return Array.from(byUser.values()).filter((c) => c.totalPending > 0);
    }

    // Recordatorio semanal (lunes 8am Ecuador) mientras el socio suspendido siga
    // debiendo capital -- se apaga solo en cuanto el capital llega a $0 (deja de aparecer
    // como candidato el lunes siguiente, sin acción manual). `groupIdFilter` es solo para
    // el botón de prueba manual (probar un grupo puntual); el cron real no lo pasa.
    @Cron('0 8 * * 1', { name: 'suspended-debt-weekly-reminder', timeZone: 'America/Guayaquil' })
    async handleWeeklySuspendedDebtReminder() {
        this.logger.log('Running weekly suspended-debt reminder...');
        try {
            const result = await this.runSuspendedDebtReminder();
            this.logger.log(`Suspended-debt reminder: ${result.evaluated} candidatos, ${result.sent} enviados.`);
        } catch (err) {
            this.logger.error('Suspended-debt reminder failed:', err as Error);
        }
    }

    async runSuspendedDebtReminder(groupIdFilter?: string): Promise<{ evaluated: number; sent: number }> {
        const now = new Date();
        const { weekStart, weekEnd } = this.ecuadorWeekWindow(now);
        const candidates = (await this.getSuspendedDebtCandidates())
            .filter(c => !groupIdFilter || c.groupId === groupIdFilter);

        let sent = 0;
        for (const c of candidates) {
            const alreadySent = await this.db.query(
                `SELECT 1 FROM notification_logs
                 WHERE user_id = $1 AND category = 'payment_reminder' AND subtype = 'suspended_capital_weekly' AND status IN ('queued', 'sent') AND group_id = $4
                   AND created_at >= $2 AND created_at < $3
                 LIMIT 1`,
                [c.userId, weekStart, weekEnd, c.groupId],
            );
            if (alreadySent.rows.length > 0) continue; // ya se le mandó esta semana

            const seed = c.userId.split('').reduce((s, ch) => s + ch.charCodeAt(0), 0) + weekStart.getUTCDate();
            const requirement = suspendedMonthlyMinimum(c.totalPending, now);
            // A quien recibe los avisos del socio (él, su jefe o los dos), como los demás avisos.
            for (const reader of await noticeRecipientsFor(this.db, c.groupId, c.userId)) {
            const message = buildSuspendedDebtReminderMessage({
                ...greetingFields(reader),
                totalPending: c.totalPending,
                fineAmount: c.finePending,
                onlyCapital: c.onlyCapital,
                monthlyMinimum: requirement.amount,
                monthName: requirement.monthName,
                seed,
                payTo: payToFromConfig(c.modulesConfig),
            });

            const logRes = await this.db.query(
                `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, subtype, message, status, receipt_key)
                 VALUES ($1, $2, $3, $4, 'payment_reminder', 'suspended_capital_weekly', $5, 'queued', $6)
                 ON CONFLICT (receipt_key) WHERE receipt_key IS NOT NULL DO NOTHING RETURNING id`,
                [c.groupId, c.userId, c.firstName, reader.phone, message, `weekly:${c.groupId}:${c.userId}:${weekStart.toISOString()}${reader.route === 'head' ? ':head' : ''}`],
            );
            // Otra instancia (p. ej. el backend viejo durante un despliegue start-first) ya lo
            // registró: no hay fila y antes `rows[0].id` cortaba el ciclo para el resto.
            if (!logRes.rows.length) continue;
            const logId = (logRes.rows[0] as { id: string }).id;

            void this.queue.enqueue(reader.phone, message, async (success, error) => {
                await this.db.query(
                    `UPDATE notification_logs SET status = $1, error = $2, sent_at = NOW() WHERE id = $3`,
                    [success ? 'sent' : 'failed', error || null, logId],
                );
            }, { logIds: [logId], priority: groupIdFilter ? 'normal' : 'scheduled' });
            sent++;
            }
        }

        return { evaluated: candidates.length, sent };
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

    async updateConfig(groupId: string, patch: Partial<AutomationConfig>, actorId?: string) {
        await this.getConfig(groupId); // ensure row exists
        const fields = ['enabled', 'payment_days', 'fine_notice_enabled', 'fine_notice_interval_days', 'dry_run'];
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
        const client = await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query("SELECT set_config('soma.actor_id', $1, true)", [auditActorId(actorId)]);
            const res = await client.query(
                `UPDATE notification_automation_config SET ${updates.join(', ')}, updated_at = NOW() WHERE group_id = $${params.length} RETURNING *`, params);
            await client.query('COMMIT');
            return res.rows[0];
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally { client.release(); }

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
     * `clearTodayDuplicates` conserva el nombre del parámetro por compatibilidad con el
     * panel, pero ahora solo omite el filtro de duplicados. El historial nunca se borra.
     */
    async runNow(groupId: string, userIds?: string[], clearTodayDuplicates?: boolean) {
        const config = await this.getConfig(groupId);
        return this.evaluateGroup(groupId, config, true, userIds, !!clearTodayDuplicates && !!userIds?.length);
    }

    /**
     * Calcula qué mensajes se generarían para `userIds` AHORA MISMO (misma lógica real:
     * gatillos, dedup, enrutamiento a cabeza de familia) pero sin insertar en
     * notification_logs ni encolar ningún envío -- para el botón "Vista previa".
     *
     * `ignoreDedup` permite ver un reenvío manual sin tocar el historial.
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

    private async evaluateGroup(groupId: string, config: AutomationConfig, force = false, userIds?: string[], ignoreDedup = false) {
        const client=await this.db.getClient();
        try {
            await client.query('BEGIN');
            await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`notification-group:${groupId}`]);
            const result=await this.evaluateGroupLocked(groupId,config,force,userIds,ignoreDedup,client);
            await client.query('COMMIT');
            void this.queue.recoverPending();
            if (result.fineSummary && result.groupName) await this.sendFineSummaryToAdmin(groupId,result.groupName,result.fineSummary);
            const {fineSummary:_summary,groupName:_name,...response}=result as any;
            return response;
        } catch (cause) { await client.query('ROLLBACK'); throw cause; }
        finally { client.release(); }
    }

    private async evaluateGroupLocked(groupId: string, config: AutomationConfig, force = false, userIds?: string[], ignoreDedup = false, client?:PoolClient) {
        const runner=client||this.db;
        const { evaluated, currentMonthKey, messages, fineSummary, groupName } = await this.resolveMessages(groupId, config, force, userIds, ignoreDedup,runner);

        if (config.dry_run) return { evaluated, sent: 0, preview: messages.map(m => m.message) };

        let sent = 0;
        for (const m of messages) {
            const logIds: string[] = [];
            for (const contributor of m.contributors) {
                const logRes = await runner.query(
                    `INSERT INTO notification_logs (group_id, user_id, member_name, phone, category, period, message, status, notice_kind)
                     VALUES ($1, $2, $3, $4, 'consolidated', $5, $6, 'queued', $7) RETURNING id`,
                    [groupId, contributor.debtorUserId, contributor.debtorFirstName, m.phone, currentMonthKey, m.message, contributor.noticeKind]
                );
                logIds.push(logRes.rows[0].id);
            }

            const persisted = await this.queue.enqueue(m.phone, m.message, async (success, error) => {
                for (const logId of logIds) {
                    await this.db.query(
                        `UPDATE notification_logs SET status = $1, error = $2, sent_at = NOW() WHERE id = $3`,
                        [success ? 'sent' : 'failed', error || null, logId]
                    );
                }
            // El aviso del calendario respeta el horario de envío; «Ejecutar ahora» desde el
            // panel (force) sale al momento.
            }, { logIds: logIds,client,deferDispatch:true,priority:force?'normal':'scheduled' });
            if (!persisted) throw new Error('No se pudo guardar el aviso familiar');
            sent += m.contributors.length;
        }



        this.logger.log(`Automation evaluated group ${groupId}: ${evaluated} members with debt, ${sent} notifications queued.`);
        return { evaluated, sent, fineSummary,groupName };
    }

    // Un único WhatsApp al admin (canal de administración o ADMIN_WHATSAPP_PHONE) el día que se generan multas
    // nuevas -- nunca uno por socio. Dedup por día+grupo (mismo patrón que el resto del
    // archivo) para que "Ejecutar ahora" no duplique el aviso si ya salió por el cron.
    private async sendFineSummaryToAdmin(groupId: string, groupName: string, fineSummary: FineSummaryEntry[]): Promise<void> {
        if (fineSummary.length === 0) return;
        const adminPhone = await adminTarget(this.adminChannel);
        if (!adminPhone) return;

        const now = new Date();
        const ec = this.ecuadorParts(now);
        const dayStart = new Date(Date.UTC(ec.year, ec.month0, ec.day, 5, 0, 0));
        const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
        const dupRes = await this.db.query(
            `SELECT 1 FROM notification_logs WHERE group_id = $1 AND category = 'custom' AND subtype = 'fine_admin_summary'
               AND created_at >= $2 AND created_at < $3 LIMIT 1`,
            [groupId, dayStart, dayEnd],
        );
        if (dupRes.rows.length > 0) return; // ya se le avisó hoy por este grupo

        const total = roundCents(fineSummary.reduce((s, e) => s + e.totalFine, 0));
        const lines = fineSummary.map(e => `• ${safeInline(e.firstName)}: ${money(e.totalFine)}`).join('\n');
        const message = [
            title('Multas pendientes · administración'),
            groupName ? `Grupo: ${safeInline(groupName)}` : null,
            `${fineSummary.length} persona${fineSummary.length === 1 ? '' : 's'} con multas incluidas en los avisos de hoy:`,
            lines,
            `*Total calculado: ${money(total)}*`,
            'Revisa el detalle actualizado en el panel antes de gestionar un cobro.',
        ].filter(Boolean).join('\n\n');

        const logRes = await this.db.query(
            `INSERT INTO notification_logs (group_id, phone, category, subtype, message, status)
             VALUES ($1, $2, 'custom', 'fine_admin_summary', $3, 'queued') RETURNING id`,
            [groupId, adminPhone, message],
        );
        const logId = logRes.rows[0].id;

        void this.queue.enqueue(adminPhone, message, async (success, error) => {
            await this.db.query(
                `UPDATE notification_logs SET status = $1, error = $2, sent_at = NOW() WHERE id = $3`,
                [success ? 'sent' : 'failed', error || null, logId],
            );
        }, { priority: 'high' , logIds: [logId]});
    }

    /**
     * Calcula candidatos con deuda, resuelve el destinatario final de cada uno (propio o
     * cabeza de familia según `notification_mode`) y arma el mensaje combinado por
     * destinatario -- SIN tocar la base de datos ni la cola de envío. Reutilizado tanto por
     * el envío real (`evaluateGroup`) como por la vista previa (`previewGroup`).
     */
    private async resolveMessages(groupId: string, config: AutomationConfig, force = false, userIds?: string[], ignoreDedup = false,
        runner:Pick<DatabaseService,'query'>=this.db) {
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
        const fineDays = computeFineDays(ec.year, ec.month0, interval, anchors);
        const isFineDay = config.fine_notice_enabled && (force || fineDays.has(dayOfMonth));
        // El bloque de recordatorio de pago sale en cualquiera de los días fijos elegidos.
        const includePaymentBlock = force || anchors.includes(dayOfMonth);

        const groupRes = await runner.query(`SELECT name, modules_config FROM savings_groups WHERE id = $1`, [groupId]);
        if (groupRes.rows.length === 0) return { evaluated: 0, currentMonthKey, messages: [] as ResolvedMessage[], fineSummary: [] as FineSummaryEntry[], groupName: '' };
        const groupConfig = groupRes.rows[0].modules_config || {};
        const groupName: string = groupRes.rows[0].name || '';
        // La cuenta del grupo, si está registrada: el aviso dice a dónde pagar.
        const payTo = payToFromConfig(groupConfig);

        const chargesRes = await runner.query(
            `SELECT c.rules_config, c.id, c.user_id, c.type, c.amount, c.paid_amount, c.fine_amount, c.due_date, c.period, c.status, c.notes, c.loan_id,
                    c.interest_waived,
                    ${greetingNameSql('u')} AS first_name, u.telefono,
                    l.amount as loan_amount, l.interest_rate as loan_interest_rate
             FROM charges c
             JOIN users u ON u.id = c.user_id
             LEFT JOIN loans l ON l.id = c.loan_id
             WHERE c.group_id = $1 AND c.status IN ('pending', 'partial') AND c.period <= $2`,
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
        // 'fine' = multa congelada al pagar la base de un cargo vencido (ver
        // freezeFineCharge en charges.service.ts): ya no acumula más multa
        // (checkOverdue devuelve false para type='fine') pero sigue siendo
        // deuda real que debe aparecer en los recordatorios de pago.
        const isNotifiableType = (t: string) => t === 'agasajo' || t === 'adminFee' || t === 'admin_fee' || t === 'fee' || t === 'loan_payment' || t === 'loan_capital' || t === 'loan_interest' || t === 'fine';

        const userIdFilter = userIds && userIds.length > 0 ? new Set(userIds) : null;

        // Info de cada socio del grupo (teléfono, jefe de familia y modo de notificación) en
        // una sola consulta -- se necesita tanto para el dueño de la deuda como para su
        // eventual jefe de familia (que puede no tener cargos propios este mes).
        const membersRes = await runner.query(
            `SELECT gm.user_id, ${greetingNameSql('u')} AS first_name, u.telefono, gm.family_head_id, gm.notification_mode, gm.status, u.is_soma
             FROM group_members gm JOIN users u ON u.id = gm.user_id
             WHERE gm.group_id = $1`,
            [groupId]
        );
        interface MemberInfo { firstName: string; phone: string; familyHeadId: string | null; mode: 'own' | 'head_only' | 'both'; isSoma?: boolean; }
        const memberInfo = new Map<string, MemberInfo>();
        // Un socio suspendido no debe generar ni recibir notificaciones -- ver
        // group_members.status (panel de Suspensión).
        const suspendedIds = new Set<string>();
        for (const row of membersRes.rows) {
            memberInfo.set(row.user_id, {
                firstName: (row.first_name || '').trim() || 'Socio',
                phone: row.telefono || '',
                familyHeadId: row.family_head_id,
                mode: row.notification_mode || 'own',
                isSoma: (row as { is_soma?: boolean }).is_soma === true,
            });
            if (row.status !== 'active') suspendedIds.add(row.user_id);
        }
        // El responsable de SOMA (socio ahorrador) puede no ser socio del grupo: igual recibe
        // los avisos de SOMA, así que se carga aparte. No es candidato (no tiene cargos acá).
        const outsideHeads = [...new Set([...memberInfo.values()].map(m => m.familyHeadId).filter((id): id is string => !!id && !memberInfo.has(id)))];
        if (outsideHeads.length > 0) {
            const headsRes = await runner.query(`SELECT id, ${greetingNameSql('users')} AS first_name, telefono FROM users WHERE id = ANY($1::uuid[])`, [outsideHeads]);
            for (const row of headsRes.rows as Array<{ id: string; first_name: string | null; telefono: string | null }>) {
                memberInfo.set(row.id, { firstName: (row.first_name || '').trim() || 'Socio', phone: row.telefono || '', familyHeadId: null, mode: 'own' });
            }
        }

        interface Candidate { userId: string; firstName: string; items: DebtLine[]; noticeKind: string; }
        const candidates: Candidate[] = [];

        // Quien recibió hoy la bienvenida del ciclo (GroupWelcomeService) ya tiene en ese mensaje
        // todo lo que debe: ese día no se le manda además el recordatorio. Así el 1 de enero cada
        // socio recibe 2 mensajes (bienvenida + PDF) y no 3, dentro del tope diario de la cola.
        const welcomedToday = new Set<string>();
        {
            const dayStart = new Date(Date.UTC(ec.year, ec.month0, ec.day, 5, 0, 0));
            const welcomeRes = await runner.query(
                `SELECT DISTINCT user_id::text AS user_id FROM notification_logs
                  WHERE group_id = $1 AND subtype = 'group_welcome' AND created_at >= $2 AND created_at < $3`,
                [groupId, dayStart, new Date(dayStart.getTime() + 24 * 60 * 60 * 1000)]);
            for (const row of welcomeRes.rows as Array<{ user_id: string | null }>) if (row.user_id) welcomedToday.add(row.user_id);
        }

        for (const [userId, charges] of byUser) {
            if (userIdFilter && !userIdFilter.has(userId)) continue;
            if (suspendedIds.has(userId)) continue;
            if (welcomedToday.has(userId)) continue;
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
                    dueShort: c.due_date ? formatDueShort(c.due_date) : undefined,
                };

                const chargeLike: ChargeLike = { type: c.type, status: c.status, due_date: c.due_date, interest_waived:c.interest_waived };
                if (!checkOverdue(chargeLike, currentTime)) {
                    (isNotifiableType(c.type) ? paymentItems : infoItems).push(line);
                    continue;
                }

                // Fórmula única: ver fine-utils.ts computeFineBase
                const base = computeFineBase(c, (c.loan_amount && Number(c.loan_amount) > 0) ? { amount: c.loan_amount, interest_rate: c.loan_interest_rate } : null);
                const days = calculateDaysOverdue(new Date(c.due_date), currentTime);
                const fineConfig = getFineConfig(c.type, c.rules_config ?? groupConfig);
                const fine = c.interest_waived ? 0 : Math.max(0, calculateFineFromDays(base, days, fineConfig) - Number(c.fine_amount || 0));

                if (fine <= 0) {
                    (isNotifiableType(c.type) ? paymentItems : infoItems).push(line);
                    continue;
                }

                const fineLine: DebtLine = {
                    ...line,
                    fine,
                    dueShort: formatDueShort(c.due_date),
                    fineDetail: describeFine(base, days, fineConfig),
                    fineGrowsDaily: fineConfig.fineType === 'daily_simple' || fineConfig.fineType === 'step_cumulative',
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
                const dupRes = await runner.query(
                    `SELECT 1 FROM notification_logs WHERE group_id = $1 AND user_id = $2 AND category = 'consolidated' AND status IN ('queued', 'sent') AND created_at >= $3 AND created_at < $4 LIMIT 1`,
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

        // Resumen para el admin (ver evaluateGroup): un único mensaje con TODAS las multas
        // recién generadas hoy, no una por socio -- se arma acá porque acá es donde ya se
        // sabe, por candidato, si trae multa fresca hoy (noticeKind incluye 'fine') y cuánto
        // suma (fineFresh + fineCarried, únicos ítems con .fine > 0 dentro de `items`).
        const fineSummary: FineSummaryEntry[] = candidates
            .filter(c => c.noticeKind.includes('fine'))
            .map(c => ({ firstName: c.firstName, totalFine: roundCents(c.items.reduce((s, i) => s + (i.fine || 0), 0)) }))
            .filter(e => e.totalFine > 0);

        // Resolver destinatario final de cada candidato según su modo de notificación. Esto NO
        // es automático por tener family_head_id asignado (ese vínculo puede existir solo para
        // Préstamos, con dependientes adultos que quieren seguir recibiendo lo suyo) -- solo se
        // redirige si el modo es explícitamente 'head_only' o 'both'.
        interface RecipientContributor { debtorUserId: string; label: string; items: DebtLine[]; own: boolean; isSoma: boolean; }
        interface RecipientGroup { phone: string; contributors: RecipientContributor[]; }
        const groups = new Map<string, RecipientGroup>(); // key = recipientUserId

        const addToGroup = (recipientUserId: string, debtorUserId: string, label: string, items: DebtLine[]) => {
            const recipientInfo = memberInfo.get(recipientUserId);
            if (!recipientInfo || !recipientInfo.phone) return;
            if (!groups.has(recipientUserId)) groups.set(recipientUserId, { phone: recipientInfo.phone, contributors: [] });
            groups.get(recipientUserId)!.contributors.push({
                debtorUserId, label, items, own: recipientUserId === debtorUserId, isSoma: memberInfo.get(debtorUserId)?.isSoma === true,
            });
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

        // UN solo recordatorio por teléfono (como los demás avisos, messaging/recipients.ts):
        // antes se agrupaba por persona, así que un socio con avisos «a los dos» que comparte
        // número con su jefe, o dos socios con el mismo celular, recibían dos mensajes.
        const byPhone = new Map<string, { phone: string; recipients: string[]; contributors: RecipientContributor[] }>();
        for (const [recipientUserId, group] of groups) {
            const key = phoneKey(group.phone) || `user:${recipientUserId}`;
            const entry = byPhone.get(key) ?? { phone: group.phone, recipients: [], contributors: [] };
            entry.recipients.push(recipientUserId);
            for (const c of group.contributors)
                if (!entry.contributors.some(x => x.debtorUserId === c.debtorUserId)) entry.contributors.push(c);
            byPhone.set(key, entry);
        }

        const messages: ResolvedMessage[] = [];
        for (const entry of byPhone.values()) {
            // Quien recibe: el que responde por todos (jefe de familia). Si son personas sin
            // relación que usan el mismo celular, se saluda a todas y cada deuda va con su nombre.
            const primary = [...entry.recipients].sort((a, b) =>
                (groups.get(b)?.contributors.length ?? 0) - (groups.get(a)?.contributors.length ?? 0))[0];
            const primaryGroup = groups.get(primary)!;
            const headCoversAll = entry.recipients.every(r => r === primary || primaryGroup.contributors.some(c => c.debtorUserId === r));
            const recipientUserId = primary;
            const recipientInfo = memberInfo.get(recipientUserId)!;
            const recipientName = headCoversAll
                ? recipientInfo.firstName
                : joinNames(entry.recipients.map(r => memberInfo.get(r)?.firstName || 'Socio'));
            const debtorName = (id: string) => candidates.find(cand => cand.userId === id)?.firstName || 'Socio';
            const merged = entry.contributors.map(c => {
                const own = headCoversAll && c.debtorUserId === recipientUserId;
                return { ...c, own, label: own ? 'Tu cuenta' : debtorName(c.debtorUserId) };
            });

            // Nº de envíos previos este mes a ESTE destinatario -> avanza la variante para no
            // repetir el texto (mismo criterio de antes, solo que ahora es por destinatario
            // final en vez de por dueño de la deuda).
            //
            // El reenvío manual no borra registros. La variante cuenta todo el historial
            // del mes, de modo que la vista previa coincida con el envío real.
            const priorRes = await runner.query(
                `SELECT count(*)::int AS n FROM notification_logs WHERE group_id = $1 AND user_id = $2 AND category = 'consolidated' AND period = $3`,
                [groupId, recipientUserId, currentMonthKey],
            );
            const variant = Number(priorRes.rows[0]?.n) || 0;
            const seed = recipientUserId.split('').reduce((acc: number, ch: string) => acc + ch.charCodeAt(0), 0) + ec.day;

            // El aportante propio del destinatario (si está incluido) va primero.
            const contributors = [...merged].sort((a, b) => (a.own ? -1 : 0) - (b.own ? -1 : 0));

            const message = buildFamilyMessage({
                recipientFirstName: recipientName,
                groupName,
                contributors: contributors.map(c => ({ label: c.label, items: c.items, own: c.own, isSoma: c.isSoma })),
                seed,
                variant,
                payTo,
            });

            messages.push({
                recipientUserId,
                recipientName,
                phone: entry.phone,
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
        return { evaluated, currentMonthKey, messages, fineSummary, groupName };
    }
}
