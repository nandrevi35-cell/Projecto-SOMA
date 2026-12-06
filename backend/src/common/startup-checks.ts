/**
 * Secretos que el backend necesita para arrancar de forma segura. JwtModule acepta un
 * `secret` vacío o el `changeme` de `.env.example`, y con eso cualquiera podría firmar un
 * token `{ sub: 'admin', role: 'admin' }`. Mejor no arrancar que arrancar así.
 */
const PLACEHOLDERS = new Set(['changeme', 'secret', 'jwt_secret', 'tu-secreto']);

export function startupSecretProblems(env: NodeJS.ProcessEnv = process.env): { errors: string[]; warnings: string[] } {
    const errors: string[] = [];
    const warnings: string[] = [];
    const jwt = (env.JWT_SECRET || '').trim();
    if (!jwt) errors.push('JWT_SECRET no está configurado.');
    else if (PLACEHOLDERS.has(jwt.toLowerCase())) errors.push('JWT_SECRET tiene el valor de ejemplo.');
    else if (jwt.length < 32) warnings.push('JWT_SECRET es corto (menos de 32 caracteres); genera uno con crypto.randomBytes(48).');
    const webhook = (env.WHATSAPP_RECEIPT_WEBHOOK_SECRET || '').trim();
    if (webhook && PLACEHOLDERS.has(webhook.toLowerCase())) warnings.push('WHATSAPP_RECEIPT_WEBHOOK_SECRET tiene el valor de ejemplo.');
    return { errors, warnings };
}

export function assertStartupSecrets(env: NodeJS.ProcessEnv = process.env): void {
    const { errors, warnings } = startupSecretProblems(env);
    for (const warning of warnings) console.warn(`[arranque] ${warning}`);
    if (errors.length) throw new Error(`[arranque] ${errors.join(' ')}`);
}
