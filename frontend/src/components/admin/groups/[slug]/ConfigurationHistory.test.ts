import { describe, expect, it } from 'vitest';
import { configurationChanges } from './ConfigurationHistory';

describe('configuration history', () => {
  it('presents changed rules without internal identifiers or unchanged values', () => {
    expect(configurationChanges(
      { fees: { enabled: true, amount: 20 }, receipts: { destinationAccount: '1234' }, group_id: 'internal-id' },
      { fees: { enabled: false, amount: 25 }, receipts: { destinationAccount: '1234' }, group_id: 'another-id' },
    )).toEqual([
      { label: 'Cuotas · Habilitado', before: 'Sí', after: 'No' },
      { label: 'Cuotas · Monto', before: '20', after: '25' },
    ]);
  });
});
