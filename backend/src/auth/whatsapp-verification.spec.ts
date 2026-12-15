import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { AuthService, normalizeEcuadorMobile } from './auth.service';
import { WhatsappVerificationController } from './whatsapp-verification.controller';
import { HumanizationService } from '../humanization/humanization.service';

describe('normalizeEcuadorMobile', () => {
    it('lleva las formas habituales al formato internacional', () => {
        expect(normalizeEcuadorMobile('0991234535')).toBe('593991234535');
        expect(normalizeEcuadorMobile('593991234535')).toBe('593991234535');
        expect(normalizeEcuadorMobile('593991234535@s.whatsapp.net')).toBe('593991234535');
        expect(normalizeEcuadorMobile('+593 99 123 4535')).toBe('593991234535');
    });

    it('no acepta un identificador oculto ni algo que no sea celular ecuatoriano', () => {
        expect(normalizeEcuadorMobile('123456789012345@lid')).toBeNull();
        expect(normalizeEcuadorMobile('')).toBeNull();
        expect(normalizeEcuadorMobile('022345678')).toBeNull();
        expect(normalizeEcuadorMobile(undefined)).toBeNull();
    });
});

describe('verificación del número en el registro', () => {
    const make = (row: Record<string, unknown> | undefined, updated: unknown[] = [{ id: 'u1' }]) => {
        const db = { query: jest.fn().mockResolvedValueOnce({ rows: row ? [row] : [] }).mockResolvedValue({ rows: updated }) };
        const service = new AuthService(db as never, {} as never, {} as never, new HumanizationService(), {} as never, {} as never);
        return { db, service };
    };
    const pending = { id: 'u1', first_name: 'Ana', second_name: 'Pérez', telefono: '0991234535', whatsapp_verified: false };
    const verifyCalls = (db: { query: jest.Mock }) =>
        (db.query.mock.calls as unknown[][]).filter(([sql]) => String(sql).includes('whatsapp_verified = true'));

    it('verifica solo cuando el mensaje llega desde el número registrado', async () => {
        const { db, service } = make(pending);
        const result = await service.verifyWhatsappNumber({ cedula: '1712345678', phone: '593991234535@s.whatsapp.net' });
        expect(result.status).toBe('success');
        expect(verifyCalls(db)).toHaveLength(1);
    });

    it('registra por qué camino se verificó (n8n o el respaldo)', async () => {
        const { db, service } = make(pending);
        await service.verifyWhatsappNumber({ cedula: '1712345678', phone: '593991234535', via: 'respaldo' });
        expect(verifyCalls(db)[0][1]).toEqual(['u1', 'respaldo']);
        const normal = make(pending);
        await normal.service.verifyWhatsappNumber({ cedula: '1712345678', phone: '593991234535' });
        expect(verifyCalls(normal.db)[0][1]).toEqual(['u1', 'whatsapp']);
    });

    it('si otro proceso lo verificó en el mismo instante, responde «ya verificado» y no «verificado» otra vez', async () => {
        const { db, service } = make(pending, []);
        const result = await service.verifyWhatsappNumber({ cedula: '1712345678', phone: '593991234535' });
        expect(result.status).toBe('verified');
        expect(String(verifyCalls(db)[0][0])).toContain('whatsapp_verified = false');
    });

    it('no verifica si otra persona envía la cédula desde su propio WhatsApp', async () => {
        const { db, service } = make(pending);
        const result = await service.verifyWhatsappNumber({ cedula: '1712345678', phone: '593987654321' });
        expect(result.status).toBe('phone_mismatch');
        expect(result.text).toContain('termina en *35*');
        expect(verifyCalls(db)).toHaveLength(0);
    });

    it('no verifica si WhatsApp oculta el número (LID) y no revela el registrado', async () => {
        const { db, service } = make(pending);
        const result = await service.verifyWhatsappNumber({ cedula: '1712345678', phone: '123456789012345@lid' });
        expect(result.status).toBe('phone_mismatch');
        expect(result.text).not.toContain('35*');
        expect(verifyCalls(db)).toHaveLength(0);
    });

    it('responde "no encontrada" y "ya verificado" sin tocar la base', async () => {
        const missing = make(undefined);
        expect((await missing.service.verifyWhatsappNumber({ cedula: '1712345678', phone: '593991234535' })).status).toBe('notfound');
        const done = make({ ...pending, whatsapp_verified: true });
        expect((await done.service.verifyWhatsappNumber({ cedula: '1712345678', phone: '593987654321' })).status).toBe('verified');
        expect(verifyCalls(missing.db)).toHaveLength(0);
        expect(verifyCalls(done.db)).toHaveLength(0);
    });

    it('el webhook exige el secreto compartido', async () => {
        process.env.WHATSAPP_RECEIPT_WEBHOOK_SECRET = 'secreto';
        const auth = { verifyWhatsappNumber: jest.fn().mockResolvedValue({ status: 'success' }) };
        const controller = new WhatsappVerificationController(auth as never);
        await expect(controller.verify({ cedula: '1712345678' }, 'otro')).rejects.toBeInstanceOf(UnauthorizedException);
        await expect(controller.verify({ cedula: '1712345678', phone: '0991234535' }, 'secreto')).resolves.toEqual({ status: 'success' });
    });

    describe('verificación manual del administrador', () => {
        const admin = (responses: unknown[][]) => {
            const db = { query: jest.fn() };
            for (const rows of responses) db.query.mockResolvedValueOnce({ rows });
            const service = new AuthService(db as never, {} as never, {} as never, new HumanizationService(), {} as never, {} as never);
            return { db, service };
        };

        it('marca la cuenta y deja quién lo hizo', async () => {
            const { db, service } = admin([[{ id: 'u1' }]]);
            await expect(service.adminVerifyWhatsapp('u1', 'admin')).resolves.toEqual({ verified: true, changed: true });
            const [sql, params] = db.query.mock.calls[0] as [string, unknown[]];
            expect(sql).toContain('whatsapp_verified = false');
            expect(sql).toContain('is_soma');
            expect(params).toEqual(['u1', 'admin:admin']);
        });

        it('una cuenta ya verificada no cambia y una inexistente da 404', async () => {
            const done = admin([[], [{ whatsapp_verified: true }]]);
            await expect(done.service.adminVerifyWhatsapp('u1', 'admin')).resolves.toEqual({ verified: true, changed: false });
            const missing = admin([[], []]);
            await expect(missing.service.adminVerifyWhatsapp('u9', 'admin')).rejects.toBeInstanceOf(NotFoundException);
        });
    });
});
