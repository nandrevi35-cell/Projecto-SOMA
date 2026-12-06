import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { GroupsService } from '../src/groups/groups.service';
import { GroupWelcomeService } from '../src/charges/group-welcome.service';
import { rowsOf } from '../src/capital/group-cash';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';
import type { TimeService } from '../src/time/time.service';
import type { ChargesService } from '../src/charges/charges.service';

// Arranque del ciclo (docs/arranque-ciclo-2027.md): un socio que entra tarde recibe las
// cuotas que tienen los demás (menos las que se le quiten) y la bienvenida sale una sola vez.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Cuotas del socio nuevo y bienvenida (Postgres real)', () => {
    const db = new DatabaseService();
    // Una sola lista con el orden real de la cola: texto y PDF de cada socio, uno tras otro.
    const sends: { phone: string; kind: 'text' | 'pdf'; text: string; fileName?: string }[] = [];
    const enqueue = jest.fn((phone: string, text: string) => { sends.push({ phone, kind: 'text', text }); return Promise.resolve(true); });
    const enqueueMedia = jest.fn((phone: string, text: string, media: { fileName: string }) => {
        sends.push({ phone, kind: 'pdf', text, fileName: media.fileName });
        return Promise.resolve(true);
    });
    const queue = { enqueue, enqueueMedia } as unknown as NotificationQueueService;
    const groups = new GroupsService(db, {} as unknown as TimeService, {} as unknown as ChargesService);
    const welcome = new GroupWelcomeService(db, queue);
    const suffix = randomUUID().slice(0, 6);
    const JAN_1 = new Date('2027-01-01T14:00:00Z'); // 9:00 en Ecuador
    let groupId: string;
    let ana: string;
    let beto: string;
    let carla: string;
    const phones: Record<string, string> = {};

    const user = async (name: string) => {
        const phone = `09${String(Math.floor(1e7 + Math.random() * 9e7))}`;
        const id = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
             VALUES ($1, 'Prueba', $2, $3, 'x', true, $4) RETURNING id`,
            [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name}-${suffix}@test.local`, phone]))[0].id;
        phones[id] = phone;
        return id;
    };
    const chargesOf = async (userId: string) => rowsOf<{ type: string; period: string; amount: string; due_date: Date }>(await db.query(
        'SELECT type, period, amount, due_date FROM charges WHERE group_id = $1 AND user_id = $2 ORDER BY period, type', [groupId, userId]));

    beforeAll(async () => {
        await db.onModuleInit();
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config, capital_books) VALUES ($1, $2, 2027, $3, true) RETURNING id`,
            [`Grupo ${suffix}`, `g-${suffix}`, JSON.stringify({
                fees: { enabled: true, amount: '20', paymentDayOfMonth: '15', skipDecember: true, fineType: 'none' },
                adminFee: { enabled: true, amount: '0.5', paymentDayOfMonth: '15' },
                agasajo: { enabled: true, amount: '20', months: '4', paymentDayOfMonth: '15', fineType: 'none' },
                extraSavings: { enabled: true, minDeposit: 20 },
            })]))[0].id;
        ana = await user('Ana');
        beto = await user('Beto');
        carla = await user('Carla');
        await groups.addMembers(groupId, [ana, beto]);
        const months = Array.from({ length: 12 }, (_, m) => `2027-${String(m + 1).padStart(2, '0')}`);
        await groups.generateConfiguredFees(groupId, { memberIds: [ana, beto], months });
    });
    afterAll(async () => { await db.getPool().end(); });

    it('a la socia nueva le ofrece lo mismo que tienen los demás', async () => {
        await groups.addMembers(groupId, [carla]);
        const template = await groups.getMemberChargeTemplate(groupId, carla);
        expect(template.member).toMatchObject({ firstName: 'Carla', isSoma: false });
        const count = (type: string) => template.items.filter((i) => i.type === type).length;
        expect([count('fee'), count('adminFee'), count('agasajo')]).toEqual([11, 12, 1]);
        expect(template.items.every((i) => !i.alreadyHas && i.members === 2)).toBe(true);
        const agasajo = template.items.find((i) => i.type === 'agasajo')!;
        expect(agasajo).toMatchObject({ period: '2027-01', amount: 20 });
    });

    it('se le asignan las elegidas (sin agasajo ni la gestión de enero), con el monto y vencimiento de los demás', async () => {
        const template = await groups.getMemberChargeTemplate(groupId, carla);
        const items = template.items
            .filter((i) => i.type !== 'agasajo' && !(i.type === 'adminFee' && i.period === '2027-01'))
            .map(({ type, period }) => ({ type, period }));
        const result = await groups.assignMemberCharges(groupId, carla, items);
        expect(result).toMatchObject({ created: 22, skipped: 0 });
        const own = await chargesOf(carla);
        expect(own).toHaveLength(22);
        expect(own.some((c) => c.type === 'agasajo')).toBe(false);
        const anaFeb = (await chargesOf(ana)).find((c) => c.type === 'fee' && c.period === '2027-02')!;
        const carlaFeb = own.find((c) => c.type === 'fee' && c.period === '2027-02')!;
        expect([carlaFeb.amount, new Date(carlaFeb.due_date).toISOString()]).toEqual([anaFeb.amount, new Date(anaFeb.due_date).toISOString()]);

        // Repetir no duplica, y un cargo que nadie tiene se rechaza.
        expect(await groups.assignMemberCharges(groupId, carla, items.slice(0, 2))).toMatchObject({ created: 0, skipped: 2 });
        await expect(groups.assignMemberCharges(groupId, carla, [{ type: 'fee', period: '2027-12' }])).rejects.toThrow('ningún otro socio');
        const after = await groups.getMemberChargeTemplate(groupId, carla);
        expect(after.items.filter((i) => i.alreadyHas)).toHaveLength(22);
    });

    it('la bienvenida no sale apagada ni antes del 1 de enero', async () => {
        expect(await welcome.sendForGroup(groupId, JAN_1)).toEqual({ sent: 0 });
        await welcome.setEnabled(groupId, true);
        expect(await welcome.sendForGroup(groupId, new Date('2026-12-31T15:00:00Z'))).toEqual({ sent: 0 });
        expect(enqueue).not.toHaveBeenCalled();
        const status = await welcome.getStatus(groupId);
        expect(status).toMatchObject({ enabled: true, sent: 0, waiting: 3, withoutCharges: 0 });
        expect(status.preview).toContain('Bienvenida al grupo');
    });

    it('el PDF se sube, se valida y se puede volver a bajar', async () => {
        await expect(welcome.setDocument(groupId, { fileName: 'x.pdf', contentBase64: Buffer.from('hola').toString('base64') }))
            .rejects.toThrow('no es un PDF');
        const pdf = Buffer.from('%PDF-1.7\n% ficha y reglamento\n');
        expect(await welcome.setDocument(groupId, { fileName: 'SOMA - Ficha y reglamento', contentBase64: pdf.toString('base64') }))
            .toMatchObject({ fileName: 'SOMA - Ficha y reglamento.pdf', size: pdf.length });
        const back = await welcome.getDocument(groupId);
        expect(back.content.equals(pdf)).toBe(true);
        expect((await welcome.getStatus(groupId)).document).toMatchObject({ fileName: 'SOMA - Ficha y reglamento.pdf' });
    });

    it('el 1 de enero sale una vez a cada socio, con lo que tiene por pagar, y el PDF justo después', async () => {
        expect(await welcome.sendForGroup(groupId, JAN_1)).toEqual({ sent: 3 });
        // 2 mensajes por socio, en orden: bienvenida y luego su PDF.
        expect(sends).toHaveLength(6);
        for (let i = 0; i < sends.length; i += 2) {
            expect(sends[i]).toMatchObject({ kind: 'text' });
            expect(sends[i + 1]).toMatchObject({ kind: 'pdf', phone: sends[i].phone, fileName: 'SOMA - Ficha y reglamento.pdf' });
            expect(sends[i + 1].text).toContain('Ficha y reglamento del grupo');
        }
        const toCarla = (enqueue.mock.calls as unknown[][]).find((c) => c[0] === phones[carla])!;
        expect(String(toCarla[1])).toContain('*Para el 15/01/2027:* $20.00');
        expect(String(toCarla[1])).not.toContain('Agasajo');
        const toAna = (enqueue.mock.calls as unknown[][]).find((c) => c[0] === phones[ana])!;
        expect(String(toAna[1])).toContain('*Para el 15/01/2027:* $40.50');
        expect(String(toAna[1])).toContain('• Agasajo: $20.00\nSi no puedes pagar el agasajo en enero, puedes hacerlo en febrero, marzo o, a más tardar, el 15/04/2027.');
        // Con el PDF cargado, el texto no repite los valores del año.
        expect(String(toAna[1])).not.toContain('en el ciclo:');

        expect(await welcome.sendForGroup(groupId, new Date('2027-01-01T15:00:00Z'))).toEqual({ sent: 0 });
        expect(sends).toHaveLength(6); // ni el texto ni el PDF se repiten
        expect((await welcome.getStatus(groupId))).toMatchObject({ sent: 3, waiting: 0 });
        const history = rowsOf<{ section: string }>(await db.query(
            "SELECT section FROM group_configuration_history WHERE group_id = $1", [groupId]));
        expect(history.length).toBeGreaterThan(0);
    });

    it('un socio que entra después la recibe cuando se le asignan sus cuotas', async () => {
        const dani = await user('Dani');
        await groups.addMembers(groupId, [dani]);
        enqueue.mockClear();
        enqueueMedia.mockClear();
        expect(await welcome.sendForGroup(groupId, new Date('2027-01-08T15:00:00Z'))).toEqual({ sent: 0 }); // sin cuotas aún
        const template = await groups.getMemberChargeTemplate(groupId, dani);
        await groups.assignMemberCharges(groupId, dani, template.items.map(({ type, period }) => ({ type, period })));
        expect(await welcome.sendForGroup(groupId, new Date('2027-01-08T15:00:00Z'), dani)).toEqual({ sent: 1 });
        expect(enqueue.mock.calls[0][0]).toBe(phones[dani]);
        expect(enqueueMedia.mock.calls.at(-1)?.[0]).toBe(phones[dani]);
    });

    it('una dependiente que comparte el teléfono de su jefe la recibe en ese número, sin un PDF repetido', async () => {
        const eva = await user('Eva');
        await db.query('UPDATE users SET telefono = $1 WHERE id = $2', [phones[ana], eva]);
        await groups.addMembers(groupId, [eva]);
        await db.query(`UPDATE group_members SET family_head_id = $1, notification_mode = 'head_only' WHERE group_id = $2 AND user_id = $3`, [ana, groupId, eva]);
        const template = await groups.getMemberChargeTemplate(groupId, eva);
        await groups.assignMemberCharges(groupId, eva, template.items.map(({ type, period }) => ({ type, period })));
        enqueue.mockClear();
        enqueueMedia.mockClear();
        expect(await welcome.sendForGroup(groupId, new Date('2027-01-08T15:00:00Z'), eva)).toEqual({ sent: 1 });
        expect(enqueue.mock.calls[0][0]).toBe(phones[ana]);
        expect(String(enqueue.mock.calls[0][1])).toContain('Hola, Ana. Te escribimos por Eva');
        // Ana ya recibió el PDF el 1 de enero en ese mismo teléfono.
        expect(enqueueMedia).not.toHaveBeenCalled();
    });
});

// Quien responde por varias personas recibe UNA bienvenida con lo de todas (no una por cada una).
describeDb('Bienvenida de una familia (Postgres real)', () => {
    const db = new DatabaseService();
    const enqueue = jest.fn().mockResolvedValue(true);
    const queue = { enqueue, enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const groups = new GroupsService(db, {} as unknown as TimeService, {} as unknown as ChargesService);
    const welcome = new GroupWelcomeService(db, queue);
    const tag = randomUUID().slice(0, 6);
    const rosaPhone = `09${String(Math.floor(1e7 + Math.random() * 9e7))}`;
    let groupId: string;
    const ids: Record<string, string> = {};

    beforeAll(async () => {
        await db.onModuleInit();
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config, capital_books) VALUES ($1, $2, 2027, $3, false) RETURNING id`,
            [`Familia ${tag}`, `fam-${tag}`, JSON.stringify({
                fees: { enabled: true, amount: '20', paymentDayOfMonth: '12', skipDecember: true, fineType: 'none' },
                adminFee: { enabled: true, amount: '0.5', paymentDayOfMonth: '12' },
                welcome: { enabled: true },
            })]))[0].id;
        for (const [first, phone] of [['Rosa', rosaPhone], ['Teo', `09${String(Math.floor(1e7 + Math.random() * 9e7))}`], ['Uma', rosaPhone]] as const) {
            ids[first] = rowsOf<{ id: string }>(await db.query(
                `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono)
                 VALUES ($1, 'Familia', $2, $3, 'x', true, $4) RETURNING id`,
                [first, String(Math.floor(1e9 + Math.random() * 9e9)), `${first}-${tag}@test.local`, phone]))[0].id;
        }
        await groups.addMembers(groupId, Object.values(ids));
        await db.query(`UPDATE group_members SET family_head_id = $1, notification_mode = 'head_only' WHERE group_id = $2 AND user_id = ANY($3::uuid[])`,
            [ids.Rosa, groupId, [ids.Teo, ids.Uma]]);
        // Rosa estuvo en el ciclo 2026, que se pagaba hasta el día 15.
        const old = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, 2026, $2) RETURNING id`,
            [`familia-2026-${tag}`, JSON.stringify({ fees: { enabled: true, amount: '20', paymentDayOfMonth: '15' } })]))[0].id;
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [old, ids.Rosa]);
        const months = Array.from({ length: 12 }, (_, m) => `2027-${String(m + 1).padStart(2, '0')}`);
        await groups.generateConfiguredFees(groupId, { memberIds: Object.values(ids), months });
    });
    afterAll(async () => { await db.getPool().end(); });

    it('el 1 de enero la jefa recibe una sola bienvenida por los tres, y no se repite', async () => {
        expect(await welcome.sendForGroup(groupId, new Date('2027-01-01T14:00:00Z'))).toEqual({ sent: 1 });
        expect(enqueue).toHaveBeenCalledTimes(1);
        const [phone, text, , options] = (enqueue.mock.calls as unknown[][])[0] as [string, string, unknown, { logIds: string[] }];
        expect(phone).toBe(rosaPhone);
        expect(text).toContain('Hola, Rosa. Te damos la bienvenida al nuevo ciclo de ahorro. Te escribimos también por Teo y Uma');
        expect(text).toContain('*Para el 12/01/2027:* $61.50 en total');
        expect(text).toContain('Total por persona: $226.00');
        expect(text).toContain('hasta el *día 12* de cada mes (antes era hasta el 15)');
        expect(options.logIds).toHaveLength(3);
        expect(await welcome.sendForGroup(groupId, new Date('2027-01-01T15:00:00Z'))).toEqual({ sent: 0 });
        expect(await welcome.getStatus(groupId)).toMatchObject({ sent: 3, waiting: 0 });
    });
});

