export type Release = {
  version: string;
  versionCode: number;
  sha256: string;
  size: number;
  publishedAt: string;
  releaseNotes?: string[];
};
export type Deferral = { versionCode: number; until: number };
export const CHECK_INTERVAL = 6 * 60 * 60 * 1000;
export const DEFER_INTERVAL = 24 * 60 * 60 * 1000;
export function parseRelease(value: unknown): Release {
  const r = value as Partial<Release> | null;
  if (!r || typeof r.version !== "string" || !/^\d+\.\d+\.\d+$/.test(r.version)
    || !Number.isSafeInteger(r.versionCode) || r.versionCode! < 1
    || typeof r.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(r.sha256)
    || !Number.isSafeInteger(r.size) || r.size! <= 0
    || typeof r.publishedAt !== "string" || !Number.isFinite(Date.parse(r.publishedAt))
    || (r.releaseNotes !== undefined && (!Array.isArray(r.releaseNotes)
      || r.releaseNotes.length > 6 || r.releaseNotes.some(n => typeof n !== "string" || !n.trim() || n.length > 160))))
    throw new Error("La información de la versión no es válida.");
  return { version: r.version, versionCode: r.versionCode!, sha256: r.sha256,
    size: r.size!, publishedAt: r.publishedAt, releaseNotes: r.releaseNotes };
}
export function shouldRecommend(release: Release, installed: number, deferral: Deferral | null, now: number) {
  return Number.isSafeInteger(installed) && installed > 0 && release.versionCode > installed
    && !(deferral?.versionCode === release.versionCode && deferral.until > now);
}
export function downloadUrl(release: Release) {
  return `https://bancasoma.online/api/mobile-release/${parseRelease(release).sha256}`;
}
export async function fetchRelease(origin: string): Promise<Release> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`${origin}/api/mobile-release`, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) throw new Error("No se pudo consultar la versión.");
    return parseRelease(await response.json());
  } finally { clearTimeout(timer); }
}

export function updateFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("espacio suficiente")) return "No hay espacio suficiente para descargar la actualización.";
  if (message.includes("firma") || message.includes("verificación") || message.includes("no corresponde") || message.includes("tamaño"))
    return "La actualización no pudo verificarse. Descárgala de nuevo.";
  return "No se pudo completar la actualización. Revisa tu conexión e inténtalo de nuevo.";
}

/** La variante de Google Play lleva `extra.store = "play"` (app.config.ts, SOMA_STORE=play). */
export function isPlayBuild(extra: unknown): boolean {
  return typeof extra === "object" && extra !== null && (extra as { store?: unknown }).store === "play";
}

/** Ficha de la app en Play: primero la app de Play Store, la web si no está. */
export function playStoreUrls(packageName: string) {
  const id = encodeURIComponent(packageName);
  return { app: `market://details?id=${id}`, web: `https://play.google.com/store/apps/details?id=${id}` };
}
