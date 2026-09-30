import { describe, it, expect } from 'vitest';
import {
  conceptKeyForCharge,
  enrichAll,
  computeKpis,
  savingsSeriesStacked,
  conceptBreakdown,
  pendingComposition,
  buildMatrix,
  buildLoanViews,
  periodLabel,
  fmtMoney,
  fmtMoney2,
  type RawCharge,
} from './memberFinance';

// Matemática de dinero del panel de miembro. Debe mantenerse coherente con el backend
// (fine-utils) y con financialUtils, del que reutiliza la fórmula de multa.

// Config con multa fija de $2 sobre aportes -> multa determinística en los tests.
const groupConfig = { fees: { fineType: 'fixed', fineAmount: 2 } };
const now = new Date('2026-07-20T12:00:00Z');

// Set de cargos de ejemplo:
const raw: RawCharge[] = [
  // ahorro pagado (mayo)
  { id: 'a', type: 'fee', amount: 10, paid_amount: 10, status: 'paid', due_date: '2026-05-15T20:00:00Z', period: '2026-05' },
  { id: 'b', type: 'agasajo', amount: 5, paid_amount: 5, status: 'paid', due_date: '2026-05-15T20:00:00Z', period: '2026-05' },
  // cuota vencida e impaga (junio) -> mora + multa fija $2
  { id: 'c', type: 'fee', amount: 10, paid_amount: 0, status: 'pending', due_date: '2026-06-15T20:00:00Z', period: '2026-06' },
  // préstamo futuro (agosto), impago, sin mora todavía
  { id: 'd', type: 'loan_capital', amount: 150, paid_amount: 0, status: 'pending', due_date: '2026-08-15T20:00:00Z', period: '2026-08', loan_id: 'L1' },
  { id: 'e', type: 'loan_interest', amount: 30, paid_amount: 0, status: 'pending', due_date: '2026-08-15T20:00:00Z', period: '2026-08', loan_id: 'L1' },
];
const charges = enrichAll(raw, groupConfig, now);

describe('conceptKeyForCharge', () => {
  it('mapea cada tipo a su concepto', () => {
    expect(conceptKeyForCharge('fee')).toBe('fee');
    expect(conceptKeyForCharge('loan_capital')).toBe('capital');
    expect(conceptKeyForCharge('loan_interest')).toBe('interest');
    expect(conceptKeyForCharge('adminFee')).toBe('admin');
    expect(conceptKeyForCharge('desconocido')).toBe('fee');
  });
});

describe('enrichCharge', () => {
  it('marca liveStatus paid/overdue/pending correctamente', () => {
    const byId = Object.fromEntries(charges.map((c) => [c.id, c]));
    expect(byId.a.liveStatus).toBe('paid');
    expect(byId.c.liveStatus).toBe('overdue'); // vencida e impaga
    expect(byId.d.liveStatus).toBe('pending'); // futura
  });
  it('multa viva solo en cargos vencidos que la generan', () => {
    const byId = Object.fromEntries(charges.map((c) => [c.id, c]));
    expect(byId.c.fine).toBe(2);   // fee vencida -> $2 fija
    expect(byId.c.totalPending).toBe(12);
    expect(byId.d.fine).toBe(0);   // loan_capital nunca genera multa
    expect(byId.a.fine).toBe(0);   // pagada
  });
});

describe('computeKpis', () => {
  const k = computeKpis(charges, now);
  it('ahorro = fee + agasajo pagados', () => {
    expect(k.ahorroCuotas).toBe(10);
    expect(k.ahorroAgasajo).toBe(5);
    expect(k.ahorroTotal).toBe(15);
  });
  it('deuda separa base y multa', () => {
    expect(k.deudaBase).toBe(190);   // 10 + 150 + 30
    expect(k.deudaMulta).toBe(2);
    expect(k.deudaPendiente).toBe(192);
  });
  it('saldo de préstamo separa capital e interés', () => {
    expect(k.prestamoCapital).toBe(150);
    expect(k.prestamoInteres).toBe(30);
    expect(k.saldoPrestamo).toBe(180);
  });
  it('cumplimiento = pagados / vencidos-a-la-fecha', () => {
    // vencidos a la fecha: 2 pagados (mayo) + 1 impago (junio) = 3 -> 2/3
    expect(k.cumplimiento).toBe(67);
    expect(k.enMora).toBe(1);
    expect(k.proximoVencimiento?.id).toBe('c'); // la más próxima entre las abiertas
  });
});

