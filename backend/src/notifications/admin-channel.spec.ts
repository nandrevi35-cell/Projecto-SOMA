import { PGlite } from '@electric-sql/pglite';
import { adminDestination, isGroupJid, parseAdminChannel, phoneKey, withAdminChannel } from './admin-channel';
import { AdminChannelService, adminTarget } from './admin-channel.service';
import { ReceiptGroupChoiceService } from '../receipts/receipt-group-choice.service';
import { AdminCommandsService } from './admin-commands.service';
import { DatabaseService } from '../database.service';
import { NotificationQueueService } from './notification-queue.service';

const JID = '120363012345678901@g.us';
const ADMIN = '0968880017';

describe('canal de administración: partes puras', () => {
    it('reconoce solo chats de grupo', () => {
        expect(isGroupJid(JID)).toBe(true);
        expect(isGroupJid('593968880017@s.whatsapp.net')).toBe(false);
        expect(isGroupJid('0968880017')).toBe(false);
        expect(isGroupJid(null)).toBe(false);
    });

    it('lee system_config tolerando valores a medias', () => {
        expect(parseAdminChannel(null)).toEqual({ jid: null, code: null, linkedAt: null });
        expect(parseAdminChannel({ code: 'SOMA-7K3Q' })).toEqual({ jid: null, code: 'SOMA-7K3Q', linkedAt: null });
        expect(parseAdminChannel({ jid: JID, code: 'SOMA-7K3Q', linkedAt: '2026-12-07' })).toEqual({ jid: JID, code: 'SOMA-7K3Q', linkedAt: '2026-12-07' });
        // Un jid que no es de grupo nunca es canal: el aviso volvería a un chat equivocado.
        expect(parseAdminChannel({ jid: '0968880017', code: 'nada' })).toEqual({ jid: null, code: null, linkedAt: null });
    });

    it('va al canal si está vinculado; si no, al privado', () => {
        expect(adminDestination({ jid: JID, code: 'SOMA-7K3Q', linkedAt: null }, ADMIN)).toBe(JID);
        expect(adminDestination({ jid: null, code: 'SOMA-7K3Q', linkedAt: null }, ` ${ADMIN} `)).toBe(ADMIN);
        expect(adminDestination(null, '')).toBeNull();
    });

    it('cambia solo el teléfono del administrador de SOMA por el canal, sin repetir', () => {
        expect(phoneKey('593968880017')).toBe(phoneKey('0968880017'));
        expect(withAdminChannel(['593968880017', '0991112233', '0968880017'], ADMIN, JID)).toEqual([JID, '0991112233']);
        // Sin canal, el admin queda una sola vez por privado.
        expect(withAdminChannel(['593968880017', '0968880017'], ADMIN, ADMIN)).toEqual([ADMIN]);
        expect(withAdminChannel(['0991112233'], null, null)).toEqual(['0991112233']);
    });
});

/** Base falsa con system_config en memoria. */
function makeDb(initial: Record<string, unknown> | null) {
    const state = { value: initial, savingsUnlinked: [] as string[] };
    const run = (sql: string, params: unknown[] = []) => {
        if (sql.includes('SELECT value FROM system_config')) return { rows: state.value ? [{ value: state.value }] : [] };
        if (sql.includes('INSERT INTO system_config')) {
            state.value = { ...(state.value ?? {}), code: (state.value as { code?: string } | null)?.code ?? 'SOMA-AD9X' };
            return { rows: [{ value: state.value }] };
        }
        if (sql.includes("jsonb_build_object('jid'")) {
            state.value = { ...(state.value ?? {}), jid: params[1], linkedAt: '2026-12-07T10:00:00Z' };
            return { rows: [] };
        }
        if (sql.includes("value - 'jid'")) {
            const rest: Record<string, unknown> = { ...(state.value ?? {}) };
            delete rest.jid;
            delete rest.linkedAt;
            state.value = rest;
            return { rows: [] };
        }
        if (sql.includes('UPDATE savings_groups SET whatsapp_chat_jid = NULL WHERE whatsapp_chat_jid = $1')) {
            state.savingsUnlinked.push(params[0] as string);
            return { rows: [] };
        }
        if (sql.includes('INSERT INTO notification_logs')) return { rows: [{ id: 'log-1' }] };
        if (sql.includes('FROM notification_logs WHERE phone')) return { rows: [] };
        if (sql.includes('FROM savings_groups WHERE link_code')) return { rows: [] };
        if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [] };
        throw new Error(`Consulta inesperada: ${sql}`);
    };
    const query = jest.fn((sql: string, params?: unknown[]) => Promise.resolve(run(sql, params)));
    const client = { query, release: jest.fn() };
    return { state, db: { query, getClient: jest.fn(() => Promise.resolve(client)) } as unknown as DatabaseService, query };
}

