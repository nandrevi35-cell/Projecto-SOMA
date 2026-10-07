/** A bank receipt usually has a date, not an exact hour. Noon in Ecuador preserves
 * that calendar day; current time caps a future date attributed to a phone timezone. */
export function receiptAllocationDate(
  value?: string,
  fallback = new Date(),
): Date {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
  const date = new Date(`${value}T17:00:00.000Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    return fallback;
  return new Date(Math.min(date.getTime(), fallback.getTime()));
}
