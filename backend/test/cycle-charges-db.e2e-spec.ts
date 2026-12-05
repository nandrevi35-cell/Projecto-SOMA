import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { GroupsService } from '../src/groups/groups.service';
import { rowsOf } from '../src/capital/group-cash';
import type { TimeService } from '../src/time/time.service';
import type { ChargesService } from '../src/charges/charges.service';

// «Crear valores del año»: cuota, gestión y agasajo en un solo paso, cada concepto con sus
// meses y cada socio con sus conceptos. Lo que ya existe se salta; nadie queda duplicado.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Crear valores del año (Postgres real)', () => {
    const db = new DatabaseService();
    const groups = new GroupsService(db, {} as unknown as TimeService, {} as unknown as ChargesService);
    const suffix = randomUUID().slice(0, 6);
    const year = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `2027-${String(from + i).padStart(2, '0')}`);
    const all: ('fee' | 'adminFee' | 'agasajo')[] = ['fee', 'adminFee', 'agasajo'];
    let groupId: string;
    let ana: string;
    let beto: string;
    let soma: string;
    let dora: string;

    const user = async (name: string, isSoma = false) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono, is_soma)
         VALUES ($1, 'Prueba', $2, $3, 'x', true, $4, $5) RETURNING id`,
        [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name}-${suffix}@test.local`, isSoma ? null : `09${String(Math.floor(1e7 + Math.random() * 9e7))}`, isSoma]))[0].id;
    const chargesOf = async (userId: string) => rowsOf<{ type: string; period: string; amount: string; due_date: Date }>(await db.query(
        'SELECT type, period, amount, due_date FROM charges WHERE group_id = $1 AND user_id = $2 ORDER BY period, type', [groupId, userId]));
    const count = (rows: { type: string }[], type: string) => rows.filter((r) => r.type === type).length;

    beforeAll(async () => {
        await db.onModuleInit();
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config, capital_books) VALUES ($1, $2, 2027, $3, true) RETURNING id`,
            [`Grupo ${suffix}`, `g-${suffix}`, JSON.stringify({
                fees: { enabled: true, amount: '20', paymentDayOfMonth: '12', skipDecember: true },
                adminFee: { enabled: true, amount: '0.5', paymentDayOfMonth: '12' },
                agasajo: { enabled: true, amount: '20', months: '4', paymentDayOfMonth: '12' },
            })]))[0].id;
        ana = await user('Ana');
        beto = await user('Beto');
        dora = await user('Dora');
        // Solo puede haber una cuenta SOMA: se reutiliza si otra prueba ya la creó.
        soma = rowsOf<{ id: string }>(await db.query('SELECT id FROM users WHERE is_soma LIMIT 1'))[0]?.id ?? await user('SOMA', true);
        await groups.addMembers(groupId, [ana, beto, dora]);
        // SOMA entra con su responsable (Ana), como en la app.
        await db.query(
            `INSERT INTO group_members (group_id, user_id, family_head_id, notification_mode) VALUES ($1, $2, $3, 'head_only')`,
            [groupId, soma, ana]);
        await db.query(`UPDATE group_members SET status = 'suspended' WHERE group_id = $1 AND user_id = $2`, [groupId, dora]);
    });
    afterAll(async () => { await db.getPool().end(); });

    it('crea el año completo: 11 cuotas, 12 gestiones y un agasajo que vence el 12 de abril', async () => {
        const result = await groups.createCycleCharges(groupId, {
            feeMonths: year(1, 11), adminFeeMonths: year(1, 12), agasajo: true,
            members: [{ userId: ana, types: all }, { userId: beto, types: ['fee', 'adminFee'] }, { userId: soma, types: all }],
        });
        // Ana 24, Beto 23 (sin agasajo), SOMA 12 (sin gestión).
        expect(result).toMatchObject({ created: 59, existing: 0, inactive: 0, byType: { fee: 33, adminFee: 24, agasajo: 2 } });
        const anas = await chargesOf(ana);
        expect([count(anas, 'fee'), count(anas, 'adminFee'), count(anas, 'agasajo')]).toEqual([11, 12, 1]);
        const agasajo = anas.find((c) => c.type === 'agasajo')!;
        expect(agasajo.period).toBe('2027-01');
        expect(new Date(agasajo.due_date).getTime()).toBe(new Date(Date.UTC(2027, 3, 13, 5) - 1).getTime());
        const march = anas.find((c) => c.type === 'fee' && c.period === '2027-03')!;
        expect(new Date(march.due_date).getTime()).toBe(new Date(Date.UTC(2027, 2, 13, 5) - 1).getTime());
        expect(count(await chargesOf(soma), 'adminFee')).toBe(0);
    });

    it('repetirlo no duplica: lo que ya existe se cuenta aparte', async () => {
        const result = await groups.createCycleCharges(groupId, {
            feeMonths: year(1, 11), adminFeeMonths: [], agasajo: true,
            members: [{ userId: ana, types: all }, { userId: beto, types: all }],
        });
        // Solo el agasajo de Beto es nuevo.
        expect(result).toMatchObject({ created: 1, existing: 23, byType: { fee: 0, adminFee: 0, agasajo: 1 } });
    });

    it('un socio suspendido no recibe nada, y un socio de otro grupo se rechaza', async () => {
        const result = await groups.createCycleCharges(groupId, {
            feeMonths: ['2027-01'], adminFeeMonths: [], agasajo: false,
            members: [{ userId: ana, types: all }, { userId: dora, types: all }],
        });
        expect(result).toMatchObject({ created: 0, existing: 1, inactive: 1 });
        expect(await chargesOf(dora)).toHaveLength(0);
        const outsider = await user('Eva');
        await expect(groups.createCycleCharges(groupId, {
            feeMonths: ['2027-01'], adminFeeMonths: [], agasajo: false, members: [{ userId: outsider, types: all }],
        })).rejects.toThrow('pertenecer al grupo');
    });
});
