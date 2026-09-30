import { ExtraActivitiesService } from './extra-activities.service';

function database() {
  const client = {
    query: jest
      .fn<Promise<{ rows: unknown[] }>, [string, unknown[]?]>()
      .mockResolvedValue({ rows: [] }),
    release: jest.fn(),
  };
  const db = {
    query: jest
      .fn<Promise<{ rows: unknown[] }>, [string, unknown[]?]>()
      .mockResolvedValue({ rows: [{ id: 'activity' }] }),
    getPool: () => ({ connect: () => Promise.resolve(client) }),
  };
  return { client, db };
}

describe('ExtraActivitiesService rule safety', () => {
  it('rejects creation when the module is disabled without creating financial records', async () => {
    const { client, db } = database();
    client.query.mockImplementation((sql: string) =>
      Promise.resolve({
        rows: sql.includes('FROM savings_groups')
          ? [{ cycle_year: 2026, modules_config: {} }]
          : [],
      }),
    );
    await expect(
      new ExtraActivitiesService(
        db as unknown as ConstructorParameters<
          typeof ExtraActivitiesService
        >[0],
      ).createActivity({
        groupId: 'g',
        name: 'Venta',
        unitLabel: 'unidad',
        termMonths: 1,
        paymentDeadlineDay: 31,
        investmentCost: 5,
        assignments: [{ memberId: 'member', quantity: 1, pricePerUnit: 10 }],
      }),
    ).rejects.toThrow('desactivado');
    expect(
      client.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO')),
    ).toBe(false);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });

  it('rejects replacement of financial terms without deleting charges or assignments', async () => {
    const { client, db } = database();
    client.query.mockImplementation((sql: string) =>
      Promise.resolve({
        rows: sql.includes('FROM extra_activities')
          ? [{ term_months: 1, payment_deadline_day: 15, investment_cost: '5' }]
          : sql.includes('FROM extra_activity_assignments')
            ? [{ user_id: 'member', quantity: 1, price_per_unit: 10 }]
            : [],
      }),
    );
    await expect(
      new ExtraActivitiesService(
        db as unknown as ConstructorParameters<
          typeof ExtraActivitiesService
        >[0],
      ).updateActivity('activity', {
        groupId: 'g',
        name: 'Venta',
        unitLabel: 'unidad',
        termMonths: 1,
        paymentDeadlineDay: 15,
        investmentCost: 5,
        assignments: [{ memberId: 'member', quantity: 1, pricePerUnit: 99 }],
      }),
    ).rejects.toThrow('no se pueden reemplazar');
    expect(
      client.query.mock.calls.some(
        ([sql]) => sql.includes('DELETE') || sql.includes('INSERT'),
      ),
    ).toBe(false);
  });

  it('archives without deleting any record', async () => {
    const { db } = database();
    await expect(
      new ExtraActivitiesService(
        db as unknown as ConstructorParameters<
          typeof ExtraActivitiesService
        >[0],
      ).deleteActivity('activity'),
    ).resolves.toEqual({ success: true });
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining("status = 'archived'"),
      ['activity'],
    );
    expect(db.query.mock.calls.some(([sql]) => sql.includes('DELETE'))).toBe(
      false,
    );
  });
});
