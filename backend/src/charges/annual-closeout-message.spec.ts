import { buildAnnualCloseoutMessage } from './annual-closeout-message';

describe('annual closeout transfer message', () => {
  it('marks a draft as a simulation without claiming delivery or attachment', () => {
    const member = {
      userId: 'one',
      fullName: 'Caicedo - Daniel',
      status: 'active',
      feeRefund: 120,
      interestRefund: 15.5,
      agasajoRefund: 10,
      outstandingDebt: 5,
    };
    const message = buildAnnualCloseoutMessage({
      groupName: 'SOMA',
      year: 2026,
      member,
      groupMembers: [member],
      amount: 145.5,
      feeAmount: 120,
      interestAmount: 15.5,
      agasajoAmount: 10,
      paidTotal: 145.5,
      paidAt: new Date('2026-09-28T18:00:00Z'),
      reference: 'EJEMPLO',
      isDraft: true,
    });
    expect(message).toContain('SIMULACIÓN · Cierre anual 2026');
    expect(message).toContain('Ejemplo de entrega · no realizada');
    expect(message).toContain('Deuda pendiente en esta simulación: $5,00');
    expect(message).not.toContain('Entrega confirmada');
    expect(message).not.toContain('Adjuntamos el comprobante');
  });

  it('reconciles group activity and a partial member delivery without repeating money', () => {
    const message = buildAnnualCloseoutMessage({
      groupName: 'SOMA',
      year: 2026,
      member: {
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
      },
      groupMembers: [
        {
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
        },
        {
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
        },
      ],
      amount: 50,
      feeAmount: 50,
      interestAmount: 0,
      agasajoAmount: 0,
      paidTotal: 50,
      paidAt: new Date('2026-12-20T18:00:00Z'),
      reference: 'TR-1',
    });
    expect(message).toContain(
      'Cuotas a devolver: $200,00 · Interés asignado: $20,00',
    );
    expect(message).toContain('Total a recibir: $145,50');
    expect(message).toContain(
      'Total recibido: $50,00. Saldo por entregar: $95,50',
    );
    expect(message).toContain('Referencia: TR-1');
    expect(message).toContain('Préstamos otorgados en 2026: 1 por $100,00');
    expect(message).toContain('Interés cobrado por préstamos: $8,00');
    expect(message).toContain('Multas cobradas: $6,50');
    expect(message).toContain(
      'Interés cobrado generado por tus préstamos: $8,00',
    );
    expect(message).toContain('Multas registradas: $6,50 · Pagadas: $6,50');
  });
});
