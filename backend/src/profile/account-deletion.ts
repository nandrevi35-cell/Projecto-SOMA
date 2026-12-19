/**
 * Reglas puras de «Eliminar mi cuenta» (docs/eliminar-cuenta.md).
 *
 * SOMA nunca borra a alguien con dinero en el libro del grupo: esa cuenta se CIERRA (se quitan
 * sus datos personales y no vuelve a entrar) y se conserva lo que las cuentas del grupo
 * necesitan. Sin historial, la fila se borra entera. Mientras siga en un ciclo abierto, o
 * reciba avisos de otros socios de un ciclo abierto, no se puede cerrar: quedarían sin teléfono.
 */

export const DELETION_REASON_MAX = 300;

export class DeletionRuleError extends Error {}

/** Motivo opcional del socio: sin saltos raros, recortado, vacío = sin motivo. */
export function cleanDeletionReason(raw: unknown): string | null {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'string') throw new DeletionRuleError('El motivo no es válido.');
    // Fuera los caracteres de control (salvo los espacios, que se juntan después).
    const visible = [...raw].filter((ch) => { const code = ch.charCodeAt(0); return /\s/.test(ch) || (code > 31 && code !== 127); }).join('');
    const text = visible.replace(/\s+/g, ' ').trim();
    if (!text) return null;
    if (text.length > DELETION_REASON_MAX) throw new DeletionRuleError(`El motivo puede tener hasta ${DELETION_REASON_MAX} caracteres.`);
    return text;
}

/** Lo que queda de la cédula en la bandeja: los tres últimos dígitos. */
export function cedulaHint(cedula: string | null | undefined): string | null {
    const digits = String(cedula ?? '').replace(/\D/g, '');
    return digits.length >= 3 ? `…${digits.slice(-3)}` : null;
}

export interface DeletionAssessment {
    /** Pagos, préstamos, transferencias internas, entregas del cierre o financiamientos. */
    financialHistory: boolean;
    /** Responsable de avisos de alguien (en cualquier grupo) o dueño de cuentas adicionales: su fila no se puede borrar. */
    referencedByOthers: boolean;
    /** Grupos de ciclo abierto donde sigue siendo socio. */
    openGroups: string[];
    /** Personas de ciclos abiertos cuyos avisos le llegan, que lo tienen de aval o que son su cuenta adicional. */
    openResponsibilities: string[];
}

export interface DeletionPlan {
    outcome: 'deleted' | 'closed';
    blockers: string[];
}

/** Qué pasará al atender la solicitud, y qué falta antes. */
export function planDeletion(a: DeletionAssessment): DeletionPlan {
    const blockers: string[] = [];
    if (a.openGroups.length) blockers.push(`Todavía es socio de ${joinNames(a.openGroups)}, con el ciclo abierto. Espera a que cierre o sácalo del grupo si no tiene dinero.`);
    if (a.openResponsibilities.length) blockers.push(`Todavía responde por ${joinNames(a.openResponsibilities)} en un ciclo abierto. Cambia primero el responsable o el aval.`);
    return { outcome: a.financialHistory || a.referencedByOthers ? 'closed' : 'deleted', blockers };
}

function joinNames(names: string[]): string {
    const unique = [...new Set(names)];
    if (unique.length <= 1) return unique.join('');
    return `${unique.slice(0, -1).join(', ')} y ${unique[unique.length - 1]}`;
}
