// Forma de GET /api/mobile/manage/groups/:slug/cash y .../members/:id
// (frontend/src/lib/mobileCashView.ts y mobileGateway.ts). El servidor calcula; la app dibuja.
import { type MemberGroupView } from "../member/types";

export type CashMemberState = "overdue" | "due" | "clear";
export type CashMemberRow = {
  id: string;
  name: string;
  status: string;
  isSoma: boolean;
  isExtra: boolean;
  state: CashMemberState;
  overdueTotal: number;
  overdueFines: number;
  overdueCount: number;
  overdueSince: string | null;
  next: { dueDay: string; total: number } | null;
  total: number;
  loanLeft: number;
};
export type CashView = {
  group: { id: string; name: string; slug: string; cycleYear: number };
  asOf: string;
  today: string;
  totals: { overdueTotal: number; overdueFines: number; overdueMembers: number; openTotal: number; clearMembers: number; members: number };
  members: CashMemberRow[];
};
export type CashMemberDetail = { member: { id: string; name: string; status: string }; view: MemberGroupView };

export const cashRequest = (slug: string) => ({ path: `manage/groups/${encodeURIComponent(slug)}/cash`, key: `cash-${slug}` });
export const cashMemberRequest = (slug: string, id: string) => ({
  path: `manage/groups/${encodeURIComponent(slug)}/members/${encodeURIComponent(id)}`,
  key: `cash-${slug}-${id}`,
});

/** Filtro y búsqueda de la lista (sin acentos ni mayúsculas, por cualquier parte del nombre). */
export function filterCash(rows: CashMemberRow[], query: string, filter: "all" | "overdue" | "clear") {
  const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const words = plain(query).split(/\s+/).filter(Boolean);
  return rows.filter(
    (row) =>
      (filter === "all" || (filter === "overdue" ? row.state === "overdue" : row.state === "clear")) &&
      words.every((word) => plain(row.name).includes(word)),
  );
}

export function initials(name: string) {
  // «Apellidos - Nombres»: primera letra del primer nombre y del primer apellido.
  const [last = "", first = ""] = name.split(" - ");
  return ((first.trim()[0] ?? "") + (last.trim()[0] ?? "")).toUpperCase() || "?";
}
