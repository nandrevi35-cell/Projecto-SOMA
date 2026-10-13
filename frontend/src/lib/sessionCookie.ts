/**
 * Opciones de la cookie `soma_session`, compartidas por los dos lugares que la emiten
 * (`api/auth/login/route.ts` y `lib/mobileSession.ts`) para que no puedan divergir.
 *
 * El flag `Secure` es env-configurable a propósito. Antes era `NODE_ENV === 'production'`
 * a secas, y eso rompe un despliegue servido por HTTP en una red local: los navegadores
 * **descartan** una cookie `Secure` que llega por HTTP (un host como `192.168.1.50` o
 * `soma.lan` no es un "secure context"; solo `localhost` lo es). El síntoma es
 * desconcertante porque el login responde 200 con éxito: la cookie simplemente nunca se
 * guarda, el middleware no encuentra sesión y rebota al login en bucle, sin ningún error.
 *
 * Resolución, de mayor a menor prioridad:
 *   SESSION_COOKIE_SECURE=false  -> nunca marcar Secure (despliegue LAN por HTTP)
 *   SESSION_COOKIE_SECURE=true   -> siempre marcarla
 *   (sin setear)                 -> NODE_ENV === 'production', el comportamiento previo
 *
 * El default no cambia nada para un despliegue con HTTPS. Poner la var en `false` solo es
 * aceptable en una red de confianza: sin TLS, la cookie de sesión viaja en claro por esa
 * red y cualquiera con acceso a ella puede leerla.
 */
export function sessionCookieSecure(): boolean {
  const flag = process.env.SESSION_COOKIE_SECURE?.trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  if (flag === 'true' || flag === '1') return true;
  return process.env.NODE_ENV === 'production';
}

/** Opciones base de `soma_session`. `maxAge` lo fija cada emisor según su propio criterio. */
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: sessionCookieSecure(),
    sameSite: 'lax' as const,
    path: '/',
  };
}
