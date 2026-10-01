import { requireOptionalNativeModule } from "expo-modules-core";
import { parseRelease, type Release } from "./updates";
interface NativeUpdater {
  download(hash: string, size: number, code: number): Promise<boolean>;
  install(hash: string, size: number, code: number): Promise<void>;
  canInstall(): Promise<boolean>;
  allowInstall(): Promise<void>;
  cancel(): void;
  addListener(event: string, listener: (data: { hash: string; bytes: number; total: number }) => void): { remove(): void };
}
const updater = requireOptionalNativeModule<NativeUpdater>("SomaUpdater");
function native() {
  if (!updater) throw new Error("Instala la versión completa de SOMA para actualizar desde la aplicación.");
  return updater;
}
export async function downloadUpdate(release: Release, progress: (value: number) => void) {
  const r = parseRelease(release);
  const module = native();
  const listener = module.addListener("progress", event => {
    if (event.hash === r.sha256) progress(Math.min(100, Math.floor(event.bytes / r.size * 100)));
  });
  try { await module.download(r.sha256, r.size, r.versionCode); }
  finally { listener.remove(); }
}
export function cancelDownload() { updater?.cancel(); }
export function canInstall() { return native().canInstall(); }
export function allowInstall() { return native().allowInstall(); }
export function installUpdate(release: Release) {
  const r = parseRelease(release);
  return native().install(r.sha256, r.size, r.versionCode);
}
