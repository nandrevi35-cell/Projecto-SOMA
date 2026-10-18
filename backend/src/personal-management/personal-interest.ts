// Cálculo del interés de una cuenta de interés flexible. Funciones PURAS (sin base de datos,
// sin reloj): todo lo que decide un monto vive acá para poder probarlo contra los pagos reales
// del banco.
//
// Fórmula, deducida y verificada contra 36 pagos reales (27/08 – 16/10/2026), todos exactos
// al centavo y con el mismo total que el banco ($12,25):
//
//     interés = REDONDEO_MITAD_ARRIBA( saldo_cierre_del_día × tasa_anual / base_días × días , 2 )
//
//   - saldo_cierre_del_día: todos los movimientos de ese día MÁS el interés ya acreditado en
//     días anteriores (el interés se capitaliza). No incluye el interés del propio día.
//   - días: los que hay desde ese día hábil hasta el SIGUIENTE día hábil. Lunes a jueves = 1;
//     viernes = 3 (viernes, sábado y domingo); un feriado entre semana alarga el pago (el
//     jueves 08/10/2026 cubrió 4 días porque el viernes 09/10 fue feriado).
//   - tasa nominal 4,6496 % sobre 360 días: es la conversión (fórmula mensual del BCE) de la
//     tasa EFECTIVA de 4,75 % que publica el tarifario. Cualquier nominal entre 4,65 % y
//     4,67 % reproduce los 36 pagos, pero esta sale de una tasa publicada, no de un ajuste.

export const DEFAULT_EFFECTIVE_RATE = 0.0475;
export const DEFAULT_DAY_BASIS = 360;
export type DayBasis = 360 | 365;

const MAX_GAP_DAYS = 14;

const round6 = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

/**
 * Tasa NOMINAL anual a partir de la EFECTIVA que publica el tarifario del banco, con la fórmula
 * estándar mensual del Banco Central del Ecuador: nominal = 12 × ((1 + efectiva)^(1/12) − 1).
 * 4,75 % efectiva → 4,6496 % nominal. Es la única conversión de las probadas que reproduce los
 * 36 pagos reales (la compuesta diaria da 33 de 36; tratar la efectiva como nominal, 26 o menos).
 * Se redondea a 6 decimales, que es la precisión con que se guarda y se calcula.
 */
export function nominalFromEffective(effective: number | string): number {
    return round6(12 * (Math.pow(1 + Number(effective), 1 / 12) - 1));
}

/** Inversa de `nominalFromEffective`: la efectiva equivalente a una nominal mensual. */
export function effectiveFromNominal(nominal: number | string): number {
    return round6(Math.pow(1 + Number(nominal) / 12, 12) - 1);
}

export const DEFAULT_ANNUAL_RATE = nominalFromEffective(DEFAULT_EFFECTIVE_RATE);

/** Suma días a una fecha `AAAA-MM-DD` sin depender de la zona horaria del proceso. */
export function addDays(iso: string, days: number): string {
    const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** 0 = domingo … 6 = sábado. */
export function weekday(iso: string): number {
    const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function isBusinessDay(iso: string, holidays: ReadonlySet<string>): boolean {
    const dow = weekday(iso);
    return dow !== 0 && dow !== 6 && !holidays.has(iso.slice(0, 10));
}

/** Días que cubre el interés de `iso`: hasta el siguiente día hábil. */
export function daysCovered(iso: string, holidays: ReadonlySet<string>): number {
    let days = 1;
    while (!isBusinessDay(addDays(iso, days), holidays)) {
        days += 1;
        if (days > MAX_GAP_DAYS) throw new Error(`No hay un día hábil en ${MAX_GAP_DAYS} días desde ${iso}: revisa la tabla de feriados`);
    }
    return days;
}

/** Días hábiles en [from, to] (ambos incluidos), en orden. */
export function businessDaysBetween(from: string, to: string, holidays: ReadonlySet<string>): string[] {
    const result: string[] = [];
    for (let day = from.slice(0, 10), guard = 0; day <= to.slice(0, 10) && guard < 800; day = addDays(day, 1), guard += 1) {
        if (isBusinessDay(day, holidays)) result.push(day);
    }
    return result;
}

export function toCents(value: number | string): number {
    return Math.round(Number(value) * 100);
}

export function fromCents(cents: number): number {
    return Math.round(cents) / 100;
}

/**
 * Interés en CENTAVOS, redondeado "mitad hacia arriba" con aritmética entera. Se evita el
 * punto flotante a propósito: `0.005` no es representable y un `Math.round` sobre
 * `saldo * factor` falla justo en los casos de medio centavo.
 */
export function interestCents(baseCents: number, annualRate: number | string, dayBasis: number, days: number): number {
    if (!(baseCents > 0) || !(days > 0)) return 0;
    const scale = BigInt(1_000_000);
    const rate = BigInt(Math.round(Number(annualRate) * 1_000_000));
    const numerator = BigInt(Math.round(baseCents)) * rate * BigInt(days);
    const denominator = scale * BigInt(dayBasis);
    // floor((2n + d) / 2d) = redondeo mitad hacia arriba de n/d
    return Number((BigInt(2) * numerator + denominator) / (BigInt(2) * denominator));
}

export interface InterestQuote {
    days: number;
    baseCents: number;
    amountCents: number;
}

export function quoteInterest(
    on: string,
    baseBalance: number | string,
    annualRate: number | string,
    dayBasis: number,
    holidays: ReadonlySet<string>,
): InterestQuote {
    const days = daysCovered(on, holidays);
    const baseCents = toCents(baseBalance);
    return { days, baseCents, amountCents: interestCents(baseCents, annualRate, dayBasis, days) };
}

/** `4.66 %`: para mostrar y para las notas de los movimientos. */
export function formatRate(annualRate: number | string): string {
    return `${(Number(annualRate) * 100).toLocaleString('es-EC', { maximumFractionDigits: 4 })} %`;
}
