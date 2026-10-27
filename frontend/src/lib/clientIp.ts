/**
 * IP real del navegador que hizo la request, para reenviarla al backend.
 *
 * Por qué hace falta: el backend NestJS solo recibe tráfico de este servidor Next (red
 * interna de Docker), así que sin esto TODAS las requests le llegan con la IP del
 * contenedor del frontend. El límite anti fuerza bruta de login/recuperación (@Throttle,
 * clave = req.ip) se volvía entonces un único contador para todo el sistema: 10 intentos
 * de cualquiera por minuto bloqueaban el login de todos los socios.
 *
 * Se toma la ÚLTIMA entrada de X-Forwarded-For, no la primera: la primera la puede escribir
 * el propio cliente, pero Cloudflare (túnel) y Traefik (LAN) AÑADEN la IP real al final.
 * CF-Connecting-IP y X-Real-IP quedan como respaldo si no viene X-Forwarded-For.
 */
export function clientIpFromHeaders(h: { get(name: string): string | null }): string | undefined {
    const forwarded = h.get('x-forwarded-for');
    const last = forwarded?.split(',').map((p) => p.trim()).filter(Boolean).pop();
    const ip = last || h.get('cf-connecting-ip')?.trim() || h.get('x-real-ip')?.trim();
    // Solo caracteres de IPv4/IPv6: nunca reenviar texto arbitrario como cabecera.
    return ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : undefined;
}