describe('savingsSeriesStacked', () => {
  it('acumula cuota y agasajo por período', () => {
    const s = savingsSeriesStacked(charges);
    expect(s).toHaveLength(1); // solo mayo tiene ahorro pagado
    expect(s[0]).toMatchObject({ period: '2026-05', cuota: 10, agasajo: 5, cumTotal: 15 });
  });
});

describe('conceptBreakdown / pendingComposition', () => {
  it('agrega pagado/pendiente/multa por concepto', () => {
    const b = conceptBreakdown(charges);
    const fee = b.find((x) => x.key === 'fee')!;
    expect(fee).toMatchObject({ paid: 10, pending: 10, fine: 2, count: 2 });
  });
  it('composición manda la multa al bucket "fine"', () => {
    const comp = pendingComposition(charges);
    const byKey = Object.fromEntries(comp.map((c) => [c.key, c.amount]));
    expect(byKey.fee).toBe(10);
    expect(byKey.capital).toBe(150);
    expect(byKey.interest).toBe(30);
    expect(byKey.fine).toBe(2);
  });
});

describe('buildMatrix', () => {
  it('ubica los cargos en su mes y usa el peor estado por celda', () => {
    const rows = buildMatrix(charges, 2026);
    const feeRow = rows.find((r) => r.key === 'fee')!;
    expect(feeRow.cells[4].status).toBe('paid');     // mayo
    expect(feeRow.cells[4].amount).toBe(10);
    expect(feeRow.cells[5].status).toBe('overdue');  // junio
    expect(feeRow.total).toBe(20);
  });
});

describe('buildLoanViews', () => {
  it('arma capital/interés y progreso del préstamo', () => {
    const loans = [{ id: 'L1', original_amount: 150, interest_rate: 5, term_months: 1, status: 'active' }];
    const [v] = buildLoanViews(loans, charges);
    expect(v.capitalTotal).toBe(150);
    expect(v.interestTotal).toBe(30);
    expect(v.remaining).toBe(180);
    expect(v.progress).toBe(0);
    expect(v.installments).toHaveLength(1);
  });
});

describe('formato', () => {
  it('periodLabel', () => {
    expect(periodLabel('2026-07')).toBe('Jul 26');
    expect(periodLabel('bad')).toBe('bad');
  });
  it('fmtMoney muestra centavos solo si no son redondos', () => {
    expect(fmtMoney(5)).toBe('$5');
    expect(fmtMoney(5.5)).toBe('$5.50');
    expect(fmtMoney2(5)).toBe('$5.00');
  });
});

describe('preserved charge rules in member reports', () => {
  it('keeps the original fine after changing the group rules', () => {
    const original = { ...raw[2], rules_config: groupConfig };
    const changed = { fees: { enabled: false, fineType: 'fixed', fineAmount: 99 } };
    expect(enrichAll([original], changed, now)[0].fine).toBe(2);
    expect(enrichAll([{ ...original, rules_config: {} }], changed, now)[0].fine).toBe(0);
  });
});


describe('configured fine bases match collection logic', () => {
  it('excludes capital from a historical combined loan fine', () => {
    const loan = { id: 'L1', amount: 200, interest_rate: 5 };
    const charge: RawCharge = { ...raw[2], type: 'loan_payment', amount: 60, loan_id: 'L1', rules_config: { loans: { fineType: 'percentage_fixed', finePercentage: 10 } } };
    expect(enrichAll([charge], {}, now, [loan])[0].fine).toBe(1);
  });
  it('does not deduct a collected fine from the unpaid principal', () => {
    const charge = { ...raw[2], amount: 20, paid_amount: 7, fine_amount: 2, status: 'partial' };
    const enriched = enrichAll([charge], groupConfig, now);
    expect(enriched[0].pendingBase).toBe(15);
    expect(enriched[0].paidNum).toBe(5);
    expect(computeKpis(enriched, now).ahorroCuotas).toBe(5);
  });
});
