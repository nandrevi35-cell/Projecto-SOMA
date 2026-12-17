import { api, ApiError, type Session } from "../api";
import { clearUser, readText, writeText } from "./files";
import { flushQueue, parseQueue, type QueuedMovement } from "./queue";

// Copia de lo último que trajo el servidor, para abrir la app sin internet, y la cola de
// movimientos por enviar (docs/app-sin-internet.md).

export type Cached<T> = { data: T; savedAt: number };

export const isConnectionError = (error: unknown) => error instanceof ApiError && error.status === 0;

// Copia en memoria de lo último que trajo el servidor, por cuenta: vive mientras el proceso de la
// app viva (también tras bloquearse), así que volver a una pantalla la muestra sin leer el archivo.
const memory = new Map<string, Cached<unknown>>();
const memoryKey = (userId: string, key: string) => `${userId}\u0000${key}`;
const inflight = new Map<string, Promise<unknown>>();

export async function saveCopy(userId: string, key: string, data: unknown) {
  const value = { savedAt: Date.now(), data };
  memory.set(memoryKey(userId, key), value);
  try {
    await writeText(userId, key, JSON.stringify(value));
  } catch {
    // Sin espacio o sin permiso: la app sigue, solo que sin copia para entrar sin internet.
  }
}

/** Lo que ya está en memoria, sin esperar: para el primer dibujo de una pantalla. */
export function peekCopy<T>(userId: string | undefined, key: string): Cached<T> | null {
  return userId ? ((memory.get(memoryKey(userId, key)) as Cached<T> | undefined) ?? null) : null;
}

export async function readCopy<T>(userId: string, key: string): Promise<Cached<T> | null> {
  const remembered = peekCopy<T>(userId, key);
  if (remembered) return remembered;
  const raw = await readText(userId, key);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Cached<T>;
    if (typeof value?.savedAt !== "number" || value.data === undefined) return null;
    memory.set(memoryKey(userId, key), value);
    return value;
  } catch {
    return null;
  }
}

/** Una sola petición a la vez por cuenta y ruta: la precarga y la pantalla comparten la misma. */
function fetchShared<T>(path: string, session: Session, key: string): Promise<T> {
  const id = memoryKey(session.user.id, key);
  const running = inflight.get(id) as Promise<T> | undefined;
  if (running) return running;
  const request = api<T>(path, session).then((data) => {
    void saveCopy(session.user.id, key, data);
    return data;
  });
  inflight.set(id, request);
  void request.finally(() => inflight.delete(id)).catch(() => undefined);
  return request;
}

/**
 * Pide al servidor y guarda la copia. Mientras llega, `onCopy` recibe al instante la última copia
 * (de memoria o del celular) para dibujar sin esperar; la respuesta nueva la reemplaza. Sin conexión
 * (o entrando sin internet) devuelve esa copia con la hora en que se guardó. Sin copia, el error de
 * conexión sigue su curso.
 */
export async function loadWithCopy<T>(
  path: string,
  session: Session,
  key: string,
  onCopy?: (copy: Cached<T>) => void,
): Promise<{ data: T; savedAt: number | null }> {
  let settled = false;
  const request = fetchShared<T>(path, session, key);
  // La copia solo se dibuja si llega antes que la respuesta.
  void request.then(
    () => (settled = true),
    () => (settled = true),
  );
  if (onCopy) {
    void readCopy<T>(session.user.id, key).then((copy) => {
      if (copy && !settled) onCopy(copy);
    });
  }
  try {
    const data = await request;
    return { data, savedAt: null };
  } catch (error) {
    if (!isConnectionError(error)) throw error;
    const copy = await readCopy<T>(session.user.id, key);
    if (!copy) throw error;
    return copy;
  }
}

/** Trae por detrás lo que el socio probablemente abrirá, para que aparezca al instante. */
export function prefetch(path: string, session: Session, key: string) {
  if (session.offline) return;
  void fetchShared(path, session, key).catch(() => undefined);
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

/** Al desvincular la cuenta: se borra lo guardado de ella, en el celular y en memoria. */
export async function forgetOfflineData(userId: string) {
  for (const key of [...memory.keys()]) if (key.startsWith(`${userId}\u0000`)) memory.delete(key);
  await clearUser(userId);
}
