import { failedMonths, failedMonthsLimit, recentlyFailed, summarizeFailures, type FailureCharge } from './failed-months';

// Vencimientos como los genera SOMA: fin del día 15 en Ecuador (04:59:59.999Z del 16).
const due = (month: string) => `2027-${month}-16T04:59:59.999Z`;
const charge = (over: Partial<FailureCharge> & Pick<FailureCharge, 'type' | 'period'>): FailureCharge => ({
  amount: 20,
  status: 'pending',
  due_date: due(over.period.slice(5)),
  ...over,
});
const now = new Date('2027-06-20T15:00:00Z');

describe('meses fallados', () => {
  it('pagar el mismo día del vencimiento (aun de noche en Ecuador) no es fallo; un día después sí', () => {
    const months = failedMonths([
      // 23:30 del 15 en Ecuador = 04:30Z del 16: a tiempo.
      charge({ type: 'fee', period: '2027-01', status: 'paid', paid_at: '2027-01-16T04:30:00Z' }),
      // 00:30 del 16 en Ecuador: tarde.
      charge({ type: 'fee', period: '2027-02', status: 'paid', paid_at: '2027-02-16T05:30:00Z' }),
    ], now);
    expect(months.map((m) => m.period)).toEqual(['2027-02']);
    expect(months[0].items[0]).toMatchObject({ type: 'fee', daysLate: 1 });
  });

  it('cuota y préstamo atrasados en el mismo mes son UN fallo', () => {
    const months = failedMonths([
      charge({ type: 'fee', period: '2027-03', status: 'paid', paid_at: '2027-03-20T15:00:00Z' }),
      charge({ type: 'loan_capital', period: '2027-03', amount: 50 }),
      charge({ type: 'loan_interest', period: '2027-03', amount: 5 }),
    ], now);
    expect(months).toHaveLength(1);
    expect(months[0].items.map((i) => i.type)).toEqual(['fee', 'loan_capital', 'loan_interest']);
    expect(months[0].items.find((i) => i.type === 'loan_capital')?.paidAt).toBeNull();
  });

  it('lo que aún no vence no es fallo, y lo impago ya vencido sí', () => {
    const months = failedMonths([
      charge({ type: 'fee', period: '2027-06' }), // vence el 15 de junio; hoy es 20 → fallo
      charge({ type: 'fee', period: '2027-07' }), // todavía no vence
      charge({ type: 'fee', period: '2027-05', status: 'partial' }),
    ], now);
    expect(months.map((m) => m.period)).toEqual(['2027-05', '2027-06']);
  });

  it('no cuentan gestión, agasajo, multas, actividades, ahorro extra, interés condonado ni capital consolidado', () => {
    expect(failedMonths([
      charge({ type: 'adminFee', period: '2027-01', amount: 0.5 }),
      charge({ type: 'agasajo', period: '2027-01' }),
      charge({ type: 'fine', period: '2027-01' }),
      charge({ type: 'extra_activity', period: '2027-01' }),
      charge({ type: 'extra_savings', period: '2027-01' }),
      charge({ type: 'loan_interest', period: '2027-01', interest_waived: true }),
      charge({ type: 'loan_interest', period: '2027-02', amount: 0 }),
      charge({ type: 'loan_capital', period: '2027-03', notes: 'Capital consolidado (retiro)' }),
    ], now)).toEqual([]);
  });

  it('un cargo pagado sin fecha de pago se da por pagado a tiempo (no se inventa un fallo)', () => {
    expect(failedMonths([charge({ type: 'fee', period: '2027-01', status: 'paid', paid_at: null })], now)).toEqual([]);
  });

  it('cuenta en todo el ciclo y marca para suspender al llegar al límite, solo si sigue activo', () => {
    const months = failedMonths(['01', '04', '06'].map((m) => charge({ type: 'fee', period: `2027-${m}` })), now);
    expect(summarizeFailures(months, 3, 'active')).toMatchObject({ count: 3, limit: 3, toSuspend: true, lastWarning: false });
    expect(summarizeFailures(months.slice(0, 2), 3, 'active')).toMatchObject({ count: 2, toSuspend: false, lastWarning: true });
    expect(summarizeFailures(months, 3, 'suspended').toSuspend).toBe(false);
    expect(summarizeFailures(months, 0, 'active')).toMatchObject({ limit: 0, toSuspend: false });
  });

  it('el límite apagado o inválido vale 0', () => {
    expect([null, undefined, 0, -1, 2.5, 13, 'x'].map(failedMonthsLimit)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(failedMonthsLimit('4')).toBe(4);
  });

  it('solo se avisan los fallos recientes', () => {
    const months = failedMonths([charge({ type: 'fee', period: '2027-01' }), charge({ type: 'fee', period: '2027-06' })], now);
    expect(recentlyFailed(months, now).map((m) => m.period)).toEqual(['2027-06']);
  });
});
