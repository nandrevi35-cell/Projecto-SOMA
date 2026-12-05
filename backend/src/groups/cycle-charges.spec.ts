import { groupDueDate, plannedCycleCharges } from './group-config';

const config = {
  fees: { enabled: true, amount: '20', paymentDayOfMonth: '12', skipDecember: true },
  adminFee: { enabled: true, amount: '0.5', paymentDayOfMonth: '12' },
  agasajo: { enabled: true, amount: '20', months: '4', paymentDayOfMonth: '12' },
};
const year = 2027;
const months = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `${year}-${String(from + i).padStart(2, '0')}`);
const all = ['fee', 'adminFee', 'agasajo'] as ('fee' | 'adminFee' | 'agasajo')[];

describe('plannedCycleCharges («Crear valores del año»)', () => {
  it('crea cada concepto con sus propios meses, monto y vencimiento de la configuración', () => {
    const charges = plannedCycleCharges(config, year, {
      feeMonths: months(1, 11), adminFeeMonths: months(1, 12), agasajo: true,
      members: [{ userId: 'ana', types: all }],
    });
    expect(charges.filter((c) => c.type === 'fee')).toHaveLength(11);
    expect(charges.filter((c) => c.type === 'adminFee')).toHaveLength(12);
    const agasajo = charges.filter((c) => c.type === 'agasajo');
    // Un solo agasajo: guardado en enero, vence el 12 de abril.
    expect(agasajo).toEqual([{ userId: 'ana', type: 'agasajo', amount: 20, period: '2027-01', dueDate: groupDueDate(year, 3, 12) }]);
    expect(charges.find((c) => c.type === 'fee' && c.period === '2027-03')).toMatchObject({
      amount: 20, dueDate: groupDueDate(year, 2, 12),
    });
    expect(charges.find((c) => c.type === 'adminFee')?.amount).toBe(0.5);
  });

  it('cada socio recibe solo los conceptos marcados; SOMA nunca paga gestión', () => {
    const charges = plannedCycleCharges(config, year, {
      feeMonths: ['2027-01'], adminFeeMonths: ['2027-01'], agasajo: true,
      members: [
        { userId: 'ana', types: ['fee', 'adminFee'] },
        { userId: 'beto', types: ['agasajo'] },
        { userId: 'soma', types: all },
        { userId: 'ana', types: all }, // repetido: cuenta la primera vez
      ],
    }, new Set(['soma']));
    expect(charges.map((c) => `${c.userId}:${c.type}`).sort()).toEqual([
      'ana:adminFee', 'ana:fee', 'beto:agasajo', 'soma:agasajo', 'soma:fee',
    ]);
  });

  it('sin agasajo ni meses de un concepto, ese concepto no se crea', () => {
    const charges = plannedCycleCharges(config, year, {
      feeMonths: ['2027-02'], adminFeeMonths: [], agasajo: false, members: [{ userId: 'ana', types: all }],
    });
    expect(charges.map((c) => `${c.type}:${c.period}`)).toEqual(['fee:2027-02']);
  });

  it('rechaza meses de otro año, diciembre sin cuota y conceptos apagados', () => {
    const plan = (over: object) => ({ feeMonths: [], adminFeeMonths: [], agasajo: false, members: [{ userId: 'ana', types: all }], ...over });
    expect(() => plannedCycleCharges(config, year, plan({ feeMonths: ['2028-01'] }))).toThrow('año del ciclo');
    expect(() => plannedCycleCharges(config, year, plan({ feeMonths: ['2027-12'] }))).toThrow('diciembre');
    expect(() => plannedCycleCharges({ ...config, agasajo: { enabled: false } }, year, plan({ agasajo: true }))).toThrow('agasajo no está activa');
    expect(() => plannedCycleCharges(config, year, plan({}))).toThrow('al menos un concepto');
  });

  it('sin día de pago del agasajo usa el de la cuota', () => {
    const charges = plannedCycleCharges(
      { ...config, agasajo: { enabled: true, amount: 20, months: 4 } }, year,
      { feeMonths: [], adminFeeMonths: [], agasajo: true, members: [{ userId: 'ana', types: ['agasajo'] }] },
    );
    expect(charges[0].dueDate).toEqual(groupDueDate(year, 3, 12));
  });
});
