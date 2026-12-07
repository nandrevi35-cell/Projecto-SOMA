import {
  buildAccessMessage,
  buildAdminReceiptAlertMessage,
  buildReceiptConfirmationMessage,
  buildReceiptDismissedMessage,
  buildReceiptMessage,
  buildReceiptPendingReviewMessage,
  buildVoucherReversalMessage,
  ecDate,
  money,
  suspendedMonthsLeft, nextDueFrom } from './message-catalog';

describe('catálogo de WhatsApp', () => {
  it('nunca confirma como registrado un comprobante ilegible', () => {
    const text = buildReceiptMessage('receipt_processing_failed', {
      firstName: 'Ana',
    });
    expect(text).toContain('todavía no está registrado');
    expect(text).not.toContain('$');
  });

  it('al quedar al día dice el próximo pago real, no «cuotas de los próximos meses»', () => {
    const text = buildReceiptConfirmationMessage({
      firstName: 'Ana', groupName: 'Ahorro 2026', reference: '0045', amount: 20,
      people: [{ name: 'Ana Vera', amount: 20 }], pendingAmount: 0,
      nextDue: { amount: 20.5, dueDate: '2027-01-13T04:59:59.999Z' },
    });
    expect(text).toContain('*SOMA · Pago registrado*');
    expect(text).toContain('Registramos un pago de *$20.00*. Número de comprobante: 0045.');
    expect(text).toContain('✅ Quedas al día. Tu próximo pago es de $20.50 y vence el 12/01/2027.');
    expect(text).not.toContain('próximos meses');
    expect(text).not.toContain('Se repartió así');
  });

  it('si ya no queda nada por pagar (diciembre), lo dice así', () => {
    // Caso real del 7 dic 2026: pagó su último $1 del grupo 2026 y el mensaje hablaba de
    // «las cuotas de los próximos meses», que no existían.
    const text = buildReceiptConfirmationMessage({
      firstName: 'Nixon', groupName: 'Grupo 2026', reference: '127149634', amount: 1,
      people: [{ name: 'Nixon Andrade', amount: 1 }], pendingAmount: 0, nextDue: null,
    });
    expect(text).toContain('✅ Ya no tienes nada más por pagar en este grupo.');
    expect(text).not.toMatch(/próxim|cuotas/);
    const family = buildReceiptConfirmationMessage({
      firstName: 'Ana', amount: 40, people: [{ name: 'Ana Vera', amount: 20 }, { name: 'Eva Vera', amount: 20 }],
      pendingAmount: 0, nextDue: null,
    });
    expect(family).toContain('✅ Ana Vera y Eva Vera ya no tienen nada más por pagar en este grupo.');
  });

  it('sin datos del futuro no promete nada', () => {
    const text = buildReceiptConfirmationMessage({ firstName: 'Ana', amount: 20, people: [{ name: 'Ana Vera', amount: 20 }], pendingAmount: 0 });
    expect(text).toContain('✅ Quedas al día.');
    expect(text).not.toMatch(/próxim/);
  });

  it('el próximo vencimiento suma lo que vence ese mismo día (hora de Ecuador)', () => {
    expect(nextDueFrom([])).toBeNull();
    expect(nextDueFrom([{ dueDate: new Date('2027-01-13T04:59:59Z'), pending: 0 }])).toBeNull();
    expect(nextDueFrom([
      { dueDate: new Date('2027-02-13T04:59:59Z'), pending: 20 },
      { dueDate: new Date('2027-01-13T04:59:59Z'), pending: 20 },
      { dueDate: new Date('2027-01-13T04:59:59Z'), pending: 0.5 },
    ])).toEqual({ amount: 20.5, dueDate: new Date('2027-01-13T04:59:59Z') });
  });

  it('distingue lo pagado, lo que fue a multas y lo que todavía falta', () => {
    const text = buildReceiptConfirmationMessage({
      firstName: 'Ana', amount: 20, fineAmount: 2,
      people: [{ name: 'Ana Vera', amount: 20 }], pendingAmount: 7.5, pendingFineAmount: 1.5,
    });
    expect(text).toContain('*SOMA · Pago registrado · queda saldo*');
    expect(text).toContain('De ese monto, $2.00 fue de multa por atraso.');
    expect(text).toContain('*Todavía te queda por pagar hasta este mes: $7.50.* Incluye $1.50 de multa por atraso.');
  });

  it('a un socio suspendido le dice todo lo que le falta y cuánto por mes hasta diciembre', () => {
    const text = buildReceiptConfirmationMessage({
      firstName: 'Ana', amount: 120, people: [{ name: 'Ana Vera', amount: 120 }],
      pendingAmount: 246.65, suspendedMonthsLeft: 2,
    });
    expect(text).toContain('*SOMA · Pago registrado · queda saldo*');
    expect(text).toContain('Registramos un pago de *$120.00*.');
    expect(text).toContain('*Todavía te falta pagar $246.65 en total.*');
    expect(text).toContain('son unos *$123.33* por mes en los 2 meses que quedan, contando este.');
    expect(text).not.toContain('hasta este mes');
  });

  it('en diciembre o al terminar, el suspendido lee el cierre de su deuda', () => {
    const last = buildReceiptConfirmationMessage({ firstName: 'Ana', amount: 50, people: [{ name: 'Ana Vera', amount: 50 }], pendingAmount: 70, suspendedMonthsLeft: 1 });
    expect(last).toContain('Este mes es el último para terminar de pagarla.');
    const done = buildReceiptConfirmationMessage({ firstName: 'Ana', amount: 70, people: [{ name: 'Ana Vera', amount: 70 }], pendingAmount: 0, suspendedMonthsLeft: 1 });
    expect(done).toContain('*SOMA · Pago registrado · deuda pagada*');
    expect(done).toContain('Terminaste de pagar la deuda con el grupo.');
    expect(done).not.toContain('próximos meses');
  });

  it('cuenta los meses que quedan hasta diciembre incluyendo el actual', () => {
    expect(suspendedMonthsLeft('2026-11')).toBe(2);
    expect(suspendedMonthsLeft('2026-12')).toBe(1);
    expect(suspendedMonthsLeft('2027-01')).toBe(12);
  });

  it('en un pago familiar lista a cada persona con su nombre natural', () => {
    const text = buildReceiptConfirmationMessage({
      firstName: 'Ana', amount: 40,
      people: [{ name: 'Ana  Vera', amount: 20 }, { name: 'Luis Vera', amount: 20 }], pendingAmount: 0,
    });
    expect(text).toContain('Se repartió así:\n• Ana Vera: $20.00\n• Luis Vera: $20.00');
    expect(text).toContain('Ana Vera y Luis Vera quedan al día');
  });

  it('formatea miles con coma y decimales con punto', () => {
    expect(money(4800.5)).toBe('$4,800.50');
    expect(money(-12)).toBe('-$12.00');
  });

  it('fecha en hora de Ecuador aunque el servidor esté en UTC', () => {
    expect(ecDate('2026-10-16T04:59:59.999Z')).toBe('15/10/2026');
  });

  it('el aviso de revisión no dice que el pago esté registrado y pide no volver a transferir', () => {
    const text = buildReceiptPendingReviewMessage({ amount: 25, reference: '0045' });
    expect(text).toContain('*Todavía no está registrado*');
    expect(text).toContain('no vuelvas a transferir');
    expect(text).toContain('Te escribiremos cuando quede revisado');
  });

  it('el aviso de descarte limpia el motivo escrito por el admin', () => {
    const text = buildReceiptDismissedMessage({ firstName: 'Ana', amount: 25, reason: '*duplicado*\nver otro' });
    expect(text).toContain('*no lo registró como un pago nuevo*');
    expect(text).toContain('Motivo: duplicado ver otro.');
  });

  it('un OTP inválido no genera un mensaje de recuperación', () => {
    expect(() =>
      buildAccessMessage('recovery', { firstName: 'Ana', otp: '123' }),
    ).toThrow();
  });

  it('el mensaje de activación lleva el código y explica qué hacer con él', () => {
    const text = buildAccessMessage('activation', { firstName: 'Ana', otp: '482913' });
    expect(text).toContain('*482913*');
    expect(text).toContain('crea tu nueva contraseña');
    expect(text).toContain('15 minutos');
    expect(() => buildAccessMessage('activation', { firstName: 'Ana', otp: '12' })).toThrow();
  });

  it('limpia saltos y formato introducido en un motivo de reverso', () => {
    const text = buildVoucherReversalMessage({
      firstName: 'Ana',
      amount: 20,
      reason: '*error*\ncontacta otro número',
    });
    expect(text).toContain('Motivo: error contacta otro número.');
  });

  it('avisa al administrador que el importe del comprobante aún no es un pago aplicado', () => {
    const text = buildAdminReceiptAlertMessage({
      memberName: 'Ana',
      amount: 25,
      reason: 'Imagen ilegible',
    });
    expect(text).toContain('Importe declarado: $25.00');
    expect(text).toContain('no confirma un pago aplicado');
  });
});
