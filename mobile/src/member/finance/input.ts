// Ayudas puras de los formularios de «Mis finanzas». No calculan dinero: solo leen lo que el
// socio escribe (el servidor valida y guarda) y arman el calendario.

/** "12,50" o "12.5" → 12.5. null si no es un monto válido de hasta dos decimales y mayor que 0. */
export function parseAmount(text: string): number | null {
  const clean = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(clean)) return null;
  const value = Number(clean);
  return value > 0 ? value : null;
}

/** Fecha de hoy en Ecuador, AAAA-MM-DD (el servidor corre en UTC; el socio vive en Ecuador). */
export function todayEcuador(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Semanas del mes (lunes primero) para el calendario; null en los huecos. `month` 1–12. */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const lead = (first + 6) % 7;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array<null>(lead).fill(null)];
  for (let d = 1; d <= days; d++) cells.push(ymd(year, month, d));
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Mes siguiente o anterior: { year, month } con `month` 1–12. */
export function shiftMonth(year: number, month: number, delta: number) {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** "2026-12" → "2027-01" (delta 1). Para moverse entre meses del estado de cuenta. */
export function shiftPeriod(period: string, delta: number) {
  const [y, m] = period.split("-").map(Number);
  const next = shiftMonth(y, m, delta);
  return `${next.year}-${pad(next.month)}`;
}

/** Día de la semana (0 domingo) y del mes de una fecha AAAA-MM-DD, para los pagos que se repiten. */
export function dayParts(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return { dayOfMonth: d, dayOfWeek: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** Clave de idempotencia (UUID v4) para que un doble toque no registre un abono dos veces. */
export function requestId(random: () => number = Math.random) {
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16));
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const h = hex.join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
