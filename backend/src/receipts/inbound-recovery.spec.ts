import { buildInboundRecoveryAlert, inboundCandidates, InboundRecord } from './inbound-recovery';
import { InboundRecoveryService } from './inbound-recovery.service';

const ts = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

const privateImage: InboundRecord = {
  key: { id: 'IMG1', fromMe: false, remoteJid: '52046497603716@lid', remoteJidAlt: '593981111111@s.whatsapp.net', participant: '' },
  message: { imageMessage: { caption: 'cuota de enero', mimetype: 'image/jpeg' } },
  messageTimestamp: ts('2026-12-14T20:00:00Z'),
};
const groupText: InboundRecord = {
  key: { id: 'TXT1', fromMe: false, remoteJid: '120363387500918221@g.us', participant: '51234966896711@lid', participantAlt: '593982222222@s.whatsapp.net' },
  message: { conversation: 'quiero un préstamo' },
  messageTimestamp: ts('2026-12-14T20:01:00Z'),
};

describe('inboundCandidates (mismas reglas que n8n)', () => {
  it('toma comprobantes y textos con el número real, como los manda n8n', () => {
    const out = inboundCandidates([groupText, privateImage]);
    expect(out.map((c) => [c.kind, c.messageId, c.phone, c.chatJid, c.text])).toEqual([
      ['image', 'IMG1', '593981111111', '593981111111@s.whatsapp.net', 'cuota de enero'],
      ['text', 'TXT1', '593982222222', '120363387500918221@g.us', 'quiero un préstamo'],
    ]);
    // Para descargar la imagen se usa la clave original de Evolution.
    expect(out[0].key).toEqual({ id: 'IMG1', remoteJid: '52046497603716@lid', fromMe: false });
  });

  it('descarta propios, cédulas, el canal de administración, audios, reacciones y difusiones', () => {
    const records: InboundRecord[] = [
      { ...groupText, key: { ...groupText.key, id: 'OWN', fromMe: true } },
      { key: { id: 'CED', remoteJid: '593983333333@s.whatsapp.net' }, message: { conversation: 'Hola SOMA, Mi cédula es: 0912345678' } },
      { key: { id: 'CHAN', remoteJid: '120363432306384778@g.us', participantAlt: '593984444444@s.whatsapp.net' }, message: { conversation: 'pendientes' } },
      { key: { id: 'AUDIO', remoteJid: '593985555555@s.whatsapp.net' }, message: {} },
      { key: { id: 'STATUS', remoteJid: 'status@broadcast' }, message: { conversation: 'hola' } },
      { key: { id: 'EMPTY', remoteJid: '593986666666@s.whatsapp.net' }, message: { conversation: '   ' } },
    ];
    expect(inboundCandidates(records, '120363432306384778@g.us')).toEqual([]);
  });

  it('no repite un mensaje que Evolution devolvió dos veces', () => {
    expect(inboundCandidates([privateImage, privateImage])).toHaveLength(1);
  });
});

describe('buildInboundRecoveryAlert', () => {
  it('cuenta en singular y plural y avisa lo que no se pudo recuperar', () => {
    expect(buildInboundRecoveryAlert({ images: 1, texts: 2, failed: 0 })).toContain('1 comprobante y 2 mensajes de texto');
    const failed = buildInboundRecoveryAlert({ images: 0, texts: 0, failed: 1 });
    expect(failed).toContain('1 no se pudo recuperar');
  });
});

