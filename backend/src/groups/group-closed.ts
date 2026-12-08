/**
 * Un grupo está CERRADO cuando terminó su ciclo (ya pasó el 31 de diciembre de su
 * `cycle_year`, en hora de Ecuador) o cuando su cierre anual ya se congeló. Desde ese momento
 * no sale ningún aviso automático del grupo: recordatorios, multas, atrasos, el aviso semanal
 * del suspendido, cumpleaños ni mensajes al chat del grupo (decisión del 2026-12-07: «el grupo
 * se cierra, todo debería parar»). Lo que dispara la administración a mano (entregas del
 * cierre, confirmaciones de un pago que registra, correcciones) sigue saliendo.
 */

/** Condición SQL: el grupo con alias `alias` sigue ABIERTO. */
export const openGroupSql = (alias: string): string =>
    `(${alias}.cycle_year >= EXTRACT(YEAR FROM (NOW() AT TIME ZONE 'America/Guayaquil'))::int
      AND NOT EXISTS (SELECT 1 FROM annual_closeouts closed_ac
                       WHERE closed_ac.group_id = ${alias}.id AND closed_ac.year = ${alias}.cycle_year AND closed_ac.status = 'frozen'))`;

const ecuadorYear = (now: Date): number =>
    Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric' }).format(now));

/** La misma regla, pura (para lo que ya tiene el grupo cargado). */
export function isGroupClosed(input: { cycleYear: number; closeoutFrozen: boolean }, now = new Date()): boolean {
    return input.closeoutFrozen || ecuadorYear(now) > Number(input.cycleYear);
}
