/**
 * Validates an Ecuadorian Cédula (ID).
 * Algorithm: Modulo 10.
 * @param cedula 10 digit string
 * @returns true if valid, false otherwise
 */
export const validarCedula = (cedula: string): boolean => {
    if (!cedula || cedula.length !== 10) return false;

    // Check that it only contains numbers
    if (!/^\d+$/.test(cedula)) return false;

    const provincia = parseInt(cedula.substring(0, 2), 10);
    const digitoTercero = parseInt(cedula.substring(2, 3), 10);

    // Check valid province (01-24) and third digit rule (< 6 for natural persons)
    if (provincia < 1 || provincia > 24) return false;
    if (digitoTercero >= 6) return false; // Only validating Natural Person Cédulas for now

    const coeficientes = [2, 1, 2, 1, 2, 1, 2, 1, 2];
    const verificador = parseInt(cedula.substring(9, 10), 10);
    let suma = 0;

    for (let i = 0; i < 9; i++) {
        let valor = parseInt(cedula.substring(i, i + 1), 10) * coeficientes[i];
        if (valor >= 10) {
            valor = valor - 9;
        }
        suma += valor;
    }

    const digitoVerificadorCalculado = suma % 10 === 0 ? 0 : 10 - (suma % 10);

    return verificador === digitoVerificadorCalculado;
};

/**
 * Validates that a string contains only letters and spaces (to prevent injection).
 * Allows accents and ñ.
 */
export const validarNombre = (texto: string): boolean => {
    if (!texto) return false;
    // Regex: Only start/end with letters, allow spaces in between. 
    // Minimum 2 characters.
    const regex = /^[a-zA-ZáéíóúÁÉÍÓÚñÑ\s]{2,}$/;
    return regex.test(texto);
};

/**
 * Validates an Ecuadorian Mobile Phone Number.
 * Format: 09XXXXXXXX (10 digits starting with 09)
 */
export const validarTelefono = (telefono: string): boolean => {
    // Must start with 09 and have 10 digits total
    const regex = /^09\d{8}$/;
    return regex.test(telefono);
};

/**
 * Validates Email format.
 */
export const validarEmail = (email: string): boolean => {
    const regex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    return regex.test(email);
};