describe('InboundRecoveryService', () => {
  const now = new Date('2026-12-14T20:10:00Z');

  function make(known: string[] = []) {
    const query = jest.fn((sql: string) => {
      if (sql.includes('UNION SELECT message_id')) return Promise.resolve({ rows: known.map((message_id) => ({ message_id })) });
      if (sql.includes('INSERT INTO notification_logs')) return Promise.resolve({ rows: [{ id: 'log-1' }] });
      return Promise.resolve({ rows: [] });
    });
    const whatsapp = {
      findMessagesBetween: jest.fn().mockResolvedValue([privateImage, groupText]),
      getMediaBase64: jest.fn().mockResolvedValue({ base64: 'QUJD', mimetype: 'image/jpeg' }),
    };
    const receipts = { ingest: jest.fn().mockResolvedValue({ intakeId: 'i1', deduped: false }) };
    const texts = { ingest: jest.fn().mockResolvedValue({ textMessageId: 't1', deduped: false, linkedIntakeId: null }) };
    const queue = { enqueue: jest.fn().mockResolvedValue(undefined) };
    const channel = {
      config: jest.fn().mockResolvedValue({ jid: null }),
      destination: jest.fn().mockResolvedValue('593990000000'),
    };
    const service = new InboundRecoveryService({ query } as never, whatsapp as never, receipts as never, texts as never, queue as never, channel as never);
    return { service, query, whatsapp, receipts, texts, queue };
  }

  it('pasa por el camino normal lo que n8n no entregó, lo anota y avisa a la administración', async () => {
    const { service, query, whatsapp, receipts, texts, queue } = make();
    expect(await service.run(now)).toBe(2);
    // Mira hasta 3 minutos antes: n8n tiene tiempo de terminar.
    expect(whatsapp.findMessagesBetween).toHaveBeenCalledWith(new Date('2026-12-14T14:10:00Z'), new Date('2026-12-14T20:07:00Z'));
    expect(receipts.ingest).toHaveBeenCalledWith({
      messageId: 'IMG1', phone: '593981111111', imageBase64: 'QUJD', mimetype: 'image/jpeg',
      caption: 'cuota de enero', chatJid: '593981111111@s.whatsapp.net',
    });
    expect(texts.ingest).toHaveBeenCalledWith({
      messageId: 'TXT1', phone: '593982222222', text: 'quiero un préstamo', chatJid: '120363387500918221@g.us', fromMe: false,
    });
    const ledger = (query.mock.calls as unknown as Array<[string, unknown[]]>).filter(([sql]) => sql.includes('INSERT INTO whatsapp_inbound_recoveries'));
    expect(ledger.map(([, p]) => [p[0], p[5]])).toEqual([['IMG1', 'ingested'], ['TXT1', 'ingested']]);
    expect(queue.enqueue).toHaveBeenCalledWith('593990000000', expect.stringContaining('1 comprobante y 1 mensaje de texto'), expect.any(Function), expect.objectContaining({ priority: 'high' }));
  });

  it('no toca lo que SOMA ya tiene ni lo que ya recuperó', async () => {
    const { service, receipts, texts, queue } = make(['IMG1', 'TXT1']);
    expect(await service.run(now)).toBe(0);
    expect(receipts.ingest).not.toHaveBeenCalled();
    expect(texts.ingest).not.toHaveBeenCalled();
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('una imagen que ya no se puede descargar queda anotada como fallida y se avisa', async () => {
    const { service, query, whatsapp, queue } = make(['TXT1']);
    whatsapp.getMediaBase64.mockRejectedValue(new Error('Evolution respondió HTTP 400'));
    expect(await service.run(now)).toBe(1);
    const ledger = (query.mock.calls as unknown as Array<[string, unknown[]]>).filter(([sql]) => sql.includes('INSERT INTO whatsapp_inbound_recoveries'));
    expect(ledger[0][1].slice(5)).toEqual(['failed', 'Evolution respondió HTTP 400']);
    expect(queue.enqueue).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('no se pudo recuperar'), expect.any(Function), expect.anything());
  });

  it('una foto repetida (misma imagen ya ingerida) se anota sin avisar', async () => {
    const { service, receipts, queue } = make(['TXT1']);
    receipts.ingest.mockResolvedValue({ intakeId: 'i0', deduped: true });
    expect(await service.run(now)).toBe(0);
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('si Evolution no responde, no rompe nada', async () => {
    const { service, whatsapp, receipts } = make();
    whatsapp.findMessagesBetween.mockRejectedValue(new Error('caído'));
    expect(await service.run(now)).toBe(0);
    expect(receipts.ingest).not.toHaveBeenCalled();
  });
});
