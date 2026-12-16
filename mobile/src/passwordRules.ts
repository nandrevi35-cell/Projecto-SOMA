// Reglas visibles de la contraseña nueva: las mismas de la web (frontend/src/lib/accountActivation.ts).
// El backend vuelve a validar todo (mínimo 8, sin la cédula, distinta de la actual).
export const PASSWORD_MIN_LENGTH = 8;

export type PasswordCheck = { id: "length" | "notCedula" | "match"; label: string; ok: boolean };

export function passwordChecks(password: string, confirm: string, cedula: string): PasswordCheck[] {
  return [
    { id: "length", label: `Al menos ${PASSWORD_MIN_LENGTH} caracteres`, ok: password.length >= PASSWORD_MIN_LENGTH },
    { id: "notCedula", label: "Distinta de tu número de cédula", ok: password.length > 0 && !password.includes(cedula) },
    { id: "match", label: "Las dos contraseñas coinciden", ok: password.length > 0 && password === confirm },
  ];
}

export const passwordReady = (password: string, confirm: string, cedula: string) =>
  passwordChecks(password, confirm, cedula).every((check) => check.ok);
