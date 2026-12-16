import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { requestId } from "../member/finance/input";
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

export async function setMethod(linkId: string, method: UnlockMethod): Promise<LinkedAccount[]> {
  const next = withMethod(await loadAccounts(), linkId, method);
  await saveAccounts(next);
  return next;
}

export async function forgetAccount(linkId: string): Promise<LinkedAccount[]> {
  await write(`soma.link.${linkId}`, null);
  const next = removeAccount(await loadAccounts(), linkId);
  await saveAccounts(next);
  return next;
}

export async function readSecret(linkId: string): Promise<string | null> {
  return read(`soma.link.${linkId}`);
}
