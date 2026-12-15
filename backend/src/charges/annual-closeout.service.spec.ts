import { AnnualCloseoutService } from './annual-closeout.service';
import { calculateInterestDistribution } from './interest-distribution-calculator';
import type { CloseoutMember } from './annual-closeout-calculator';
import type { DatabaseService } from '../database.service';
import type { ChargesReportsService } from './charges-reports.service';

const participants = [
  {
    userId: 'a',
    fullName: 'Ana',
    status: 'active',
    feeContributions: 100,
    agasajoContributions: 20,
    interestGenerated: 100,
    interestPending: 0,
    ahorro: 100,
  },
  {
    userId: 'b',
    fullName: 'Beto',
    status: 'suspended',
    feeContributions: 100,
    agasajoContributions: 0,
    interestGenerated: 60,
    interestPending: 0,
    ahorro: 0,
  },
];

describe('AnnualCloseoutService preview', () => {
  const report = {
    totalInterestCollected: 150,
    simulation: { collected: 50, planned: 50 },
    current: calculateInterestDistribution(participants, 150, false),
  };

  function makeService(
    mode: 'none' | 'all' | 'selected',
    selected: string[] = [],
  ) {
    const db = {
      getClient: jest.fn(),
      query: jest.fn<Promise<{ rows: unknown[] }>, [string]>((sql: string) => {
        if (sql.includes('AS outstanding'))
          return Promise.resolve({ rows: [] });
        if (sql.includes('head_telefono'))
          return Promise.resolve({ rows: [] });
        if (sql.includes('FROM annual_closeouts'))
          return Promise.resolve({
            rows: [{ status: 'draft', agasajo_mode: mode }],
          });
        if (sql.includes('FROM annual_closeout_agasajo_members'))
          return Promise.resolve({
            rows: selected.map((user_id) => ({ user_id })),
          });
        if (sql.includes('FROM annual_closeout_payouts'))
          return Promise.resolve({ rows: [] });
        if (sql.includes('FROM annual_closeout_delivery_attempts'))
          return Promise.resolve({ rows: [] });
        if (sql.includes('SELECT name FROM savings_groups'))
          return Promise.resolve({ rows: [{ name: 'SOMA' }] });
        if (sql.includes('FROM loans WHERE group_id'))
          return Promise.resolve({
            rows: [{ user_id: 'a', loan_count: 1, capital: '100' }],
          });
        if (sql.includes('FROM charges WHERE group_id'))
          return Promise.resolve({
            rows: [{ user_id: 'a', registered: '6.50', paid: '6.50' }],
          });
        if (sql.includes('FROM charges c'))
          return Promise.resolve({
            rows: [
              { user_id: 'a', type: 'fee', refundable: '100' },
              { user_id: 'a', type: 'agasajo', refundable: '20' },
              { user_id: 'b', type: 'fee', refundable: '0' },
            ],
          });
        // Pago de gestión (docs/pago-de-gestion.md): sin su migración, nada que descontar.
        if (sql.includes('to_regclass')) return Promise.resolve({ rows: [{ ok: false }] });
        // Egresos pagados con ahorro (docs/pago-de-egreso-con-ahorro.md): ninguno en estas pruebas.
        if (sql.includes('savings_user_id')) return Promise.resolve({ rows: [] });
        throw new Error(`Unexpected query: ${sql}`);
      }),
    };
    const reports = {
      assertGroupCycle: jest.fn().mockResolvedValue(undefined),
      getInterestDistribution: jest.fn().mockResolvedValue(report),
      getMonthlyMetrics: jest.fn().mockResolvedValue({
        global: { physicalCash: 150, totalCollectedAllTime: 300 },
      }),
    };
    return {
      service: new AnnualCloseoutService(
        db as unknown as DatabaseService,
        reports as unknown as ChargesReportsService,
      ),
      db,
      reports,
    };
  }

  it('matches the annual collected-interest distribution, including adjustments', async () => {
    const preview = await makeService('none').service.getPreview('group', 2026);
    for (const member of report.current.distribution) {
      expect(
        preview.members.find((item) => item.userId === member.userId)
          ?.interestRefund,
      ).toBe(member.payout);
    }
    expect(
      preview.members.reduce((sum, member) => sum + member.interestRefund, 0),
    ).toBe(150);
    const suspended = preview.members.find((member) => member.userId === 'b')!;
    const active = preview.members.find((member) => member.userId === 'a')!;
    expect(suspended.suspensionWithheld).toBeGreaterThan(0);
    expect(active.suspensionRedistribution).toBe(suspended.suspensionWithheld);
    expect(active.interestBreakdown).toMatchObject({
      ownInterest: 100,
      reachesThreshold: true,
      group: { fund: 150, suspensionPool: suspended.suspensionWithheld },
    });
    expect(suspended.interestRefund).toBe(
      Math.round((suspended.interestBeforeSuspension! / 2) * 100) / 100,
    );
    expect(
      preview.members.find((member) => member.userId === 'a')?.agasajoRefund,
    ).toBe(0);
  });

  it('updates the draft when the distribution changes', async () => {
    const { service, reports } = makeService('none');
    const before = await service.getPreview('group', 2026);
    const changed = calculateInterestDistribution(participants, 120, false);
    reports.getInterestDistribution.mockResolvedValueOnce({
      ...report,
      current: changed,
    });
    const after = await service.getPreview('group', 2026);
    expect(
      after.members.find((member) => member.userId === 'a')?.interestRefund,
    ).toBe(
      changed.distribution.find((member) => member.userId === 'a')?.payout,
    );
    expect(after.totals.entitlement).not.toBe(before.totals.entitlement);
  });

  it('blocks a payable preview when suspended interest has no eligible active recipient', async () => {
    const { service, reports } = makeService('none');
    reports.getInterestDistribution.mockResolvedValueOnce({
      ...report,
      current: calculateInterestDistribution(
        [{ ...participants[0], interestGenerated: 0 }, participants[1]],
        150,
        false,
      ),
    });
    await expect(service.getPreview('group', 2026)).rejects.toThrow(
      'No hay socios activos que cumplan el mínimo del ciclo',
    );
  });

  it('returns agasajo only to explicitly selected members, including a suspended contributor when selected', async () => {
    const preview = await makeService('selected', ['a']).service.getPreview(
      'group',
      2026,
    );
    expect(
      preview.members.find((member) => member.userId === 'a')?.agasajoRefund,
    ).toBe(20);
    expect(
      preview.members.find((member) => member.userId === 'b')?.interestRefund,
    ).toBeGreaterThan(0);
  });

  it('does not write anything while preparing a preview', async () => {
    const { service, db } = makeService('all');
    await expect(service.getPreview('group', 2026)).resolves.toMatchObject({
      status: 'draft',
    });
    expect(
      db.query.mock.calls.every(([sql]: [string]) =>
        /^SELECT\b/i.test(sql.trim()),
      ),
    ).toBe(true);
  });

  it('freezes the interest evidence and keeps it when the current report changes', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-15T12:00:00Z'));
    try {
      const { service, db, reports } = makeService('all');
      const before = await service.getPreview('group', 2026);
      let snapshot: { version: number; members: CloseoutMember[] } | undefined;
      const read = db.query.getMockImplementation();
      db.query.mockImplementation((sql: string) => {
        if (snapshot && sql.includes('FROM annual_closeouts')) {
          return Promise.resolve({
            rows: [{ status: 'frozen', agasajo_mode: 'all', snapshot }],
          });
        }
        return read!(sql);
      });
      const client = {
        query: jest.fn((sql: string, values?: unknown[]) => {
          if (sql.includes('INSERT INTO annual_closeouts')) {
            snapshot = JSON.parse(String(values![3])) as typeof snapshot;
          }
          return Promise.resolve({ rows: [] });
        }),
        release: jest.fn(),
      };
      db.getClient = jest.fn().mockResolvedValue(client);
      await service.freeze('group', 2026, 'admin');
      expect(snapshot?.version).toBe(3);
      expect(snapshot?.members[0].interestBreakdown).toEqual(
        before.members[0].interestBreakdown,
      );
      const calls = reports.getInterestDistribution.mock.calls.length;
      reports.getInterestDistribution.mockRejectedValue(
        new Error('Must not recalculate a frozen closeout'),
      );
      const frozen = await service.getPreview('group', 2026);
      expect(frozen.members[0].interestBreakdown).toEqual(
        before.members[0].interestBreakdown,
      );
      expect(frozen.members[0].interestRefund).toBe(
        before.members[0].interestRefund,
      );
      expect(reports.getInterestDistribution).toHaveBeenCalledTimes(calls);
      expect(
        client.query.mock.calls
          .filter(([sql]) => /^\s*(INSERT|UPDATE|DELETE)\b/.test(sql))
          .map(([sql]) => sql),
      ).toEqual([expect.stringContaining('INSERT INTO annual_closeouts')]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows a draft delivery and its activity without writing money or sending a notice', async () => {
    const { service, db } = makeService('all');
    const closeout = await service.getPreview('group', 2026);
    const member = closeout.members.find((item) => item.userId === 'a')!;
    const preview = await service.previewPayoutMessage('group', 2026, {
      userId: member.userId,
      amount: member.remaining,
      paidAt: '2026-09-28T18:00:00Z',
      reference: 'EJEMPLO',
    });
    expect(preview.message).toContain('*SOMA · Cierre anual 2026*');
    expect(preview.message).toContain('Recibiste 1 préstamo por $100.00');
    expect(preview.message).toContain('Multas pagadas: $6.50');
    expect(preview.message).not.toContain('Te transferimos');
    expect(
      db.query.mock.calls.every(([sql]: [string]) =>
        /^SELECT\b/i.test(sql.trim()),
      ),
    ).toBe(true);
  });
});

describe('AnnualCloseoutService payout safeguards', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-15T12:00:00Z'));
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  function makePayoutService(
    cash: number,
    alreadyPaid = 0,
    duplicate = false,
    debt = 0,
  ) {
    const client = {
      query: jest.fn((sql: string) => {
        if (
          sql === 'BEGIN' ||
          sql === 'COMMIT' ||
          sql === 'ROLLBACK' ||
          sql.includes('pg_advisory_xact_lock')
        )
          return Promise.resolve({ rows: [] });
        if (sql.includes('idempotency_key = $2'))
          return Promise.resolve({
            rows: duplicate ? [{ id: 'existing-id' }] : [],
          });
        if (sql.includes('SELECT snapshot, frozen_at'))
          return Promise.resolve({
            rows: [
              {
                frozen_at: new Date('2026-12-01T00:00:00Z'),
                snapshot: {
                  members: [
                    {
                      userId: 'member-1',
                      fullName: 'Ana',
                      status: 'active',
                      feeRefund: 100,
                      interestRefund: 20,
                      agasajoRefund: 10,
                    },
                  ],
                },
              },
            ],
          });
        // Descuentos del fondo para el aviso (docs/fondo-del-cierre.md): ninguno.
        if (sql.includes("p.method = 'fund'"))
          return Promise.resolve({ rows: [] });
        if (sql.includes('COALESCE(SUM(fee_amount)'))
          return Promise.resolve({
            rows: [
              {
                amount: alreadyPaid,
                fee: alreadyPaid,
                interest: 0,
                agasajo: 0,
              },
            ],
          });
        if (sql.includes('INSERT INTO annual_closeout_payouts'))
          return Promise.resolve({ rows: [{ id: 'new-id' }] });
        if (sql.includes('FROM annual_closeout_payout_proofs'))
          return Promise.resolve({
            rows: [
              {
                id: 'proof-1',
                content: Buffer.from('%PDF-test'),
                mime_type: 'application/pdf',
                file_name: 'transfer.pdf',
              },
            ],
          });
        if (sql.includes('UPDATE annual_closeout_payout_proofs'))
          return Promise.resolve({ rows: [] });
        if (sql.includes('AS group_name FROM savings_groups'))
          return Promise.resolve({ rows: [{ group_name: 'Grupo SOMA' }] });
        if (sql.includes('head_telefono'))
          return Promise.resolve({
            rows: [{ user_id: 'u1', first_name: 'Ana', is_soma: false, telefono: '0990000001', notification_mode: 'own', head_id: null, head_first_name: null, head_telefono: null }],
          });
        if (sql.includes('INSERT INTO notification_logs'))
          return Promise.resolve({ rows: [{ id: 'notice-1' }] });
        if (sql.includes('INSERT INTO annual_closeout_delivery_attempts'))
          return Promise.resolve({ rows: [{ id: 'attempt-1' }] });
        // Pago de gestión (docs/pago-de-gestion.md): sin su migración, nada que descontar.
        if (sql.includes('to_regclass')) return Promise.resolve({ rows: [{ ok: false }] });
        // Egresos pagados con ahorro (docs/pago-de-egreso-con-ahorro.md): ninguno en estas pruebas.
        if (sql.includes('savings_user_id')) return Promise.resolve({ rows: [] });
        throw new Error(`Unexpected query: ${sql}`);
      }),
      release: jest.fn(),
    };
    const db = {
      getClient: jest.fn().mockResolvedValue(client),
      query: jest.fn().mockResolvedValue({
        rows: debt ? [{ user_id: 'member-1', outstanding: String(debt) }] : [],
      }),
    } as any;
    const reports = {
      assertGroupCycle: jest.fn().mockResolvedValue(undefined),
      getMonthlyMetrics: jest.fn().mockResolvedValue({
        global: { physicalCash: cash, totalCollectedAllTime: 500 },
      }),
    } as any;
    return { service: new AnnualCloseoutService(db, reports), client };
  }

  const payout = {
    userId: 'member-1',
    amount: 30,
    paidAt: '2026-12-10T12:00:00Z',
    method: 'cash' as const,
    reference: 'TR-1',
    idempotencyKey: 'key-1',
    debtReviewed: false,
  };

  it('requires an approved balance and available cash before inserting a delivery', async () => {
    const { service, client } = makePayoutService(20);
    await expect(
      service.recordPayout('group', 2026, payout, 'admin'),
    ).rejects.toThrow('efectivo disponible');
    expect(
      client.query.mock.calls.some(([sql]: [string]) =>
        sql.includes('INSERT INTO annual_closeout_payouts'),
      ),
    ).toBe(false);
  });

  it('stores a partial delivery with an explicit component split', async () => {
    const { service, client } = makePayoutService(50, 90);
    await expect(
      service.recordPayout('group', 2026, payout, 'admin'),
    ).resolves.toMatchObject({ id: 'new-id', duplicate: false });
    const insert = client.query.mock.calls.find(([sql]: [string]) =>
      sql.includes('INSERT INTO annual_closeout_payouts'),
    )!;
    expect(insert[1].slice(4, 7)).toEqual([10, 20, 0]);
  });

  it('requires explicit review of remaining obligations without offsetting them automatically', async () => {
    const { service, client } = makePayoutService(50, 0, false, 12);
    await expect(
      service.recordPayout('group', 2026, payout, 'admin'),
    ).rejects.toThrow('obligaciones pendientes');
    expect(
      client.query.mock.calls.some(([sql]: [string]) =>
        sql.includes('INSERT INTO annual_closeout_payouts'),
      ),
    ).toBe(false);
    await expect(
      service.recordPayout(
        'group',
        2026,
        { ...payout, debtReviewed: true },
        'admin',
      ),
    ).resolves.toMatchObject({ id: 'new-id' });
  });

  it('does not insert again when the idempotency key was already used', async () => {
    const { service, client } = makePayoutService(0, 0, true);
    await expect(
      service.recordPayout('group', 2026, payout, 'admin'),
    ).resolves.toMatchObject({ id: 'existing-id', duplicate: true });
    expect(
      client.query.mock.calls.some(([sql]: [string]) =>
        sql.includes('INSERT INTO annual_closeout_payouts'),
      ),
    ).toBe(false);
  });

  it('«Ya le transferí»: sin comprobante también avisa; con comprobante lo enlaza a la entrega y a un aviso durable', async () => {
    // docs/fondo-del-cierre.md: la transferencia ya no exige archivo ni referencia.
    const plain = makePayoutService(100);
    await expect(
      plain.service.recordPayout(
        'group',
        2026,
        { ...payout, method: 'transfer', reference: '', idempotencyKey: 'key-plain' },
        'admin',
      ),
    ).resolves.toMatchObject({ duplicate: false });
    expect(
      plain.client.query.mock.calls.some(([sql]: [string]) =>
        sql.includes('INSERT INTO notification_logs'),
      ),
    ).toBe(true);
    await expect(
      plain.service.recordPayout('group', 2026, { ...payout, method: 'cash', reference: ' ' }, 'admin'),
    ).rejects.toThrow('referencia');

    const { service, client } = makePayoutService(100);
    await expect(
      service.recordPayout(
        'group',
        2026,
        { ...payout, method: 'transfer', proofId: 'proof-1' },
        'admin',
      ),
    ).resolves.toMatchObject({ id: 'new-id', duplicate: false });
    expect(
      client.query.mock.calls.some(([sql]: [string]) =>
        sql.includes('UPDATE annual_closeout_payout_proofs'),
      ),
    ).toBe(true);
    expect(
      client.query.mock.calls.some(([sql]: [string]) =>
        sql.includes('INSERT INTO notification_logs'),
      ),
    ).toBe(true);
  });
});

