import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { requestId } from "../member/finance/input";
import { forgetOfflineData } from "../offline/store";
import { parseAccounts, removeAccount, upsertAccount, withMethod, type LinkedAccount, type UnlockMethod } from "./model";

// Dónde guarda el celular sus cuentas vinculadas (docs/vincular-cuenta.md):
// - soma.accounts: la lista (nombre, cédula, cómo entra). No es secreta.
// - soma.link.<id>: el secreto de cada vínculo, cifrado por Android (SecureStore).
// - soma.device: el identificador de este celular, inventado una vez.
// La vista previa web lo guarda solo en memoria, como la sesión.
const memory = new Map<string, string>();
const web = Platform.OS === "web";

async function read(key: string): Promise<string | null> {
  return web ? memory.get(key) ?? null : SecureStore.getItemAsync(key);
}
async function write(key: string, value: string | null): Promise<void> {
  if (web) {
    if (value === null) memory.delete(key);
    else memory.set(key, value);
    return;
  }
  if (value === null) await SecureStore.deleteItemAsync(key);
  else await SecureStore.setItemAsync(key, value);
}

export async function loadAccounts(): Promise<LinkedAccount[]> {
  return parseAccounts(await read("soma.accounts"));
}

async function saveAccounts(list: LinkedAccount[]) {
  await write("soma.accounts", JSON.stringify(list));
}

export async function deviceId(): Promise<string> {
  const known = await read("soma.device");
  if (known && /^[0-9a-f-]{36}$/i.test(known)) return known;
  const fresh = requestId();
  await write("soma.device", fresh);
  return fresh;
}

/** «Xiaomi Redmi Note 13»: solo para que el socio reconozca su celular si algún día se lista. */
export function deviceName(): string {
  const c = (Platform as unknown as { constants?: { Brand?: string; Model?: string } }).constants;
  return [c?.Brand, c?.Model].filter(Boolean).join(" ").slice(0, 60) || "Celular";
}

export async function addAccount(account: LinkedAccount, secret: string): Promise<LinkedAccount[]> {
  const list = await loadAccounts();
  const replaced = list.find((item) => item.subject === account.subject);
  if (replaced && replaced.linkId !== account.linkId) await write(`soma.link.${replaced.linkId}`, null);
  await write(`soma.link.${account.linkId}`, secret);
  const next = upsertAccount(list, account);
  await saveAccounts(next);
  return next;
}

/** El perfil cambió el apodo (docs/perfil.md): el desbloqueo saluda con él. */
export async function renameAccount(subject: string, firstName: string): Promise<void> {
  const list = await loadAccounts();
  if (!list.some((item) => item.subject === subject)) return;
  await saveAccounts(list.map((item) => (item.subject === subject ? { ...item, firstName } : item)));
}

export async function setMethod(linkId: string, method: UnlockMethod): Promise<LinkedAccount[]> {
  const next = withMethod(await loadAccounts(), linkId, method);
  await saveAccounts(next);
  return next;
}

export async function forgetAccount(linkId: string): Promise<LinkedAccount[]> {
  await write(`soma.link.${linkId}`, null);
  await write(`soma.pin.${linkId}`, null);
  const list = await loadAccounts();
  const gone = list.find((item) => item.linkId === linkId);
  // Lo guardado para entrar sin internet se va con la cuenta (también lo que faltaba enviar).
  if (gone) await forgetOfflineData(gone.subject);
  const next = removeAccount(list, linkId);
  await saveAccounts(next);
  return next;
}

export async function readSecret(linkId: string): Promise<string | null> {
  return read(`soma.link.${linkId}`);
}

// --- Entrar sin internet con PIN (docs/app-sin-internet.md) ---
// El PIN lo comprueba el servidor. Para poder entrar sin conexión, el celular guarda una copia
// cifrada por Android (SecureStore, igual que el secreto del vínculo) cada vez que el servidor lo
// acepta. Sin internet se compara con esa copia; 5 fallos seguidos la borran y hace falta conexión.

export async function rememberPin(linkId: string, pin: string) {
  await write(`soma.pin.${linkId}`, JSON.stringify({ pin, failures: 0 }));
}

export type OfflinePinCheck = "ok" | "wrong" | "unknown";

export async function checkOfflinePin(linkId: string, pin: string): Promise<OfflinePinCheck> {
  const raw = await read(`soma.pin.${linkId}`);
  if (!raw) return "unknown";
  try {
    const saved = JSON.parse(raw) as { pin: string; failures: number };
    if (saved.pin === pin) {
      if (saved.failures) await write(`soma.pin.${linkId}`, JSON.stringify({ pin, failures: 0 }));
      return "ok";
    }
    const failures = (saved.failures || 0) + 1;
    await write(`soma.pin.${linkId}`, failures >= 5 ? null : JSON.stringify({ pin: saved.pin, failures }));
    return "wrong";
  } catch {
    await write(`soma.pin.${linkId}`, null);
    return "unknown";
  }
}
