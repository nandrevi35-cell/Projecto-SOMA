import {
  OperationalMonitorService,
  buildOperationalAlertText,
  buildStaleReceiptsText,
  buildUnverifiedRegistrationText,
  ecuadorWeekStart,
} from './operational-monitor.service';

describe('OperationalMonitorService.staleReceipts', () => {
  const stale = [
    { id: 'a', received_at: '2026-08-16T15:00:00Z', amount: '200.00' },
    { id: 'b', received_at: '2026-09-17T15:52:48Z', amount: '49.58' },
  ];
  const make = (rows: unknown[], inserted = true) => {
    const db = {
      query: jest.fn((sql: string) =>
        Promise.resolve({
          rows: sql.includes('INSERT INTO notification_logs')
            ? inserted
              ? [{ id: 'log-1' }]
              : []
            : rows,
        }),
      ),
    };
    const queue = { enqueue: jest.fn().mockResolvedValue(true) };
    return { db, queue, service: new OperationalMonitorService(db as never, queue as never) };
  };

  beforeEach(() => {
    process.env.ADMIN_WHATSAPP_PHONE = '0999999999';
  });
  afterEach(() => {
    delete process.env.ADMIN_WHATSAPP_PHONE;
  });

  it('busca solo comprobantes procesados, sin resolver y de más de 3 días', async () => {
    const { db, service } = make([]);
    await service.staleReceipts();
    const [sql, params] = (db.query.mock.calls as unknown as Array<[string, unknown[]]>)[0];
    expect(sql).toContain('processed_at IS NOT NULL');
    expect(sql).toContain('voucher_id IS NULL');
    expect(sql).toContain('dismissed_at IS NULL');
    expect(params).toEqual([3]);
  });

  it('ignora comprobantes cuyo N° de transacción ya está registrado, igual que Revisar Pagos', async () => {
    const { db, service } = make([]);
    await service.staleReceipts();
    const [sql] = (db.query.mock.calls as unknown as Array<[string, unknown[]]>)[0];
    expect(sql).toMatch(/NOT \(d\.parsed_transaction_id IS NOT NULL AND EXISTS \(\s*SELECT 1 FROM vouchers v/);
  });

  it('sin comprobantes viejos no avisa', async () => {
    const { db, queue, service } = make([]);
    await service.staleReceipts();
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('avisa al admin con una clave semanal que no repite el mismo conjunto', async () => {
    const { db, queue, service } = make(stale);
    await service.staleReceipts();
    const calls = db.query.mock.calls as unknown as Array<[string, unknown[]]>;
    const insert = calls.find(([sql]) => sql.includes('INSERT INTO notification_logs'));
    expect(insert?.[1][2]).toMatch(/^monitor-stale:\d{4}-\d{2}-\d{2}:[0-9a-f]{64}$/);
    expect(queue.enqueue).toHaveBeenCalledWith(
      '0999999999',
      expect.stringContaining('2 comprobantes'),
      expect.any(Function),
      expect.objectContaining({ priority: 'high', logIds: ['log-1'] }),
    );
  });

  it('si el aviso de esta semana ya existe no lo vuelve a encolar', async () => {
    const { queue, service } = make(stale, false);
    await service.staleReceipts();
    expect(queue.enqueue).not.toHaveBeenCalled();
  });
});

describe('buildStaleReceiptsText', () => {
  it('resume cantidad, el más antiguo y el total leído', () => {
    const text = buildStaleReceiptsText([
      { id: 'a', received_at: '2026-09-17T15:00:00Z', amount: '49.58' },
      { id: 'b', received_at: '2026-08-16T15:00:00Z', amount: '200.00' },
      { id: 'c', received_at: '2026-09-20T15:00:00Z', amount: null },
    ]);
    expect(text).toContain('3 comprobantes');
    expect(text).toContain('16/08/2026');
    expect(text).toContain('$249.58');
    expect(text).toContain('Revisar Pagos');
  });
});

describe('ecuadorWeekStart', () => {
  it('devuelve el lunes de la semana en hora de Ecuador', () => {
    expect(ecuadorWeekStart(new Date('2026-10-27T15:00:00Z'))).toBe('2026-10-26'); // martes
    expect(ecuadorWeekStart(new Date('2026-10-26T13:30:00Z'))).toBe('2026-10-26'); // lunes 08:30
    // Lunes 02:00 UTC todavía es domingo en Ecuador: cuenta para la semana anterior.
    expect(ecuadorWeekStart(new Date('2026-11-02T02:00:00Z'))).toBe('2026-10-26');
  });
});

describe('aviso de los avisos automáticos del día', () => {
  it('nombra el grupo y distingue una simulación con mensajes de una corrida que falló', () => {
    const text = buildOperationalAlertText([
      { kind: 'programación', detail: 'simulated|Grupo 2027|4' },
      { kind: 'programación', detail: 'failed|Grupo 2026|0' },
    ]);
    expect(text).toContain('«Grupo 2027» están en modo simulación: 4 mensajes no salieron');
    expect(text).toContain('«Grupo 2026» fallaron y no se enviaron');
    expect(text).not.toContain('falló o quedó en simulación');
  });

  it('el monitor no cuenta una simulación sin mensajes (grupo nuevo, sin cobros)', async () => {
    const db = { query: jest.fn().mockResolvedValue({ rows: [] }) };
    const service = new OperationalMonitorService(db as never, { enqueue: jest.fn() } as never);
    await service.monitor();
    const sql = String((db.query.mock.calls as unknown[][])[0][0]);
    expect(sql).toContain("r.state='simulated' AND r.queued>0");
    expect(sql).not.toMatch(/state IN \('failed','simulated'\)/);
  });
});

describe('monitor con canal de administración', () => {
  const JID = '120363000@g.us';
  const make = (rows: unknown[]) => {
    const db = {
      query: jest.fn((sql: string) =>
        Promise.resolve({ rows: sql.includes('INSERT INTO notification_logs') ? [{ id: 'log-1' }] : rows }),
      ),
    };
    const queue = { enqueue: jest.fn<Promise<boolean>, [string, string, unknown, unknown]>().mockResolvedValue(true) };
    const channel = {
      config: jest.fn().mockResolvedValue({ jid: JID, code: 'SOMA-AD9X', linkedAt: null }),
      destination: jest.fn().mockResolvedValue(JID),
    };
    return { queue, service: new OperationalMonitorService(db as never, queue as never, channel as never) };
  };
  beforeEach(() => { process.env.ADMIN_WHATSAPP_PHONE = '0999999999'; });
  afterEach(() => { delete process.env.ADMIN_WHATSAPP_PHONE; });

  it('avisa en el canal lo que no tiene que ver con él', async () => {
    const { queue, service } = make([{ kind: 'mensaje', id: 'd1', detail: '0988888888' }]);
    await service.monitor();
    expect(queue.enqueue.mock.calls[0][0]).toBe(JID);
  });

  it('si los avisos al canal no salen, avisa por privado', async () => {
    const { queue, service } = make([{ kind: 'mensaje', id: 'd1', detail: JID }]);
    await service.monitor();
    expect(queue.enqueue.mock.calls[0][0]).toBe('0999999999');
    expect(queue.enqueue.mock.calls[0][1]).toContain('canal de administración');
  });
});

describe('aviso de registro sin verificar', () => {
  const carla = { id: 'u1', full_name: 'Coloma Pérez - Carla Andrea', telefono: '0939347792', created_at: '2026-12-15T00:12:59Z' };
  const make = (rows: unknown[], inserted = true) => {
    const db = {
      query: jest.fn((sql: string) =>
        Promise.resolve({ rows: sql.includes('INSERT INTO notification_logs') ? (inserted ? [{ id: 'log-1' }] : []) : rows }),
      ),
    };
    const queue = { enqueue: jest.fn().mockResolvedValue(true) };
    return { db, queue, service: new OperationalMonitorService(db as never, queue as never) };
  };
  beforeEach(() => { process.env.ADMIN_WHATSAPP_PHONE = '0999999999'; });
  afterEach(() => { delete process.env.ADMIN_WHATSAPP_PHONE; });

  it('nombra a la persona completa, su número y la hora de Ecuador, y dice qué hacer', () => {
    const text = buildUnverifiedRegistrationText(carla);
    expect(text).toContain('Coloma Pérez - Carla Andrea');
    expect(text).toContain('0939347792');
    expect(text).toContain('14/12/2026 a las 19:12');
    expect(text).toContain('Verificar WhatsApp');
  });

  it('busca cuentas sin verificar de más de 10 minutos y menos de 3 días, sin SOMA', async () => {
    const { db, service } = make([]);
    await service.unverifiedRegistrations();
    const [sql, params] = (db.query.mock.calls as unknown as Array<[string, unknown[]]>)[0];
    expect(sql).toContain('whatsapp_verified = false');
    expect(sql).toContain('is_soma');
    expect(params).toEqual([10, 72]);
  });

  it('un aviso por cuenta, con una clave que no se repite', async () => {
    const { db, queue, service } = make([carla, { ...carla, id: 'u2' }]);
    await service.unverifiedRegistrations();
    expect(queue.enqueue).toHaveBeenCalledTimes(2);
    const keys = (db.query.mock.calls as unknown as Array<[string, unknown[]]>)
      .filter(([sql]) => sql.includes('INSERT INTO notification_logs'))
      .map(([, params]) => String(params[2]));
    expect(keys[0]).toMatch(/^unverified-registration:u1:/);
    expect(keys[1]).toMatch(/^unverified-registration:u2:/);
  });

  it('si ya se avisó de esa cuenta no lo vuelve a encolar', async () => {
    const { queue, service } = make([carla], false);
    await service.unverifiedRegistrations();
    expect(queue.enqueue).not.toHaveBeenCalled();
  });
});
