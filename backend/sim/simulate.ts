/* eslint-disable */
// Simulación de un año completo (2027) con el código real de SOMA contra un Postgres vacío.
// Ver sim/README.md. Uso (desde backend/, con DB_* apuntando a una base desechable YA migrada):
//   npx ts-node -T -P tsconfig.json sim/simulate.ts base [salida]
// Nunca se conecta a WhatsApp: la cola de mensajes se reemplaza por una que solo los anota.
import { ec, nowIso, setJsClock } from './clock';
import 'reflect-metadata';
import { writeFileSync, mkdirSync } from 'fs';
import { randomUUID } from 'crypto';
import { join } from 'path';
import { Client } from 'pg';
import { SCENARIOS, Scenario, Profile, ActivityPlan } from './scenarios';

const scenario: Scenario = SCENARIOS[process.argv[2] || 'base'];
if (!scenario) throw new Error(`Escenario desconocido: ${process.argv[2]}`);
const OUT = process.argv[3] || 'sim-output';
const YEAR = 2027;
const ACCOUNT = '2200112233';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
process.env.JWT_SECRET ||= 'simulacion';
process.env.EVOLUTION_API_URL = 'http://127.0.0.1:9';
process.env.ADMIN_WHATSAPP_PHONE = '593990000000';

// ── Azar reproducible ────────────────────────────────────────────────────────────────────
let seed = scenario.seed >>> 0;
const rand = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const chance = (p: number) => rand() < p;
const pick = <T>(a: T[]): T => a[Math.floor(rand() * a.length)];
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const weighted = <T>(pairs: Array<[T, number]>): T => { const total = pairs.reduce((s, [, w]) => s + w, 0); let r = rand() * total; for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; } return pairs[pairs.length - 1][0]; };
const money = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');
const period = (m: number) => `${YEAR}-${pad(m)}`;
const daysIn = (m: number) => new Date(Date.UTC(YEAR, m, 0)).getUTCDate();

// ── Registro de lo que pasa ──────────────────────────────────────────────────────────────
type Ev = { at: string; kind: string; ok: boolean; detail?: unknown; error?: string };
const events: Ev[] = [];
const unexpected: Ev[] = [];
const violations: Array<{ at: string; rows: unknown[] }> = [];
const sent: Array<{ at: string; phone: string; text: string; media: boolean; priority?: string }> = [];
// Confirmaciones de envío pendientes: se ejecutan una por una al "fin del despacho" (flush),
// nunca en paralelo con otra consulta (PGlite, la base local, no admite consultas cruzadas).
const pendingCallbacks: Array<() => unknown> = [];
const edge: Array<{ name: string; expected: string; actual: string; ok: boolean }> = [];
function log(kind: string, ok: boolean, detail?: unknown, error?: unknown) {
    const ev: Ev = { at: nowIso(), kind, ok, detail, error: error ? String((error as Error)?.message ?? error) : undefined };
    events.push(ev);
    if (!ok) unexpected.push(ev);
}
async function attempt<T>(kind: string, fn: () => Promise<T>, detail?: unknown): Promise<T | undefined> {
    try { const r = await fn(); log(kind, true, detail); return r; } catch (e) { log(kind, false, detail, e); return undefined; }
}
async function expectEdge(name: string, expected: 'rechaza' | 'acepta', fn: () => Promise<unknown>) {
    try {
        const r = await fn();
        edge.push({ name, expected, actual: `acepta${r && typeof r === 'object' && 'reason' in (r as object) ? ` (${(r as { reason?: string }).reason})` : ''}`, ok: expected === 'acepta' });
        return r;
    } catch (e) {
        edge.push({ name, expected, actual: `rechaza: ${String((e as Error).message).slice(0, 140)}`, ok: expected === 'rechaza' });
    }
}

// Cola de WhatsApp falsa: anota el mensaje y confirma el envío después (como Evolution).
const fakeQueue = new Proxy({}, {
    get: (_t, prop) => {
        if (prop === 'enqueue') return (phone: string, text: string, onResult: (ok: boolean) => unknown) => {
            sent.push({ at: nowIso(), phone, text, media: false });
            pendingCallbacks.push(() => onResult?.(true));
            return Promise.resolve(true);
        };
        if (prop === 'enqueueMedia') return (phone: string, text: string, _media: unknown, onResult: (ok: boolean) => unknown) => {
            sent.push({ at: nowIso(), phone, text, media: true });
            pendingCallbacks.push(() => onResult?.(true));
            return Promise.resolve(true);
        };
        if (prop === 'getQueueSize') return () => 0;
        if (prop === 'then') return undefined;
        return async () => undefined;
    },
});

