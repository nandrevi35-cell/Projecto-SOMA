// Pantallas que la app Android abre dentro de su WebView. Puro (sin next/server): lo usan la
// entrega de sesión (mobileSession.ts) y el puente de navegación del panel (MobileAdminShell).
export function managementTarget(value: string): boolean {
  return (
    /^\/admin(?:\?mobileAction=clock)?$/.test(value) ||
    /^\/admin\/(groups|personal|receipt-review)$/.test(value) ||
    value === '/admin/groups?view=manage' ||
    /^\/admin\/personal\/[a-zA-Z0-9-]{1,120}$/.test(value) ||
    /^\/admin\/groups\/[a-zA-Z0-9-]{1,120}(?:\?tab=(?:overview|pagos(?:&pay=[0-9a-fA-F-]{36})?|reportes|config))?$/.test(
      value,
    )
  );
}

// Panel web del socio que la app Android abre dentro de su WebView (desde 0.4.0).
export function memberTarget(value: string): boolean {
  return (
    value === '/dashboard' ||
    value === '/dashboard/personal' ||
    /^\/groups\/[a-zA-Z0-9-]{1,120}(?:\/(pagos|prestamo|miembros))?$/.test(value)
  );
}

// Panel de UN grupo que un socio administra (docs/admin-de-grupo.md), abierto desde la app con su
// propia sesión de socio. Devuelve el slug; si de verdad lo administra lo decide el backend.
export function groupAdminTarget(value: string): string | null {
  return (
    /^\/admin\/groups\/([a-zA-Z0-9-]{1,120})(?:\?tab=(?:overview|pagos(?:&pay=[0-9a-fA-F-]{36})?|reportes|config))?$/.exec(
      value,
    )?.[1] ?? null
  );
}
