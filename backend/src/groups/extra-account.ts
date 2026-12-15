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

export function extraAccountNames(owner: OwnerNames, number: number) {
    const given = [owner.first_name, owner.middle_name].map((p) => (p || '').trim()).filter(Boolean).join(' ');
    return {
        firstName: `Cuenta ${number}`,
        middleName: given ? `de ${given}` : null,
        lastName: owner.second_name,
        secondLastName: owner.second_last_name,
    };
}

/** «Cuenta 2», «Cuenta 3»: el primer nombre que se le pone a una cuenta adicional. */
export const isExtraAccountLabel = (name: string | null | undefined): boolean => /^Cuenta \d+$/.test(String(name || '').trim());