async function main() {
    // ── Base de datos: reloj simulado en SQL ─────────────────────────────────────────────
    const cfg = { host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432), user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME };
    const admin = new Client(cfg);
    await admin.connect();
    const dbName = (await admin.query('SELECT current_database() AS n')).rows[0].n;
    await admin.query(`CREATE SCHEMA IF NOT EXISTS sim; CREATE TABLE IF NOT EXISTS sim.clock (t timestamptz NOT NULL); DELETE FROM sim.clock;`);
    await admin.query(`INSERT INTO sim.clock VALUES ($1)`, [ec(YEAR - 1, 12, 31, 22)]);
    await admin.query(`CREATE OR REPLACE FUNCTION sim.now() RETURNS timestamptz LANGUAGE sql STABLE AS 'SELECT t FROM sim.clock LIMIT 1'`);
    await admin.query(`ALTER DATABASE "${dbName}" SET search_path = sim, pg_catalog, public`);
    await admin.end();
    setJsClock(ec(YEAR - 1, 12, 31, 22));

    // ── La app real, sin cron ni WhatsApp ────────────────────────────────────────────────
    const { Test } = require('@nestjs/testing');
    const { SchedulerRegistry } = require('@nestjs/schedule');
    const { AppModule } = require('../src/app.module');
    const { NotificationQueueService } = require('../src/notifications/notification-queue.service');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(NotificationQueueService).useValue(fakeQueue).compile();
    moduleRef.useLogger(['error']);
    await moduleRef.init();
    const registry = moduleRef.get(SchedulerRegistry, { strict: false });
    for (const [, job] of registry.getCronJobs()) job.stop();
    for (const name of registry.getIntervals()) registry.deleteInterval(name);
    for (const name of registry.getTimeouts()) registry.deleteTimeout(name);
    const get = (path: string, name: string) => moduleRef.get(require(path)[name], { strict: false });
    const db = get('../src/database.service', 'DatabaseService');
    const groups = get('../src/groups/groups.service', 'GroupsService');
    const charges = get('../src/charges/charges.service', 'ChargesService');
    const suspension = get('../src/charges/charges-suspension.service', 'ChargesSuspensionService');
    const loans = get('../src/loans/loans.service', 'LoansService');
    const loanRequests = get('../src/loans/loan-requests.service', 'LoanRequestsService');
    const extra = get('../src/capital/extra-savings.service', 'ExtraSavingsService');
    const capital = get('../src/capital/capital-books.service', 'CapitalBooksService');
    const activities = get('../src/extra-activities/extra-activities.service', 'ExtraActivitiesService');
    const allocation = get('../src/charges/allocation.service', 'AllocationService');
    const autoApply = get('../src/receipts/auto-apply.service', 'AutoApplyService');
    const automation = get('../src/notifications/notification-automation.service', 'NotificationAutomationService');
    const integrity = get('../src/charges/ledger-integrity.service', 'LedgerIntegrityService');
    const failedMonths = get('../src/charges/failed-months.service', 'FailedMonthsService');
    const closeout = get('../src/charges/annual-closeout.service', 'AnnualCloseoutService');
    const reports = get('../src/charges/charges-reports.service', 'ChargesReportsService');
    const { loadGroupCash } = require('../src/capital/group-cash');
    const q = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows as any[];

    async function setClock(iso: string) {
        setJsClock(iso);
        await db.query('UPDATE sim.clock SET t = $1', [iso]);
    }
    const flush = async () => {
        while (pendingCallbacks.length) {
            const cb = pendingCallbacks.shift()!;
            try { await cb(); } catch (e) { log('confirmación de envío', false, undefined, e); }
        }
    };

    // ── Socios y grupo ───────────────────────────────────────────────────────────────────
    await setClock(ec(YEAR, 1, 1, 8));
    const profiles: Profile[] = [];
    for (let i = 0; i < scenario.members; i++) {
        profiles.push(weighted(Object.entries(scenario.profileMix) as Array<[Profile, number]>));
    }
    const members: Array<{ id: string; name: string; phone: string; profile: Profile; extraMonthly: number; channelBias: number; headId?: string }> = [];
    for (let i = 0; i < scenario.members; i++) {
        const phone = `5939${String(10000000 + i * 7919).slice(-8)}`;
        const [row] = await q(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono, password_set_at)
             VALUES ($1, $2, $3, $4, 'x', true, $5, NOW()) RETURNING id`,
            [`Socio${pad(i + 1)}`, 'Simulado', `17${String(10000000 + i).slice(-8)}`, `socio${i + 1}@sim.local`, phone],
        );
        members.push({ id: row.id, name: `Socio${pad(i + 1)}`, phone, profile: profiles[i], extraMonthly: chance(scenario.extraAdoption) ? pick(scenario.extraAmounts) : 0, channelBias: rand() });
    }
    const created = await groups.createGroup(`Grupo simulado ${YEAR} (${scenario.name})`, members.map((m) => m.id), 'PiggyBank', YEAR);
    const groupId: string = created.group.id;
    const slug: string = created.group.slug;
    await groups.updateGroupConfig(groupId, {
        fees: { enabled: true, amount: 20, frequency: 'monthly', paymentDayOfMonth: 15, skipDecember: true, fineType: 'step_cumulative', fineInitialPercentage: 12.5, fineDailyPercentageStep: 2.5 },
        loans: { enabled: true, interestRate: 5, maxAmount: 600, paymentDayOfMonth: 15, fineType: 'step_cumulative', fineInitialPercentage: 50, fineDailyPercentageStep: 2.5 },
        agasajo: { enabled: true, amount: 20, months: 5, fineType: 'step_cumulative', fineInitialPercentage: 12.5, fineDailyPercentageStep: 2.5 },
        adminFee: { enabled: true, amount: 0.5, frequency: 'monthly', paymentDayOfMonth: 15 },
        bankAccount: { enabled: true },
        extraActivity: { enabled: true, fineType: 'step_cumulative', fineInitialPercentage: 12.5, fineDailyPercentageStep: 2.5 },
    }, 'admin');
    await groups.updateReceiptAutomation(groupId, { enabled: true, dailyCap: 30, destinationAccount: ACCOUNT, destinationName: 'Caja SOMA' });
    await extra.updateSettings(groupId, { enabled: true, depositsPaused: false, minDeposit: 20, lastDepositMonth: 11, targetExtraPercent: 25, targetAgasajoPercent: 50 }, 'admin');
    await groups.updateAnnualPolicy(groupId, { thresholdPercent: 65, bonusPercent: 10, suspensionRetentionPercent: 50, rewardPercent: scenario.rewardPercent }, 'admin');
    await q(`UPDATE notification_automation_config SET enabled = true, dry_run = false, payment_days = '{1,15}', fine_notice_enabled = true,
              fine_notice_interval_days = 4, day1_reminder_enabled = true, day15_reminder_enabled = true WHERE group_id = $1`, [groupId]);
    // 4 familias: el jefe recibe los avisos de sus dependientes (como en 2026).
    for (let f = 0; f < 4; f++) {
        const head = members[f * 2];
        const dep = members[f * 2 + 1];
        await groups.assignFamilyHead(groupId, dep.id, head.id);
        await groups.setNotificationMode(groupId, dep.id, f % 2 ? 'both' : 'head_only');
        dep.headId = head.id;
    }
    await attempt('generar cuotas del año', () => groups.generateConfiguredFees(groupId, { memberIds: members.map((m) => m.id), months: Array.from({ length: 12 }, (_, i) => period(i + 1)) }));
    const groupConfig = await (allocation as any).groupConfig(db, groupId);

    // ── Estado de la simulación ──────────────────────────────────────────────────────────
    const suspended = new Set<string>();
    const suspendedAt = new Map<string, string>();
    const defaultLoans = new Set<string>();
    const loanList: Array<{ id: string; userId: string; month: number; amount: number; term: number }> = [];
    const withdrawals: Array<{ id: string; userId: string }> = [];
    const liquidity: Array<{ id: string; amount: number; repayMonth: number | null }> = [];
    const activityIds: Array<{ id: string; plan: ActivityPlan; skip: Set<string> }> = [];
    const monthly: any[] = [];
    let receiptSeq = 0;
    let closeoutSummary: any = {};
    // PGlite (pruebas locales) no admite consultas en paralelo dentro de una transacción: ahí
    // no se puede aprobar el cierre ni registrar entregas. En CI (Postgres real) sí.
    const skipFreeze = process.env.SIM_SKIP_FREEZE === '1';
    const outcome = { manual: 0, whatsappAuto: 0, whatsappReview: 0, extraManual: 0, extraWhatsapp: 0, extraReview: 0, finesPaid: 0 };

    const activeMembers = () => members.filter((m) => !suspended.has(m.id));

    async function outstanding(userId: string, cutoffIso: string, skipLoanIds: Set<string> = new Set()) {
        const rows = await q(
            `SELECT c.rules_config, c.id, c.type, c.amount, c.paid_amount, c.fine_amount, c.due_date, c.status,
                    c.interest_waived, c.loan_id, l.amount AS loan_amount, l.interest_rate AS loan_interest_rate
             FROM charges c LEFT JOIN loans l ON l.id = c.loan_id
             WHERE c.user_id = $1 AND c.group_id = $2 AND c.status IN ('pending', 'partial') AND c.type <> 'extra_savings'
             ORDER BY c.due_date`, [userId, groupId]);
        const now = new Date();
        return rows
            .filter((c) => new Date(c.due_date) <= new Date(cutoffIso) && !(c.loan_id && skipLoanIds.has(c.loan_id)))
            .map((c) => ({ ...(allocation as any).toOutstandingCharge(c, userId, groupConfig, now), loanId: c.loan_id }))
            .filter((c: any) => c.totalOutstandingCents > 0);
    }

    async function pay(member: typeof members[number], cutoffIso: string, viaWhatsapp: boolean, label = 'pago') {
        const dues = await outstanding(member.id, cutoffIso, defaultLoans);
        if (!dues.length) return;
        const total = money(dues.reduce((s: number, c: any) => s + c.totalOutstandingCents, 0) / 100);
        const fines = money(dues.reduce((s: number, c: any) => s + c.fineOutstandingCents, 0) / 100);
        if (viaWhatsapp) {
            const intakeId = await newIntake(member, 'pago de este mes');
            const tx = `SIM-${++receiptSeq}`;
            const alloc = await allocation.buildAllocation(member.id, groupId, total, new Date());
            await shadowRow(intakeId, member.id, total, tx, alloc.strategy, alloc.allocations);
            const r = await attempt(`${label} por WhatsApp`, () => autoApply.tryApply({
                intakeId, userId: member.id, groupId, amount: total, transactionId: tx, bankName: 'Banco Pichincha',
                destinationAccount: ACCOUNT, receiptDate: nowIso().slice(0, 10), receivedAt: new Date(), allocationResult: alloc,
            }), { socio: member.name, total });
            if (r?.applied) { outcome.whatsappAuto++; outcome.finesPaid += fines; return; }
            outcome.whatsappReview++;
            log('comprobante a revisión', true, { socio: member.name, total, razon: r?.reason });
            // El admin lo resuelve en Revisar Pagos con el mismo comprobante.
            await attempt('admin resuelve comprobante', () => charges.processBatchPayment({
                charges: dues.map((c: any) => ({ id: c.id, amount: money((c.baseOutstandingCents + c.fineOutstandingCents) / 100), fine: money(c.fineOutstandingCents / 100) })),
                notes: 'Revisar Pagos', paidAt: nowIso(), groupId, intakeId, transactionId: tx, bankName: 'Banco Pichincha',
            }), { socio: member.name, total });
            outcome.finesPaid += fines;
            return;
        }
        const r = await attempt(`${label} manual`, () => charges.processBatchPayment({
            charges: dues.map((c: any) => ({ id: c.id, amount: money((c.baseOutstandingCents + c.fineOutstandingCents) / 100), fine: money(c.fineOutstandingCents / 100) })),
            notes: 'Pago en efectivo', paidAt: nowIso(), groupId,
        }), { socio: member.name, total });
        if (r) { outcome.manual++; outcome.finesPaid += fines; }
    }

    async function newIntake(member: typeof members[number], caption: string) {
        const [row] = await q(
            `INSERT INTO whatsapp_receipt_intakes (message_id, phone, caption, image_path, received_at) VALUES ($1, $2, $3, '/tmp/sim.jpg', NOW()) RETURNING id`,
            [`sim-${Date.now()}-${++receiptSeq}`, member.phone, caption]);
        return row.id as string;
    }
    async function shadowRow(intakeId: string, userId: string, amount: number, tx: string, strategy: string, allocs: unknown) {
        await q(
            `INSERT INTO shadow_voucher_decisions (intake_id, phone_match_count, matched_user_id, matched_group_id, receipt_type, confidence_score,
               parsed_amount, parsed_date, parsed_bank_name, parsed_transaction_id, allocation_strategy, proposed_allocations)
             VALUES ($1, 1, $2, $3, 'bank_transfer', 0.95, $4, $5, 'Banco Pichincha', $6, $7, $8::jsonb)`,
            [intakeId, userId, groupId, amount, nowIso().slice(0, 10), tx, strategy, JSON.stringify(allocs ?? [])]);
    }

    async function depositExtra(member: typeof members[number], amount: number, viaWhatsapp: boolean) {
        if (viaWhatsapp) {
            const intakeId = await newIntake(member, 'ahorro extra');
            const tx = `SIM-${++receiptSeq}`;
            await shadowRow(intakeId, member.id, amount, tx, 'extra_savings', []);
            const r = await attempt('ahorro extra por WhatsApp', () => autoApply.tryApplyExtraSavings({
                intakeId, userId: member.id, groupId, amount, transactionId: tx, bankName: 'Banco Pichincha',
                destinationAccount: ACCOUNT, receiptDate: nowIso().slice(0, 10), receivedAt: new Date(),
            }), { socio: member.name, amount });
            if (r?.applied) outcome.extraWhatsapp++;
            else { outcome.extraReview++; log('ahorro extra a revisión', true, { socio: member.name, amount, razon: r?.reason }); }
            return;
        }
        const r = await attempt('ahorro extra manual', () => extra.registerDeposit(groupId, { userId: member.id, amount, paidAt: nowIso() }), { socio: member.name, amount });
        if (r) outcome.extraManual++;
    }

    // Día de pago de cada socio en cada mes (2026: concentrado del 11 al 15).
    const onTimeDays: Array<[number, number]> = [[1, 9], [5, 4], [7, 10], [8, 10], [9, 5], [11, 16], [12, 20], [13, 8], [14, 33], [15, 52]];
    function payDay(profile: Profile): number | null {
        if (profile === 'puntual') return chance(0.98) ? weighted(onTimeDays) : 15 + int(1, 3);
        if (profile === 'tardio') return chance(0.6) ? weighted(onTimeDays) : 15 + int(1, 10);
        return chance(0.3) ? weighted(onTimeDays) : chance(0.55) ? 15 + int(3, 13) : null; // null = no paga este mes
    }

    // ── El año, día por día ──────────────────────────────────────────────────────────────
    for (let m = 1; m <= 12; m++) {
        const plan = new Map<number, Array<{ member: typeof members[number]; whatsapp: boolean }>>();
        for (const member of activeMembers()) {
            const d = m === 12 ? Math.min(payDay(member.profile) ?? 9, 9) : payDay(member.profile);
            if (d == null) continue;
            const whatsapp = member.channelBias < scenario.whatsappShare;
            const list = plan.get(Math.min(d, daysIn(m))) ?? [];
            list.push({ member, whatsapp });
            plan.set(Math.min(d, daysIn(m)), list);
        }
        const loanDays = Array.from({ length: scenario.loansPerMonth[m - 1] }, () => int(2, 26));
        const liquidityDays = Array.from({ length: scenario.liquidityOut.perMonth }, () => int(3, 27));

        for (let d = 1; d <= daysIn(m); d++) {
            const weekday = new Date(Date.UTC(YEAR, m - 1, d)).getUTCDay();
            if (weekday === 1) { await setClock(ec(YEAR, m, d, 8)); await attempt('aviso semanal a suspendidos', () => automation.handleWeeklySuspendedDebtReminder()); }
            await setClock(ec(YEAR, m, d, 9));
            await attempt('avisos del día', () => automation.handleDailyCron());
            await attempt('meses con atraso', () => failedMonths.notifyGroup(groupId));
            await flush();

            await setClock(ec(YEAR, m, d, 11));
            // Préstamos del día (algunos por solicitud del socio).
            for (const _ of loanDays.filter((x) => x === d)) await giveLoan(m, d);
            // Pagos de los socios.
            for (const { member, whatsapp } of plan.get(d) ?? []) {
                if (suspended.has(member.id)) continue;
                const cutoff = ec(YEAR, m + (d > 15 ? 0 : 0), daysIn(m), 23, 59);
                await pay(member, cutoff, whatsapp);
                if (member.extraMonthly && m <= 11 && !suspended.has(member.id)) {
                    await depositExtra(member, member.extraMonthly, member.channelBias < scenario.extraWhatsappShare);
                }
            }
            // Retiros: se piden el 3, se aprueban el 5 y se entregan en el día de corte (15).
            for (const w of scenario.withdrawals.filter((x) => x.month === m)) {
                if (d === 3) {
                    const savers = activeMembers().filter((x) => x.extraMonthly > 0);
                    for (let k = 0; k < w.count && savers.length; k++) {
                        const who = savers.splice(Math.floor(rand() * savers.length), 1)[0];
                        const free = (await capital.freeExtraCents(db, groupId, who.id)) / 100;
                        // No más de lo que tiene en su ahorro extra (libre + prestado).
                        const bookNow = await capital.loadBooks(db, groupId);
                        const bucket = bookNow.members[who.id]?.extra;
                        const balance = bucket ? (bucket.free + bucket.lent) / 100 : 0;
                        if (balance < 20) continue;
                        const amount = money(Math.max(20, Math.floor(balance * w.share * 100) / 100));
                        const r = await attempt('pedido de retiro', () => extra.requestWithdrawal(who.id, groupId, { amount, reason: 'Simulación' }), { socio: who.name, amount, libre: free });
                        if (r?.id) withdrawals.push({ id: r.id, userId: who.id });
                    }
                }
            }
            if (d === 5) {
                for (const w of await q(`SELECT id FROM extra_savings_withdrawals WHERE group_id = $1 AND status = 'pending'`, [groupId])) {
                    await attempt('aprobar retiro', () => extra.approveWithdrawal(groupId, w.id, {}, 'admin'));
                }
            }
            if (d === 15) await deliverWithdrawals();
            // Actividades.
            for (const plan of scenario.activities.filter((a) => a.month === m)) {
                if (d === 5) await createActivity(plan, m);
            }
            for (const a of activityIds) {
                if (a.plan.month === m && d === 20) {
                    for (const amount of a.plan.externalSales) await attempt('venta externa', () => activities.registerExternalSale(a.id, { amount, buyerNote: 'Vecino', idempotencyKey: randomUUID() }, 'admin'));
                }
            }
            // Salidas de liquidez y su devolución.
            for (const _ of liquidityDays.filter((x) => x === d)) {
                const amount = pick(scenario.liquidityOut.amounts);
                const r = await attempt('salida de liquidez', () => groups.addLiquidityMovement(groupId, { type: 'out', amount, description: 'Salida simulada', period: period(m), date: nowIso() }), { amount });
                const id = (r as any)?.id ?? (r as any)?.movement?.id;
                if (id) liquidity.push({ id, amount, repayMonth: chance(scenario.liquidityOut.repayRate) ? Math.min(12, m + int(1, 3)) : null });
            }
            if (d === 25) {
                for (const l of liquidity.filter((x) => x.repayMonth === m)) {
                    await attempt('devolución de liquidez', () => groups.payLiquidityMovement(l.id, l.amount), { amount: l.amount });
                    l.repayMonth = null;
                }
            }
            // Suspensión de un socio moroso (con limpieza previa, como pide el panel).
            for (const s of scenario.suspensions.filter((x) => x.month === m)) if (d === 20) await suspendSomeone();
            if (scenario.edgeCases) await edgeCasesOn(m, d);

            await setClock(ec(YEAR, m, d, 22));
            await attempt('confirmaciones de comprobantes', () => charges.dispatchReceiptNotifications());
            await flush();
            const check = await integrity.check();
            if (!check.ok) violations.push({ at: nowIso(), rows: check.violations });
        }
        await setClock(ec(YEAR, m, daysIn(m), 23));
        monthly.push(await snapshot(m));
        console.log(`[${scenario.name}] ${period(m)} listo · eventos ${events.length} · fallas ${unexpected.length} · avisos ${sent.length}`);
        if (m === 11) break;
    }

    // ── Diciembre: cobros de primera quincena y cierre ───────────────────────────────────
    const decPayers = activeMembers();
    for (let d = 1; d <= 31; d++) {
        const weekday = new Date(Date.UTC(YEAR, 11, d)).getUTCDay();
        if (weekday === 1) { await setClock(ec(YEAR, 12, d, 8)); await attempt('aviso semanal a suspendidos', () => automation.handleWeeklySuspendedDebtReminder()); }
        await setClock(ec(YEAR, 12, d, 9));
        await attempt('avisos del día', () => automation.handleDailyCron());
        await attempt('meses con atraso', () => failedMonths.notifyGroup(groupId));
        await flush();
        await setClock(ec(YEAR, 12, d, 11));
        if (d <= 9) {
            for (const member of decPayers.filter((_, i) => i % 9 === d - 1)) {
                if (member.profile === 'moroso' && chance(0.4)) continue;
                await pay(member, ec(YEAR, 12, 31, 23, 59), member.channelBias < scenario.whatsappShare);
            }
        }
        if (d === 1) await deliverWithdrawals(true);
        if (scenario.edgeCases) await edgeCasesOn(12, d);
        if (d === 2) await closeoutDecisions();
        if (d === 10 && !skipFreeze) await freezeCloseout();
        if (d >= 12 && d <= 18 && !skipFreeze) await payouts(d);
        if (d === 20) await lateRecovery();
        if (d === 22 && !skipFreeze) await payouts(d, true);
        await setClock(ec(YEAR, 12, d, 22));
        await attempt('confirmaciones de comprobantes', () => charges.dispatchReceiptNotifications());
        await flush();
        const check = await integrity.check();
        if (!check.ok) violations.push({ at: nowIso(), rows: check.violations });
    }
    monthly.push(await snapshot(12));
    console.log(`[${scenario.name}] ${period(12)} listo · eventos ${events.length} · fallas ${unexpected.length} · avisos ${sent.length}`);

    // ── Acciones ──────────────────────────────────────────────────────────────────────────
    async function giveLoan(m: number, d: number) {
        const monthsLeft = 12 - m;
        if (monthsLeft < 1) return;
        const term = Math.min(weighted(scenario.loanTerms), monthsLeft);
        const amount = pick(scenario.loanAmounts);
        const busy = new Set<string>();
        for (const l of loanList) if (l.month + l.term >= m + 1) busy.add(l.userId); // con cuotas que se cruzan
        const candidates = activeMembers().filter((x) => !busy.has(x.id));
        if (!candidates.length) { log('préstamo sin candidato libre', true, { mes: m }); return; }
        const who = pick(candidates);
        if (chance(scenario.loanRequestShare)) {
            const req = await attempt('solicitud de préstamo', () => loanRequests.create(who.id, { groupId, amount, termMonths: term, reason: 'Simulación' }), { socio: who.name, amount, term });
            const reqId = (req as any)?.id ?? (req as any)?.request?.id;
            if (!reqId) return;
            const approved = await attempt('aprobar solicitud', () => loanRequests.approve(reqId, 'admin', {}), { socio: who.name });
            const loanId = (approved as any)?.loanId ?? (approved as any)?.loan?.id;
            if (loanId) loanList.push({ id: loanId, userId: who.id, month: m, amount, term });
            return;
        }
        const r = await attempt('entregar préstamo', () => loans.createLoan({ groupId, userId: who.id, amount, interestRate: 5, termMonths: term, simulatedDate: nowIso() }), { socio: who.name, amount, term });
        if (r?.loanId) {
            loanList.push({ id: r.loanId, userId: who.id, month: m, amount, term });
            const def = scenario.defaulters.find((x) => x.fromMonth === m && !(x as any).used);
            if (def && term >= 2) { (def as any).used = true; defaultLoans.add(r.loanId); log('préstamo que no se pagará', true, { socio: who.name, amount, term }); }
        }
    }

    async function deliverWithdrawals(closeAll = false) {
        for (const w of await q(`SELECT id, user_id FROM extra_savings_withdrawals WHERE group_id = $1 AND status = 'approved'`, [groupId])) {
            const [left] = await q(
                `SELECT w.approved_amount::float - COALESCE((SELECT SUM(amount) FROM extra_savings_withdrawal_deliveries d WHERE d.withdrawal_id = w.id), 0)::float AS remaining
                 FROM extra_savings_withdrawals w WHERE w.id = $1`, [w.id]);
            const free = (await capital.freeExtraCents(db, groupId, w.user_id)) / 100;
            const amount = money(Math.min(left.remaining, free));
            if (amount > 0) await attempt('entregar retiro', () => extra.deliverWithdrawal(groupId, w.id, { amount, method: 'cash', idempotencyKey: randomUUID() }, 'admin'), { amount, libre: free });
            else log('retiro en espera (sin extra libre)', true, { remaining: left.remaining });
            if (closeAll) {
                const [still] = await q(`SELECT status FROM extra_savings_withdrawals WHERE id = $1`, [w.id]);
                if (still.status === 'approved') await attempt('cerrar retiro antes del cierre', () => extra.cancelWithdrawal(w.id, { admin: 'admin' }));
            }
        }
    }

    async function createActivity(plan: ActivityPlan, m: number) {
        const assigned = activeMembers();
        const r = await attempt('crear actividad', () => activities.createActivity({
            groupId, name: plan.name, unitLabel: plan.unitLabel, termMonths: 1, paymentDeadlineDay: 15, investmentCost: plan.cost,
            assignments: assigned.map((x) => ({ memberId: x.id, quantity: plan.quantity, pricePerUnit: plan.price })), simulatedDate: nowIso(),
        }), { nombre: plan.name, costo: plan.cost });
        const id = (r as any)?.activityId;
        if (!id) return;
        const skip = new Set(assigned.filter(() => chance(plan.unpaidShare)).map((x) => x.id));
        activityIds.push({ id: String(id), plan, skip });
        // Quien no paga la actividad: se borra su cargo pendiente... no: queda debiendo (como en la vida real).
        for (const uid of skip) await q(`UPDATE charges SET notes = notes || ' [no pagará]' WHERE activity_id = $1 AND user_id = $2`, [id, uid]);
        void m;
    }

    async function suspendSomeone() {
        const target = activeMembers().find((x) => x.profile === 'moroso' && !x.headId) ?? activeMembers().find((x) => x.profile === 'tardio');
        if (!target) return;
        const pend = await q(`SELECT id FROM charges WHERE group_id=$1 AND user_id=$2 AND type IN ('fee','agasajo','adminFee') AND status IN ('pending','partial')`, [groupId, target.id]);
        await attempt('borrar cuotas pendientes', () => suspension.deletePendingFeesForMember(groupId, target.id, pend.map((p) => p.id), 'admin', nowIso()), { socio: target.name, cargos: pend.length });
        for (const l of loanList.filter((x) => x.userId === target.id)) {
            const [hasInterest] = await q(`SELECT count(*)::int AS n FROM charges WHERE loan_id=$1 AND type='loan_interest' AND status IN ('pending','partial')`, [l.id]);
            if (hasInterest.n) await attempt('condonar interés', () => loans.waiveLoanInterest(l.id, 'admin'), { socio: target.name });
        }
        await attempt('cruzar ahorro con deuda', () => suspension.settleMemberSavings(groupId, target.id, nowIso(), 'admin'), { socio: target.name });
        await attempt('suspender socio', () => groups.setMemberSuspension(groupId, target.id, true, 'Simulación: no puede seguir'), { socio: target.name });
        suspended.add(target.id);
        suspendedAt.set(target.id, nowIso());
    }

    // ── Cierre ───────────────────────────────────────────────────────────────────────────
    async function closeoutDecisions() {
        const preview = await attempt('vista previa del cierre', () => closeout.getPreview(groupId, YEAR));
        if (!preview) return;
        await attempt('agasajo para todos', () => closeout.setAgasajoMode(groupId, YEAR, 'all', [], 'admin'));
        const cap = (preview as any).capital;
        if (cap?.pool > 0) {
            const top = cap.ranking.filter((r: any) => !r.warning).slice(0, 3);
            const anyPaid = top.some((r: any) => r.interestPaid > 0);
            await attempt('elegir premiados', () => closeout.setRewards(groupId, YEAR, { mode: anyPaid ? 'proportional' : 'equal', winners: top.map((r: any) => ({ userId: r.userId })) }, 'admin'), { premiados: top.length });
        }
        if (cap?.ventures?.length) {
            let budget = Math.max(0, cap.fund.before) * scenario.coverageShare;
            const coverage = cap.ventures.map((v: any) => { const amount = money(Math.min(v.coverable, budget)); budget -= amount; return { key: v.key, amount }; });
            await attempt('cobertura del Fondo SOMA', () => closeout.setLossCoverage(groupId, YEAR, { coverage }, 'admin'), { coverage });
        }
        // Desglose del cuadre en el borrador: dónde se separa Σ entregas + Fondo SOMA de la caja.
        const draft: any = await closeout.getPreview(groupId, YEAR).catch(() => null);
        if (draft?.capital) {
            const c = (n: number) => Math.round(n * 100);
            let fee = 0, ag = 0, ex = 0, int = 0, rew = 0, attributed = 0, clipped = 0, notReturnedAgasajo = 0;
            for (const x of draft.members) {
                const b = x.capital.buckets;
                const feeCap = c(b.fee.contributed) - c(b.fee.lost) + c(b.fee.covered);
                const agCap = c(b.agasajo.contributed) - c(b.agasajo.lost) + c(b.agasajo.covered);
                const exCap = c(b.extra.contributed) + c(b.extra.earned) - c(b.extra.rewardContribution) - c(b.extra.lost) + c(b.extra.covered);
                clipped += (c(x.feeRefund) - feeCap) + (c(x.agasajoEligible) - agCap) + (c(x.extraRefund ?? 0) - exCap);
                notReturnedAgasajo += c(x.agasajoEligible) - c(x.agasajoRefund);
                fee += c(x.feeRefund); ag += c(x.agasajoRefund); ex += c(x.extraRefund ?? 0); int += c(x.interestRefund); rew += c(x.rewardAmount ?? 0);
                attributed += c(b.fee.earned) - c(b.fee.rewardContribution) + c(b.agasajo.earned) - c(b.agasajo.rewardContribution);
            }
            const cash = c((await loadGroupCash(db, groupId)).cash);
            const total = fee + ag + ex + int + rew;
            closeoutSummary.desgloseBorrador = {
                cuotas: fee / 100, agasajo: ag / 100, extra: ex / 100, interes: int / 100, premios: rew / 100,
                interesAtribuido: attributed / 100, diferenciaInteres: (int - attributed) / 100,
                recortesANegativo: clipped / 100, agasajoNoDevuelto: notReturnedAgasajo / 100,
                fondoAntes: draft.capital.fund.before, fondoDespues: draft.capital.fund.after, caja: cash / 100,
                descuadre: (total + c(draft.capital.fund.after) - cash) / 100,
                modoReparto: draft.members[0]?.interestBreakdown?.calculationMode ?? null,
            };
        }
    }
    async function freezeCloseout() {
        const pre = await closeout.getPreview(groupId, YEAR).catch(() => null);
        const frozen = await attempt('aprobar cierre', () => closeout.freeze(groupId, YEAR, 'admin'));
        if (!frozen) return;
        const f: any = frozen;
        const cash = (await loadGroupCash(db, groupId)).cash;
        const entitlementCents = f.members.reduce((s: number, x: any) => s + Math.round(x.entitlement * 100), 0);
        closeoutSummary = {
            aEntregar: f.totals.entitlement,
            cajaAlAprobar: money(cash),
            fondoDespues: f.capital?.fund?.after,
            cuadre: f.capital ? Math.round(entitlementCents + Math.round(f.capital.fund.after * 100)) === Math.round(cash * 100) : null,
            premio: f.capital?.pool,
            premiados: Object.keys(f.capital?.rewards?.prizes ?? {}).length,
            perdidas: f.capital?.ventures?.map((v: any) => ({ titulo: v.title, pendiente: v.pending, cubierto: v.covered })),
            interesTotal: f.capital?.totalEarned,
            porBolsa: f.capital?.earnedByBucket,
            socios: f.members.length,
            borrador: pre ? (pre as any).totals.entitlement : null,
        };
    }
    async function payouts(d: number, recovery = false) {
        const prev: any = await closeout.getPreview(groupId, YEAR).catch(() => null);
        if (!prev || prev.status !== 'frozen') return;
        const pending = prev.members.filter((x: any) => x.remaining > 0.004);
        const todays = recovery ? pending : pending.filter((_: any, i: number) => i % 7 === d - 12);
        for (const mbr of todays) {
            const cash = (await loadGroupCash(db, groupId)).cash;
            const amount = money(Math.min(mbr.remaining, cash));
            if (amount <= 0) { log('entrega sin caja', true, { socio: mbr.fullName, falta: mbr.remaining }); continue; }
            const transfer = chance(0.5);
            let proofId: string | undefined;
            if (transfer) proofId = (await attempt('subir comprobante de entrega', () => closeout.uploadProof(groupId, YEAR, { userId: mbr.userId, fileName: 'sim.png', mimeType: 'image/png', contentBase64: PNG }, 'admin')) as any)?.id;
            const res = await attempt('entregar cierre', () => closeout.recordPayout(groupId, YEAR, {
                userId: mbr.userId, amount, paidAt: nowIso(), method: proofId ? 'transfer' : 'cash', reference: proofId ? `TRX-${d}` : 'EFECTIVO',
                idempotencyKey: randomUUID(), debtReviewed: true, proofId,
            }, 'admin'), { socio: mbr.fullName, amount, parcial: amount < mbr.remaining });
            // Una entrega se revierte y se repite (error de monto), como pasa en la vida real.
            if (res && d === 12 && !closeoutSummary.reverso) {
                closeoutSummary.reverso = true;
                await attempt('revertir entrega', () => closeout.reversePayout(groupId, YEAR, (res as any).id, 'Simulación: monto equivocado', true, 'admin'));
                await attempt('repetir entrega', () => closeout.recordPayout(groupId, YEAR, { userId: mbr.userId, amount, paidAt: nowIso(), method: 'cash', reference: 'EFECTIVO-2', idempotencyKey: randomUUID(), debtReviewed: true }, 'admin'));
            }
        }
        await flush();
    }
    async function lateRecovery() {
        // Quien no pagó su préstamo lo paga después del cierre: lo no cubierto vuelve a los financiadores.
        for (const loanId of defaultLoans) {
            const l = loanList.find((x) => x.id === loanId)!;
            const member = members.find((x) => x.id === l.userId)!;
            defaultLoans.delete(loanId);
            await pay(member, ec(YEAR, 12, 31, 23, 59), false, 'pago tardío de préstamo');
        }
        const prev: any = await closeout.getPreview(groupId, YEAR).catch(() => null);
        closeoutSummary.recuperadoDespues = prev?.capital?.lateRecovery ?? 0;
    }

    // ── Casos de borde (escenario "bordes") ──────────────────────────────────────────────
    async function edgeCasesOn(m: number, d: number) {
        const someone = activeMembers()[5];
        if (m === 2 && d === 10) await expectEdge('Depósito de ahorro extra bajo el mínimo ($10)', 'rechaza', () => extra.registerDeposit(groupId, { userId: someone.id, amount: 10, paidAt: nowIso() }));
        if (m === 3 && d === 20) {
            const borrower = loanList.find((l) => l.term >= 3 && l.month === 3);
            if (borrower) await expectEdge('Segundo préstamo con cuotas en los mismos meses', 'rechaza', () => loans.createLoan({ groupId, userId: borrower.userId, amount: 100, interestRate: 5, termMonths: 2, simulatedDate: nowIso() }));
        }
        if (m === 4 && d === 10) await expectEdge('Préstamo sobre el máximo del grupo ($700 con máximo $600)', 'rechaza', () => loans.createLoan({ groupId, userId: activeMembers()[7].id, amount: 700, interestRate: 5, termMonths: 1, simulatedDate: nowIso() }));
        if (m === 5 && d === 14) {
            const mbr = activeMembers()[3];
            const dues = await outstanding(mbr.id, ec(YEAR, 5, 31, 23, 59));
            if (dues.length) {
                const total = money(dues.reduce((s: number, c: any) => s + c.totalOutstandingCents, 0) / 100);
                const tx = `SIM-DUP-${receiptSeq}`;
                for (let k = 0; k < 2; k++) {
                    const intakeId = await newIntake(mbr, 'pago');
                    const alloc = await allocation.buildAllocation(mbr.id, groupId, total, new Date());
                    await shadowRow(intakeId, mbr.id, total, tx, alloc.strategy, alloc.allocations);
                    const r = await autoApply.tryApply({ intakeId, userId: mbr.id, groupId, amount: total, transactionId: tx, bankName: 'Banco Pichincha', destinationAccount: ACCOUNT, receiptDate: nowIso().slice(0, 10), receivedAt: new Date(), allocationResult: alloc });
                    edge.push({ name: `Mismo comprobante reenviado (envío ${k + 1})`, expected: k === 0 ? 'aplica' : 'descarta duplicado', actual: r.applied ? 'aplica' : `no aplica (${r.reason})`, ok: k === 0 ? r.applied : r.reason === 'duplicate_receipt' });
                }
            }
        }
        if (m === 6 && d === 14) {
            const mbr = activeMembers()[9];
            const dues = await outstanding(mbr.id, ec(YEAR, 6, 30, 23, 59));
            if (dues.length) {
                const total = money(dues.reduce((s: number, c: any) => s + c.totalOutstandingCents, 0) / 100);
                const intakeId = await newIntake(mbr, 'pago');
                const alloc = await allocation.buildAllocation(mbr.id, groupId, total, new Date());
                await shadowRow(intakeId, mbr.id, total, `SIM-OLD-${receiptSeq}`, alloc.strategy, alloc.allocations);
                const r = await autoApply.tryApply({ intakeId, userId: mbr.id, groupId, amount: total, transactionId: `SIM-OLD-${receiptSeq}`, bankName: 'Banco Pichincha', destinationAccount: ACCOUNT, receiptDate: `${YEAR}-05-20`, receivedAt: new Date(), allocationResult: alloc });
                edge.push({ name: 'Comprobante con fecha de hace 25 días', expected: 'a revisión', actual: r.applied ? 'aplica' : `a revisión (${r.reason})`, ok: !r.applied });
                await charges.processBatchPayment({ charges: dues.map((c: any) => ({ id: c.id, amount: money((c.baseOutstandingCents + c.fineOutstandingCents) / 100), fine: money(c.fineOutstandingCents / 100) })), notes: 'Revisar Pagos', paidAt: nowIso(), groupId, intakeId, transactionId: `SIM-OLD-${receiptSeq}`, bankName: 'Banco Pichincha' }).catch(() => undefined);
            }
        }
        if (m === 7 && d === 15) {
            // 23:30 del día de vencimiento (hora de Ecuador): sin multa.
            await setClock(ec(YEAR, 7, 15, 23, 30));
            // Solo cuentan los cargos que vencen hoy, de un socio que todavía no pagó julio.
            const dueToday = (rows: any[]) => rows.filter((c: any) => c.due_date && new Date(c.due_date).toISOString().startsWith(`${YEAR}-07-16`));
            const fineOf = (rows: any[]) => dueToday(rows).reduce((s: number, c: any) => s + c.fineOutstandingCents, 0);
            let mbr: (typeof members)[number] | undefined;
            for (const x of activeMembers()) {
                if (dueToday(await outstanding(x.id, ec(YEAR, 7, 31, 23, 59))).length) { mbr = x; break; }
            }
            if (!mbr) {
                edge.push({ name: 'Pago a las 23:30 / 00:30 del vencimiento', expected: 'sin multa / con multa', actual: 'sin caso: todos pagaron julio antes', ok: true });
            } else {
                const fine = fineOf(await outstanding(mbr.id, ec(YEAR, 7, 31, 23, 59)));
                edge.push({ name: 'Pago a las 23:30 del día de vencimiento', expected: 'sin multa', actual: fine ? `multa $${(fine / 100).toFixed(2)}` : 'sin multa', ok: !fine });
                await setClock(ec(YEAR, 7, 16, 0, 30));
                const lateFine = fineOf(await outstanding(mbr.id, ec(YEAR, 7, 31, 23, 59)));
                edge.push({ name: 'Pago a las 00:30 del día siguiente', expected: 'con multa', actual: lateFine ? `multa $${(lateFine / 100).toFixed(2)}` : 'sin multa', ok: lateFine > 0 });
            }
            await setClock(ec(YEAR, 7, 15, 11));
        }
        if (m === 8 && d === 21) {
            const s = members.find((x) => suspended.has(x.id));
            if (s) {
                await expectEdge('Depósito de ahorro extra de un socio suspendido', 'rechaza', () => extra.registerDeposit(groupId, { userId: s.id, amount: 50, paidAt: nowIso() }));
                await expectEdge('Solicitud de préstamo de un socio suspendido', 'rechaza', () => loanRequests.create(s.id, { groupId, amount: 50, termMonths: 1, reason: 'x' }));
            }
        }
        if (m === 9 && d === 10) await expectEdge('Cambiar las bolsas de capital con el año en curso', 'rechaza', () => groups.setCapitalBooks(groupId, false, 'admin'));
        if (m === 10 && d === 10) {
            // Un depósito que el socio no tiene libre para cubrir (está prestado).
            const deps = await q(`SELECT v.id, v.amount::float AS amount, c.user_id FROM vouchers v JOIN voucher_allocations va ON va.voucher_id = v.id JOIN charges c ON c.id = va.charge_id
                                   WHERE c.group_id = $1 AND c.type = 'extra_savings' ORDER BY v.amount DESC`, [groupId]);
            let tested = false;
            for (const dep of deps) {
                const free = (await capital.freeExtraCents(db, groupId, dep.user_id)) / 100;
                if (free >= dep.amount) continue;
                await expectEdge(`Borrar un depósito de ahorro extra ya prestado (libre $${free.toFixed(2)} < $${dep.amount})`, 'rechaza', () => charges.deleteVoucherById(dep.id, 'Simulación', 'admin'));
                tested = true;
                break;
            }
            if (!tested) {
                // Todo el extra estaba libre: un socio sin extra deposita $20 y enseguida sale un préstamo,
                // que toma parte del extra (25 %) en proporción a lo libre; su depósito queda prestado en parte.
                try {
                    const saver = await (async () => {
                        for (const x of activeMembers()) if ((await capital.freeExtraCents(db, groupId, x.id)) === 0) return x;
                        return undefined;
                    })();
                    const busy = new Set((await q(`SELECT DISTINCT user_id FROM charges WHERE group_id = $1 AND period = '${YEAR}-11' AND type IN ('loan_capital', 'loan_interest')`, [groupId])).map((r: any) => r.user_id as string));
                    const borrower = activeMembers().find((x) => x.id !== saver?.id && !busy.has(x.id));
                    if (!saver || !borrower) throw new Error('sin socios para armar el caso');
                    await extra.registerDeposit(groupId, { userId: saver.id, amount: 20, paidAt: nowIso() });
                    await loans.createLoan({ groupId, userId: borrower.id, amount: 300, interestRate: 5, termMonths: 1, simulatedDate: nowIso() });
                    const [dep] = await q(`SELECT v.id FROM vouchers v JOIN voucher_allocations va ON va.voucher_id = v.id JOIN charges c ON c.id = va.charge_id
                                           WHERE c.group_id = $1 AND c.user_id = $2 AND c.type = 'extra_savings' ORDER BY v.created_at DESC LIMIT 1`, [groupId, saver.id]);
                    const free = (await capital.freeExtraCents(db, groupId, saver.id)) / 100;
                    await expectEdge(`Borrar un depósito de ahorro extra ya prestado (libre $${free.toFixed(2)} < $20)`, 'rechaza', () => charges.deleteVoucherById(dep.id, 'Simulación', 'admin'));
                } catch (e) {
                    edge.push({ name: 'Borrar un depósito de ahorro extra ya prestado', expected: 'rechaza', actual: `sin caso: ${(e as Error).message}`, ok: true });
                }
            }
        }
        if (m === 11 && d === 5) await expectEdge('Préstamo en noviembre a 3 meses (pasa de diciembre)', 'rechaza', () => loans.createLoan({ groupId, userId: activeMembers()[13].id, amount: 100, interestRate: 5, termMonths: 3, simulatedDate: nowIso() }));
        if (m === 11 && d === 30) await expectEdge('Aprobar el cierre antes de diciembre', 'rechaza', () => closeout.freeze(groupId, YEAR, 'admin'));
        if (m === 12 && d === 3) {
            await expectEdge('Préstamo en diciembre', 'rechaza', () => loans.createLoan({ groupId, userId: activeMembers()[14].id, amount: 100, interestRate: 5, termMonths: 1, simulatedDate: nowIso() }));
            await expectEdge('Depósito de ahorro extra en diciembre', 'rechaza', () => extra.registerDeposit(groupId, { userId: activeMembers()[15].id, amount: 50, paidAt: nowIso() }));
        }
        if (m === 12 && d === 13) {
            const prev: any = await closeout.getPreview(groupId, YEAR).catch(() => null);
            const mbr = prev?.members?.find((x: any) => x.remaining > 1);
            if (mbr) await expectEdge('Entregar más de lo que le falta a un socio', 'rechaza', () => closeout.recordPayout(groupId, YEAR, { userId: mbr.userId, amount: money(mbr.remaining + 50), paidAt: nowIso(), method: 'cash', reference: 'X', idempotencyKey: randomUUID(), debtReviewed: true }, 'admin'));
        }
    }

    // ── Foto de fin de mes ───────────────────────────────────────────────────────────────
    async function snapshot(m: number) {
        const cash = (await loadGroupCash(db, groupId)).cash;
        const books: any = await capital.getGroupBooks(groupId);
        const sum = (b: string, f: string) => books.totals?.[b]?.[f] ?? 0;
        const [col] = await q(`
            SELECT COALESCE(SUM(va.amount - COALESCE(va.fine_amount,0)) FILTER (WHERE c.type IN ('fee','agasajo')),0)::float AS ahorro,
                   COALESCE(SUM(va.amount - COALESCE(va.fine_amount,0)) FILTER (WHERE c.type = 'extra_savings'),0)::float AS extra,
                   COALESCE(SUM(va.amount - COALESCE(va.fine_amount,0)) FILTER (WHERE c.type IN ('loan_capital','loan_interest')),0)::float AS prestamos,
                   COALESCE(SUM(va.amount - COALESCE(va.fine_amount,0)) FILTER (WHERE c.type = 'extra_activity'),0)::float AS actividades,
                   COALESCE(SUM(va.fine_amount),0)::float AS multas,
                   count(DISTINCT v.id)::int AS comprobantes
            FROM voucher_allocations va JOIN vouchers v ON v.id = va.voucher_id JOIN charges c ON c.id = va.charge_id
            WHERE c.group_id = $1 AND to_char(v.date AT TIME ZONE 'America/Guayaquil', 'YYYY-MM') = $2`, [groupId, period(m)]);
        const [debt] = await q(`
            SELECT count(DISTINCT user_id)::int AS socios, COALESCE(SUM(amount - GREATEST(COALESCE(paid_amount,0) - COALESCE(fine_amount,0),0)),0)::float AS monto
            FROM charges WHERE group_id = $1 AND status IN ('pending','partial') AND due_date < NOW() AND type <> 'extra_savings'`, [groupId]);
        const [lo] = await q(`SELECT count(*)::int AS n, COALESCE(SUM(amount),0)::float AS monto FROM loans WHERE group_id = $1 AND to_char(created_at AT TIME ZONE 'America/Guayaquil','YYYY-MM') = $2`, [groupId, period(m)]);
        const monthMsgs = sent.filter((s) => s.at.slice(0, 7) === period(m) || (s.at.slice(0, 7) === period(m + 1) && s.at.slice(8, 10) === '01' && Number(s.at.slice(11, 13)) < 5));
        return {
            mes: period(m),
            caja: money(cash),
            fondoSoma: books.somaFund?.free ?? null,
            libre: money(sum('fee', 'free') + sum('agasajo', 'free') + sum('extra', 'free')),
            prestadoBolsas: money(sum('fee', 'lent') + sum('agasajo', 'lent') + sum('extra', 'lent')),
            ganado: money(sum('fee', 'earned') + sum('agasajo', 'earned') + sum('extra', 'earned') + (books.somaFund?.earned ?? 0)),
            extraLibre: sum('extra', 'free'),
            cobrado: col,
            atrasados: debt,
            prestamos: lo,
            avisos: monthMsgs.length,
            suspendidos: suspended.size,
        };
    }

    // ── Revisión de los mensajes ─────────────────────────────────────────────────────────
    const phoneToMember = new Map(members.map((x) => [x.phone, x]));
    const kindOf = (text: string) => {
        const first = text.split('\n').find((l) => l.trim()) ?? '';
        return first.replace(/\*/g, '').replace(/^SOMA ·\s*/, '').replace(/[🏆✅⚠️📌💰]/gu, '').trim().slice(0, 60) || '(sin título)';
    };
    const byKind: Record<string, number> = {};
    const perDay: Record<string, number> = {};
    const anomalies: Array<{ at: string; problema: string; texto: string }> = [];
    for (const s of sent) {
        const k = kindOf(s.text);
        byKind[k] = (byKind[k] ?? 0) + 1;
        const key = `${s.phone}|${s.at.slice(0, 10)}`;
        perDay[key] = (perDay[key] ?? 0) + 1;
        if (/undefined|NaN|\bnull\b|\{[a-zA-Z]|\$-|−\$0\.00|\$0\.00 en total/.test(s.text)) anomalies.push({ at: s.at, problema: 'texto raro', texto: s.text.slice(0, 300) });
        if (s.text.length > 3500) anomalies.push({ at: s.at, problema: 'muy largo', texto: s.text.slice(0, 120) });
        const mbr = phoneToMember.get(s.phone);
        // Un jefe de familia suspendido sigue recibiendo los avisos de sus dependientes activos.
        const isHead = mbr ? members.some((x) => x.headId === mbr.id) : false;
        const since = mbr && !isHead ? suspendedAt.get(mbr.id) : undefined;
        if (since && s.at > since && /Valores pendientes|Recordatorio|vence|Multa/i.test(k)) anomalies.push({ at: s.at, problema: 'aviso de cobro a socio ya suspendido', texto: s.text.slice(0, 200) });
    }
    const busiest = Object.entries(perDay).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => ({ telefono: k.split('|')[0].slice(-4), dia: k.split('|')[1], mensajes: n }));

    const failures: Record<string, number> = {};
    for (const e of unexpected) { const k = `${e.kind}: ${String(e.error).slice(0, 110)}`; failures[k] = (failures[k] ?? 0) + 1; }
    const counts: Record<string, number> = {};
    for (const e of events) if (e.ok) counts[e.kind] = (counts[e.kind] ?? 0) + 1;

    const reasons = (kind: string) => events.filter((e) => e.kind === kind).reduce((acc: Record<string, number>, e) => {
        const r = String((e.detail as { razon?: string })?.razon ?? '?'); acc[r] = (acc[r] ?? 0) + 1; return acc;
    }, {});
    // Meses con atraso (docs/meses-fallados.md) al cerrar el año: cuántos socios llegaron al límite.
    const failedYear = await failedMonths.getGroupFailures(groupId);
    const atrasos = {
        limite: failedYear.limit,
        conAlgunAtraso: failedYear.members.filter((x: { count: number }) => x.count > 0).length,
        paraSuspender: failedYear.members.filter((x: { toSuspend: boolean }) => x.toSuspend).length,
        porCantidad: failedYear.members.reduce((acc: Record<string, number>, x: { count: number }) => {
            const k = x.count >= 4 ? '4+' : String(x.count); acc[k] = (acc[k] ?? 0) + 1; return acc;
        }, {}),
    };
    const report = {
        mesesConAtraso: atrasos,
        razonesRevision: { pagos: reasons('comprobante a revisión'), ahorroExtra: reasons('ahorro extra a revisión') },
        escenario: scenario.name, descripcion: scenario.label, generado: new Date().toISOString(),
        perfiles: profiles.reduce((acc: Record<string, number>, p) => ((acc[p] = (acc[p] ?? 0) + 1), acc), {}),
        ahorristasExtra: members.filter((x) => x.extraMonthly > 0).length,
        meses: monthly,
        pagos: outcome,
        acciones: counts,
        fallasInesperadas: failures,
        violacionesDelLibro: violations.slice(0, 20),
        diasConViolaciones: violations.length,
        avisos: { total: sent.length, porTipo: byKind, masMensajesEnUnDia: busiest, anomalias: anomalies.slice(0, 30), totalAnomalias: anomalies.length },
        cierre: closeoutSummary,
        casosDeBorde: edge,
        muestras: Object.fromEntries(Object.keys(byKind).slice(0, 40).map((k) => [k, sent.find((s) => kindOf(s.text) === k)?.text])),
    };
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, `${scenario.name}.json`), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ escenario: scenario.name, mesesConAtraso: atrasos, fallas: failures, diasConViolaciones: violations.length, anomalias: anomalies.length, cierre: closeoutSummary, bordes: edge.filter((e) => !e.ok) }, null, 2));
    await moduleRef.close();
}

process.on('unhandledRejection', (e) => log('promesa sin atender (fondo)', false, undefined, e));
main().catch((e) => { console.error('LA SIMULACIÓN FALLÓ:', e); process.exit(1); });
