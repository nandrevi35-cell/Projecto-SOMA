import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { fromCents, toCents } from '../common/money';
import {
    CAPITAL_BUCKETS,
    CapitalBucket,
    FundingBucket,
    FundingPlan,
    FundingRow,
    capitalTargetsFromConfig,
    planCapitalFunding,
    usesCapitalBooks,
} from './capital-funding';
import {
    BucketBalance,
    CapitalBooks,
    ContributionRow,
    VentureInput,
    computeCapitalBooks,
    freeByBucket,
    negativeBuckets,
    ventureReturns,
} from './capital-books';
import { Queryable, loadGroupCash, rowsOf } from './group-cash';
import { adminFeeAdvancesByUser } from './admin-fee-advances';
import { fullNameSql } from '../common/member-name';

interface VentureLabelRow { kind: 'loan' | 'activity'; id: string; created_at: string | Date | null; user_id?: string | null; name: string | null }

export type VentureRef = { loanId: string; activityId?: undefined } | { activityId: string; loanId?: undefined };

const cents = (value: unknown): number => toCents(Number(value || 0)) || 0;

const balanceToMoney = (b: BucketBalance) => ({
    contributed: fromCents(b.contributed),
    funded: fromCents(b.funded),
    capitalReturned: fromCents(b.capitalReturned),
    earned: fromCents(b.earned),
    free: fromCents(b.free),
    lent: fromCents(b.lent),
});

const BUCKET_LABEL: Record<FundingBucket, string> = { fee: 'Cuota', agasajo: 'Agasajo', extra: 'Ahorro extra', soma: 'Fondo SOMA' };

/**
 * Bolsas de capital de un grupo (docs/ahorro-extra.md). Lee los hechos registrados y llama a
 * las funciones puras de capital-books.ts / capital-funding.ts. El único dato que escribe son
 * los capital_fundings de un préstamo o actividad nuevos, dentro de la transacción que los
 * crea y bajo el lock de capital del grupo.
 */
@Injectable()
export class CapitalBooksService {
    constructor(private readonly db: DatabaseService) { }

