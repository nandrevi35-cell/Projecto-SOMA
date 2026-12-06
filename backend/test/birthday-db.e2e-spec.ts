import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { BirthdayService } from '../src/notifications/birthday.service';
import { rowsOf } from '../src/capital/group-cash';
import type { NotificationQueueService } from '../src/notifications/notification-queue.service';

// Felicitaciones de cumpleaños (docs/cumpleanos.md).
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('cumpleaños (Postgres real)', () => {
    const db = new DatabaseService();
    const enqueue = jest.fn<Promise<boolean>, [string, string, ...unknown[]]>().mockResolvedValue(true);
    const queue = { enqueue, enqueueMedia: jest.fn().mockResolvedValue(true) } as unknown as NotificationQueueService;
    const service = new BirthdayService(db, queue);
    const tag = randomUUID().slice(0, 8);
    // Mediodía de Ecuador del 10 de marzo de 2031.
    const now = new Date('2031-03-10T17:00:00Z');
    const phone = () => `09${String(Math.floor(1e7 + Math.random() * 9e7))}`;
    const mamaPhone = phone(), luisPhone = phone();
    let group: string, otherGroup: string;

    const user = async (name: string, birth: string, tel: string | null, sexo: string) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO users (first_name, second_name, cedula, email, password, is_active, telefono, fecha_nacimiento, sexo)
         VALUES ($1, 'Cumple', $2, $3, 'x', true, $4, $5, $6) RETURNING id`,
        [name, String(Math.floor(1e9 + Math.random() * 9e9)), `${name}-${tag}@test.local`, tel, birth, sexo],
    ))[0].id;
    const newGroup = async (name: string, enabled: boolean) => rowsOf<{ id: string }>(await db.query(
        `INSERT INTO savings_groups (name, slug, cycle_year, modules_config) VALUES ($1, $1, 2031, $2) RETURNING id`,
        [name, JSON.stringify({ birthdays: { enabled } })],
    ))[0].id;
    const sentTo = (p: string) => (enqueue.mock.calls as unknown[][]).filter((c) => c[0] === p).map((c) => String(c[1]));

    beforeAll(async () => {
        await db.onModuleInit();
        group = await newGroup(`cumple-${tag}`, true);
        otherGroup = await newGroup(`cumple-otro-${tag}`, true);
        const mama = await user('Rosa', '1980-06-01', mamaPhone, 'F');
        const eva = await user('Eva', '2015-03-10', null, 'F');
        const leo = await user('Leo', '2016-03-10', null, 'M');
        const luis = await user('Luis', '1990-03-10', luisPhone, 'M');
        await user('Nadie', '1990-03-11', phone(), 'M');
        for (const id of [mama, eva, leo, luis]) await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [group, id]);
        await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [otherGroup, luis]);
        for (const kid of [eva, leo]) {
            await db.query(`UPDATE group_members SET family_head_id = $1, notification_mode = 'head_only' WHERE group_id = $2 AND user_id = $3`, [mama, group, kid]);
        }
    });
    afterAll(async () => { await db.getPool().end(); });

    it('saluda al cumpleañero una vez aunque esté en dos grupos, y a la mamá por sus dos hijos en un mensaje', async () => {
        await service.sendToday(now);
        expect(sentTo(luisPhone)).toHaveLength(1);
        expect(sentTo(luisPhone)[0]).toContain('Hola, Luis.');
        expect(sentTo(mamaPhone)).toHaveLength(1);
        expect(sentTo(mamaPhone)[0]).toContain('Hoy cumplen años *Eva y Leo*');
    });

    it('repetir la corrida no vuelve a enviar', async () => {
        enqueue.mockClear();
        expect(await service.sendToday(now)).toEqual({ sent: 0 });
        expect(enqueue).not.toHaveBeenCalled();
    });

    it('la tarjeta muestra los cumpleaños de los próximos 30 días', async () => {
        const status = await service.getStatus(group, now);
        expect(status.enabled).toBe(true);
        expect(status.upcoming.slice(0, 3).map((u) => [u.firstName, u.inDays])).toEqual([['Eva', 0], ['Leo', 0], ['Luis', 0]]);
        expect(status.sentThisYear).toBe(3);
    });
});
