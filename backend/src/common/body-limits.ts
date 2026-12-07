import express from 'express';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Tamaño máximo de los cuerpos JSON.
 *
 * Antes TODO el backend aceptaba 50 MB, y el cuerpo se lee antes de los guards (sesión,
 * roles, límite de intentos): unas decenas de peticiones grandes contra una ruta pública
 * llenaban la memoria del servidor. Ahora el límite general es 1 MB y solo las rutas que
 * reciben archivos en base64 aceptan más.
 */
export const DEFAULT_BODY_LIMIT = '1mb';

/** Rutas con archivos en base64 y su límite (método + expresión sobre la ruta sin query). */
export const LARGE_BODY_ROUTES: { method: string; path: RegExp; limit: string }[] = [
    // Foto del comprobante desde n8n (hasta 15 MB de imagen → ~20 MB en base64).
    { method: 'POST', path: /^\/webhooks\/whatsapp-receipt\/?$/, limit: '25mb' },
    // Constancia de entrega del cierre anual (≤ 5 MB) y PDF de bienvenida (≤ 5 MB).
    { method: 'POST', path: /^\/charges\/group\/[^/]+\/closeout\/[^/]+\/proofs\/?$/, limit: '10mb' },
    { method: 'PUT', path: /^\/groups\/[^/]+\/welcome\/document\/?$/, limit: '10mb' },
];

export function bodyLimitFor(method: string, path: string): string {
    const route = LARGE_BODY_ROUTES.find((r) => r.method === method.toUpperCase() && r.path.test(path));
    return route?.limit ?? DEFAULT_BODY_LIMIT;
}

/** Middleware que parsea JSON y formularios con el límite de cada ruta. */
export function jsonBodyParsers(): RequestHandler[] {
    const json = new Map<string, RequestHandler>();
    const urlencoded = express.urlencoded({ limit: DEFAULT_BODY_LIMIT, extended: true });
    const jsonFor = (limit: string) => {
        if (!json.has(limit)) json.set(limit, express.json({ limit }));
        return json.get(limit)!;
    };
    const byRoute: RequestHandler = (req: Request, res: Response, next: NextFunction) =>
        jsonFor(bodyLimitFor(req.method, req.path))(req, res, next);
    return [byRoute, urlencoded];
}
