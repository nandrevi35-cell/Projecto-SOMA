// Reglas de la página "Activar mi cuenta" (/activar), que sirve tanto para activar una cuenta
// por primera vez como para recuperar una contraseña olvidada: cédula → código de 6 dígitos
// enviado al WhatsApp registrado → nueva contraseña. El backend vuelve a validar todo.
import { validarCedula } from '@/utils/validation';

export const PASSWORD_MIN_LENGTH = 8;
export const RESEND_COOLDOWN_SECONDS = 60;

export const isValidCedula = (cedula: string) => validarCedula(cedula);

export const onlyDigits = (value: string, max: number) => value.replace(/\D/g, '').slice(0, max);

export const isValidCode = (code: string) => /^\d{6}$/.test(code);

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

/** "••35": los dos últimos dígitos que devuelve el backend, para que el socio reconozca su número. */
export const maskedPhone = (hint?: string | null) => (hint && /^\d{2}$/.test(hint) ? `••••••••${hint}` : 'tu WhatsApp registrado');

/** Un código vencido o equivocado obliga a volver al paso del código, no a empezar de cero. */
export const isCodeError = (message: string) => /c[oó]digo|intentos/i.test(message);
