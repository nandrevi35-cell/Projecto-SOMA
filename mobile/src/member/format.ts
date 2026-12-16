// Solo formato (nunca cálculos de dinero): los montos ya llegan redondeados del servidor.
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const SHORT = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Parte entera y centavos por separado, para dibujar los centavos más pequeños. */
export function moneyParts(n: number) {
  const value = Number(n) || 0;
  const [whole, cents] = Math.abs(value).toFixed(2).split(".");
  return { whole: `${value < 0 ? "-" : ""}$${group(whole)}`, cents: `.${cents}` };
}
/** "$1,234.50": el mismo formato de la web y de los WhatsApp (money() del backend). */
export function money(n: number) {
  const { whole, cents } = moneyParts(n);
  return whole + cents;
}
/** "15 de diciembre" (con año si no es el de `today`). */
export function longDay(day: string, today?: string) {
  const [y, m, d] = day.split("-").map(Number);
  return `${d} de ${MONTHS[m - 1]}${today && today.slice(0, 4) !== String(y) ? ` de ${y}` : ""}`;
}
export function shortDay(day: string) {
  const [, m, d] = day.split("-").map(Number);
  return `${d} ${SHORT[m - 1].toLowerCase()}`;
}
/** "Martes, 15 de diciembre". */
export function weekdayLong(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${d} de ${MONTHS[m - 1]}`;
}
export const monthShort = (index: number) => SHORT[index];
export const monthLong = (index: number) => MONTHS[index];
export function periodName(period: string) {
  const [y, m] = period.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
/** Días entre dos fechas YYYY-MM-DD (b - a). */
export function daysBetween(a: string, b: string) {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
