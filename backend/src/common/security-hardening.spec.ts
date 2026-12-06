import { bodyLimitFor, DEFAULT_BODY_LIMIT } from './body-limits';
import { startupSecretProblems } from './startup-checks';
import { isValidWebhookSecret } from './webhook-secret';
import { safeImageType } from '../receipts/receipt-review.controller';

describe('límites de cuerpo por ruta', () => {
    it('1 MB en general, también en las rutas públicas de acceso', () => {
        expect(bodyLimitFor('POST', '/auth/register')).toBe(DEFAULT_BODY_LIMIT);
        expect(bodyLimitFor('POST', '/auth/login')).toBe('1mb');
        expect(bodyLimitFor('POST', '/charges/batch-pay')).toBe('1mb');
    });

    it('más solo donde llegan archivos en base64, y solo con su método', () => {
        expect(bodyLimitFor('POST', '/webhooks/whatsapp-receipt')).toBe('25mb');
        expect(bodyLimitFor('POST', '/charges/group/abc/closeout/2027/proofs')).toBe('10mb');
        expect(bodyLimitFor('PUT', '/groups/mi-grupo/welcome/document')).toBe('10mb');
        expect(bodyLimitFor('GET', '/groups/mi-grupo/welcome/document')).toBe('1mb');
        expect(bodyLimitFor('POST', '/webhooks/whatsapp-text')).toBe('1mb');
        expect(bodyLimitFor('POST', '/groups/a/b/welcome/document')).toBe('1mb');
    });
});

describe('secreto de los webhooks', () => {
    it('acepta solo el valor exacto y nunca sin secreto configurado', () => {
        expect(isValidWebhookSecret('abc123', 'abc123')).toBe(true);
        expect(isValidWebhookSecret('abc124', 'abc123')).toBe(false);
        expect(isValidWebhookSecret('abc', 'abc123')).toBe(false);
        expect(isValidWebhookSecret(undefined, 'abc123')).toBe(false);
        expect(isValidWebhookSecret('', '')).toBe(false);
        expect(isValidWebhookSecret('cualquiera', undefined)).toBe(false);
    });
});

describe('secretos al arrancar', () => {
    it('sin JWT_SECRET o con el de ejemplo no arranca', () => {
        expect(startupSecretProblems({}).errors).toHaveLength(1);
        expect(startupSecretProblems({ JWT_SECRET: 'changeme' }).errors).toHaveLength(1);
    });

    it('uno corto solo avisa; uno largo pasa limpio', () => {
        expect(startupSecretProblems({ JWT_SECRET: 'corto-pero-propio' })).toEqual({ errors: [], warnings: [expect.any(String)] });
        expect(startupSecretProblems({ JWT_SECRET: 'x'.repeat(64) })).toEqual({ errors: [], warnings: [] });
    });
});

describe('tipo de la imagen del comprobante', () => {
    it('solo sirve como imagen las imágenes conocidas', () => {
        expect(safeImageType('image/png')).toBe('image/png');
        expect(safeImageType('image/jpg')).toBe('image/jpeg');
        expect(safeImageType('IMAGE/JPEG; charset=binary')).toBe('image/jpeg');
        expect(safeImageType('text/html')).toBe('application/octet-stream');
        expect(safeImageType('image/svg+xml')).toBe('application/octet-stream');
        expect(safeImageType(null)).toBe('application/octet-stream');
    });
});
