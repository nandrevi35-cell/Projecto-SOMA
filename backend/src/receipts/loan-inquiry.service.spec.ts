import { LoanInquiryService } from './loan-inquiry.service';
import { PGlite } from '@electric-sql/pglite';
import type { MigrationBuilder } from 'node-pg-migrate';
import { up } from '../../migrations/1789220000000_loan-whatsapp-inquiries';
import { LOAN_TUTORIAL_URL } from '../loans/loan-request-message-builder';

type Row = Record<string, unknown>;

function setup(opts: { member?: boolean; recent?: boolean; pending?: Row | null; logInserted?: boolean; linked?: Row | null; matches?: Row[] } = {}) {
    const calls: Array<[string, unknown[]]> = [];
    const db = {
        query: jest.fn((sql: string, params: unknown[] = []) => {
            calls.push([sql, params]);
            let rows: Row[] = [];
            if (sql.includes('whatsapp_chat_jid')) rows = opts.linked ? [opts.linked] : [];
            else if (sql.includes('FROM loan_whatsapp_inquiries')) rows = opts.recent ? [{ '?column?': 1 }] : [];
            else if (sql.includes('FROM loan_requests')) rows = opts.pending ? [opts.pending] : [];
            else if (sql.startsWith('INSERT INTO notification_logs')) rows = opts.logInserted === false ? [] : [{ id: 'log-1' }];
            return Promise.resolve({ rows, rowCount: rows.length });
        }),
    };
    const phones = {
        findByPhone: jest.fn().mockResolvedValue(opts.matches ?? (opts.member === false ? [] : [{ userId: 'u1', groupId: 'g1', firstName: 'ana maría', lastName: 'Pérez' }])),
    };
    const queue = { enqueue: jest.fn().mockResolvedValue(true) };
    const service = new LoanInquiryService(db as never, phones as never, queue as never);
    const recorded = () => calls.filter(([sql]) => sql.startsWith('INSERT INTO loan_whatsapp_inquiries')).map(([, p]) => p[4]);
    return { service, queue, recorded, calls };
}

const ask = { phone: '593991234567', text: 'Hola, quiero un préstamo de 200', textMessageId: 't1' };

