import { resolve } from 'path';

/**
 * Videos tutoriales servidos desde el volumen del servidor (no van en el repositorio: pesan
 * ~20 MB y se reemplazan sin desplegar). Hoy: `prestamo` → «Pide un préstamo», enlazado desde
 * la respuesta de WhatsApp a quien pide un préstamo por mensaje y desde /ayuda/prestamo.
 * Se suben a mano a TUTORIALS_PATH (por defecto RECEIPTS_STORAGE_PATH/tutorials) como `<nombre>.mp4`
 * y su portada `<nombre>.jpg`.
 */
export const TUTORIAL_NAMES = ['prestamo', 'activar', 'registro', 'instalar'] as const;

export function tutorialsDirectory(env: NodeJS.ProcessEnv = process.env): string {
    return resolve(env.TUTORIALS_PATH || resolve(env.RECEIPTS_STORAGE_PATH || '/app/storage/receipts', 'tutorials'));
}

export function isTutorialName(name: string): name is (typeof TUTORIAL_NAMES)[number] {
    return (TUTORIAL_NAMES as readonly string[]).includes(name);
}

/** Archivo pedido: `<nombre>.mp4` (el video) o `<nombre>.jpg` (su portada). `null` si no es válido. */
export function tutorialFile(file: string): { name: string; ext: 'mp4' | 'jpg'; contentType: string } | null {
    const match = /^([a-z]+)\.(mp4|jpg)$/.exec(file);
    if (!match || !isTutorialName(match[1])) return null;
    const ext = match[2] as 'mp4' | 'jpg';
    return { name: match[1], ext, contentType: ext === 'mp4' ? 'video/mp4' : 'image/jpeg' };
}

/**
 * Rango pedido por el navegador (`Range: bytes=a-b`). Los reproductores de video del celular
 * (sobre todo Safari en iPhone) piden el archivo por partes y no reproducen sin esto.
 * Devuelve `null` si no hay rango (archivo entero) y `'invalid'` si no se puede servir.
 */
export function parseByteRange(header: string | undefined, size: number): { start: number; end: number } | null | 'invalid' {
    if (!header) return null;
    const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
    if (!match || (!match[1] && !match[2]) || size <= 0) return 'invalid';
    let start: number;
    let end: number;
    if (!match[1]) {
        const suffix = Number(match[2]);
        if (suffix <= 0) return 'invalid';
        start = Math.max(size - suffix, 0);
        end = size - 1;
    } else {
        start = Number(match[1]);
        end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return 'invalid';
    return { start, end };
}
