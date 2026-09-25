import {
  buildAccessMessage,
  buildAdminReceiptAlertMessage,
  buildReceiptMessage,
  buildVoucherReversalMessage,
} from './message-catalog';

describe('catálogo de WhatsApp', () => {
  it('nunca confirma como registrado un comprobante ilegible', () => {
    const text = buildReceiptMessage('receipt_processing_failed', {
      firstName: 'Ana',
    });
    expect(text).toContain('todavía no está registrado');
    expect(text).not.toContain('$');
  });

  it('distingue importe aplicado, saldo pendiente y multas', () => {
    const text = buildReceiptMessage('receipt_registered_partial', {
      firstName: 'Ana',
      amount: 20,
      pendingAmount: 7.5,
      paidFineAmount: 2,
      pendingFineAmount: 1.5,
      paidBy: 'Luis',
      groupName: 'Ahorro 2026',
    });
    expect(text).toContain('Aplicado a tu cuenta: $20.00');
    expect(text).toContain('Saldo pendiente hasta el mes actual: $7.50');
    expect(text).toContain('$2.00 aplicados a multas');
    expect(text).toContain('$1.50 corresponde a una multa pendiente');
    expect(text).toContain('Comprobante enviado por Luis');
  });

  it('un pago completo no promete que los cargos futuros estén saldados', () => {
    const text = buildReceiptMessage('receipt_registered_full', {
      firstName: 'Ana',
      amount: 20,
    });
    expect(text).toContain('Los cargos futuros no están incluidos');
  });

  it('un OTP inválido no genera un mensaje de recuperación', () => {
    expect(() =>
      buildAccessMessage('recovery', { firstName: 'Ana', otp: '123' }),
    ).toThrow();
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