describe('pedidos de préstamo por WhatsApp', () => {
    it('ignora los mensajes que no piden un préstamo', async () => {
        const { service, queue, recorded } = setup();
        await expect(service.handle({ ...ask, text: 'Le mando el pago del préstamo' })).resolves.toBeNull();
        expect(queue.enqueue).not.toHaveBeenCalled();
        expect(recorded()).toEqual([]);
    });

    it('a un socio le responde con los pasos y el enlace del video', async () => {
        const { service, queue, recorded } = setup();
        await expect(service.handle(ask)).resolves.toBe('replied');
        const [phone, text] = queue.enqueue.mock.calls[0] as [string, string];
        expect(phone).toBe('593991234567');
        expect(text).toContain('Hola, Ana.');
        expect(text).toContain(LOAN_TUTORIAL_URL);
        expect(text).toContain('*Nueva solicitud*');
        expect(recorded()).toEqual(['replied']);
    });

    it('si ya tiene una solicitud en revisión, se la recuerda', async () => {
        const { service, queue, recorded } = setup({ pending: { amount: 300, term_months: 3, group_name: 'Ahorro Familiar', group_id: 'g1', user_id: 'u1' } });
        await expect(service.handle(ask)).resolves.toBe('already_pending');
        const text = (queue.enqueue.mock.calls[0] as [string, string])[1];
        expect(text).toContain('$300.00');
        expect(text).toContain('en revisión');
        expect(text).not.toContain(LOAN_TUTORIAL_URL);
        expect(recorded()).toEqual(['already_pending']);
    });

    it('no le vuelve a escribir a quien ya respondió hace poco, pero lo registra', async () => {
        const { service, queue, recorded } = setup({ recent: true });
        await expect(service.handle(ask)).resolves.toBe('repeated');
        expect(queue.enqueue).not.toHaveBeenCalled();
        expect(recorded()).toEqual(['repeated']);
    });

    it('a un número que no es de ningún socio no le responde', async () => {
        const { service, queue, recorded } = setup({ member: false });
        await expect(service.handle(ask)).resolves.toBe('unknown_sender');
        expect(queue.enqueue).not.toHaveBeenCalled();
        expect(recorded()).toEqual(['unknown_sender']);
    });

    it('el mismo mensaje reenviado (misma clave) no se responde dos veces', async () => {
        const { service, queue } = setup({ logInserted: false });
        await service.handle(ask);
        expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it('en un grupo de WhatsApp vinculado, identifica al socio de ESE grupo y le responde por privado', async () => {
        const { service, queue, recorded, calls } = setup({
            linked: { id: 'g2', name: 'Ahorro Familiar' },
            matches: [
                { userId: 'u1', groupId: 'g1', firstName: 'Ana', lastName: 'Pérez' },
                { userId: 'u9', groupId: 'g2', firstName: 'ana', lastName: 'Pérez' },
            ],
        });
        await expect(service.handle({ ...ask, chatJid: '120363000000000000@g.us' })).resolves.toBe('replied');
        const [phone, text] = queue.enqueue.mock.calls[0] as [string, string];
        expect(phone).toBe('593991234567'); // al participante que escribió, no al chat del grupo
        expect(text).toContain('Vimos tu mensaje en el chat del grupo «Ahorro Familiar»');
        expect(text).toContain(LOAN_TUTORIAL_URL);
        const inquiry = calls.find(([sql]) => sql.startsWith('INSERT INTO loan_whatsapp_inquiries'));
        expect(inquiry?.[1].slice(2, 4)).toEqual(['u9', 'g2']);
        expect(recorded()).toEqual(['replied']);
    });

    it('en un grupo vinculado, quien no es socio de ese grupo no recibe respuesta', async () => {
        const { service, queue, recorded } = setup({ linked: { id: 'g2', name: 'Ahorro Familiar' } }); // socio solo de g1
        await expect(service.handle({ ...ask, chatJid: '120363000000000000@g.us' })).resolves.toBe('unknown_sender');
        expect(queue.enqueue).not.toHaveBeenCalled();
        expect(recorded()).toEqual(['unknown_sender']);
    });

    it('en un grupo sin vincular, busca al socio en todos sus grupos', async () => {
        const { service, queue } = setup({ linked: null });
        await expect(service.handle({ ...ask, chatJid: '120363000000000000@g.us' })).resolves.toBe('replied');
        expect((queue.enqueue.mock.calls[0] as [string, string])[1]).not.toContain('Vimos tu mensaje en el chat del grupo');
    });

    it('un fallo de la base nunca rompe la ingesta', async () => {
        const db = { query: jest.fn().mockRejectedValue(Object.assign(new Error('no existe'), { code: '42P01' })) };
        const service = new LoanInquiryService(db as never, { findByPhone: jest.fn().mockResolvedValue([]) } as never, { enqueue: jest.fn() } as never);
        await expect(service.handle(ask)).resolves.toBeNull();
    });
});

describe('pedidos de préstamo por WhatsApp (PostgreSQL)', () => {
    it('la migración crea la tabla y el servicio la usa de punta a punta', async () => {
        const db = new PGlite();
        try {
            await db.exec(`
                CREATE TABLE users (id UUID PRIMARY KEY);
                CREATE TABLE savings_groups (id UUID PRIMARY KEY, name TEXT);
                CREATE TABLE whatsapp_text_messages (id UUID PRIMARY KEY DEFAULT gen_random_uuid());
                CREATE TABLE loan_requests (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), group_id UUID, user_id UUID,
                    amount NUMERIC, term_months INT, status TEXT, created_at TIMESTAMPTZ DEFAULT NOW());
                CREATE TABLE notification_logs (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), group_id UUID, user_id UUID,
                    phone TEXT, category TEXT, subtype TEXT, message TEXT, status TEXT, receipt_key TEXT);
                CREATE UNIQUE INDEX ON notification_logs (receipt_key) WHERE receipt_key IS NOT NULL;
                INSERT INTO users VALUES ('11111111-1111-4111-8111-111111111111');
                INSERT INTO savings_groups VALUES ('22222222-2222-4222-8222-222222222222', 'Grupo');
            `);
            let sql = '';
            await up({ sql: (value: string) => { sql += value; } } as MigrationBuilder);
            await db.exec(sql);
            const text = await db.query<{ id: string }>('INSERT INTO whatsapp_text_messages DEFAULT VALUES RETURNING id');
            const phones = { findByPhone: jest.fn().mockResolvedValue([{ userId: '11111111-1111-4111-8111-111111111111', groupId: '22222222-2222-4222-8222-222222222222', firstName: 'Ana' }]) };
            const queue = { enqueue: jest.fn().mockResolvedValue(true) };
            const service = new LoanInquiryService(db as never, phones as never, queue as never);
            await expect(service.handle({ ...ask, textMessageId: text.rows[0].id })).resolves.toBe('replied');
            await expect(service.handle({ ...ask, textMessageId: null })).resolves.toBe('repeated');
            const rows = await db.query<{ outcome: string }>('SELECT outcome FROM loan_whatsapp_inquiries ORDER BY created_at');
            expect(rows.rows.map((r) => r.outcome)).toEqual(['replied', 'repeated']);
            expect(queue.enqueue).toHaveBeenCalledTimes(1);
        } finally {
            await db.close();
        }
    }, 30000);
});
