/**
 * Nombre de una cuenta adicional (docs/cuenta-adicional.md). Se guarda en las columnas de
 * nombre, así sale igual en todas las listas, recibos y mensajes sin tocar cada consulta:
 * - nombre completo «Pérez López - Cuenta 2 de Ana María» (al lado del dueño, por apellido);
 * - primer nombre «Cuenta 2», que es como la nombran los avisos que le llegan al dueño.
 */
export interface OwnerNames {
    first_name: string;
    middle_name: string | null;
    second_name: string;
    second_last_name: string | null;
}

/**
 * El nombre que el administrador le pone a la cuenta («Mateo», «Navidad»), sin la palabra
 * «Cuenta» (se agrega sola). Letras, números y espacios; 1 a 30 caracteres. Vacío = null
 * (se usa el número). Lanza Error con un mensaje para el administrador si no sirve.
 */
export function normalizeAccountLabel(raw: string | null | undefined): string | null {
    const label = String(raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().replace(/^cuenta\s+/i, '').trim();
    if (!label) return null;
    if (label.length > 30) throw new Error('El nombre de la cuenta puede tener hasta 30 caracteres');
    if (!/^[\p{L}\p{N}][\p{L}\p{N} .'-]*$/u.test(label)) {
        throw new Error('El nombre de la cuenta solo puede tener letras, números y espacios');
    }
    return label;
}

export function extraAccountNames(owner: OwnerNames, number: number, label?: string | null) {
    const given = [owner.first_name, owner.middle_name].map((p) => (p || '').trim()).filter(Boolean).join(' ');
    return {
        firstName: `Cuenta ${label || number}`,
        middleName: given ? `de ${given}` : null,
        lastName: owner.second_name,
        secondLastName: owner.second_last_name,
    };
}

/** «Cuenta 2», «Cuenta Mateo»: el primer nombre de una cuenta adicional. */
export const isExtraAccountLabel = (name: string | null | undefined): boolean => /^Cuenta \S/.test(String(name || '').trim());
