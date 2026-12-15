import { extractVerificationRequests } from './whatsapp-verification-recovery';
import { WhatsappVerificationRecoveryService } from './whatsapp-verification-recovery.service';

const msg = (over: Record<string, unknown> = {}, text = 'Hola SOMA, solicito validación. Mi cédula es: 1712345678') => ({
  key: { id: 'M1', remoteJid: '52046497603716@lid', remoteJidAlt: '593991234535@s.whatsapp.net', fromMe: false, ...over },
  message: { conversation: text },
  messageTimestamp: 1797300000,
});

describe('extractVerificationRequests (misma regla que n8n)', () => {
  it('saca la cédula y el número real aunque el chat venga como @lid', () => {
    expect(extractVerificationRequests([msg()])).toEqual([
      expect.objectContaining({ cedula: '1712345678', phone: '593991234535@s.whatsapp.net', messageId: 'M1', chatJid: '52046497603716@lid' }),
    ]);
  });

  it('acepta el texto extendido y «cedula» sin tilde', () => {
    const record = { ...msg(), message: { extendedTextMessage: { text: 'mi cedula es 0912345678' } } };
    expect(extractVerificationRequests([record])[0].cedula).toBe('0912345678');
  });

  it('ignora mensajes propios, de grupos, difusiones y textos sin cédula', () => {
    expect(extractVerificationRequests([
      msg({ fromMe: true }),
      msg({ remoteJid: '120363387500918221@g.us' }),
      msg({ remoteJid: 'status@broadcast' }),
      msg({}, 'Pendientes'),
      msg({}, 'Mi cédula es 12345'),
    ])).toEqual([]);
  });

  it('un mismo mensaje repetido cuenta una vez y el más reciente va primero', () => {
    const old = { ...msg({ id: 'A' }), messageTimestamp: 100 };
    const recent = { ...msg({ id: 'B' }), messageTimestamp: 200 };
    expect(extractVerificationRequests([old, recent, old]).map((r) => r.messageId)).toEqual(['B', 'A']);
  });
});

describe('WhatsappVerificationRecoveryService', () => {
  const now = new Date('2026-12-15T00:30:00Z');
  const setup = (pending: unknown[], records: unknown[], status = 'success') => {
    const db = { query: jest.fn().mockResolvedValue({ rows: pending }) };
    const auth = { verifyWhatsappNumber: jest.fn().mockResolvedValue({ status, text: 'Listo, Ana' }) };
    const whatsapp = { findMessagesBetween: jest.fn().mockResolvedValue(records), markChatRead: jest.fn().mockResolvedValue(1) };
    const queue = { enqueue: jest.fn().mockResolvedValue(undefined) };
    const service = new WhatsappVerificationRecoveryService(db as never, auth as never, whatsapp as never, queue as never);
    return { service, auth, whatsapp, queue };
  };
  const pendingAna = { cedula: '1712345678', created_epoch: Date.parse('2026-12-15T00:12:59Z') / 1000 };

  it('sin cuentas pendientes no consulta Evolution', async () => {
    const { service, whatsapp } = setup([], [msg()]);
    await expect(service.run(now)).resolves.toBe(0);
    expect(whatsapp.findMessagesBetween).not.toHaveBeenCalled();
  });

  it('verifica con la regla normal, responde una vez al número real y deja el chat en visto', async () => {
    const { service, auth, whatsapp, queue } = setup([pendingAna], [msg(), msg({ id: 'M2' })]);
    await expect(service.run(now)).resolves.toBe(1);
    expect(auth.verifyWhatsappNumber).toHaveBeenCalledWith({ cedula: '1712345678', phone: '593991234535@s.whatsapp.net', via: 'respaldo' });
    expect(auth.verifyWhatsappNumber).toHaveBeenCalledTimes(1);
    expect(queue.enqueue).toHaveBeenCalledWith('593991234535', 'Listo, Ana');
    expect(whatsapp.markChatRead).toHaveBeenCalledWith('593991234535');
    const [from, to] = whatsapp.findMessagesBetween.mock.calls[0] as [Date, Date];
    expect(from.toISOString()).toBe('2026-12-15T00:02:59.000Z');
    expect(to.toISOString()).toBe('2026-12-15T00:28:30.000Z');
  });

  it('no responde nada si el mensaje vino de otro número o si n8n ya lo verificó', async () => {
    for (const status of ['phone_mismatch', 'verified']) {
      const { service, queue } = setup([pendingAna], [msg()], status);
      await expect(service.run(now)).resolves.toBe(0);
      expect(queue.enqueue).not.toHaveBeenCalled();
    }
  });

  it('no toca cédulas que no están pendientes', async () => {
    const { service, auth } = setup([pendingAna], [msg({}, 'Mi cédula es: 0999999999')]);
    await service.run(now);
    expect(auth.verifyWhatsappNumber).not.toHaveBeenCalled();
  });

  it('si Evolution no responde, no rompe el cron', async () => {
    const { service, whatsapp } = setup([pendingAna], []);
    whatsapp.findMessagesBetween.mockRejectedValue(new Error('HTTP 500'));
    await expect(service.run(now)).resolves.toBe(0);
  });
});
