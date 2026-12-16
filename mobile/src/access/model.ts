// Cuentas vinculadas a este celular (docs/vincular-cuenta.md). Funciones puras: las prueban
// los tests y las usan links.ts y las pantallas de acceso.

export type UnlockMethod = "password" | "biometric" | "pin";

export type LinkedAccount = {
  linkId: string;
  /** users.id, o "admin" */
  subject: string;
  role: "admin" | "user";
  /** Lo que se escribe para entrar con contraseña: la cédula (o el usuario del admin). */
  identifier: string;
  /** Nombre completo, «Apellidos - Nombres». */
  name: string;
  firstName: string;
  method: UnlockMethod;
  linkedAt: number;
};

/** Una cuenta por persona: volver a vincularla reemplaza la anterior (y su vínculo). */
export function upsertAccount(list: LinkedAccount[], account: LinkedAccount): LinkedAccount[] {
  return [...list.filter((item) => item.subject !== account.subject), account].sort((a, b) => a.linkedAt - b.linkedAt);
}

export function removeAccount(list: LinkedAccount[], linkId: string): LinkedAccount[] {
  return list.filter((item) => item.linkId !== linkId);
}

export function withMethod(list: LinkedAccount[], linkId: string, method: UnlockMethod): LinkedAccount[] {
  return list.map((item) => (item.linkId === linkId ? { ...item, method } : item));
}

/** Lo que se guardó en el celular: se descarta todo lo que no tenga la forma esperada. */
export function parseAccounts(raw: string | null): LinkedAccount[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter((item): item is LinkedAccount =>
      !!item && typeof item === "object" &&
      typeof item.linkId === "string" && typeof item.subject === "string" &&
      (item.role === "admin" || item.role === "user") &&
      typeof item.identifier === "string" && typeof item.name === "string" &&
      ["password", "biometric", "pin"].includes(item.method));
  } catch {
    return [];
  }
}

/** Iniciales para el avatar: del nombre «Apellidos - Nombres», nombre y apellido. */
export function initials(name: string): string {
  const [last = "", first = ""] = name.includes(" - ") ? name.split(" - ") : ["", name];
  const a = first.trim()[0] || last.trim()[0] || "S";
  const b = last.trim()[0] || first.trim().split(/\s+/)[1]?.[0] || "";
  return (a + b).toUpperCase();
}

/** «Ana» para el saludo: solo el primer nombre, como en «Mis grupos». */
export function greetingName(account: Pick<LinkedAccount, "firstName" | "name" | "role">): string {
  if (account.role === "admin") return "Administración";
  const given = account.firstName || (account.name.includes(" - ") ? account.name.split(" - ")[1] : account.name);
  const first = given.trim().split(/\s+/)[0] || "";
  return first ? first[0].toUpperCase() + first.slice(1).toLowerCase() : "socio";
}

export function methodLabel(method: UnlockMethod, biometric = "huella"): string {
  if (method === "biometric") return `Entras con tu ${biometric}`;
  if (method === "pin") return "Entras con tu PIN";
  return "Entras con tu contraseña";
}

/** 0:45 */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Solo dígitos, como mucho `length`. */
export function onlyDigits(value: string, length = 6): string {
  return value.replace(/\D/g, "").slice(0, length);
}

/** Mismas reglas que el backend (auth/device-link.ts pinProblem). */
export function pinProblem(pin: string): string | null {
  if (!/^\d{6}$/.test(pin)) return "El PIN debe tener 6 números.";
  if (/^(\d)\1+$/.test(pin)) return "El PIN no puede repetir el mismo número.";
  const d = pin.split("").map(Number);
  const steps = d.slice(1).map((n, i) => n - d[i]);
  if (steps.every((x) => x === 1) || steps.every((x) => x === -1)) return "El PIN no puede ser una escalera como 123456.";
  return null;
}
