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
    expect(message).toContain('*Cierre anual 2026*');
    expect(message).toContain('interés a repartir $20,00');
    expect(message).toContain('*Tu devolución total: $84,50*');
    expect(message).toContain('Vista previa: saldos sujetos a aprobación.');
    expect(message).not.toMatch(
      /ejemplo|transferencia|comprobante|referencia/i,
    );
    expect(message).not.toMatch(/multa|agasajo|tus préstamos|\$0,00/i);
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
    expect(message).toContain('cuotas a devolver $200,00');
    expect(message).toContain('Préstamos otorgados: 1 por $100,00');
    expect(message).toContain('Préstamos recibidos: 1 por $100,00');
    expect(message).toContain('Multas pagadas: $6,50');
    expect(message).toContain('*Tu devolución total: $145,50*');
    expect(message).toContain('*Transferencia realizada: $50,00*');
    expect(message).toContain('Incluye: cuotas $50,00');
    expect(message).toContain('Pendiente por entregar: $95,50');
    expect(message).toContain('Referencia: TR-1');
    expect(message).toContain('Comprobante adjunto.');
    expect(message).not.toContain('interés $0,00');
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
    expect(message).toContain('*Transferencia realizada: $84,50*');
    expect(message).not.toContain('Pendiente por entregar');
    expect(message).not.toContain('Total entregado hasta hoy');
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
    expect(unpaid).toContain('Multas pendientes: $5,00');
    expect(unpaid).not.toContain('pagadas: $0,00');

    const partial = buildAnnualCloseoutMessage({
      ...base,
      member: { ...ana, finesRegistered: 5, finesPaid: 2 },
    });
    expect(partial).toContain(
      'Multas pagadas: $2,00\nMultas pendientes: $3,00',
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
    expect(message).toContain('cuotas a devolver $4.140,00');
  });
});