const makeQueue = () => ({ enqueue: jest.fn<Promise<void>, [string, string, unknown, unknown]>() });

describe('AdminChannelService', () => {
    const OLD_ENV = process.env;
    beforeEach(() => { process.env = { ...OLD_ENV, ADMIN_WHATSAPP_PHONE: ADMIN }; });
    afterAll(() => { process.env = OLD_ENV; });

    it('sin canal, los avisos siguen yendo al privado', async () => {
        const { db } = makeDb(null);
        const channel = new AdminChannelService(db);
        expect(await channel.destination()).toBe(ADMIN);
        expect(await adminTarget(channel)).toBe(ADMIN);
        expect(await adminTarget(undefined)).toBe(ADMIN);
    });

    it('si no se puede leer la configuración, cae al privado en vez de perder el aviso', async () => {
        const db = { query: jest.fn().mockRejectedValue(new Error('caída')) } as unknown as DatabaseService;
        expect(await new AdminChannelService(db).destination()).toBe(ADMIN);
    });

    it('crea el código una vez y vincula el chat donde se escribe, confirmando ahí mismo', async () => {
        const { db, state } = makeDb(null);
        const queue = makeQueue();
        const channel = new AdminChannelService(db, queue as unknown as NotificationQueueService);
        const status = await channel.status();
        expect(status).toMatchObject({ linked: false, code: 'SOMA-AD9X', privateConfigured: true });

        expect(await channel.tryLink('SOMA-OTRO', JID)).toBe(false);
        expect(await channel.tryLink('SOMA-AD9X', 'no-es-grupo')).toBe(false);
        expect(await channel.tryLink('SOMA-AD9X', JID)).toBe(true);
        expect(state.savingsUnlinked).toEqual([JID]);
        expect(await channel.destination()).toBe(JID);
        expect(await channel.isChannelChat(JID)).toBe(true);
        expect(await channel.isChannelChat('999@g.us')).toBe(false);
        expect(queue.enqueue).toHaveBeenCalledWith(JID, expect.stringContaining('Canal de administración'), expect.any(Function), expect.objectContaining({ priority: 'high' }));
        expect(await channel.replaceAdminPhone(['593968880017', '0991112233'])).toEqual([JID, '0991112233']);

        await channel.unlink();
        expect(await channel.destination()).toBe(ADMIN);
        expect((await channel.status()).code).toBe('SOMA-AD9X');
    });

    it('la prueba exige el canal vinculado', async () => {
        const { db } = makeDb({ code: 'SOMA-AD9X' });
        await expect(new AdminChannelService(db, makeQueue() as unknown as NotificationQueueService).sendTest()).rejects.toThrow('vincula');
    });
});

describe('ReceiptGroupChoiceService.tryLinkCommand con el código del canal', () => {
    const OLD_ENV = process.env;
    beforeEach(() => { process.env = { ...OLD_ENV, ADMIN_WHATSAPP_PHONE: ADMIN }; });
    afterAll(() => { process.env = OLD_ENV; });

    it('el código del canal, escrito por el administrador en un grupo, vincula el canal', async () => {
        const { db } = makeDb({ code: 'SOMA-AD9X' });
        const queue = makeQueue();
        const channel = new AdminChannelService(db, queue as unknown as NotificationQueueService);
        const choice = new ReceiptGroupChoiceService(db, queue as unknown as NotificationQueueService, channel);
        expect(await choice.tryLinkCommand('593968880017', 'SOMA-AD9X', JID)).toBe(true);
        expect(await channel.destination()).toBe(JID);
    });

    it('un socio cualquiera no puede vincular el canal', async () => {
        const { db } = makeDb({ code: 'SOMA-AD9X' });
        const channel = new AdminChannelService(db, makeQueue() as unknown as NotificationQueueService);
        const choice = new ReceiptGroupChoiceService(db, makeQueue() as unknown as NotificationQueueService, channel);
        expect(await choice.tryLinkCommand('0991112233', 'SOMA-AD9X', JID)).toBe(false);
        expect(await channel.destination()).toBe(ADMIN);
    });

    it('un código que no es de ningún grupo se le avisa al administrador en su canal', async () => {
        const { db } = makeDb({ code: 'SOMA-AD9X', jid: JID });
        const queue = makeQueue();
        const channel = new AdminChannelService(db, queue as unknown as NotificationQueueService);
        const choice = new ReceiptGroupChoiceService(db, queue as unknown as NotificationQueueService, channel);
        expect(await choice.tryLinkCommand('593968880017', 'SOMA-ZZZZ', '555@g.us')).toBe(true);
        expect(queue.enqueue).toHaveBeenCalledWith(JID, expect.stringContaining('No se vinculó'), expect.any(Function), expect.anything());
    });
});

