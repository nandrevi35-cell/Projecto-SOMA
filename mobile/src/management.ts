export type ManagementPanel =
  "users" | "groups" | "personal" | "receipts" | "clock";
export const managementPanels = [
  { id: "users", label: "Usuarios", icon: "people-outline", path: "/admin" },
  {
    id: "groups",
    label: "Grupos",
    icon: "wallet-outline",
    path: "/admin/groups",
  },
  {
    id: "personal",
    label: "Personal",
    icon: "book-outline",
    path: "/admin/personal",
  },
] as const;
export const groupPanels = [
  { id: "overview", label: "Miembros", icon: "people-outline" },
  { id: "pagos", label: "Caja", icon: "wallet-outline" },
  { id: "reportes", label: "Reportes", icon: "stats-chart-outline" },
  { id: "config", label: "Configuración", icon: "settings-outline" },
] as const;
export function validManagementPath(path: string) {
  return (
    /^\/admin(?:\?mobileAction=clock)?$/.test(path) ||
    /^\/admin\/(groups|personal|receipt-review)$/.test(path) ||
    path === "/admin/groups?view=manage" ||
    /^\/admin\/(groups|personal)\/[a-zA-Z0-9-]{1,120}(?:\?[^#]*)?$/.test(path)
  );
}
export function managementLocation(url: string, origin: string) {
  try {
    const value = new URL(url);
    if (
      value.origin !== new URL(origin).origin ||
      !validManagementPath(value.pathname + value.search)
    )
      return null;
    const group = /^\/admin\/groups\/([a-zA-Z0-9-]{1,120})$/.exec(
      value.pathname,
    )?.[1];
    const rawTab = value.searchParams.get("tab") || "overview";
    const tab = ["summary", "distribucion"].includes(rawTab)
      ? "reportes"
      : ["fees", "prestamos", "extra-activity", "notificaciones"].includes(
            rawTab,
          )
        ? "pagos"
        : rawTab === "suspension"
          ? "overview"
          : rawTab;
    return {
      path: value.pathname + value.search,
      group,
      tab,
      // Pago de un socio abierto desde la Caja nativa (`?tab=pagos&pay=<id>`).
      pay: value.searchParams.get("pay"),
      panel: value.pathname.startsWith("/admin/groups")
        ? "groups"
        : value.pathname.startsWith("/admin/personal")
          ? "personal"
          : value.pathname === "/admin/receipt-review"
            ? "receipts"
            : "users",
    };
  } catch {
    return null;
  }
}

/** La Caja del grupo se dibuja nativa salvo mientras el panel web registra un pago. */
export function showsNativeCash(location: { group?: string; tab: string; pay: string | null } | null) {
  return !!location?.group && location.tab === "pagos" && !location.pay;
}