describe('AnnualCloseoutService agasajo selection', () => {
  it('stores only members of the group and never creates a payout', async () => {
    const client = {
      query: jest.fn((sql: string) => {
        if (sql.includes('SELECT status FROM annual_closeouts'))
          return Promise.resolve({ rows: [] });
        if (sql.includes('FROM group_members'))
          return Promise.resolve({ rows: [{ user_id: 'member-1' }] });
        return Promise.resolve({ rows: [] });
      }),
      release: jest.fn(),
    };
    const db = { getClient: jest.fn().mockResolvedValue(client) } as any;
    const service = new AnnualCloseoutService(db, {
      assertGroupCycle: jest.fn().mockResolvedValue(undefined),
    } as any);
    jest
      .spyOn(service, 'getPreview')
      .mockResolvedValue({ status: 'draft' } as any);

    await service.setAgasajoMode(
      'group',
      2026,
      'selected',
      ['member-1'],
      'admin',
    );

    expect(
      client.query.mock.calls.some(([sql]: [string]) =>
        sql.includes('INSERT INTO annual_closeout_agasajo_members'),
      ),
    ).toBe(true);
    expect(
      client.query.mock.calls.some(([sql]: [string]) =>
        sql.includes('annual_closeout_payouts'),
      ),
    ).toBe(false);
  });
});

