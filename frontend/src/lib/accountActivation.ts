// Reglas de la contraseña nueva (docs/activacion-de-cuentas.md): quien entra con la contraseña
// provisional (su cédula) crea aquí la suya, sin códigos. El backend vuelve a validar todo.
import { validarCedula } from '@/utils/validation';

export const PASSWORD_MIN_LENGTH = 8;

export const isValidCedula = (cedula: string) => validarCedula(cedula);

export const onlyDigits = (value: string, max: number) => value.replace(/\D/g, '').slice(0, max);

export interface PasswordCheck {
    id: 'length' | 'notCedula' | 'match';
    label: string;
    ok: boolean;
}

/** Requisitos visibles mientras el socio escribe su nueva contraseña. */
export function passwordChecks(password: string, confirm: string, cedula: string): PasswordCheck[] {
    return [
        { id: 'length', label: `Al menos ${PASSWORD_MIN_LENGTH} caracteres`, ok: password.length >= PASSWORD_MIN_LENGTH },
        { id: 'notCedula', label: 'Distinta de tu número de cédula', ok: password.length > 0 && !password.includes(cedula) },
        { id: 'match', label: 'Las dos contraseñas coinciden', ok: password.length > 0 && password === confirm },
    ];
}

export const passwordReady = (password: string, confirm: string, cedula: string) =>
    passwordChecks(password, confirm, cedula).every((check) => check.ok);
