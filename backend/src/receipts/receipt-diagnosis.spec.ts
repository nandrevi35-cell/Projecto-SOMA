import { diagnoseReceipt, ReceiptDiagnosisInput } from './receipt-diagnosis';

const base = (): ReceiptDiagnosisInput => ({
  parsed: {
    amount: 20,
    date: '2026-09-25',
    transactionId: '12345',
    bankName: 'Banco Pichincha',
    originName: '',
    originAccount: '',
    destinationName: '',
    destinationAccount: '',
    rawText: '',
  },
  ocrText: 'Transferencia exitosa $20 fecha 25/09/2026 referencia 12345',
  phoneMatchCount: 1,
  reversedDirection: false,
  allocation: {
    strategy: 'exact_match',
    allocations: [{ chargeId: 'c1', amount: 20, fine: 0 }],
    leftoverAmount: 0,
    fullyCoveredChargeIds: ['c1'],
    partiallyCoveredChargeId: null,
  },
});

describe('diagnóstico de comprobantes', () => {
  it('separa una captura sin señales bancarias de un pago defectuoso', () => {
    expect(
      diagnoseReceipt({
        ...base(),
        autoApply: { applied: false, reason: 'document_unverified' },
      }),
    ).toMatchObject({ category: 'document_review', code: 'document_unverified' });
  });
  it('no atribuye al usuario un monto que el OCR no pudo extraer', () => {
    const input = base();
    input.parsed.amount = undefined;
    expect(diagnoseReceipt(input)).toMatchObject({
      category: 'extraction',
      code: 'amount_not_detected',
    });
  });
  it('distingue una limitación operativa de un error del comprobante', () => {
    expect(
      diagnoseReceipt({
        ...base(),
        autoApply: { applied: false, reason: 'daily_cap_reached' },
      }),
    ).toMatchObject({ category: 'operational', code: 'daily_cap_reached' });
  });
  it('deriva a revisión una cuenta receptora no verificada', () => {
    expect(diagnoseReceipt({ ...base(), autoApply: { applied: false, reason: 'destination_account_unverified' } }))
      .toMatchObject({ category: 'document_review', code: 'destination_account_unverified' });
  });
  it('no trata un desembolso reenviado como pago entrante', () => {
    expect(
      diagnoseReceipt({ ...base(), reversedDirection: true }),
    ).toMatchObject({ category: 'not_incoming', code: 'reversed_direction' });
  });
  it('distingue un cambio concurrente de saldos', () => {
    expect(
      diagnoseReceipt({
        ...base(),
        autoApply: { applied: false, reason: 'strategy_changed_on_recheck' },
      }),
    ).toMatchObject({ category: 'allocation', code: 'allocation_changed' });
  });
  it('marca la identidad cambiada antes de tratarla como número desconocido', () => {
    expect(
      diagnoseReceipt({
        ...base(),
        phoneMatchCount: 0,
        autoApply: { applied: false, reason: 'identity_changed' },
      }),
    ).toMatchObject({ category: 'identity', code: 'identity_changed' });
  });
  it('guarda evidencia factual sin texto OCR ni datos personales', () => {
    const result = diagnoseReceipt(base());
    expect(result.evidence).toMatchObject({
      amountDetected: true,
      phoneMatchCount: 1,
      allocationStrategy: 'exact_match',
    });
    expect(JSON.stringify(result.evidence)).not.toContain(
      'Transferencia exitosa',
    );
  });
});
