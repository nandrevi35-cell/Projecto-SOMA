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
