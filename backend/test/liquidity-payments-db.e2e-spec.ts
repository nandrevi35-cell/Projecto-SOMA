import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { GroupsService } from '../src/groups/groups.service';
import { rowsOf } from '../src/capital/group-cash';
import type { TimeService } from '../src/time/time.service';
import type { ChargesService } from '../src/charges/charges.service';

// Pago sobre el total de una persona en Detalle de Capital: se reparte del egreso más antiguo
// al más nuevo, cada abono queda en liquidity_movement_payments y nunca se paga de más.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Pago repartido de egresos (Postgres real)', () => {
    const db = new DatabaseService();
    const groups = new GroupsService(db, {} as unknown as TimeService, {} as unknown as ChargesService);
    let groupId: string;
    let otherGroupId: string;
    const ids: Record<string, string> = {};

    const movement = async (group: string, amount: number, paid: number, date: string, type = 'out') => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO liquidity_movements (group_id, type, amount, paid_amount, description, period, date)
         VALUES ($1, $2, $3, $4, 'Mami', $5, $6) RETURNING id`,
        [group, type, amount, paid, date.slice(0, 7), date],
    ))[0].id;
    const state = async () => rowsOf<{ id: string; paid_amount: string; payments: string }>(await db.query(
        `SELECT m.id, m.paid_amount, COALESCE((SELECT SUM(amount) FROM liquidity_movement_payments p WHERE p.movement_id = m.id), 0) AS payments
         FROM liquidity_movements m WHERE m.group_id = $1`, [groupId],
    ));

    beforeAll(async () => {
        await db.onModuleInit();
        const group = async () => rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year) VALUES ($1, $1, 2026) RETURNING id`, [`liq-${randomUUID().slice(0, 8)}`],
        ))[0].id;
        groupId = await group();
        otherGroupId = await group();
        ids.oct = await movement(groupId, 100, 0, '2026-10-27T20:08:00Z');
        ids.nov = await movement(groupId, 10, 0, '2026-11-24T14:58:00Z');
        ids.dic = await movement(groupId, 40, 0, '2026-12-01T19:34:00Z');
        ids.paid = await movement(groupId, 10, 10, '2026-12-01T19:34:00Z');
        ids.income = await movement(groupId, 25, 0, '2026-12-01T19:34:00Z', 'in');
        ids.foreign = await movement(otherGroupId, 10, 0, '2026-12-01T19:34:00Z');
    });
    afterAll(async () => { await db.getPool().end(); });

    const person = () => [ids.oct, ids.nov, ids.dic, ids.paid];

    it('rechaza un egreso de otro grupo, un ingreso o un monto mayor a lo que se debe', async () => {
        await expect(groups.payLiquidityMovements(groupId, [ids.oct, ids.foreign], 5)).rejects.toThrow('otro grupo');
        await expect(groups.payLiquidityMovements(groupId, [ids.oct, ids.income], 5)).rejects.toThrow('Solo se pagan egresos');
        await expect(groups.payLiquidityMovements(groupId, person(), 150.01)).rejects.toThrow('se deben $150.00');
        expect((await state()).every((r) => Number(r.payments) === 0)).toBe(true);
    });

    it('un pago de 50 abona el egreso más antiguo y queda registrado con su fecha', async () => {
        const result = await groups.payLiquidityMovements(groupId, person(), 50);
        expect(result).toMatchObject({ applied: 50, pendingBefore: 150, shares: [{ id: ids.oct, amount: 50, remaining: 50 }] });
        const byId = new Map((await state()).map((r) => [r.id, r]));
        expect(Number(byId.get(ids.oct)!.paid_amount)).toBe(50);
        expect(Number(byId.get(ids.oct)!.payments)).toBe(50);
        expect(Number(byId.get(ids.nov)!.paid_amount)).toBe(0);
    });

    it('lo que sobra de una deuda pasa a la siguiente, y sin monto se paga el resto', async () => {
        await groups.payLiquidityMovements(groupId, person(), 55);
        let byId = new Map((await state()).map((r) => [r.id, r]));
        expect([byId.get(ids.oct)!.paid_amount, byId.get(ids.nov)!.paid_amount].map(Number)).toEqual([100, 5]);

        const rest = await groups.payLiquidityMovements(groupId, person());
        expect(rest.applied).toBe(45);
        byId = new Map((await state()).map((r) => [r.id, r]));
        for (const id of [ids.oct, ids.nov, ids.dic, ids.paid]) {
            const row = byId.get(id)!;
            expect(Number(row.paid_amount)).toBe(Number(row.payments) + (id === ids.paid ? 10 : 0));
        }
        expect(Number(byId.get(ids.dic)!.paid_amount)).toBe(40);
        await expect(groups.payLiquidityMovements(groupId, person())).rejects.toThrow('ya están pagados');
    });
});
