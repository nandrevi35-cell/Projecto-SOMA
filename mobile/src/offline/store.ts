import { api, ApiError, type Session } from "../api";
import { clearUser, readText, writeText } from "./files";
import { flushQueue, parseQueue, type QueuedMovement } from "./queue";

// Copia de lo último que trajo el servidor, para abrir la app sin internet, y la cola de
// movimientos por enviar (docs/app-sin-internet.md).

export type Cached<T> = { data: T; savedAt: number };

export const isConnectionError = (error: unknown) => error instanceof ApiError && error.status === 0;

export async function saveCopy(userId: string, key: string, data: unknown) {
  try {
    await writeText(userId, key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // Sin espacio o sin permiso: la app sigue, solo que sin copia para entrar sin internet.
  }
}

export async function readCopy<T>(userId: string, key: string): Promise<Cached<T> | null> {
  const raw = await readText(userId, key);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Cached<T>;
    return typeof value?.savedAt === "number" && value.data !== undefined ? value : null;
  } catch {
    return null;
  }
}

/**
 * Pide al servidor y guarda la copia; sin conexión (o entrando sin internet) devuelve la última
 * copia, con la hora en que se guardó. Sin copia, el error de conexión sigue su curso.
 */
export async function loadWithCopy<T>(path: string, session: Session, key: string): Promise<{ data: T; savedAt: number | null }> {
  try {
    const data = await api<T>(path, session);
    void saveCopy(session.user.id, key, data);
    return { data, savedAt: null };
  } catch (error) {
    if (!isConnectionError(error)) throw error;
    const copy = await readCopy<T>(session.user.id, key);
    if (!copy) throw error;
    return copy;
  }
}

// --- Cola ---

const QUEUE = "queue";
let flushing: Promise<number> | null = null;

export async function loadQueue(userId: string): Promise<QueuedMovement[]> {
  return parseQueue(await readText(userId, QUEUE));
}

async function saveQueue(userId: string, queue: QueuedMovement[]) {
  await writeText(userId, QUEUE, queue.length ? JSON.stringify(queue) : null);
}

export async function enqueueMovement(userId: string, body: QueuedMovement["body"]) {
  const queue = await loadQueue(userId);
  if (!queue.some((item) => item.id === body.requestId)) queue.push({ id: body.requestId, createdAt: Date.now(), body });
  await saveQueue(userId, queue);
  return queue;
}

export async function removeQueued(userId: string, id: string) {
  const queue = (await loadQueue(userId)).filter((item) => item.id !== id);
  await saveQueue(userId, queue);
  return queue;
}

/** Manda lo pendiente con una sesión real; devuelve cuántos se enviaron. Un envío a la vez. */
export function sendQueued(session: Session): Promise<number> {
  if (session.offline) return Promise.resolve(0);
  if (flushing) return flushing;
  flushing = (async () => {
    const queue = await loadQueue(session.user.id);
    if (!queue.length) return 0;
    const result = await flushQueue(queue, async (item) => {
      try {
        await api("personal/transactions", session, item.body);
        return { ok: true };
      } catch (error) {
        const retry = !(error instanceof ApiError) || error.status === 0 || error.status === 401 || error.status >= 500;
        return { ok: false, retry, message: error instanceof Error ? error.message : "No se pudo enviar." };
      }
    });
    // Lo que se anotó mientras se enviaba también se conserva.
    const latest = await loadQueue(session.user.id);
    const known = new Set(queue.map((item) => item.id));
    await saveQueue(session.user.id, [...result.left, ...latest.filter((item) => !known.has(item.id))]);
    return result.sent;
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

export { clearUser as forgetOfflineData };
