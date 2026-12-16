// Panel web del socio dentro de la app (desde 0.4.0): la app no repite las pantallas de la
// web, abre las mismas con la sesión nativa. Todo lo de aquí es puro para poder probarlo.

/** Rutas del panel del socio que la app acepta abrir (las mismas que permite /api/mobile-session). */
export function validMemberPath(path: string) {
  return (
    path === "/dashboard" ||
    path === "/dashboard/personal" ||
    /^\/groups\/[a-zA-Z0-9-]{1,120}(?:\/(pagos|prestamo|miembros))?$/.test(path)
  );
}

/** La URL es del panel del socio, en el dominio de SOMA (con o sin parámetros de búsqueda). */
export function isMemberLocation(url: string, origin: string) {
  try {
    const value = new URL(url);
    return (
      value.origin === new URL(origin).origin && validMemberPath(value.pathname)
    );
  } catch {
    return false;
  }
}

/** Página web para activar la cuenta o cambiar la contraseña olvidada (código por WhatsApp). */
export function activationUrl(origin: string, cedula = "") {
  const id = cedula.trim();
  return `${origin}/activar${/^\d{6,13}$/.test(id) ? `?cedula=${id}` : ""}`;
}

/**
 * Cuando /activar termina (o el socio toca «Volver a iniciar sesión») la web va a /login:
 * la app cierra esa vista y vuelve a su propio ingreso. Solo el final con éxito («Iniciar
 * sesión» tras crear la contraseña) lleva `?cedula=`: eso es `completed`. El enlace de volver
 * va a /login a secas y no debe decir que se creó una contraseña (pasó en la 0.4.0).
 */
export function activationReturn(url: string, origin: string) {
  try {
    const value = new URL(url);
    if (value.origin !== new URL(origin).origin || value.pathname !== "/login")
      return null;
    const cedula = value.searchParams.get("cedula") || "";
    const valid = /^\d{6,13}$/.test(cedula);
    return { cedula: valid ? cedula : "", completed: valid };
  } catch {
    return null;
  }
}

/**
 * Las páginas del socio leen su `id` y su primer nombre de `localStorage.soma_user`, que el
 * ingreso web guarda y la entrega de sesión de la app no puede escribir. La app lo deja antes
 * de que cargue cada página (solo en el dominio de SOMA); no es un secreto: el token va en la
 * cookie HttpOnly. Si otro socio entra en el mismo teléfono, se reemplaza.
 */
export function storedUserScript(
  user: { id: string; firstName?: string },
  origin: string,
) {
  const value = JSON.stringify({ id: user.id, first_name: user.firstName || "" });
  return `(function(){try{if(location.origin!==${JSON.stringify(new URL(origin).origin)})return;var v=${JSON.stringify(value)};if(localStorage.getItem('soma_user')!==v)localStorage.setItem('soma_user',v);}catch(e){}})();true;`;
}

/** Se agrega al user agent de la WebView para que la web sepa que está dentro de la app. */
export function appUserAgent(version: string) {
  return `SomaApp/${/^\d+\.\d+\.\d+$/.test(version) ? version : "0.0.0"}`;
}
