import { proxyJsonToBackend } from '@/lib/backendFetch';
import { bodyErrorResponse, readJsonLimited } from '@/lib/requestBody';

// Crear la contraseña propia al entrar con la cédula, o cambiarla sabiendo la actual
// (docs/activacion-de-cuentas.md). Sin códigos por WhatsApp.
export async function POST(request: Request) {
    let body: unknown;
    try {
        body = await readJsonLimited(request);
    } catch (error) {
        const response = bodyErrorResponse(error);
        if (response) return response;
        throw error;
    }
    return proxyJsonToBackend('/auth/change-password', 'POST', body);
}
