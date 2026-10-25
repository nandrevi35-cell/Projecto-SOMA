// Redondeo de dinero a centavos, exacto y único para todo el frontend. COPIA IDÉNTICA de
// backend/src/common/money.ts: ambas quedan atadas por los vectores `roundToCents` y
// `splitCents` de shared/fine-vectors.json (money-parity.spec.ts / money-parity.test.ts).
//
// Por qué no `Math.round(n * 100) / 100`: el binario no representa la mayoría de los
// decimales, así que 0.715 * 100 da 71.49999999999999 y se redondea a 71 (debería ser 72,
// mitad hacia arriba). Pasa justo con las multas reales de SOMA (50 % + 2,5 %/día sobre el
// interés de un préstamo de $26 = $0.715 al segundo día). Antes había 9 copias de
// roundCents en el backend y 3 variantes distintas en el frontend que no coincidían entre sí.
//
// Cómo: se lleva el número a texto con 9 decimales (toFixed usa el valor binario exacto y
// absorbe el error acumulado de las operaciones: 0.7149999999999999 -> "0.715000000") y se
// redondea a centavos con aritmética de texto/enteros, mitad alejándose de cero.

export function toCents(value: number | string): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) return NaN;
  const sign = n < 0 ? -1 : 1;
  const [intPart, frac = ''] = Math.abs(n).toFixed(9).split('.');
  const digits = frac.padEnd(9, '0');
  const cents = Number(intPart) * 100 + Number(digits.slice(0, 2)) + (digits[2] >= '5' ? 1 : 0);
  return cents === 0 ? 0 : sign * cents;
}

export const fromCents = (cents: number): number => cents / 100;

export const roundMoney = (value: number | string): number => fromCents(toCents(value));

// Reparte `totalCents` en `parts` cuotas enteras que SUMAN EXACTO el total; la diferencia
// del redondeo va en la última (100 / 3 -> 33.33, 33.33, 33.34).
export function splitCents(totalCents: number, parts: number): number[] {
  const n = Math.max(1, Math.floor(parts));
  const base = Math.trunc(totalCents / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? totalCents - base * (n - 1) : base));
}
