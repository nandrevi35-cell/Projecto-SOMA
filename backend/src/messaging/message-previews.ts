import { buildClosureReportMessage } from '../charges/closure-report';
import { buildLoanPlanMessage } from '../loans/loan-message-builder';
import {
  buildConsolidatedMessage,
  buildSuspendedDebtReminderMessage,
} from '../notifications/message-builder';
import { buildPersonalReminderMessage } from '../notifications/personal-message-builder';
import {
  buildAccessMessage,
  buildAdminReceiptAlertMessage,
  buildReceiptMessage,
  buildVoucherReversalMessage,
} from './message-catalog';

export interface MessagePreview {
  id: string;
  category: string;
  label: string;
  message: string;
}

/** Uses the same pure builders as real sends, with deliberately fictitious data. */
export function getMessageCatalogPreviews(): MessagePreview[] {
  const firstName = 'Ana';
  const groupName = 'Grupo de ejemplo';
  return [
    {
      id: 'verification',
      category: 'Acceso',
      label: 'Número verificado',
      message: buildAccessMessage('success', { firstName }),
    },
    {
      id: 'already_verified',
      category: 'Acceso',
      label: 'Ya verificado',
      message: buildAccessMessage('verified', { firstName }),
    },
    {
      id: 'not_found',
      category: 'Acceso',
      label: 'Cuenta no encontrada',
      message: buildAccessMessage('notfound', { firstName }),
    },
    {
      id: 'approval',
      category: 'Acceso',
      label: 'Cuenta aprobada',
      message: buildAccessMessage('approval', { firstName }),
    },
    {
      id: 'recovery',
      category: 'Acceso',
      label: 'Recuperar acceso',
      message: buildAccessMessage('recovery', { firstName, otp: '123456' }),
    },
    {
      id: 'receipt_full',
      category: 'Comprobantes',
      label: 'Pago registrado',
      message: buildReceiptMessage('receipt_registered_full', {
        firstName,
        groupName,
        amount: 25,
      }),
    },
    {
      id: 'receipt_partial',
      category: 'Comprobantes',
      label: 'Pago parcial',
      message: buildReceiptMessage('receipt_registered_partial', {
        firstName,
        groupName,
        amount: 25,
        pendingAmount: 10,
        pendingFineAmount: 2,
      }),
    },
    {
      id: 'receipt_unreadable',
      category: 'Comprobantes',
      label: 'Imagen ilegible',
      message: buildReceiptMessage('receipt_processing_failed', {
        firstName,
        groupName,
      }),
    },
    {
      id: 'receipt_escalated',
      category: 'Comprobantes',
      label: 'Revisión administrativa',
      message: buildReceiptMessage('receipt_escalated', {
        firstName,
        groupName,
      }),
    },
    {
      id: 'voucher_reversed',
      category: 'Comprobantes',
      label: 'Pago revertido',
      message: buildVoucherReversalMessage({
        firstName,
        groupName,
        amount: 25,
        reason: 'Comprobante duplicado',
      }),
    },
    {
      id: 'admin_receipt_alert',
      category: 'Administración',
      label: 'Comprobante por revisar',
      message: buildAdminReceiptAlertMessage({
        memberName: 'Ana Pérez',
        amount: 25,
        reason: 'No hay una combinación exacta de cargos para el monto.',
      }),
    },
    {
      id: 'debt',
      category: 'Cobros',
      label: 'Valores pendientes',
      message: buildConsolidatedMessage({
        firstName,
        groupName,
        seed: 0,
        variant: 0,
        items: [
          { concept: 'Aporte', period: '2026-09', pending: 20, fine: 2 },
          { concept: 'Préstamo', period: '2026-09', pending: 15, fine: 0 },
        ],
      }),
    },
    {
      id: 'suspended',
      category: 'Cobros',
      label: 'Regularización',
      message: buildSuspendedDebtReminderMessage({
        firstName,
        totalPending: 120,
        monthlyMinimum: 30,
        monthName: 'septiembre',
        seed: 0,
      }),
    },
    {
      id: 'loan',
      category: 'Préstamos',
      label: 'Plan de préstamo',
      message: buildLoanPlanMessage({
        firstName,
        amount: 100,
        interestRate: 5,
        termMonths: 2,
        groupSlug: 'grupo-de-ejemplo',
        installments: [
          { period: '2026-10', capital: 50, interest: 5 },
          { period: '2026-11', capital: 50, interest: 5 },
        ],
      }),
    },
    {
      id: 'closure',
      category: 'Cierre',
      label: 'Cierre de cuenta',
      message: buildClosureReportMessage({
        firstName,
        groupName,
        now: new Date(2026, 8, 25),
        ahorroPropio: 0,
        deletedFeesCount: 1,
        deletedFeesTotal: 10,
        waivedInterestTotal: 0,
        consolidated: false,
        paid: [],
        pending: [],
      }),
    },
    {
      id: 'personal',
      category: 'Gestión personal',
      label: 'Resumen personal',
      message: buildPersonalReminderMessage({
        ownerName: firstName,
        monthly: true,
        receivables: [
          {
            borrowerName: 'Luis',
            description: 'Préstamo personal',
            amount: 50,
          },
        ],
        payables: [
          { description: 'Arriendo', amount: 30, dueDate: '30/09/2026' },
        ],
      }),
    },
  ];
}
