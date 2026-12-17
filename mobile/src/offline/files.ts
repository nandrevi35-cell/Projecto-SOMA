import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";

// Lo que la app guarda en el celular para funcionar sin internet (docs/app-sin-internet.md): la
// última copia de lo que trajo el servidor y los movimientos que esperan ser enviados. Va en la
// carpeta privada de la app (Android no deja que otra app la lea), una carpeta por cuenta. La
// vista previa web lo guarda solo en memoria.
const memory = new Map<string, string>();
const web = Platform.OS === "web";

/** Nombre de carpeta seguro a partir del id de la cuenta (un UUID, o «admin»). */
export const folderName = (userId: string) => userId.replace(/[^a-zA-Z0-9-]/g, "_").slice(0, 64) || "_";
/** Nombre de archivo seguro: «personal-2026-12», «group-soma-2026»… */
export const fileName = (name: string) => `${name.replace(/[^a-zA-Z0-9-]/g, "_").slice(0, 100)}.json`;

function folder(userId: string) {
  const dir = new Directory(Paths.document, "soma-offline", folderName(userId));
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export async function readText(userId: string, name: string): Promise<string | null> {
  if (web) return memory.get(`${folderName(userId)}/${fileName(name)}`) ?? null;
  try {
    const file = new File(folder(userId), fileName(name));
    return file.exists ? await file.text() : null;
  } catch {
    return null;
  }
}

export async function writeText(userId: string, name: string, value: string | null): Promise<void> {
  if (web) {
    const key = `${folderName(userId)}/${fileName(name)}`;
    if (value === null) memory.delete(key);
    else memory.set(key, value);
    return;
  }
  const file = new File(folder(userId), fileName(name));
  if (value === null) {
    if (file.exists) file.delete();
    return;
  }
  if (!file.exists) file.create({ intermediates: true });
  file.write(value);
}

/** Al desvincular la cuenta: se borra todo lo que el celular guardó de ella. */
export async function clearUser(userId: string): Promise<void> {
  if (web) {
    const prefix = `${folderName(userId)}/`;
    for (const key of [...memory.keys()]) if (key.startsWith(prefix)) memory.delete(key);
    return;
  }
  try {
    const dir = new Directory(Paths.document, "soma-offline", folderName(userId));
    if (dir.exists) dir.delete();
  } catch {
    // Nada que borrar.
  }
}
