// Compatibility surface for the earlier receipt classifier. Not used for active sends.
// Delegating keeps dormant responses aligned with the production message catalog.
import { buildReceiptMessage, safeInline, title } from '../messaging/message-catalog';

export interface FullMatchArgs { firstName: string; amount: number; seed: number }
export interface PartialMatchArgs { firstName: string; applied: number; remaining: number; dueDateLabel?: string; seed: number }
export interface LowConfidenceArgs { firstName: string; seed: number }
export interface DuplicateSuspectArgs { firstName: string; seed: number }

export const buildFullMatchMessage = ({ firstName, amount }: FullMatchArgs): string =>
  buildReceiptMessage('receipt_registered_full', { firstName, amount });

export const buildPartialMatchMessage = ({ firstName, applied, remaining, dueDateLabel }: PartialMatchArgs): string => {
  const text = buildReceiptMessage('receipt_registered_partial', { firstName, amount: applied, pendingAmount: remaining });
  return dueDateLabel ? `${text}\n\nFecha indicada: ${safeInline(dueDateLabel)}.` : text;
};

export const buildLowConfidenceMessage = ({ firstName }: LowConfidenceArgs): string =>
  buildReceiptMessage('receipt_processing_failed', { firstName });

export const buildDuplicateSuspectMessage = ({ firstName }: DuplicateSuspectArgs): string => [
  title('Comprobante en revisión'),
  `Hola, ${safeInline(firstName, 'socio')}.`,
  'Este comprobante podría coincidir con uno anterior. *Todavía no se registró como un nuevo pago.*',
  'Un administrador revisará el caso y te confirmará el resultado. No lo reenvíes mientras esté en revisión.',
].join('\n\n');
