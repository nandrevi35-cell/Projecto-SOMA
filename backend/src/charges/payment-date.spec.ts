import { receiptAllocationDate } from './payment-date';
import { plausibleReceiptDate } from './payment-date';

it('uses the original bank calendar day after a processing delay', () => {
  expect(
    receiptAllocationDate(
      '2026-09-15',
      new Date('2026-10-06T18:00:00Z'),
    ).toISOString(),
  ).toBe('2026-09-15T17:00:00.000Z');
});
it('does not use a future printed date to select future sender charges', () => {
  const now = new Date('2026-10-31T20:00:00Z');
  expect(receiptAllocationDate('2026-11-01', now)).toEqual(now);
});
it('leaves invalid printed dates for validation rather than normalizing a nonexistent day', () => {
  const now = new Date();
  expect(receiptAllocationDate('2026-02-31', now)).toEqual(now);
});

describe('plausibleReceiptDate', () => {
  const received = new Date('2026-12-14T22:18:15Z');
  it('descarta un año imposible leído por el OCR (2026 → 2094)', () => {
    expect(plausibleReceiptDate('2094-12-14', received)).toBe('');
    expect(plausibleReceiptDate('1994-12-14', received)).toBe('');
  });
  it('conserva fechas cercanas, incluso del año anterior o siguiente', () => {
    expect(plausibleReceiptDate('2026-12-14', received)).toBe('2026-12-14');
    expect(plausibleReceiptDate('2026-01-02', received)).toBe('2026-01-02');
    expect(plausibleReceiptDate('2027-01-04', received)).toBe('2027-01-04');
    expect(plausibleReceiptDate('', received)).toBe('');
  });
});