describe('AnnualCloseoutService delivery proof and notification', () => {
  const reports = {
    assertGroupCycle: jest.fn().mockResolvedValue(undefined),
  } as any;

  it('rejects a file whose content does not match its MIME type before storing it', async () => {
    const db = {
      query: jest.fn().mockResolvedValue({
        rows: [{ snapshot: { members: [{ userId: 'member-1' }] } }],
      }),
    } as any;
    const service = new AnnualCloseoutService(db, reports);
    await expect(
      service.uploadProof(
        'group',
        2026,
        {
          userId: 'member-1',
          fileName: 'fake.pdf',
          mimeType: 'application/pdf',
          contentBase64: Buffer.from('not a PDF').toString('base64'),
        },
        'admin',
      ),
    ).rejects.toThrow('tipo de archivo');
    expect(db.query).toHaveBeenCalledTimes(1);
  });

  it('retries a failed message without inserting another payout', async () => {
    const client = {
      query: jest.fn((sql: string) => {
        if (sql.includes('FROM notification_logs notice'))
          return Promise.resolve({
            rows: [
              {
                id: 'notice-1',
                phone: 'old',
                user_id: 'u1',
                message: 'Resumen',
                content: Buffer.from('%PDF-test'),
                mime_type: 'application/pdf',
                file_name: 'transfer.pdf',
              },
            ],
          });
        if (sql.includes('head_telefono'))
          return Promise.resolve({
            rows: [{ user_id: 'u1', first_name: 'Ana', is_soma: false, telefono: '0990000001', notification_mode: 'own', head_id: null, head_first_name: null, head_telefono: null }],
          });
        if (sql.includes('INSERT INTO annual_closeout_delivery_attempts'))
          return Promise.resolve({ rows: [{ id: 'attempt-2' }] });
        return Promise.resolve({ rows: [] });
      }),
      release: jest.fn(),
    };
    const db = {
      getClient: jest.fn().mockResolvedValue(client),
      query: jest.fn(),
    } as any;
    const notifications = { enqueueMedia: jest.fn() } as any;
    const service = new AnnualCloseoutService(db, reports, notifications);
    await expect(
      service.retryPayoutNotification('group', 2026, 'payout-1'),
    ).resolves.toMatchObject({ notificationStatus: 'queued' });
    expect(
      client.query.mock.calls.some(([sql]: [string]) =>
        sql.includes('INSERT INTO annual_closeout_payouts'),
      ),
    ).toBe(false);
    expect(notifications.enqueueMedia).toHaveBeenCalledWith(
      '0990000001',
      'Resumen',
      expect.objectContaining({ fileName: 'transfer.pdf' }),
      expect.any(Function),
      expect.any(Object),
    );
  });
});

