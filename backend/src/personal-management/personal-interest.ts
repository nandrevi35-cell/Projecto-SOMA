import { toCents as sharedToCents } from '../common/money';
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

// Redondeo único del backend (common/money.ts): `Math.round(x * 100)` falla en medios
// centavos (0.715 -> 71).
export function toCents(value: number | string): number {
    return sharedToCents(value);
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

// ------------------------------------------------------------------------ cierre del día
/** El banco entrega el interés de un día a las 00:30 del día siguiente (el del viernes, el sábado a las 00:30). */
export const CLOSE_MINUTES = 30;
export const CLOSE_LABEL = '00:30';

/**
 * Último día cuyo interés ya se entregó. A partir de las 00:30 de hoy ya se entregó el de ayer; antes
 * de esa hora todavía no, y el último entregado es el de anteayer.
 */
export function lastClosedDay(todayEcuador: string, minutesOfDayEcuador: number): string {
    return minutesOfDayEcuador >= CLOSE_MINUTES ? addDays(todayEcuador, -1) : addDays(todayEcuador, -2);
}

/** Instante (UTC) en que se entrega el interés del día `day`: 00:30 de Ecuador (UTC−5) del día siguiente. */
export function deliveryInstant(day: string): Date {
    const [year, month, d] = day.slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, d + 1, 5, CLOSE_MINUTES));
}

// ------------------------------------------------------------------------- proyección
export interface ProjectionMonth {
    /** `AAAA-MM` */
    month: string;
    interestCents: number;
    endBalanceCents: number;
    businessDays: number;
    /** El primer mes cuenta solo los días que faltan. */
    partial: boolean;
}

export interface Projection {
    months: ProjectionMonth[];
    totalInterestCents: number;
    endBalanceCents: number;
}

/**
 * Modelo predictivo: cuánto interés generará un saldo a futuro, con la MISMA regla que el cálculo
 * real (capitalización diaria, el viernes cubre 3 días, los feriados alargan el pago).
 *
 * Supuestos explícitos: el saldo solo cambia por el interés y por un aporte mensual opcional que
 * llega el primer día de cada mes siguiente; las tasas no cambian; los feriados no cargados no se
 * descuentan.
 */
export function projectInterest(options: {
    startBalanceCents: number;
    annualRate: number | string;
    dayBasis: number;
    fromDate: string;
    months: number;
    holidays: ReadonlySet<string>;
    monthlyDepositCents?: number;
}): Projection {
    const { annualRate, dayBasis, holidays } = options;
    const monthlyDeposit = Math.max(0, Math.round(options.monthlyDepositCents ?? 0));
    const horizon = Math.max(1, Math.min(60, Math.floor(options.months)));
    const first = options.fromDate.slice(0, 10);

    // Fin exclusivo: el día 1 del mes posterior al último mes del horizonte.
    const [fy, fm] = first.split('-').map(Number);
    const endDate = new Date(Date.UTC(fy, fm - 1 + horizon, 1)).toISOString().slice(0, 10);

    let balance = Math.round(options.startBalanceCents);
    const result = new Map<string, ProjectionMonth>();
    let lastMonthKey = first.slice(0, 7);
    for (let day = first, guard = 0; day < endDate && guard < 2000; day = addDays(day, 1), guard += 1) {
        const key = day.slice(0, 7);
        if (!result.has(key)) {
            result.set(key, { month: key, interestCents: 0, endBalanceCents: balance, businessDays: 0, partial: key === first.slice(0, 7) });
        }
        // El aporte llega el primer día de cada mes SIGUIENTE al inicial, antes del cierre.
        if (key !== lastMonthKey) {
            balance += monthlyDeposit;
            lastMonthKey = key;
        }
        if (isBusinessDay(day, holidays)) {
            const interest = interestCents(balance, annualRate, dayBasis, daysCovered(day, holidays));
            balance += interest; // dated `day`, so it is part of the next business day's base
            const month = result.get(key)!;
            month.interestCents += interest;
            month.businessDays += 1;
        }
        result.get(key)!.endBalanceCents = balance;
    }
    const months = [...result.values()];
    return { months, totalInterestCents: months.reduce((sum, m) => sum + m.interestCents, 0), endBalanceCents: balance };
}
