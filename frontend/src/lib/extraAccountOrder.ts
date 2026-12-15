/**
 * Cuentas adicionales debajo de su dueño (docs/cuenta-adicional.md): en las listas del grupo
 * cada cuenta adicional va justo después de la persona a la que pertenece, en vez de en su
 * lugar alfabético. Si el dueño no está en la lista (filtro o búsqueda), la cuenta queda donde
 * estaba. El resto del orden no cambia. Puro.
 */
export function nestUnderOwner<T>(items: T[], idOf: (item: T) => string, ownerOf: (item: T) => string | null | undefined): T[] {
    const ids = new Set(items.map(idOf));
    const children = new Map<string, T[]>();
    for (const item of items) {
        const owner = ownerOf(item);
        if (owner && owner !== idOf(item) && ids.has(owner)) children.set(owner, [...(children.get(owner) ?? []), item]);
    }
    const nested = new Set([...children.values()].flat());
    const result: T[] = [];
    for (const item of items) {
        if (nested.has(item)) continue;
        result.push(item, ...(children.get(idOf(item)) ?? []));
    }
    return result;
}

/** El dueño de una cuenta adicional: su `family_head_id` (siempre el dueño, por trigger). */
export const extraAccountOwner = (member: { is_extra_account?: boolean; family_head_id?: string | null }): string | null =>
    member.is_extra_account ? member.family_head_id ?? null : null;

/**
 * Lo que se muestra de una cuenta adicional cuando ya aparece debajo de su dueño: solo su
 * nombre («Molly Andrade»), porque la línea que la une a él ya dice de quién es. Sin nombre
 * elegido queda «Cuenta 2». Donde aparece sola se usa el nombre completo de siempre.
 */
export function extraAccountShortName(firstName: string | null | undefined): string {
    const name = String(firstName ?? '').trim();
    const label = name.replace(/^Cuenta\s+/, '');
    return !label || /^\d+$/.test(label) ? name : label;
}

/** Iniciales para el avatar de esa cuenta: «Molly Andrade» → «MA», «Cuenta 2» → «C2». */
export function shortNameInitials(shortName: string): string {
    const words = shortName.split(/\s+/).filter(Boolean);
    return (words.length > 1 ? words[0][0] + words[1][0] : shortName.slice(0, 2)).toUpperCase();
}
