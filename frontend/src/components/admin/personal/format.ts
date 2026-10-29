export const money = new Intl.NumberFormat("es-EC", { style: "currency", currency: "USD" });

/** `$4.761,07`. Acepta strings de SQL (`"12.50"`). */
export const fmt = (value: number | string | null | undefined) => money.format(Number(value ?? 0));

/** Como `fmt`, pero un negativo se lee `−$512,65` (Intl da `$-512,65`). Para saldos proyectados. */
export const fmtBalance = (value: number | string | null | undefined) => {
  const n = Number(value ?? 0);
  return n < 0 ? `−${money.format(-n)}` : money.format(n);
};

/** `+$0,62` / `−$12,32`: para listas donde el signo es parte del dato. */
export const fmtSigned = (value: number, kind: "income" | "expense") =>
  `${kind === "income" ? "+" : "−"}${money.format(Math.abs(value))}`;

const parts = (value?: string | null) => (value ? String(value).slice(0, 10) : "");

export const formatDate = (value?: string | null) => {
  const raw = parts(value);
  if (!raw) return "Sin fecha";
  const date = new Date(`${raw}T12:00:00`);
  return Number.isNaN(date.getTime()) ? "Sin fecha" : date.toLocaleDateString("es-EC");
};

/** `lun 19 oct` */
export const formatDayShort = (value?: string | null) => {
  const raw = parts(value);
  if (!raw) return "—";
  const date = new Date(`${raw}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("es-EC", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "");
};

export const ecuadorToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Guayaquil",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

export const shiftMonthKey = (month: string, delta: number) => {
  const [year, mon] = month.split("-").map(Number);
  const next = new Date(year, mon - 1 + delta, 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
};

export const monthLabel = (month: string) => {
  const label = new Date(`${month}-01T12:00:00`).toLocaleDateString("es-EC", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
};

export const FREQUENCY_LABEL: Record<string, string> = {
  one_time: "Una sola vez",
  weekly: "Cada semana",
  monthly: "Cada mes",
  yearly: "Cada año",
};

/** `4,6496 %` a partir de una fracción (`0.046496`). Cuatro decimales: la nominal derivada los necesita. */
export const formatRatePct = (rate: number) =>
  `${(rate * 100).toLocaleString("es-EC", { maximumFractionDigits: 4 })} %`;

/**
 * Nominal anual a partir de la EFECTIVA del tarifario, con la fórmula mensual del Banco Central:
 * 12 × ((1 + efectiva)^(1/12) − 1). Misma que usa el backend (`personal-interest.ts`); acá solo
 * sirve para mostrar en vivo qué tasa se aplicará antes de guardar.
 */
export const nominalFromEffective = (effective: number) =>
  Math.round(12 * (Math.pow(1 + effective, 1 / 12) - 1) * 1_000_000) / 1_000_000;

export const daysLabel = (days: number) => `${days} ${days === 1 ? "día" : "días"}`;

/** Días entre dos fechas AAAA-MM-DD (b − a). */
export const dayDiff = (a: string, b: string) =>
  Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);
