import { buildPersonalReminderMessage } from './personal-message-builder';

describe('recordatorios de gestión personal', () => {
  it('separa lo que el titular cobra de lo que debe pagar', () => {
    const text = buildPersonalReminderMessage({
      ownerName: 'Ana',
      monthly: true,
      receivables: [
        { borrowerName: 'Luis', description: 'Préstamo familiar', amount: 300 },
      ],
      payables: [
        { description: 'Arriendo', amount: 80, dueDate: '10/10/2026' },
      ],
    });
    expect(text).toContain('*Por cobrar*');
    expect(text).toContain('Total por cobrar: $300.00');
    expect(text).toContain('*Por pagar este mes*');
    expect(text).toContain('Total de pagos incluidos: $80.00');
    expect(text).toContain('no cobros del grupo');
    expect(text).not.toContain('$380.00');
  });
});
