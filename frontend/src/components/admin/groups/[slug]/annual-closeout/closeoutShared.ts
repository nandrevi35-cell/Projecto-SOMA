
// Tipos y utilidades del cierre anual compartidos por AnnualCloseoutTab y sus subcomponentes.
import type { CloseoutCapital, MemberCapitalDetail } from '@/lib/closeoutCapital';

export type AgasajoMode = "none" | "all" | "selected";
export type CloseoutMember = {
  userId: string;
  fullName: string;
  status: string;
  feeRefund: number;
  /** Ahorro de cuota ya usado para pagar egresos no oficiales (ya restado de feeRefund). */
  savingsUsed?: number;
  interestRefund: number;
  interestBeforeSuspension?: number;
  suspensionWithheld?: number;
  suspensionRedistribution?: number;
  agasajoRefund: number;
  agasajoEligible: number;
  entitlement: number;
  paid: number;
  remaining: number;
  overpaid: number;
  outstandingDebt: number;
  phone: string | null;
  paymentStatus: "none" | "pending" | "partial" | "paid";
  /** Lo descontado de su fondo del cierre para pagar valores pendientes (docs/fondo-del-cierre.md). */
  fundDebited?: number;
  // Grupos 2027+ (bolsas de capital).
  extraRefund?: number;
  rewardAmount?: number;
  recoveryAmount?: number;
  capital?: MemberCapitalDetail;
};
export type Payout = {
  id: string;
  userId: string;
  fullName: string;
  amount: number;
  feeAmount: number;
  interestAmount: number;
  agasajoAmount: number;
  extraAmount?: number;
  rewardAmount?: number;
  recoveryAmount?: number;
  paidAt: string;
  method: "cash" | "transfer" | "other" | "fund";
  reference: string;
  /** Descuento del fondo: a quién se le pagaron valores y cuáles. */
  voucherId?: string | null;
  beneficiaryUserId?: string | null;
  beneficiaryName?: string | null;
  fundItems?: { type: string; period: string; amount: number }[];
  reversedAt: string | null;
  reversalReason: string | null;
  proofId: string | null;
  notificationStatus: "queued" | "sent" | "failed" | null;
  notificationError: string | null;
  notificationSentAt: string | null;
  notificationMessage: string | null;
  notificationAttempts: number;
  attempts: { id: string; phone: string; status: "queued" | "sent" | "failed"; error: string | null; createdAt: string; completedAt: string | null }[];
  correctionStatus: "queued" | "sent" | "failed" | null;
  correctionError: string | null;
};
export type Closeout = {
  year: number;
  status: "draft" | "frozen";
  mode: AgasajoMode;
  selectedUserIds: string[];
  frozenAt: string | null;
  cashAvailable: number;
  collectedAllTime: number;
  totals: { entitlement: number; paid: number; remaining: number };
  members: CloseoutMember[];
  payouts: Payout[];
  /** Solo grupos 2027+: bolsas, premios y lo que no volvió. */
  capital?: CloseoutCapital | null;
};

export const money = (value: number) =>
  `$${value.toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const paymentLabel = {
  none: "Sin saldo",
  pending: "Pendiente",
  partial: "Parcial",
  paid: "Entregado",
};
export const methodLabel = {
  cash: "Efectivo",
  transfer: "Transferencia",
  other: "Otro",
  fund: "Descuento del fondo",
};

export async function responseOrError(response: Response | Promise<Response>) {
  const resolved = await response;
  const body = await resolved.json().catch(() => ({}));
  if (!resolved.ok)
    throw new Error(
      Array.isArray(body.message)
        ? body.message.join(" · ")
        : body.message || "No se pudo completar la operación",
    );
  return body;
}

export async function fileBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}
