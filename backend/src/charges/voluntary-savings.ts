/**
 * Ahorro voluntario de diciembre (docs/ahorro-voluntario-diciembre.md), la parte pura.
 *
 * Un grupo con «Sin cuota en diciembre» (`fees.skipDecember`) no crea la cuota de ese mes, pero un
 * socio igual puede mandar su ahorro. Si lo hace en diciembre del año del grupo y el comprobante
 * cubre todo lo que debe, lo que sobra se guarda como cuota de diciembre «voluntaria»: suma a su
 * ahorro y se devuelve en el cierre, sin multa y fuera del reparto del interés.
 */

/** Sobrante mínimo para tomarlo como ahorro: unos centavos de más son un error de lectura o de redondeo. */
export const VOLUNTARY_MIN_SURPLUS = 1;

const ecuadorYearMonth = (date: Date): { y: number; m: number } => {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit' })
        .formatToParts(date);
    return {
        y: Number(parts.find((p) => p.type === 'year')?.value),
        m: Number(parts.find((p) => p.type === 'month')?.value),
    };
};

/**
 * El período (`AAAA-12`) en el que el grupo recibe ahorro voluntario en la fecha `date` (hora de
 * Ecuador), o null si ese día no lo recibe: solo diciembre de su `cycle_year`, con las cuotas
 * activas y «Sin cuota en diciembre» encendido.
 */
export function voluntarySavingsPeriod(
    group: { cycle_year: number | string; modules_config?: { fees?: { enabled?: unknown; skipDecember?: unknown } } | null },
    date: Date,
): string | null {
    const fees = group.modules_config?.fees;
    if (!fees || fees.enabled === false || fees.skipDecember !== true) return null;
    const { y, m } = ecuadorYearMonth(date);
    if (m !== 12 || y !== Number(group.cycle_year)) return null;
    return `${y}-12`;
}