    /**
     * Serializa todo lo que cambia el dinero libre de las bolsas de un grupo y depende de él:
     * financiar un préstamo/actividad, registrar un depósito, entregar un retiro, borrar un
     * comprobante de depósito. Se libera con la transacción.
     */
    async lockGroup(client: PoolClient, groupId: string): Promise<void> {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`capital:${groupId}`]);
    }

    async loadBooks(q: Queryable, groupId: string): Promise<CapitalBooks> {
        const { contributions, ventures } = await this.loadBookInputs(q, groupId);
        return computeCapitalBooks(contributions, ventures);
    }

    /**
     * Los hechos con los que se calculan las bolsas (aportes y préstamos/actividades con su
     * financiamiento y lo cobrado). Expuesto para proyectarlas (sugerencias de préstamo,
     * docs/sugerencias-de-prestamo.md) con la misma fórmula, sumando lo que falta cobrar.
     */
    async loadBookInputs(q: Queryable, groupId: string): Promise<{ contributions: ContributionRow[]; ventures: VentureInput[] }> {
        const [contribRes, deliveriesRes, fundingsRes, loansRes, activitiesRes] = await Promise.all([
            q.query(
                `SELECT c.user_id, c.type,
                        SUM(COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0) - COALESCE(o.given, 0))::text AS net
                 FROM charges c
                 LEFT JOIN (SELECT from_charge_id, SUM(amount) AS given FROM internal_transfers
                            WHERE group_id = $1 GROUP BY 1) o ON o.from_charge_id = c.id
                 WHERE c.group_id = $1 AND c.type IN ('fee', 'agasajo', 'extra_savings')
                 GROUP BY 1, 2`,
                [groupId],
            ),
            q.query(
                `SELECT user_id, SUM(amount)::text AS total FROM extra_savings_withdrawal_deliveries
                 WHERE group_id = $1 GROUP BY 1`,
                [groupId],
            ),
            q.query(
                `SELECT loan_id, activity_id, user_id, bucket, amount::text AS amount
                 FROM capital_fundings WHERE group_id = $1`,
                [groupId],
            ),
            // Lo cobrado de cada préstamo financiado: base pagada (sin multa, que va al Fondo
            // SOMA) de sus cuotas de capital e interés. paid_amount ya incluye comprobantes y
            // traspasos internos (invariante del libro).
            q.query(
                `SELECT l.id, l.amount::text AS principal,
                        COALESCE(SUM(COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0)) FILTER (WHERE c.type = 'loan_capital'), 0)::text AS capital,
                        COALESCE(SUM(COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0)) FILTER (WHERE c.type = 'loan_interest'), 0)::text AS interest
                 FROM loans l
                 LEFT JOIN charges c ON c.loan_id = l.id
                 WHERE l.group_id = $1 AND EXISTS (SELECT 1 FROM capital_fundings f WHERE f.loan_id = l.id)
                 GROUP BY l.id`,
                [groupId],
            ),
            q.query(
                `SELECT ea.id, ea.investment_cost::text AS principal,
                        (COALESCE((SELECT SUM(COALESCE(c.paid_amount, 0) - COALESCE(c.fine_amount, 0))
                                   FROM charges c WHERE c.activity_id = ea.id AND c.type = 'extra_activity'), 0)
                         + COALESCE((SELECT SUM(s.amount) FROM extra_activity_sales s
                                     WHERE s.activity_id = ea.id AND s.reversed_at IS NULL), 0))::text AS collected
                 FROM extra_activities ea
                 WHERE ea.group_id = $1 AND EXISTS (SELECT 1 FROM capital_fundings f WHERE f.activity_id = ea.id)`,
                [groupId],
            ),
        ]);

        const contributions: ContributionRow[] = [];
        for (const row of rowsOf<{ user_id: string; type: 'fee' | 'agasajo' | 'extra_savings'; net: string }>(contribRes)) {
            const bucket: CapitalBucket = row.type === 'extra_savings' ? 'extra' : row.type;
            contributions.push({ userId: row.user_id, bucket, cents: cents(row.net) });
        }
        for (const row of rowsOf<{ user_id: string; total: string }>(deliveriesRes)) {
            contributions.push({ userId: row.user_id, bucket: 'extra', cents: -cents(row.total) });
        }
        // Gestión cubierta con el ahorro y todavía no pagada (docs/pago-de-gestion.md): ese dinero
        // ya salió hacia la administración, así que no está en la bolsa hasta que el socio la pague.
        for (const [userId, advance] of await adminFeeAdvancesByUser(q, groupId)) {
            if (advance.fee) contributions.push({ userId, bucket: 'fee', cents: -cents(advance.fee) });
            if (advance.agasajo) contributions.push({ userId, bucket: 'agasajo', cents: -cents(advance.agasajo) });
        }

        const fundingsByVenture = new Map<string, FundingRow[]>();
        for (const row of rowsOf<{ loan_id: string | null; activity_id: string | null; user_id: string | null; bucket: FundingBucket; amount: string }>(fundingsRes)) {
            const key = row.loan_id ? `loan:${row.loan_id}` : `activity:${row.activity_id}`;
            const list = fundingsByVenture.get(key) ?? [];
            list.push({ userId: row.user_id ?? null, bucket: row.bucket, cents: cents(row.amount) });
            fundingsByVenture.set(key, list);
        }
        const ventures: VentureInput[] = [];
        for (const row of rowsOf<{ id: string; principal: string; capital: string; interest: string }>(loansRes)) {
            const principalCents = cents(row.principal);
            const r = ventureReturns('loan', principalCents, { capitalCents: cents(row.capital), interestCents: cents(row.interest) });
            ventures.push({ kind: 'loan', id: row.id, principalCents, fundings: fundingsByVenture.get(`loan:${row.id}`) ?? [], capitalReturnedCents: r.capitalCents, interestReturnedCents: r.interestCents });
        }
        for (const row of rowsOf<{ id: string; principal: string; collected: string }>(activitiesRes)) {
            const principalCents = cents(row.principal);
            const r = ventureReturns('activity', principalCents, { totalCents: cents(row.collected) });
            ventures.push({ kind: 'activity', id: row.id, principalCents, fundings: fundingsByVenture.get(`activity:${row.id}`) ?? [], capitalReturnedCents: r.capitalCents, interestReturnedCents: r.interestCents });
        }
        return { contributions, ventures };
    }

    /** Socios con un retiro de ahorro extra abierto: su extra no financia préstamos nuevos. */
    async usersWithOpenWithdrawal(q: Queryable, groupId: string): Promise<string[]> {
        const res = await q.query(
            `SELECT DISTINCT user_id FROM extra_savings_withdrawals
             WHERE group_id = $1 AND status IN ('pending', 'approved')`,
            [groupId],
        );
        return rowsOf<{ user_id: string }>(res).map((row) => row.user_id);
    }

    /**
     * Financia un préstamo o actividad recién insertado (misma transacción) y guarda sus
     * capital_fundings. Devuelve null si el grupo no lleva bolsas (opción del grupo apagada) o el monto es 0.
     */
    async fundVentureWithClient(
        client: PoolClient,
        input: { groupId: string; capitalBooks: boolean; modulesConfig: unknown; amount: number } & VentureRef,
    ): Promise<FundingPlan | null> {
        if (!usesCapitalBooks(input.capitalBooks)) return null;
        const amountCents = toCents(input.amount);
        if (!(amountCents > 0)) return null;
        await this.lockGroup(client, input.groupId);
        const books = await this.loadBooks(client, input.groupId);
        const excluded = await this.usersWithOpenWithdrawal(client, input.groupId);
        const plan = planCapitalFunding(amountCents, freeByBucket(books), capitalTargetsFromConfig(input.modulesConfig), excluded);
        for (const row of plan.rows) {
            await client.query(
                `INSERT INTO capital_fundings (group_id, loan_id, activity_id, user_id, bucket, amount)
                 VALUES ($1, $2, $3, $4, $5, $6)`,
                [input.groupId, input.loanId ?? null, input.activityId ?? null, row.userId, row.bucket, fromCents(row.cents).toFixed(2)],
            );
        }
        return plan;
    }

    private async group(groupId: string) {
        const res = await this.db.query('SELECT id, name, cycle_year, capital_books, modules_config FROM savings_groups WHERE id = $1', [groupId]);
        const [group] = rowsOf<{ id: string; name: string; cycle_year: number; capital_books: boolean; modules_config: unknown }>(res);
        if (!group) throw new NotFoundException('Grupo no encontrado');
        return group;
    }

    /** Vista previa (sin escribir nada) de cómo se financiaría hoy un monto. */
    async previewFunding(groupId: string, amount: number) {
        const group = await this.group(groupId);
        if (!usesCapitalBooks(group.capital_books)) {
            return { enabled: false as const, amount, rows: [], byBucket: null };
        }
        const amountCents = toCents(amount);
        if (!(amountCents > 0)) throw new BadRequestException('Monto inválido');
        const [books, excluded, names] = await Promise.all([
            this.loadBooks(this.db, groupId),
            this.usersWithOpenWithdrawal(this.db, groupId),
            this.memberNames(groupId),
        ]);
        const plan = planCapitalFunding(amountCents, freeByBucket(books), capitalTargetsFromConfig(group.modules_config), excluded);
        return {
            enabled: true as const,
            amount: fromCents(amountCents),
            byBucket: Object.fromEntries(Object.entries(plan.byBucket).map(([k, v]) => [k, fromCents(v)])),
            percents: Object.fromEntries(Object.entries(plan.byBucket).map(([k, v]) => [k, Math.round((v / amountCents) * 10000) / 100])),
            rows: plan.rows.map((row) => ({
                userId: row.userId,
                name: row.userId ? names.get(row.userId) ?? 'Socio' : 'Fondo SOMA',
                bucket: row.bucket,
                bucketLabel: BUCKET_LABEL[row.bucket],
                amount: fromCents(row.cents),
            })),
            excludedFromExtra: excluded,
        };
    }

    private async memberNames(groupId: string): Promise<Map<string, string>> {
        const res = await this.db.query(
            `SELECT u.id, ${fullNameSql('u')} AS name
             FROM users u
             WHERE u.id IN (SELECT user_id FROM group_members WHERE group_id = $1
                            UNION SELECT user_id FROM capital_fundings WHERE group_id = $1 AND user_id IS NOT NULL)`,
            [groupId],
        );
        return new Map(rowsOf<{ id: string; name: string | null }>(res).map((row) => [row.id, row.name || 'Socio']));
    }

    /** Bolsas de todos los socios + Fondo SOMA (panel de administración). */
    async getGroupBooks(groupId: string) {
        const group = await this.group(groupId);
        const targets = capitalTargetsFromConfig(group.modules_config);
        if (!usesCapitalBooks(group.capital_books)) {
            return { enabled: false as const, cycleYear: Number(group.cycle_year), targets };
        }
        const [books, cash, membersRes, names, excluded, labelsRes, closedRes] = await Promise.all([
            this.loadBooks(this.db, groupId),
            loadGroupCash(this.db, groupId),
            this.db.query(
                `SELECT gm.user_id, gm.status, u.first_name, u.second_name
                 FROM group_members gm JOIN users u ON u.id = gm.user_id
                 WHERE gm.group_id = $1`,
                [groupId],
            ),
            this.memberNames(groupId),
            this.usersWithOpenWithdrawal(this.db, groupId),
            this.db.query(
                `SELECT 'loan' AS kind, l.id, l.created_at, l.user_id, NULL::text AS name FROM loans l
                   WHERE l.group_id = $1 AND EXISTS (SELECT 1 FROM capital_fundings f WHERE f.loan_id = l.id)
                 UNION ALL
                 SELECT 'activity', ea.id, ea.created_at, NULL, ea.name FROM extra_activities ea
                   WHERE ea.group_id = $1 AND EXISTS (SELECT 1 FROM capital_fundings f WHERE f.activity_id = ea.id)`,
                [groupId],
            ),
            this.db.query(
                `SELECT 1 FROM annual_closeouts WHERE group_id = $1 AND year = $2 AND status = 'frozen'`,
                [groupId, Number(group.cycle_year)],
            ),
        ]);

        const totals: Record<CapitalBucket, BucketBalance> = Object.fromEntries(
            CAPITAL_BUCKETS.map((b) => [b, { contributed: 0, funded: 0, capitalReturned: 0, earned: 0, free: 0, lent: 0 }]),
        ) as Record<CapitalBucket, BucketBalance>;
        let membersFree = 0;
        for (const buckets of Object.values(books.members)) {
            for (const bucket of CAPITAL_BUCKETS) {
                for (const key of Object.keys(totals[bucket]) as Array<keyof BucketBalance>) totals[bucket][key] += buckets[bucket][key];
                membersFree += buckets[bucket].free;
            }
        }
        // Con el cierre aprobado, las entregas sacan de caja el dinero de las bolsas, que los
        // libros siguen mostrando como libre: el Fondo SOMA se mide como antes de entregar.
        const cycleClosed = closedRes.rows.length > 0;
        const cashCents = toCents(cash.cash) + (cycleClosed ? toCents(cash.closeoutPayouts) : 0);
        const memberRows = rowsOf<{ user_id: string; status: string | null }>(membersRes);
        const statusById = new Map(memberRows.map((row) => [row.user_id, row.status]));
        const userIds = new Set([...memberRows.map((row) => row.user_id), ...Object.keys(books.members)]);
        const empty = { contributed: 0, funded: 0, capitalReturned: 0, earned: 0, free: 0, lent: 0 };
        const labels = new Map(rowsOf<VentureLabelRow>(labelsRes).map((row) => [`${row.kind}:${row.id}`, row]));

        return {
            enabled: true as const,
            cycleYear: Number(group.cycle_year),
            targets,
            cash: fromCents(cashCents),
            cycleClosed,
            somaFund: {
                // Todo el efectivo que no es de ninguna bolsa: multas, ganancias de actividades
                // sin costo, movimientos, y lo que el Fondo puso/recuperó como último recurso.
                free: fromCents(cashCents - membersFree),
                lent: fromCents(books.somaVentures.lent),
                earned: fromCents(books.somaVentures.earned),
            },
            totals: Object.fromEntries(CAPITAL_BUCKETS.map((b) => [b, balanceToMoney(totals[b])])),
            members: [...userIds].map((userId) => {
                const buckets = books.members[userId] ?? { fee: empty, agasajo: empty, extra: empty };
                return {
                    userId,
                    name: names.get(userId) ?? 'Socio',
                    status: statusById.get(userId) ?? null,
                    openWithdrawal: excluded.includes(userId),
                    buckets: Object.fromEntries(CAPITAL_BUCKETS.map((b) => [b, balanceToMoney(buckets[b])])),
                };
            }).sort((a, b) => a.name.localeCompare(b.name, 'es')),
            ventures: books.ventures.map((v) => {
                const label = labels.get(`${v.kind}:${v.id}`);
                return {
                    kind: v.kind,
                    id: v.id,
                    date: label?.created_at ?? null,
                    title: v.kind === 'activity' ? label?.name ?? 'Actividad' : `Préstamo a ${names.get(label?.user_id ?? '') ?? 'socio'}`,
                    principal: fromCents(v.principalCents),
                    capitalReturned: fromCents(v.capitalReturnedCents),
                    earned: fromCents(v.interestReturnedCents),
                    byBucket: Object.fromEntries((['fee', 'agasajo', 'extra', 'soma'] as FundingBucket[]).map((b) => [
                        b, fromCents(v.shares.filter((s) => s.bucket === b).reduce((sum, s) => sum + s.funded, 0)),
                    ])),
                };
            }).sort((a, b) => String(b.date).localeCompare(String(a.date))),
            warnings: negativeBuckets(books).map((n) => ({
                userId: n.userId,
                name: names.get(n.userId) ?? 'Socio',
                bucket: n.bucket,
                free: fromCents(n.free),
            })),
        };
    }

    /** Nombre corto de cada préstamo o actividad con financiamiento ("loan:<id>" → "Préstamo a Ana"). */
    async ventureTitles(groupId: string): Promise<Map<string, string>> {
        const [names, labelsRes] = await Promise.all([
            this.memberNames(groupId),
            this.db.query(
                `SELECT 'loan' AS kind, l.id, l.created_at, l.user_id, NULL::text AS name FROM loans l
                   WHERE l.group_id = $1 AND EXISTS (SELECT 1 FROM capital_fundings f WHERE f.loan_id = l.id)
                 UNION ALL
                 SELECT 'activity', ea.id, ea.created_at, NULL, ea.name FROM extra_activities ea
                   WHERE ea.group_id = $1 AND EXISTS (SELECT 1 FROM capital_fundings f WHERE f.activity_id = ea.id)`,
                [groupId],
            ),
        ]);
        return new Map(rowsOf<VentureLabelRow>(labelsRes).map((row) => [
            `${row.kind}:${row.id}`,
            row.kind === 'activity' ? row.name ?? 'Actividad' : `Préstamo a ${names.get(row.user_id ?? '') ?? 'socio'}`,
        ]));
    }

    /** Financiadores de un préstamo o actividad (admin). */
    async getVentureFundings(ref: VentureRef) {
        const ventureRes = ref.loanId
            ? await this.db.query('SELECT group_id FROM loans WHERE id = $1', [ref.loanId])
            : await this.db.query('SELECT group_id FROM extra_activities WHERE id = $1', [ref.activityId]);
        const [venture0] = rowsOf<{ group_id: string }>(ventureRes);
        if (!venture0) throw new NotFoundException(ref.loanId ? 'Préstamo no encontrado' : 'Actividad no encontrada');
        const groupId = venture0.group_id;
        const [books, names] = await Promise.all([this.loadBooks(this.db, groupId), this.memberNames(groupId)]);
        const venture = books.ventures.find((v) => v.id === (ref.loanId ?? ref.activityId) && v.kind === (ref.loanId ? 'loan' : 'activity'));
        if (!venture) return { funded: false as const, shares: [] as Array<{ userId: string | null; name: string; bucket: FundingBucket; bucketLabel: string; funded: number; percent: number; capitalReturned: number; earned: number }> };
        return {
            funded: true,
            principal: fromCents(venture.principalCents),
            capitalReturned: fromCents(venture.capitalReturnedCents),
            earned: fromCents(venture.interestReturnedCents),
            shares: venture.shares.map((s) => ({
                userId: s.userId,
                name: s.userId ? names.get(s.userId) ?? 'Socio' : 'Fondo SOMA',
                bucket: s.bucket,
                bucketLabel: BUCKET_LABEL[s.bucket],
                funded: fromCents(s.funded),
                percent: venture.principalCents > 0 ? Math.round((s.funded / venture.principalCents) * 10000) / 100 : 0,
                capitalReturned: fromCents(s.capitalReturned),
                earned: fromCents(s.earned),
            })),
        };
    }

    /**
     * Bolsas de un socio y en qué trabaja su dinero (panel del socio). Nunca expone el nombre
     * de quien recibió un préstamo: solo fecha, monto y su parte.
     */
    async getMemberBooks(groupId: string, userId: string) {
        const membership = await this.db.query('SELECT status FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, userId]);
        if (!membership.rows.length) throw new ForbiddenException('No perteneces a este grupo');
        const group = await this.group(groupId);
        if (!usesCapitalBooks(group.capital_books)) return { enabled: false as const };
        const [books, labelsRes] = await Promise.all([
            this.loadBooks(this.db, groupId),
            this.db.query(
                `SELECT 'loan' AS kind, l.id, l.created_at, NULL::text AS name FROM loans l WHERE l.group_id = $1
                 UNION ALL
                 SELECT 'activity', ea.id, ea.created_at, ea.name FROM extra_activities ea WHERE ea.group_id = $1`,
                [groupId],
            ),
        ]);
        const labels = new Map(rowsOf<VentureLabelRow>(labelsRes).map((row) => [`${row.kind}:${row.id}`, row]));
        const empty = { contributed: 0, funded: 0, capitalReturned: 0, earned: 0, free: 0, lent: 0 };
        const buckets = books.members[userId] ?? { fee: empty, agasajo: empty, extra: empty };
        const ventures = books.ventures.flatMap((v) => {
            const mine = v.shares.filter((s) => s.userId === userId);
            if (!mine.length) return [];
            const label = labels.get(`${v.kind}:${v.id}`);
            const funded = mine.reduce((sum, s) => sum + s.funded, 0);
            return [{
                kind: v.kind,
                date: label?.created_at ?? null,
                title: v.kind === 'activity' ? label?.name ?? 'Actividad' : 'Préstamo a un socio',
                principal: fromCents(v.principalCents),
                myFunded: fromCents(funded),
                myPercent: v.principalCents > 0 ? Math.round((funded / v.principalCents) * 10000) / 100 : 0,
                myCapitalReturned: fromCents(mine.reduce((sum, s) => sum + s.capitalReturned, 0)),
                myEarned: fromCents(mine.reduce((sum, s) => sum + s.earned, 0)),
                byBucket: Object.fromEntries(mine.map((s) => [s.bucket, fromCents(s.funded)])),
                finished: v.capitalReturnedCents >= v.principalCents,
            }];
        }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
        return {
            enabled: true as const,
            cycleYear: Number(group.cycle_year),
            buckets: Object.fromEntries(CAPITAL_BUCKETS.map((b) => [b, balanceToMoney(buckets[b])])),
            ventures,
        };
    }

    /** Bolsas con saldo libre negativo en todos los grupos con bolsas (verificación nocturna). */
    async listNegativeBuckets(): Promise<Array<{ groupId: string; userId: string; bucket: CapitalBucket; free: number }>> {
        const groups = await this.db.query('SELECT id FROM savings_groups WHERE capital_books', []);
        const out: Array<{ groupId: string; userId: string; bucket: CapitalBucket; free: number }> = [];
        for (const { id } of rowsOf<{ id: string }>(groups)) {
            for (const n of negativeBuckets(await this.loadBooks(this.db, id))) out.push({ groupId: id, ...n });
        }
        return out;
    }

    /** Dinero libre de ahorro extra de un socio, en centavos (para retiros y borrar depósitos). */
    async freeExtraCents(q: Queryable, groupId: string, userId: string): Promise<number> {
        const books = await this.loadBooks(q, groupId);
        return books.members[userId]?.extra.free ?? 0;
    }
}
