import { type Release } from "./updates";
export async function downloadUpdate(_release: Release, _progress: (value: number) => void): Promise<void> {
  throw new Error("La descarga integrada está disponible en la APK Android de SOMA.");
}
export function cancelDownload() {}
export async function canInstall() { return false; }
export async function allowInstall() {}
export async function installUpdate(_release: Release) {}
