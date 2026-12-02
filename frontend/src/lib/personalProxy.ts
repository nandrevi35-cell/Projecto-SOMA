/**
 * Ruta del backend para `/api/user/personal/<ruta>`: la gestión personal del propio usuario
 * va a `/personal-management/me/<ruta>`, que el backend resuelve con la sesión (y rechaza
 * cualquier otro id). Los feriados son globales (`interest/holidays`) y no llevan id.
 * Devuelve null si algún tramo intenta salirse de la ruta.
 */
export function backendPersonalPath(path: string[], search: string): string | null {
  if (!path.length || path.some((part) => !part || part === '.' || part === '..' || part.includes('/') || part.includes('\\'))) return null;
  const encoded = path.map(encodeURIComponent).join('/');
  const prefix = path[0] === 'interest' && path[1] === 'holidays' ? '/personal-management/' : '/personal-management/me/';
  return `${prefix}${encoded}${search}`;
}
