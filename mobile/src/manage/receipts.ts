// Forma de GET /api/mobile/manage/receipts (frontend/src/lib/mobileReceiptsView.ts).
export type MobileReceipt = {
  id: string;
  outcome: { label: string; tone: "green" | "blue" | "amber" | "rose" | "slate" };
  open: boolean;
  receivedAt: string;
  amount: number | null;
  paidDay: string | null;
  bank: string | null;
  transactionId: string | null;
  caption: string | null;
  phoneEnd: string | null;
  member: { id: string; name: string } | null;
  group: { id: string; name: string; slug: string | null } | null;
  cause: string;
  summary: string | null;
  action: string | null;
  hasImage: boolean;
  canRetry: boolean;
  canDismiss: boolean;
  canPay: boolean;
};
export type ReceiptsView = {
  counts: { open: number; unidentified: number; failures: number };
  open: MobileReceipt[];
  recent: MobileReceipt[];
};

export const receiptsRequest = { path: "manage/receipts", key: "receipts" };

/** Los mismos motivos que el descarte en la web (DISMISS_REASON_OPTIONS, lib/receiptOutcome.ts). */
export const DISMISS_REASONS = ["Comprobante duplicado", "Comprobante ilegible", "No corresponde a este grupo", "Otro motivo"];
