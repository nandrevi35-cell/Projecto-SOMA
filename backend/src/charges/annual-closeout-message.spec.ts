import { buildAnnualCloseoutMessage } from './annual-closeout-message';

const daniel = {
  userId: 'one',
  fullName: 'Caicedo - Daniel',
  status: 'active',
  feeRefund: 120,
  interestRefund: 15.5,
  agasajoRefund: 10,
  loanCount: 1,
  loanCapitalDisbursed: 100,
  interestGenerated: 8,
  finesRegistered: 6.5,
  finesPaid: 6.5,
};
const ana = {
  userId: 'two',
  fullName: 'Vera - Ana',
  status: 'active',
  feeRefund: 80,
  interestRefund: 4.5,
  agasajoRefund: 0,
  loanCount: 0,
  loanCapitalDisbursed: 0,
  interestGenerated: 0,
  finesRegistered: 0,
  finesPaid: 0,
};

describe('annual closeout member message', () => {
  it('keeps the draft message focused on real activity and omits zero values', () => {
    const message = buildAnnualCloseoutMessage({
      groupName: 'SOMA',
      year: 2026,
      member: ana,
      groupMembers: [daniel, ana],
      amount: 84.5,
      feeAmount: 80,
      interestAmount: 4.5,
      agasajoAmount: 0,
      paidTotal: 84.5,
      paidAt: new Date('2026-09-28T18:00:00Z'),
      reference: 'EJEMPLO',
      isDraft: true,
    });
    expect(message).toContain('Hola, Ana.');
    expect(message).toContain('*SOMA · Cierre anual 2026*');
    expect(message).toContain('se reparten $20.00 de intereses');
    expect(message).toContain('*Te corresponden $84.50 en total:*');
    expect(message).toContain('Vista previa: los montos pueden cambiar hasta que el cierre se apruebe.');
    expect(message).not.toMatch(
      /ejemplo|transferencia|comprobante|referencia/i,
    );
    expect(message).not.toMatch(/multa|agasajo|tus préstamos|\$0\.00/i);
  });

  it('fondo del cierre: cuenta lo descontado y la transferencia final sin comprobante ni referencia', () => {
    // docs/fondo-del-cierre.md: 145.50 = 30 descontados (préstamo suyo + multa de Ana) + 115.50 transferidos.
    const message = buildAnnualCloseoutMessage({
      groupName: 'SOMA',
      year: 2026,
      member: daniel,
      groupMembers: [daniel, ana],
      amount: 115.5,
      feeAmount: 90,
      interestAmount: 15.5,
      agasajoAmount: 10,
      paidTotal: 145.5,
      paidAt: new Date('2026-12-20T18:00:00Z'),
      reference: '',
      hasProof: false,
      fundDebits: [
        { amount: 25, forName: null, items: [{ type: 'loan_capital', period: '2026-12', amount: 20 }, { type: 'loan_interest', period: '2026-12', amount: 5 }] },
        { amount: 5, forName: 'Ana', items: [{ type: 'fine', period: '2026-11', amount: 5 }] },
      ],
    });
    expect(message).toContain('*De lo que te corresponde se pagaron $30.00 en valores pendientes:*');
    expect(message).toContain('• Préstamo (capital) de diciembre: *$20.00*');
    expect(message).toContain('De Ana:\n• Multa de noviembre: *$5.00*');
    expect(message).toContain('*Te transferimos $115.50* el 20/12/2026.');
    expect(message).not.toMatch(/referencia|Comprobante adjunto/);
    expect(message).toContain('✅ Con esto recibiste todo lo que te corresponde.');
  });

  it('fondo del cierre con saldo por entregar: separa lo recibido de lo pagado con el fondo', () => {
    const message = buildAnnualCloseoutMessage({
      groupName: 'SOMA', year: 2026, member: daniel, groupMembers: [daniel, ana],
      amount: 50, feeAmount: 50, interestAmount: 0, agasajoAmount: 0, paidTotal: 80,
      paidAt: new Date('2026-12-20T18:00:00Z'), reference: 'TR-2',
      fundDebits: [{ amount: 30, forName: null, items: [{ type: 'loan_capital', period: '2026-12', amount: 30 }] }],
    });
    expect(message).toContain('Hasta hoy recibiste $50.00 y se pagaron $30.00 con tu fondo; *falta entregarte $65.50*.');
  });

  it('shows actual member activity and the components of a partial transfer', () => {
    const message = buildAnnualCloseoutMessage({
      groupName: 'SOMA',
      year: 2026,
      member: daniel,
      groupMembers: [daniel, ana],
      amount: 50,
      feeAmount: 50,
      interestAmount: 0,
      agasajoAmount: 0,
      paidTotal: 50,
      paidAt: new Date('2026-12-20T18:00:00Z'),
      reference: 'TR-1',
    });
    expect(message).toContain('se devuelven $200.00 de cuotas');
    expect(message).toContain('Se dio 1 préstamo por $100.00.');
    expect(message).toContain('Recibiste 1 préstamo por $100.00');
    expect(message).toContain('Multas pagadas: $6.50');
    expect(message).toContain('*Te corresponden $145.50 en total:*');
    expect(message).toContain('*Te transferimos $50.00* el 20/12/2026 (referencia TR-1). Comprobante adjunto.');
    expect(message).toContain('Hasta hoy recibiste $50.00; *falta entregarte $95.50*.');
    expect(message).not.toContain('intereses $0.00');
  });

  it('omits the remaining balance once the full amount has been delivered', () => {
    const message = buildAnnualCloseoutMessage({
      groupName: 'SOMA',
      year: 2026,
      member: ana,
      groupMembers: [ana],
      amount: 84.5,
      feeAmount: 80,
      interestAmount: 4.5,
      agasajoAmount: 0,
      paidTotal: 84.5,
      paidAt: new Date('2026-12-20T18:00:00Z'),
      reference: 'TR-2',
    });
    expect(message).toContain('*Te transferimos $84.50*');
    expect(message).toContain('Incluye: cuotas $80.00 · intereses $4.50.');
    expect(message).toContain('Con esto recibiste todo lo que te corresponde.');
    expect(message).not.toContain('falta entregarte');
  });

  it('describes unpaid and partially paid fines without reporting zero payments', () => {
    const base = {
      groupName: 'SOMA',
      year: 2026,
      groupMembers: [ana],
      amount: 84.5,
      feeAmount: 80,
      interestAmount: 4.5,
      agasajoAmount: 0,
      paidTotal: 84.5,
      paidAt: new Date('2026-09-28T18:00:00Z'),
      reference: 'EJEMPLO',
      isDraft: true,
    };
    const unpaid = buildAnnualCloseoutMessage({
      ...base,
      member: { ...ana, finesRegistered: 5, finesPaid: 0 },
    });
    expect(unpaid).toContain('Multas sin pagar: $5.00');
    expect(unpaid).not.toContain('pagadas: $0.00');

    const partial = buildAnnualCloseoutMessage({
      ...base,
      member: { ...ana, finesRegistered: 5, finesPaid: 2 },
    });
    expect(partial).toContain(
      'Multas pagadas: $2.00\nMultas sin pagar: $3.00',
    );
  });

  it('separates thousands in group totals', () => {
    const message = buildAnnualCloseoutMessage({
      groupName: 'SOMA',
      year: 2026,
      member: { ...ana, feeRefund: 4140 },
      groupMembers: [{ ...ana, feeRefund: 4140 }],
      amount: 4144.5,
      feeAmount: 4140,
      interestAmount: 4.5,
      agasajoAmount: 0,
      paidTotal: 4144.5,
      paidAt: new Date('2026-09-28T18:00:00Z'),
      reference: 'EJEMPLO',
      isDraft: true,
    });
    expect(message).toContain('se devuelven $4,140.00 de cuotas');
  });
});
