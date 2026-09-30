import {
  configuredGroupCharges,
  groupDueDate,
  validateGroupConfig,
} from './group-config';

describe('group configuration', () => {
  it('uses independent amounts and days for a new cycle and deduplicates selections', () => {
    const charges = configuredGroupCharges(
      {
        fees: {
          enabled: true,
          amount: '37.50',
          frequency: 'monthly',
          paymentDayOfMonth: '31',
        },
        adminFee: { enabled: true, amount: 2, paymentDayOfMonth: 5 },
        agasajo: {
          enabled: true,
          amount: 80,
          months: 3,
          paymentDayOfMonth: 10,
        },
      },
      2027,
      ['a', 'a'],
      ['2027-01', '2027-02', '2027-01'],
    );
    expect(charges).toHaveLength(5);
    expect(
      charges
        .find((c) => c.type === 'fee' && c.period === '2027-02')
        ?.dueDate.toISOString(),
    ).toBe('2027-03-01T04:59:59.999Z');
    expect(charges.find((c) => c.type === 'agasajo')).toMatchObject({
      amount: 80,
      period: '2027-01',
      dueDate: groupDueDate(2027, 2, 10),
    });
    expect(charges.find((c) => c.type === 'adminFee')?.dueDate).toEqual(
      groupDueDate(2027, 0, 5),
    );
  });
  it('does not create disabled modules or a second annual gift', () => {
    expect(
      configuredGroupCharges(
        {
          fees: { enabled: true, amount: 12 },
          agasajo: { enabled: true, amount: 20, months: 2 },
          adminFee: { enabled: false, amount: 9 },
        },
        2028,
        ['a'],
        ['2028-02'],
      ),
    ).toHaveLength(1);
  });
  it('rejects another cycle, unconfigured modules and unsupported weekly settings', () => {
    expect(() =>
      configuredGroupCharges(
        { fees: { enabled: true, amount: 10 } },
        2027,
        ['a'],
        ['2026-12'],
      ),
    ).toThrow();
    expect(() =>
      configuredGroupCharges({}, 2027, ['a'], ['2027-01']),
    ).toThrow();
    expect(() =>
      validateGroupConfig({
        fees: { enabled: true, amount: 10, frequency: 'weekly' },
      }),
    ).toThrow();
  });
  it.each([NaN, Infinity, -1, 'oops'])(
    'rejects invalid monetary settings %s',
    (amount) => {
      expect(() =>
        validateGroupConfig({ fees: { enabled: true, amount } }),
      ).toThrow();
    },
  );
  it('rejects invalid dates and gift terms', () => {
    expect(() =>
      validateGroupConfig({ loans: { enabled: true, paymentDayOfMonth: 32 } }),
    ).toThrow();
    expect(() =>
      validateGroupConfig({
        agasajo: { enabled: true, amount: 10, months: 13 },
      }),
    ).toThrow();
  });
});
