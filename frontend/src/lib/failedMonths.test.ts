import { describe, expect, it } from 'vitest';
import { failureBadge, monthStrip } from './failedMonths';

describe('meses con atraso', () => {
  it('marca los meses fallados en la franja del año con su orden', () => {
    const strip = monthStrip(2027, [{ period: '2027-02', items: [] }, { period: '2027-07', items: [] }]);
    expect(strip).toHaveLength(12);
    expect(strip.filter((s) => s.failed).map((s) => [s.label, s.order])).toEqual([['Feb', 1], ['Jul', 2]]);
  });
  it('resume el estado del socio', () => {
    expect(failureBadge({ count: 0, limit: 3, toSuspend: false })).toBe('Sin atrasos');
    expect(failureBadge({ count: 2, limit: 3, toSuspend: false })).toBe('2 de 3');
    expect(failureBadge({ count: 3, limit: 3, toSuspend: true })).toBe('Para suspender');
    expect(failureBadge({ count: 1, limit: 0, toSuspend: false })).toBe('1 mes');
  });
});
