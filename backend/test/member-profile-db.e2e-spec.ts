import { randomUUID } from 'crypto';
import { DatabaseService } from '../src/database.service';
import { rowsOf } from '../src/capital/group-cash';
import type { MessageQueueService } from '../src/humanization/message-queue.service';
import { ProfileService } from '../src/profile/profile.service';
import { noticeRecipientsFor } from '../src/messaging/recipients';

// Perfil del socio (docs/perfil.md): el apodo es el nombre del saludo, el WhatsApp nuevo solo
// reemplaza al anterior con el código que llegó a ese número, y aprobar una solicitud la aplica.
const describeDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeDb('Perfil del socio (Postgres real)', () => {
    const db = new DatabaseService();
    const sent: Array<{ phone: string; text: string }> = [];
    const messages = { enqueue: (phone: string, text: string) => { sent.push({ phone, text }); return Promise.resolve(); } } as unknown as MessageQueueService;
    const service = new ProfileService(db, messages);
    let userId: string;
    let groupId: string;

    beforeAll(async () => {
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-de-prueba-largo-para-hmac';
        await db.onModuleInit();
        userId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO users (first_name, middle_name, second_name, cedula, email, password, is_active, telefono, password_set_at)
             VALUES ('Nixon', 'Josué', 'Andrade', $1, $2, 'x', true, '0991112233', NOW()) RETURNING id`,
            [String(Math.floor(1e9 + Math.random() * 9e9)), `nixon-${randomUUID().slice(0, 8)}@test.local`],
        ))[0].id;
        groupId = rowsOf<{ id: string }>(await db.query(
            `INSERT INTO savings_groups (name, cycle_year) VALUES ($1, 2027) RETURNING id`, [`Perfil ${randomUUID().slice(0, 6)}`],
        ))[0].id;
        await db.query(`INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)`, [groupId, userId]);
    });
    afterAll(async () => { await db.getPool().end(); });

    it('el apodo saluda en los avisos y vacío vuelve al primer nombre', async () => {
        const profile = await service.update(userId, { nickname: '  Nixo ', avatar: 'buho' });
        expect(profile.greetingName).toBe('Nixo');
        expect(profile.avatar).toBe('buho');
        let [reader] = await noticeRecipientsFor(db, groupId, userId);
        expect(reader.memberFirstName).toBe('Nixo');
        await service.update(userId, { nickname: '' });
        [reader] = await noticeRecipientsFor(db, groupId, userId);
        expect(reader.memberFirstName).toBe('Nixon');
    });

    it('el número nuevo entra solo con su código; el anterior recibe el aviso', async () => {
        const start = await service.startPhoneChange(userId, '+593 98 765 4321');
        expect(start.phone).toBe('0987654321');
        const codeMessage = sent.find((m) => m.phone === '0987654321');
        const code = /\*(\d{6})\*/.exec(codeMessage?.text || '')?.[1];
        expect(code).toBeDefined();
        const wrong = code === '000000' ? '111111' : '000000';
        await expect(service.verifyPhoneChange(userId, start.changeId, wrong)).rejects.toThrow(/incorrecto/);
        let phone = rowsOf<{ telefono: string }>(await db.query('SELECT telefono FROM users WHERE id = $1', [userId]))[0].telefono;
        expect(phone).toBe('0991112233');
        const done = await service.verifyPhoneChange(userId, start.changeId, code as string);
        expect(done.telefono).toBe('0987654321');
        expect(done.whatsappVerified).toBe(true);
        expect(sent.some((m) => m.phone === '0991112233' && /termina en \*21\*/.test(m.text))).toBe(true);
        await expect(service.verifyPhoneChange(userId, start.changeId, code as string)).rejects.toThrow(/ya no sirve/);
        phone = rowsOf<{ telefono: string }>(await db.query('SELECT telefono FROM users WHERE id = $1', [userId]))[0].telefono;
        expect(phone).toBe('0987654321');
    });

    it('una solicitud pendiente por dato; aprobarla aplica el cambio', async () => {
        await service.createRequest(userId, { field: 'fecha_nacimiento', value: { fecha_nacimiento: '1995-04-20' } });
        await expect(service.createRequest(userId, { field: 'fecha_nacimiento', value: { fecha_nacimiento: '1995-04-21' } }))
            .rejects.toThrow(/pendiente/);
        const pending = (await service.listRequests()).filter((r) => r.userId === userId);
        expect(pending).toHaveLength(1);
        await service.resolveRequest(pending[0].id as string, true, 'admin:prueba');
        const row = rowsOf<{ fecha_nacimiento: string }>(await db.query('SELECT fecha_nacimiento FROM users WHERE id = $1', [userId]))[0];
        expect(row.fecha_nacimiento).toBe('1995-04-20');
        const profile = await service.get(userId);
        expect(profile.requests[0]).toMatchObject({ field: 'fecha_nacimiento', status: 'approved' });
    });

    it('rechazar no cambia nada', async () => {
        await service.createRequest(userId, { field: 'sexo', value: { sexo: 'M' } });
        const [request] = (await service.listRequests()).filter((r) => r.userId === userId);
        await service.resolveRequest(request.id as string, false, 'admin:prueba', 'Ya está bien');
        const row = rowsOf<{ sexo: string | null }>(await db.query('SELECT sexo FROM users WHERE id = $1', [userId]))[0];
        expect(row.sexo).toBeNull();
    });
});