describe('«pendientes» en el canal', () => {
    const OLD_ENV = process.env;
    beforeEach(() => { process.env = { ...OLD_ENV, ADMIN_WHATSAPP_PHONE: ADMIN }; });
    afterAll(() => { process.env = OLD_ENV; });

    function commandsDb() {
        const query = jest.fn((sql: string) =>
            Promise.resolve(sql.includes('INSERT INTO notification_logs') ? { rows: [{ id: 'log-1' }] } : { rows: [] }));
        return { query } as unknown as DatabaseService;
    }
    const channel = { isChannelChat: jest.fn((jid?: string | null) => Promise.resolve(jid === JID)) } as unknown as AdminChannelService;

    it('escrito en el canal, responde en el canal', async () => {
        const queue = makeQueue();
        const service = new AdminCommandsService(commandsDb(), queue as unknown as NotificationQueueService, channel);
        expect(await service.tryHandle('593968880017', 'Pendientes', JID)).toBe(true);
        expect(queue.enqueue.mock.calls[0][0]).toBe(JID);
    });

    it('en el chat de un grupo de ahorro responde por privado, nunca ahí (lo verían los socios)', async () => {
        const queue = makeQueue();
        const service = new AdminCommandsService(commandsDb(), queue as unknown as NotificationQueueService, channel);
        expect(await service.tryHandle('593968880017', 'pendientes', '777@g.us')).toBe(true);
        expect(queue.enqueue.mock.calls[0][0]).toBe('593968880017');
    });
});

describe('canal de administración (PostgreSQL)', () => {
    const OLD_ENV = process.env;
    beforeEach(() => { process.env = { ...OLD_ENV, ADMIN_WHATSAPP_PHONE: ADMIN }; });
    afterAll(() => { process.env = OLD_ENV; });

    it('crea el código, vincula, saca el chat de un grupo de ahorro y desvincula con el SQL real', async () => {
        const pg = new PGlite();
        try {
            await pg.exec(`
                CREATE TABLE system_config (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW());
                CREATE TABLE savings_groups (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), link_code TEXT, whatsapp_chat_jid TEXT);
                CREATE TABLE notification_logs (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), phone TEXT, category TEXT, subtype TEXT,
                    message TEXT, status TEXT, created_at TIMESTAMPTZ DEFAULT NOW());
                CREATE FUNCTION new_group_link_code() RETURNS TEXT LANGUAGE plpgsql AS $$
                DECLARE alphabet CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; candidate TEXT;
                BEGIN
                    LOOP
                        candidate := 'SOMA-';
                        FOR i IN 1..4 LOOP candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); END LOOP;
                        EXIT WHEN NOT EXISTS (SELECT 1 FROM savings_groups WHERE link_code = candidate);
                    END LOOP;
                    RETURN candidate;
                END $$;
                INSERT INTO savings_groups (link_code, whatsapp_chat_jid) VALUES ('SOMA-7K3Q', '${JID}');
            `);
            const query = (sql: string, params?: unknown[]) => pg.query(sql, params);
            const db = { query, getClient: () => Promise.resolve({ query, release: () => undefined }) } as unknown as DatabaseService;
            const queue = makeQueue();
            const channel = new AdminChannelService(db, queue as unknown as NotificationQueueService);

            const code = await channel.ensureCode();
            expect(code).toMatch(/^SOMA-[A-Z0-9]{4}$/);
            expect(code).not.toBe('SOMA-7K3Q');
            expect(await channel.ensureCode()).toBe(code);

            expect(await channel.tryLink(code, JID)).toBe(true);
            const status = await channel.status();
            expect(status).toMatchObject({ linked: true, code, lastMessage: { status: 'queued', subtype: 'admin_channel_linked' } });
            expect(status.linkedAt).toBeTruthy();
            expect((await pg.query('SELECT whatsapp_chat_jid FROM savings_groups')).rows).toEqual([{ whatsapp_chat_jid: null }]);
            expect(await channel.destination()).toBe(JID);

            await channel.unlink();
            expect(await channel.destination()).toBe(ADMIN);
            expect((await pg.query(`SELECT value FROM system_config WHERE key = 'admin_channel'`)).rows).toEqual([{ value: { code } }]);
        } finally {
            await pg.close();
        }
    });
});
