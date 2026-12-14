/** A bank receipt usually has a date, not an exact hour. Noon in Ecuador preserves
 * that calendar day; the reception time caps a later bank settlement date so it
 * cannot select future charges or add fines during a processing delay. */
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

/** El OCR de un recibo térmico puede leer el año mal («2026/dic./14» → «2094»). Una fecha a
 * más de un año de cuando llegó el comprobante no puede ser la del pago: se descarta (queda
 * vacía, como si no se hubiera leído) en vez de mostrarla o usarla. */
export function plausibleReceiptDate(value: string, receivedAt: Date): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(receivedAt.getTime())) return value;
  const days = Math.abs(new Date(`${value}T12:00:00Z`).getTime() - receivedAt.getTime()) / 86_400_000;
  return days > 366 ? '' : value;
}
