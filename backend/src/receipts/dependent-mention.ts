import { DependentMatch } from './phone-resolution.service';

// Normaliza para comparar nombres contra texto libre de WhatsApp: sin tildes, sin
// mayúsculas, sin puntuación pegada al nombre (comas, signos de exclamación propios
// del español "¡", etc.) -- WhatsApp no corrige nada de esto y el texto llega tal cual
// lo escribió el socio.
export function normalize(text: string): string {
    return (text || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase();
}

// Nombres de 3 letras o menos ("Ana", "Eli") dan demasiados falsos positivos como
// substring de cualquier texto -- se exige que aparezcan como palabra completa, nunca
// como substring de otra palabra.
const MIN_LENGTH_FOR_SUBSTRING_MATCH = 4;

// Busca, entre los dependientes conocidos de un remitente (ver
// PhoneResolutionService.dependents), a cuáles menciona por su nombre de pila el texto
// que acompaña un comprobante (o un mensaje de seguimiento). Es a propósito solo un
// match de nombre -- nunca intenta leer montos ni "de quién es cada parte" del texto,
// eso queda para que un admin lo confirme si el monto no calza exacto ni sumando a
// todos los dependientes.
export function findMentionedDependents(text: string | null | undefined, dependents: DependentMatch[]): DependentMatch[] {
    if (!text || dependents.length === 0) return [];
    const normalizedText = normalize(text);

    return dependents.filter((dep) => {
        const name = normalize(dep.firstName || '');
        if (!name) return false;
        if (name.length < MIN_LENGTH_FOR_SUBSTRING_MATCH) {
            const wordBoundary = new RegExp(`\\b${name}\\b`);
            return wordBoundary.test(normalizedText);
        }
        return normalizedText.includes(name);
    });
}
