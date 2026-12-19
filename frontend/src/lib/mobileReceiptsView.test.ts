import { describe, expect, it } from 'vitest';
import { buildReceiptsView, type ReceiptRowInput } from './mobileReceiptsView';

const base: ReceiptRowInput = {
  intake_id: 'i1', phone: '593987654321', caption: ' para la cuota ', mimetype: 'image/jpeg', received_at: '2026-12-17T15:00:00Z',
  parsed_amount: '20.50', parsed_date: '2026-12-17', parsed_bank_name: 'Pichincha', parsed_transaction_id: '123',
  matched_user_id: 'u1', matched_group_id: 'g1', matched_full_name: 'Alava - Beto', matched_group_name: 'Grupo 2026',
  voucher_id: null, voucher_source: null, dismissed_at: null, dismissed_by: null, phone_match_count: 1,
  diagnosis: { category: 'allocation', summary: 'El monto no cuadra', action: 'Revisar a mano' },
};
const groups = [{ id: 'g1', slug: 'grupo-2026' }];

describe('buildReceiptsView', () => {
  it('lists what still needs a decision, with what the admin can do', () => {
    const view = buildReceiptsView([base], groups);
    expect(view.counts.open).toBe(1);
    const r = view.open[0];
    expect(r).toMatchObject({ amount: 20.5, phoneEnd: '4321', caption: 'para la cuota', canPay: true, canDismiss: true, canRetry: false, hasImage: true });
    expect(r.group?.slug).toBe('grupo-2026');
    expect(r.cause).toBe('Asignación por revisar');
    expect(r.outcome.label).toBe('Pendiente');
  });

  it('puts resolved receipts in recent and never offers actions on them', () => {
    const view = buildReceiptsView([{ ...base, voucher_id: 'v', voucher_source: 'auto_applied' }, { ...base, intake_id: 'i2', dismissed_at: '2026-12-17', dismissed_by: 'auto' }], groups);
    expect(view.open).toHaveLength(0);
    expect(view.recent.map((r) => r.outcome.label)).toEqual(['Auto-aplicado', 'Duplicado']);
    expect(view.recent.every((r) => !r.canPay && !r.canDismiss && !r.canRetry)).toBe(true);
  });

  it('does not offer to register a payment without a clear member and group', () => {
    const view = buildReceiptsView([{ ...base, phone_match_count: 2, matched_user_id: null, diagnosis: { category: 'system' } }], groups);
    expect(view.open[0]).toMatchObject({ canPay: false, canRetry: true, member: null });
    expect(view.counts.failures).toBe(1);
  });

  it('never offers to register a duplicate or something that is not a payment', () => {
    for (const category of ['duplicate', 'not_incoming']) {
      expect(buildReceiptsView([{ ...base, diagnosis: { category } }], groups).open[0].canPay).toBe(false);
    }
  });
});