describe('AnnualCloseoutService approval gate', () => {
  it('cannot freeze a December closeout during September', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-09-26T17:00:00Z'));
    try {
      const service = new AnnualCloseoutService(
        {} as any,
        { assertGroupCycle: jest.fn().mockResolvedValue(undefined) } as any,
      );
      await expect(service.freeze('group', 2026, 'admin')).rejects.toThrow(
        'diciembre',
      );
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('AnnualCloseoutService: el cierre en el panel del socio', () => {
  const GROUP = '11111111-1111-4111-8111-111111111111';
  const snapshot = {
    version: 3,
    members: [
      { userId: 'ana', fullName: 'Pérez - Ana', status: 'active', feeRefund: 220, interestRefund: 19.65, agasajoRefund: 20, agasajoEligible: 20 },
      { userId: 'beto', fullName: 'Ramos - Beto', status: 'active', feeRefund: 999, interestRefund: 99, agasajoRefund: 0 },
    ],
  };
  const make = (opts: { member?: boolean; status?: 'draft' | 'frozen' | null }) => {
    const query = jest.fn((sql: string) => {
      if (sql.includes('FROM savings_groups')) return Promise.resolve({ rows: [{ id: GROUP, cycle_year: 2026 }] });
      if (sql.includes('FROM group_members')) return Promise.resolve({ rows: opts.member === false ? [] : [{ '?column?': 1 }] });
      if (sql.includes('FROM annual_closeouts'))
        return Promise.resolve({ rows: opts.status ? [{ status: opts.status, snapshot: opts.status === 'frozen' ? snapshot : null, frozen_at: new Date('2026-12-02T15:00:00Z') }] : [] });
      if (sql.includes('FROM annual_closeout_payouts'))
        return Promise.resolve({ rows: [{ amount: '100.00', paid_at: new Date('2026-12-10T15:00:00Z'), method: 'cash' }] });
      return Promise.resolve({ rows: [] });
    });
    return { service: new AnnualCloseoutService({ query } as unknown as DatabaseService, {} as unknown as ChargesReportsService), query };
  };

  it('antes de aprobar no muestra montos (cambian con cada cobro)', async () => {
    await expect(make({ status: 'draft' }).service.getMineBySlugOrId('ana', 'grupo-2026')).resolves.toEqual({ groupId: GROUP, year: 2026, status: 'pending' });
    await expect(make({ status: null }).service.getMineBySlugOrId('ana', 'grupo-2026')).resolves.toMatchObject({ status: 'pending' });
  });

  it('aprobado: solo sus montos, lo entregado y lo que falta, sin datos de otros socios', async () => {
    const { service, query } = make({ status: 'frozen' });
    const mine = await service.getMineBySlugOrId('ana', 'grupo-2026');
    expect(mine).toMatchObject({
      status: 'frozen',
      member: { feeRefund: 220, interestRefund: 19.65, agasajoRefund: 20, entitlement: 259.65, paid: 100, remaining: 159.65, paymentStatus: 'partial' },
      payouts: [{ amount: 100, method: 'cash' }],
    });
    expect(JSON.stringify(mine)).not.toContain('Beto');
    expect(JSON.stringify(mine)).not.toContain('999');
    const payoutSql = query.mock.calls.find(([sql]) => sql.includes('FROM annual_closeout_payouts'));
    expect(payoutSql?.[1]).toEqual([GROUP, 2026, 'ana']);
  });

  it('quien no es del grupo no ve nada', async () => {
    await expect(make({ member: false, status: 'frozen' }).service.getMineBySlugOrId('intruso', 'grupo-2026')).rejects.toThrow('No perteneces');
  });
});
