import { GroupsService } from './groups.service';

function setup(
  options: {
    memberStatus?: string;
    missingMember?: boolean;
    alreadyExists?: boolean;
    failMember?: boolean;
  } = {},
) {
  const client = {
    query: jest.fn(async (sql: string) => {
      await Promise.resolve();
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] };
      if (sql.includes('INSERT INTO savings_groups'))
        return { rows: [{ id: 'group-new', slug: 'grupo-new' }] };
      if (sql.includes('INSERT INTO group_members') && options.failMember)
        throw new Error('member failure');
      if (sql.includes('FROM savings_groups'))
        return {
          rows: [
            {
              id: 'group-new',
              cycle_year: 2027,
              modules_config: {
                fees: { enabled: true, amount: 35, paymentDayOfMonth: 20 },
              },
            },
          ],
        };
      if (sql.includes('FROM group_members'))
        return {
          rows: options.missingMember
            ? []
            : [{ user_id: 'member', status: options.memberStatus || 'active' }],
        };
      if (sql.includes('INSERT INTO charges'))
        return { rows: options.alreadyExists ? [] : [{ id: 'charge' }] };
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  const db = {
    getClient: () => Promise.resolve(client),
    query: jest.fn(),
  } as unknown as ConstructorParameters<typeof GroupsService>[0];
  return {
    client,
    service: new GroupsService(
      db,
      {} as ConstructorParameters<typeof GroupsService>[1],
      {} as ConstructorParameters<typeof GroupsService>[2],
    ),
  };
}

describe('new savings groups', () => {
  it('creates membership and disabled automation in the same transaction', async () => {
    const { service, client } = setup();
    await service.createGroup(
      'Grupo nuevo',
      ['member', 'member'],
      undefined,
      2027,
    );
    const calls = client.query.mock.calls.map(([sql]) => sql);
    expect(
      calls.filter((sql) => sql.includes('INSERT INTO group_members')),
    ).toHaveLength(1);
    expect(
      calls.some(
        (sql) => sql.includes('auto_payment_config') && sql.includes('false'),
      ),
    ).toBe(true);
    expect(calls.at(-1)).toBe('COMMIT');
    expect(client.release).toHaveBeenCalled();
    const insert = client.query.mock.calls.find(([sql]) =>
      sql.includes('INSERT INTO savings_groups'),
    );
    expect(insert?.[1]?.[4]).toMatchObject({
      fees: { enabled: false, skipDecember: true },
    });
  });
  it('rolls back the group if membership cannot be created', async () => {
    const { service, client } = setup({ failMember: true });
    await expect(
      service.createGroup('Grupo nuevo', ['member'], undefined, 2027),
    ).rejects.toThrow();
    expect(client.query.mock.calls.map(([sql]) => sql)).toContain('ROLLBACK');
    expect(client.query.mock.calls.map(([sql]) => sql)).not.toContain('COMMIT');
  });
  it('creates configured charges without overwriting existing amounts', async () => {
    const { service, client } = setup({ alreadyExists: true });
    expect(
      await service.generateConfiguredFees('grupo-new', {
        memberIds: ['member'],
        months: ['2027-02'],
      }),
    ).toMatchObject({ count: 0 });
    const sql = client.query.mock.calls.find(([sql]) =>
      sql.includes('INSERT INTO charges'),
    )?.[0];
    expect(sql).toContain('DO NOTHING');
    expect(sql).not.toContain('DO UPDATE');
  });
  it.each([
    { memberStatus: 'suspended' },
    { memberStatus: 'settled' },
    { missingMember: true },
  ])(
    'rejects ineligible members before writing charges: %s',
    async (options) => {
      const { service, client } = setup(options);
      await expect(
        service.generateConfiguredFees('grupo-new', {
          memberIds: ['member'],
          months: ['2027-01'],
        }),
      ).rejects.toThrow();
      expect(
        client.query.mock.calls.some(([sql]) =>
          sql.includes('INSERT INTO charges'),
        ),
      ).toBe(false);
      expect(client.query.mock.calls.map(([sql]) => sql)).toContain('ROLLBACK');
    },
  );
});

describe('family links of reusable groups', () => {
  function familyService(
    rows: { user_id: string; family_head_id: string | null }[],
  ) {
    const client = {
      query: jest.fn().mockResolvedValue({ rows }),
      release: jest.fn(),
    };
    const db = {
      getClient: () => Promise.resolve(client),
    } as unknown as ConstructorParameters<typeof GroupsService>[0];
    return {
      client,
      service: new GroupsService(
        db,
        {} as ConstructorParameters<typeof GroupsService>[1],
        {} as ConstructorParameters<typeof GroupsService>[2],
      ),
    };
  }
  const groupId = '00000000-0000-4000-8000-000000000001';
  it('rejects a responsible member from another group', async () => {
    const { service, client } = familyService([
      { user_id: 'dependent', family_head_id: null },
    ]);
    await expect(
      service.assignFamilyHead(groupId, 'dependent', 'foreign'),
    ).rejects.toThrow('mismo grupo');
    expect(
      client.query.mock.calls.some(([sql]) => String(sql).startsWith('UPDATE')),
    ).toBe(false);
  });
  it('rejects a cycle and accepts a valid family without altering financial records', async () => {
    const invalid = familyService([
      { user_id: 'dependent', family_head_id: null },
      { user_id: 'head', family_head_id: 'dependent' },
    ]);
    await expect(
      invalid.service.assignFamilyHead(groupId, 'dependent', 'head'),
    ).rejects.toThrow('ciclo');
    const valid = familyService([
      { user_id: 'dependent', family_head_id: null },
      { user_id: 'head', family_head_id: null },
    ]);
    await expect(
      valid.service.assignFamilyHead(groupId, 'dependent', 'head'),
    ).resolves.toEqual({ success: true });
    expect(
      valid.client.query.mock.calls.filter(([sql]) =>
        String(sql).startsWith('UPDATE'),
      ),
    ).toHaveLength(1);
    expect(valid.client.query).toHaveBeenCalledWith('COMMIT');
  });
});
