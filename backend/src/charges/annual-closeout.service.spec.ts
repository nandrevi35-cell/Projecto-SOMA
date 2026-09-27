import { AnnualCloseoutService } from './annual-closeout.service';
import { calculateInterestDistribution } from './interest-distribution-calculator';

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
      query: jest.fn((sql: string) => {
        if (sql.includes('AS outstanding'))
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
        if (sql.includes('FROM charges c'))
          return Promise.resolve({
            rows: [
              { user_id: 'a', type: 'fee', refundable: '100' },
              { user_id: 'a', type: 'agasajo', refundable: '20' },
              { user_id: 'b', type: 'fee', refundable: '0' },
            ],
          });
        throw new Error(`Unexpected query: ${sql}`);
      }),
    } as any;
    const reports = {
      assertGroupCycle: jest.fn().mockResolvedValue(undefined),
      getInterestDistribution: jest.fn().mockResolvedValue(report),
      getMonthlyMetrics: jest.fn().mockResolvedValue({
        global: { physicalCash: 150, totalCollectedAllTime: 300 },
      }),
    } as any;
    return { service: new AnnualCloseoutService(db, reports), db, reports };
  }

  it('matches the annual collected-interest distribution, including adjustments', async () => {
    const preview = await makeService('none').service.getPreview('group', 2026);
    for (const member of report.current.distribution) {
      expect(
        preview.members.find((item) => item.userId === member.userId)
          ?.interestRefund,
      ).toBe(member.payout);
    }
    expect(preview.members.reduce((sum, member) => sum + member.interestRefund, 0)).toBe(150);
    const suspended = preview.members.find((member) => member.userId === 'b')!;
    const active = preview.members.find((member) => member.userId === 'a')!;
    expect(suspended.suspensionWithheld).toBeGreaterThan(0);
    expect(active.suspensionRedistribution).toBe(suspended.suspensionWithheld);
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
    expect(after.members.find((member) => member.userId === 'a')?.interestRefund)
      .toBe(changed.distribution.find((member) => member.userId === 'a')?.payout);
    expect(after.totals.entitlement).not.toBe(before.totals.entitlement);
  });

  it('blocks a payable preview when suspended interest has no eligible active recipient', async () => {
    const { service, reports } = makeService('none');
    reports.getInterestDistribution.mockResolvedValueOnce({
      ...report,
      current: calculateInterestDistribution(
        [
          { ...participants[0], interestGenerated: 0 },
          participants[1],
        ],
        150,
        false,
      ),
    });
    await expect(service.getPreview('group', 2026)).rejects.toThrow(
      'No hay socios activos que cumplan el 65 %',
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
    method: 'transfer' as const,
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
    const service = new AnnualCloseoutService(db, { assertGroupCycle: jest.fn().mockResolvedValue(undefined) } as any);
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

describe('AnnualCloseoutService approval gate', () => {
  it('cannot freeze a December closeout during September', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-09-26T17:00:00Z'));
    try {
      const service = new AnnualCloseoutService({} as any, { assertGroupCycle: jest.fn().mockResolvedValue(undefined) } as any);
      await expect(service.freeze('group', 2026, 'admin')).rejects.toThrow('diciembre');
    } finally {
      jest.useRealTimers();
    }
  });
});
