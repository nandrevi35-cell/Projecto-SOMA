import { proxyJsonToBackend } from '@/lib/backendFetch';
import { bodyErrorResponse, readJsonLimited } from '@/lib/requestBody';

export async function POST(request: Request) {
    let body: unknown;
    try {
        body = await readJsonLimited(request);
    } catch (error) {
        const response = bodyErrorResponse(error);
        if (response) return response;
        throw error;
    }
    return proxyJsonToBackend('/auth/recover-request', 'POST', body);
}
