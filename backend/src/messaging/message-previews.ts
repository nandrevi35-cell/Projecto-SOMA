import { buildAnnualCloseoutCorrectionMessage, buildAnnualCloseoutMessage } from '../charges/annual-closeout-message';
import type { CloseoutMember } from '../charges/annual-closeout-calculator';
import { buildClosureReportMessage } from '../charges/closure-report';
import { buildAdminFeeCoverFamilyMessage, buildAdminFeeCoverMessage, buildAdminFeePayoutAdminMessage } from '../charges/admin-fee-payout-message';
import { buildFailedMonthMessage, buildFailedMonthsAdminMessage, buildFailedMonthsFamilyMessage } from '../charges/failed-months-message';
import { buildGroupWelcomeDocumentCaption, buildGroupWelcomeFamilyMessage, buildGroupWelcomeMessage, summarizeWelcomeCharges, type WelcomeCharge } from '../charges/group-welcome';
import {
  buildExtraSavingsDeliveryMessage,
  buildExtraSavingsDepositMessage,
  buildExtraSavingsWithdrawalAdminMessage,
  buildExtraSavingsWithdrawalApprovedMessage,
  buildExtraSavingsWithdrawalRejectedMessage,
} from '../capital/extra-savings-message-builder';
import { buildLoanPlanMessage } from '../loans/loan-message-builder';
import {
  buildLoanOfferAcceptedMessage,
  buildLoanOfferDeclinedMessage,
  buildLoanOfferFailedMessage,
  buildLoanOfferMessage,
  buildLoanOfferTestAnswerMessage,
  buildLoanOfferTestMessage,
  buildLoanOfferWhichMessage,
} from '../loan-suggestions/loan-suggestion-message';
import { buildBirthdayMessage, buildBirthdayRelayMessage } from '../notifications/birthday';
import {
  buildGroupActivityMessage,
  buildGroupCollectionSummaryMessage,
  buildGroupLoansMessage,
  buildGroupMonthStartMessage,
} from '../notifications/group-chat';
import { buildGuarantorAssignedMessage, buildGuarantorChargedMessage } from '../families/guarantor-message-builder';
import { buildCloseoutFundDebitMessage, buildSavingsPaymentMemberMessage, buildSavingsPaymentPayerMessage } from '../charges/savings-payment-message';
import {
  buildLoanRequestAdjustedMessage,
  buildLoanRequestAdminAlertMessage,
  buildLoanRequestRejectedMessage,
  buildLoanInquiryReplyMessage,
} from '../loans/loan-request-message-builder';
import {
  buildConsolidatedMessage,
  buildFamilyMessage,
  buildSuspendedDebtReminderMessage,
  describeFine,
} from '../notifications/message-builder';
import { buildOperationalAlertText, buildStaleReceiptsText } from '../notifications/operational-monitor.service';
import { buildPersonalReminderMessage } from '../notifications/personal-message-builder';
import {
  buildAccessMessage,
  buildAdminChannelLinkedMessage,
  buildAdminChannelTestMessage,
  buildAdminReceiptAlertMessage,
  buildReceiptConfirmationMessage,
  buildReceiptDismissedMessage,
  buildReceiptMessage,
  buildReceiptGroupQuestionMessage,
  buildVoucherReversalMessage,
} from './message-catalog';

export interface MessagePreview {
  id: string;
  category: string;
  label: string;
  message: string;
}

const stepFine = { fineType: 'step_cumulative' as const, fineInitialPercentage: 12.5, fineDailyPercentageStep: 2.5 };

/**
 * Galería del panel ("catálogo de mensajes"). Usa los MISMOS constructores que los envíos
 * reales, con datos ficticios; message-previews.spec.ts comprueba que cada mensaje que el
 * sistema envía tenga su ejemplo aquí.
 */
// Un socio con todo el ciclo asignado: cuota de enero a noviembre, gestión todo el año y agasajo.
const welcomeExample: WelcomeCharge[] = [
  ...Array.from({ length: 11 }, (_, m) => ({ type: 'fee', period: `2027-${String(m + 1).padStart(2, '0')}`, amount: 20, due_date: new Date(Date.UTC(2027, m, 13, 4, 59, 59)).toISOString(), status: 'pending' })),
  ...Array.from({ length: 12 }, (_, m) => ({ type: 'adminFee', period: `2027-${String(m + 1).padStart(2, '0')}`, amount: 0.5, due_date: new Date(Date.UTC(2027, m, 13, 4, 59, 59)).toISOString(), status: 'pending' })),
  { type: 'agasajo', period: '2027-01', amount: 20, due_date: '2027-04-13T04:59:59.000Z', status: 'pending' },
];

export function getMessageCatalogPreviews(): MessagePreview[] {
  const firstName = 'Ana';
  const groupName = 'Grupo de ejemplo';
  const closeoutMember: CloseoutMember = {
    userId: 'ejemplo',
    fullName: 'Pérez - Ana',
    status: 'active',
    feeRefund: 240,
    interestRefund: 36.42,
    agasajoRefund: 20,
    loanCount: 1,
    loanCapitalDisbursed: 200,
    finesRegistered: 3.5,
    finesPaid: 3.5,
    interestBreakdown: {
      calculationMode: 'standard',
      feeContributions: 240,
      agasajoContributions: 20,
      feeInterest: 27,
      agasajoInterest: 3,
      attributedInterest: 30,
      personalThreshold: 19.5,
      ownInterest: 22,
      reachesThreshold: true,
      bonus: 0,
      thresholdExtra: 6.42,
      group: {
        policy: { thresholdPercent: 65, bonusPercent: 10, suspensionRetentionPercent: 50 },
        fund: 640, feeFund: 590, agasajoFund: 50, feeContributions: 5200, agasajoContributions: 480,
        memberCount: 20, qualifierCount: 12, nonQualifierCount: 8, nonQualifierBase: 210,
        nonQualifierAward: 150, thresholdPool: 60, suspendedCount: 0, suspensionPool: 0, suspensionRecipientCount: 12,
      },
    },
  };
  // Ejemplo del boceto del cierre 2027 (Diego): cumple el 65 %, premiado, y el Fondo SOMA cubrió
  // su parte de un préstamo que no volvió.
  const capitalMember: CloseoutMember = {
    ...closeoutMember,
    fullName: 'Ramos - Diego',
    feeRefund: 240,
    agasajoRefund: 60,
    interestRefund: 51.4,
    extraRefund: 109,
    rewardAmount: 66.67,
    interestGenerated: 300,
    interestBreakdown: closeoutMember.interestBreakdown && {
      ...closeoutMember.interestBreakdown,
      feeInterest: 32.4, agasajoInterest: 12.6, attributedInterest: 45, personalThreshold: 29.25,
      ownInterest: 300, thresholdExtra: 6.4,
    },
    capital: {
      buckets: {
        fee: { contributed: 240, earned: 36, rewardContribution: 3.6, lost: 9.5, covered: 9.5 },
        agasajo: { contributed: 60, earned: 14, rewardContribution: 1.4, lost: 0, covered: 0 },
        extra: { contributed: 100, earned: 10, rewardContribution: 1, lost: 0, covered: 0 },
      },
      rewardContribution: 6,
      interestPaid: 300,
      rewardReason: 'Repartido según el interés que pagó cada premiado',
    },
  };
  return [
    { id: 'verification', category: 'Acceso', label: 'Número verificado', message: buildAccessMessage('success', { firstName }) },
    { id: 'already_verified', category: 'Acceso', label: 'Ya verificado', message: buildAccessMessage('verified', { firstName }) },
    { id: 'not_found', category: 'Acceso', label: 'Cuenta no encontrada', message: buildAccessMessage('notfound', { firstName }) },
    { id: 'approval', category: 'Acceso', label: 'Cuenta aprobada', message: buildAccessMessage('approval', { firstName }) },
    { id: 'recovery', category: 'Acceso', label: 'Recuperar acceso', message: buildAccessMessage('recovery', { firstName, otp: '123456' }) },
    { id: 'device_link', category: 'Acceso', label: 'Código para vincular la app', message: buildAccessMessage('device_link', { firstName, otp: '123456' }) },
    { id: 'phone_change', category: 'Acceso', label: 'Código para el WhatsApp nuevo (perfil)', message: buildAccessMessage('phone_change', { firstName, otp: '123456' }) },
    { id: 'phone_changed', category: 'Acceso', label: 'Aviso al número anterior (perfil)', message: buildAccessMessage('phone_changed', { firstName, phoneHint: '67' }) },
    { id: 'phone_mismatch', category: 'Acceso', label: 'Número distinto al registrado', message: buildAccessMessage('phone_mismatch', { firstName, phoneHint: '35' }) },
    {
      id: 'receipt_full',
      category: 'Comprobantes',
      label: 'Pago registrado (al día)',
      message: buildReceiptConfirmationMessage({
        firstName, groupName, reference: '0045821736', amount: 25, people: [{ name: 'Ana Pérez', amount: 25 }], pendingAmount: 0,
        nextDue: { amount: 20.5, dueDate: '2026-11-13T04:59:59.999Z' },
      }),
    },
    {
      id: 'receipt_done',
      category: 'Comprobantes',
      label: 'Pago registrado (ya no debe nada)',
      message: buildReceiptConfirmationMessage({
        firstName, groupName, reference: '0045821736', amount: 1, people: [{ name: 'Ana Pérez', amount: 1 }], pendingAmount: 0, nextDue: null,
      }),
    },
    {
      id: 'receipt_partial',
      category: 'Comprobantes',
      label: 'Pago registrado (queda saldo)',
      message: buildReceiptConfirmationMessage({
        firstName, groupName, reference: '0045821736', amount: 23.5, fineAmount: 3.5,
        people: [{ name: 'Ana Pérez', amount: 23.5 }], pendingAmount: 22, pendingFineAmount: 2,
      }),
    },
    {
      id: 'receipt_family',
      category: 'Comprobantes',
      label: 'Pago registrado (familia)',
      message: buildReceiptConfirmationMessage({
        firstName, groupName, reference: '0045821799', amount: 41.5, fineAmount: 1.5,
        people: [{ name: 'Ana Pérez', amount: 20 }, { name: 'Sofía Pérez', amount: 21.5 }], pendingAmount: 0,
        nextDue: { amount: 41, dueDate: '2026-11-13T04:59:59.999Z' },
      }),
    },
    {
      id: 'receipt_suspended_partial',
      category: 'Comprobantes',
      label: 'Pago de socio suspendido (queda deuda)',
      message: buildReceiptConfirmationMessage({
        firstName, groupName, reference: null, amount: 120,
        people: [{ name: 'Ana Pérez', amount: 120 }], pendingAmount: 246.64, suspendedMonthsLeft: 2,
      }),
    },
    {
      id: 'receipt_suspended_full',
      category: 'Comprobantes',
      label: 'Pago de socio suspendido (deuda pagada)',
      message: buildReceiptConfirmationMessage({
        firstName, groupName, reference: null, amount: 120,
        people: [{ name: 'Ana Pérez', amount: 120 }], pendingAmount: 0, suspendedMonthsLeft: 1,
      }),
    },
    {
      id: 'birthday',
      category: 'Cumpleaños',
      label: 'Al socio, el día de su cumpleaños',
      message: buildBirthdayMessage({ firstName, seed: 'ejemplo' }),
    },
    {
      id: 'birthday_relay',
      category: 'Cumpleaños',
      label: 'A su responsable (uno o varios cumpleañeros)',
      message: buildBirthdayRelayMessage({ recipientName: 'Rosa', people: [{ firstName: 'Eva', sexo: 'F' }] }),
    },
    {
      id: 'group_chat_cycle_start',
      category: 'Grupo de WhatsApp',
      label: 'Inicio del ciclo (1 de enero, después de las bienvenidas)',
      message: buildGroupMonthStartMessage({ month0: 0, firstOfCycle: true, membersNotified: true, rulesSent: true, dueDay: 12 }),
    },
    {
      id: 'group_chat_month_start',
      category: 'Grupo de WhatsApp',
      label: 'Inicio de mes (día 1, después de los recordatorios)',
      message: buildGroupMonthStartMessage({ month0: 2, firstOfCycle: false, membersNotified: true, rulesSent: false, dueDay: 12 }),
    },
    {
      id: 'group_chat_summary',
      category: 'Grupo de WhatsApp',
      label: 'Resumen del día siguiente al vencimiento',
      message: buildGroupCollectionSummaryMessage({
        month0: 2,
        collected: [
          { label: 'Cuotas mensuales', amount: 520 },
          { label: 'Préstamos devueltos', amount: 245.45 },
          { label: 'Intereses de préstamos', amount: 61.5 },
          { label: 'Multas', amount: 7.5 },
        ],
        total: 834.45,
        loans: [{ name: 'Pérez López - Ana María', amount: 300 }],
        available: 1250.4,
        defaulters: [{ name: 'Mora Vera - Luis Alberto', count: 2, limit: 3 }],
      }),
    },
    {
      id: 'group_chat_summary_all_paid',
      category: 'Grupo de WhatsApp',
      label: 'Resumen cuando todos pagaron a tiempo',
      message: buildGroupCollectionSummaryMessage({
        month0: 3, collected: [{ label: 'Cuotas mensuales', amount: 540 }], total: 540, loans: [], available: 980, defaulters: [],
      }),
    },
    {
      id: 'group_chat_loan',
      category: 'Grupo de WhatsApp',
      label: 'Préstamo nuevo',
      message: buildGroupLoansMessage({ loans: [{ name: 'Pérez López - Ana María', amount: 300 }], available: 950.4 }),
    },
    {
      id: 'group_chat_activity',
      category: 'Grupo de WhatsApp',
      label: 'Actividad financiada con la caja',
      message: buildGroupActivityMessage({ activities: [{ name: 'Rifa navideña', amount: 150 }], available: 800.4 }),
    },
    {
      id: 'guarantor_assigned',
      category: 'Familias y avales',
      label: 'Al aval: quedó registrado',
      message: buildGuarantorAssignedMessage({ firstName, memberName: 'Luis Mora', groupName }),
    },
    {
      id: 'guarantor_charged',
      category: 'Familias y avales',
      label: 'Al aval: se usó su ahorro',
      message: buildGuarantorChargedMessage({ firstName, memberName: 'Luis Mora', groupName, fromMember: 40, fromGuarantor: 35.5, stillOwed: 0 }),
    },
    {
      id: 'savings_payment',
      category: 'Pagos',
      label: 'Pago con el ahorro de otro socio',
      message: buildSavingsPaymentMemberMessage({
        firstName, groupName, payerName: 'Mora Díaz - Luis Alberto', amount: 210.5, stillOwed: 0,
        items: [{ type: 'loan_capital', period: '2026-12', amount: 200 }, { type: 'loan_interest', period: '2026-12', amount: 10 }, { type: 'adminFee', period: '2026-12', amount: 0.5 }],
      }),
    },
    {
      id: 'savings_payment_own',
      category: 'Pagos',
      label: 'Pago con su propio ahorro',
      message: buildSavingsPaymentMemberMessage({
        firstName, groupName, payerName: null, amount: 20.5, stillOwed: 15,
        items: [{ type: 'loan_interest', period: '2026-12', amount: 20.5 }],
      }),
    },
    {
      id: 'savings_payment_payer',
      category: 'Pagos',
      label: 'A quien puso el ahorro',
      message: buildSavingsPaymentPayerMessage({ firstName: 'Luis', groupName, memberName: 'Pérez López - Ana María', amount: 210.5 }),
    },
    {
      id: 'closeout_fund_debit',
      category: 'Cierre del año',
      label: 'Descuento del fondo del cierre (al dueño)',
      message: buildCloseoutFundDebitMessage({
        firstName, groupName, amount: 39.79, forName: 'Mora Díaz - Luis Alberto', remaining: 120,
        items: [{ type: 'loan_interest', period: '2026-12', amount: 39.79 }],
      }),
    },
    {
      id: 'closeout_fund_debit_paid',
      category: 'Cierre del año',
      label: 'Pagado con el fondo del cierre de otra persona',
      message: buildSavingsPaymentMemberMessage({
        firstName: 'Luis', groupName, payerName: 'Pérez López - Ana María', amount: 39.79, stillOwed: 0, fromCloseoutFund: true,
        items: [{ type: 'loan_interest', period: '2026-12', amount: 39.79 }],
      }),
    },
    {
      id: 'receipt_group_question',
      category: 'Comprobantes',
      label: 'Pregunta: ¿para qué grupo es el pago?',
      message: buildReceiptGroupQuestionMessage({
        firstName, amount: 20, reference: '0045821736',
        options: ['Grupo de ahorro y crédito 2026', 'Grupo de Ahorro y Crédito 2027 (a nombre de SOMA)'],
      }),
    },
    {
      id: 'receipt_dismissed',
      category: 'Comprobantes',
      label: 'Revisado y no registrado',
      message: buildReceiptDismissedMessage({ firstName, groupName, amount: 25, reason: 'No corresponde a este grupo' }),
    },
    { id: 'receipt_unreadable', category: 'Comprobantes', label: 'Imagen ilegible', message: buildReceiptMessage('receipt_processing_failed', { firstName, groupName }) },
    {
      id: 'voucher_reversed',
      category: 'Comprobantes',
      label: 'Pago anulado',
      message: buildVoucherReversalMessage({ firstName, groupName, amount: 25, reason: 'Comprobante duplicado' }),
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
          { concept: 'Cuota mensual', period: '2026-09', pending: 20, fine: 3.5, dueShort: '05/09', fineDetail: describeFine(20, 5, stepFine), fineGrowsDaily: true },
          { concept: 'Cuota mensual', period: '2026-10', pending: 20, fine: 0, dueShort: '05/10' },
          { concept: 'Cuota de préstamo', period: '2026-10', pending: 55, fine: 0, dueShort: '15/10' },
        ],
      }),
    },
    {
      id: 'debt_family',
      category: 'Cobros',
      label: 'Valores pendientes (familia)',
      message: buildFamilyMessage({
        recipientFirstName: firstName,
        groupName,
        seed: 0,
        variant: 0,
        contributors: [
          { label: 'Tu cuenta', items: [{ concept: 'Cuota mensual', period: '2026-10', pending: 20, fine: 0, dueShort: '05/10' }] },
          { label: 'Sofía', items: [{ concept: 'Cuota mensual', period: '2026-10', pending: 20, fine: 0, dueShort: '05/10' }] },
        ],
      }),
    },
    {
      id: 'suspended',
      category: 'Cobros',
      label: 'Socio suspendido',
      message: buildSuspendedDebtReminderMessage({ firstName, totalPending: 120, monthlyMinimum: 40, monthName: 'octubre', seed: 0 }),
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
          { period: '2026-10', capital: 50, interest: 5, dueDate: '2026-10-16T04:59:59.999Z' },
          { period: '2026-11', capital: 50, interest: 5, dueDate: '2026-11-16T04:59:59.999Z' },
        ],
      }),
    },
    {
      id: 'loan_head',
      category: 'Préstamos',
      label: 'Plan de préstamo (al jefe de familia)',
      message: buildLoanPlanMessage({
        firstName: 'Mateo',
        recipientName: firstName,
        amount: 100,
        interestRate: 5,
        termMonths: 2,
        groupSlug: 'grupo-de-ejemplo',
        installments: [
          { period: '2026-10', capital: 50, interest: 5, dueDate: '2026-10-16T04:59:59.999Z' },
          { period: '2026-11', capital: 50, interest: 5, dueDate: '2026-11-16T04:59:59.999Z' },
        ],
      }),
    },
    {
      id: 'loan_offer',
      category: 'Préstamos',
      label: 'Propuesta de préstamo (llegar al 65 %)',
      message: buildLoanOfferMessage({ firstName, ...{ groupName, attributed: 30, goal: 19.5, own: 5, gap: 14.5, thresholdPercent: 65, options: [{ amount: 150, termMonths: 2, interest: 15, monthly: 82.5, reachesGoal: true }, { amount: 300, termMonths: 1, interest: 15, monthly: 315, reachesGoal: true }], payoutIfReach: 31.2, payoutIfNot: 10.3, expiresAt: '2027-06-14T15:30:00Z' } }),
    },
    {
      id: 'loan_offer_head',
      category: 'Préstamos',
      label: 'Propuesta de préstamo (al jefe de familia, una opción)',
      message: buildLoanOfferMessage({
        firstName: 'Mateo', recipientName: firstName, groupName, attributed: 60, goal: 39, own: 0, gap: 39, thresholdPercent: 65,
        options: [{ amount: 300, termMonths: 1, interest: 15, monthly: 315, reachesGoal: false }],
        payoutIfReach: 50, payoutIfNot: 5.3, expiresAt: '2027-06-14T15:30:00Z',
      }),
    },
    {
      id: 'loan_offer_accepted',
      category: 'Préstamos',
      label: 'Propuesta aceptada: solicitud registrada',
      message: buildLoanOfferAcceptedMessage({ firstName, groupName, amount: 150, termMonths: 2 }),
    },
    { id: 'loan_offer_declined', category: 'Préstamos', label: 'Propuesta rechazada', message: buildLoanOfferDeclinedMessage({ groupName }) },
    {
      id: 'loan_offer_which',
      category: 'Préstamos',
      label: 'Propuesta: respondió «sí» sin el número',
      message: buildLoanOfferWhichMessage({ options: { groupName, attributed: 30, goal: 19.5, own: 5, gap: 14.5, thresholdPercent: 65, options: [{ amount: 150, termMonths: 2, interest: 15, monthly: 82.5, reachesGoal: true }, { amount: 300, termMonths: 1, interest: 15, monthly: 315, reachesGoal: true }], payoutIfReach: 31.2, payoutIfNot: 10.3, expiresAt: '2027-06-14T15:30:00Z' }.options }),
    },
    {
      id: 'loan_offer_failed',
      category: 'Préstamos',
      label: 'Propuesta: no se pudo registrar la solicitud',
      message: buildLoanOfferFailedMessage({ groupName, reason: 'Ya tienes una solicitud pendiente. Espera la respuesta o cancélala para pedir otra.' }),
    },
    {
      id: 'loan_offer_test',
      category: 'Préstamos',
      label: 'Propuesta de préstamo (prueba a la administración)',
      message: buildLoanOfferTestMessage({ memberName: 'Pérez López - Ana María', example: buildLoanOfferMessage({ firstName, ...{ groupName, attributed: 30, goal: 19.5, own: 5, gap: 14.5, thresholdPercent: 65, options: [{ amount: 150, termMonths: 2, interest: 15, monthly: 82.5, reachesGoal: true }, { amount: 300, termMonths: 1, interest: 15, monthly: 315, reachesGoal: true }], payoutIfReach: 31.2, payoutIfNot: 10.3, expiresAt: '2027-06-14T15:30:00Z' } }) }),
    },
    {
      id: 'loan_offer_test_answer',
      category: 'Préstamos',
      label: 'Propuesta de préstamo (respuesta de prueba)',
      message: buildLoanOfferTestAnswerMessage({ memberName: 'Pérez López - Ana María', amount: 150, termMonths: 2 }),
    },
    {
      id: 'group_welcome',
      category: 'Normativa',
      label: 'Bienvenida al ciclo',
      message: buildGroupWelcomeMessage({ firstName, groupName, summary: summarizeWelcomeCharges(welcomeExample), skipsDecember: true, extraSavingsMin: 20, dueDayChange: { from: 15, to: 12 }, hasDocument: true }),
    },
    {
      id: 'group_welcome_document',
      category: 'Normativa',
      label: 'Bienvenida: PDF de ficha y reglamento',
      message: buildGroupWelcomeDocumentCaption({ groupName }),
    },
    {
      id: 'group_welcome_family',
      category: 'Normativa',
      label: 'Bienvenida al ciclo (al responsable de la familia)',
      message: buildGroupWelcomeMessage({ firstName: 'Mateo', recipientName: firstName, groupName, summary: summarizeWelcomeCharges(welcomeExample), skipsDecember: true }),
    },
    {
      id: 'group_welcome_household',
      category: 'Normativa',
      label: 'Bienvenida al ciclo (una sola para quien responde por varios)',
      message: buildGroupWelcomeFamilyMessage({
        recipientName: firstName,
        groupName,
        skipsDecember: true,
        extraSavingsMin: 20,
        hasDocument: true,
        dueDayChange: { from: 15, to: 12 },
        people: [
          { firstName, own: true, summary: summarizeWelcomeCharges(welcomeExample) },
          { firstName: 'Mateo', own: false, summary: summarizeWelcomeCharges(welcomeExample) },
          { firstName: 'SOMA', own: false, isSoma: true, summary: summarizeWelcomeCharges(welcomeExample.filter((c) => c.type !== 'adminFee')) },
        ],
      }),
    },
    {
      id: 'admin_fee_cover',
      category: 'Normativa',
      label: 'Gestión cubierta con el ahorro',
      message: buildAdminFeeCoverMessage({ firstName, groupName, period: '2027-01', dueDate: '2027-01-13T04:59:59.999Z', amount: 0.5, fromSavings: 0.5, fromFund: 0 }),
    },
    {
      id: 'admin_fee_cover_family',
      category: 'Normativa',
      label: 'Gestión cubierta con el ahorro (una sola para quien responde por varios)',
      message: buildAdminFeeCoverFamilyMessage({
        recipientName: firstName,
        groupName,
        entries: [
          { firstName, own: true, period: '2027-01', amount: 0.5, fromSavings: 0.5, fromFund: 0 },
          { firstName: 'Mateo', own: false, period: '2027-01', amount: 0.5, fromSavings: 0.2, fromFund: 0.3 },
        ],
      }),
    },
    {
      id: 'failed_month_family',
      category: 'Normativa',
      label: 'Meses con atraso (una sola para quien responde por varios)',
      message: buildFailedMonthsFamilyMessage({
        recipientName: firstName,
        groupName,
        limit: 3,
        entries: [
          { firstName, own: true, period: '2027-03', count: 1, items: [{ type: 'fee', amount: 20, dueDate: '2027-03-13T04:59:59.999Z', paidAt: '2027-03-15T15:00:00.000Z', daysLate: 2 }] },
          { firstName: 'Mateo', own: false, period: '2027-03', count: 2, items: [{ type: 'fee', amount: 20, dueDate: '2027-03-13T04:59:59.999Z', paidAt: null, daysLate: 3 }] },
        ],
      }),
    },
    {
      id: 'failed_month',
      category: 'Normativa',
      label: 'Mes con atraso',
      message: buildFailedMonthMessage({
        firstName,
        groupName,
        period: '2027-03',
        items: [
          { type: 'fee', amount: 20, dueDate: '2027-03-16T04:59:59.999Z', paidAt: '2027-03-19T15:00:00.000Z', daysLate: 4 },
          { type: 'loan_capital', amount: 50, dueDate: '2027-03-16T04:59:59.999Z', paidAt: null, daysLate: 6 },
        ],
        count: 1,
        limit: 3,
      }),
    },
    {
      id: 'failed_month_last',
      category: 'Normativa',
      label: 'Mes con atraso (le queda uno)',
      message: buildFailedMonthMessage({
        firstName,
        groupName,
        period: '2027-07',
        items: [{ type: 'fee', amount: 20, dueDate: '2027-07-16T04:59:59.999Z', paidAt: '2027-07-17T15:00:00.000Z', daysLate: 2 }],
        count: 2,
        limit: 3,
      }),
    },
    {
      id: 'failed_month_limit',
      category: 'Normativa',
      label: 'Mes con atraso (llegó al límite)',
      message: buildFailedMonthMessage({
        firstName,
        groupName,
        period: '2027-09',
        items: [{ type: 'loan_interest', amount: 5, dueDate: '2027-09-16T04:59:59.999Z', paidAt: null, daysLate: 3 }],
        count: 3,
        limit: 3,
      }),
    },
    {
      id: 'loan_inquiry_reply',
      category: 'Préstamos',
      label: 'Pide un préstamo por WhatsApp',
      message: buildLoanInquiryReplyMessage({ firstName }),
    },
    {
      id: 'loan_inquiry_group',
      category: 'Préstamos',
      label: 'Pide un préstamo en el grupo de WhatsApp',
      message: buildLoanInquiryReplyMessage({ firstName, fromGroupChat: groupName }),
    },
    {
      id: 'loan_inquiry_pending',
      category: 'Préstamos',
      label: 'Pide un préstamo por WhatsApp con una solicitud en revisión',
      message: buildLoanInquiryReplyMessage({ firstName, pending: { amount: 300, termMonths: 3, groupName } }),
    },
    {
      id: 'loan_request_rejected',
      category: 'Préstamos',
      label: 'Solicitud rechazada',
      message: buildLoanRequestRejectedMessage({ firstName, groupName, amount: 300, termMonths: 3, reason: 'El fondo no alcanza este mes; vuelve a pedirlo en diciembre' }),
    },
    {
      id: 'loan_request_adjusted',
      category: 'Préstamos',
      label: 'Solicitud aprobada con cambios',
      message: buildLoanRequestAdjustedMessage({
        firstName,
        groupName,
        requestedAmount: 300,
        requestedTermMonths: 3,
        requestedRate: 5,
        approvedAmount: 200,
        approvedTermMonths: 2,
        approvedRate: 5,
        note: 'Es lo que hay disponible ahora',
      }),
    },
    {
      id: 'receipt_extra_savings',
      category: 'Ahorro extra',
      label: 'Comprobante de WhatsApp registrado como ahorro extra',
      message: buildReceiptConfirmationMessage({ firstName, groupName, reference: '40000001', amount: 100, people: [{ name: 'Ana Pérez', amount: 100 }], pendingAmount: 0, extraSavingsAmount: 100 }),
    },
    {
      id: 'extra_savings_deposit',
      category: 'Ahorro extra',
      label: 'Depósito registrado',
      message: buildExtraSavingsDepositMessage({ firstName, groupName, amount: 100, date: '2027-03-10T17:00:00Z', extraBalance: 350 }),
    },
    {
      id: 'extra_savings_withdrawal_approved',
      category: 'Ahorro extra',
      label: 'Retiro aprobado (una parte prestada)',
      message: buildExtraSavingsWithdrawalApprovedMessage({
        firstName, groupName, amount: 300, freeNow: 120, deliveryDate: '2027-06-16T04:59:59.999Z', note: null,
      }),
    },
    {
      id: 'extra_savings_withdrawal_rejected',
      category: 'Ahorro extra',
      label: 'Retiro rechazado',
      message: buildExtraSavingsWithdrawalRejectedMessage({ firstName, groupName, amount: 300, reason: 'Ya se entregó todo lo pedido la semana pasada' }),
    },
    {
      id: 'extra_savings_delivery',
      category: 'Ahorro extra',
      label: 'Entrega de retiro',
      message: buildExtraSavingsDeliveryMessage({ firstName, groupName, amount: 120, date: '2027-06-15T17:00:00Z', remaining: 180, extraBalance: 230 }),
    },
    {
      id: 'closure',
      category: 'Cierre',
      label: 'Cierre de cuenta',
      message: buildClosureReportMessage({
        firstName,
        groupName,
        now: new Date('2026-09-25T17:00:00Z'),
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
      id: 'annual_closeout',
      category: 'Cierre',
      label: 'Cierre anual',
      message: buildAnnualCloseoutMessage({
        groupName, year: 2026, member: closeoutMember, groupMembers: [closeoutMember],
        amount: 296.42, feeAmount: 240, interestAmount: 36.42, agasajoAmount: 20, paidTotal: 296.42,
        paidAt: new Date('2026-12-20T17:00:00Z'), reference: 'TRX-0001',
      }),
    },
    {
      id: 'annual_closeout_fund',
      category: 'Cierre',
      label: 'Cierre anual con descuentos del fondo («Ya le transferí»)',
      message: buildAnnualCloseoutMessage({
        groupName, year: 2026, member: closeoutMember, groupMembers: [closeoutMember],
        amount: 266.42, feeAmount: 210, interestAmount: 36.42, agasajoAmount: 20, paidTotal: 296.42,
        paidAt: new Date('2026-12-20T17:00:00Z'), reference: '', hasProof: false,
        fundDebits: [{ amount: 30, forName: null, items: [{ type: 'loan_capital', period: '2026-12', amount: 25 }, { type: 'loan_interest', period: '2026-12', amount: 5 }] }],
      }),
    },
    {
      id: 'annual_closeout_2027',
      category: 'Cierre',
      label: 'Cierre anual con ahorro extra y premio (grupos con bolsas)',
      message: buildAnnualCloseoutMessage({
        groupName, year: 2027, member: capitalMember, groupMembers: [capitalMember],
        amount: 527.07, feeAmount: 240, interestAmount: 51.4, agasajoAmount: 60, extraAmount: 109, rewardAmount: 66.67,
        paidTotal: 527.07, paidAt: new Date('2027-12-20T17:00:00Z'), reference: 'TRX-0002',
      }),
    },
    {
      id: 'annual_correction',
      category: 'Cierre',
      label: 'Corrección del cierre anual',
      message: buildAnnualCloseoutCorrectionMessage({
        fullName: 'Pérez - Ana', groupName, year: 2026, amount: 296.42, reference: 'TRX-0001', reason: 'Monto equivocado',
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
      id: 'admin_failed_months',
      category: 'Administración',
      label: 'Socio para suspender (meses con atraso)',
      message: buildFailedMonthsAdminMessage({ memberName: 'Pérez - Ana', groupName, periods: ['2027-03', '2027-07', '2027-09'], limit: 3 }),
    },
    {
      id: 'admin_fee_payout',
      category: 'Administración',
      label: 'Gestión del mes entregada a la administración',
      message: buildAdminFeePayoutAdminMessage({
        groupName, period: '2027-01', recipientName: 'Andrade Vélez - Nixon Josué',
        total: 13.5, paid: 10, paidCount: 20, savings: 3, fund: 0.5, coveredCount: 7,
      }),
    },
    {
      id: 'admin_loan_request',
      category: 'Administración',
      label: 'Nueva solicitud de préstamo',
      message: buildLoanRequestAdminAlertMessage({ memberName: 'Ana Pérez', groupName, amount: 300, termMonths: 3, reason: 'Arreglo del techo' }),
    },
    {
      id: 'admin_extra_savings_withdrawal',
      category: 'Administración',
      label: 'Nueva solicitud de retiro de ahorro extra',
      message: buildExtraSavingsWithdrawalAdminMessage({ memberName: 'Ana Pérez', groupName, amount: 300, freeNow: 120, reason: 'Matrícula del colegio' }),
    },
    {
      id: 'admin_operational',
      category: 'Administración',
      label: 'Atención operativa',
      message: buildOperationalAlertText([{ kind: 'comprobante' }, { kind: 'mensaje' }, { kind: 'programación', detail: 'simulated|Grupo de ejemplo|3' }]),
    },
    {
      id: 'admin_stale_receipts',
      category: 'Administración',
      label: 'Comprobantes sin resolver',
      message: buildStaleReceiptsText([
        { id: 'a', received_at: '2026-09-01T15:00:00Z', amount: '125.00' },
        { id: 'b', received_at: '2026-09-17T15:00:00Z', amount: '49.58' },
      ]),
    },
    {
      id: 'admin_channel_linked',
      category: 'Administración',
      label: 'Canal de administración vinculado',
      message: buildAdminChannelLinkedMessage(),
    },
    {
      id: 'admin_channel_test',
      category: 'Administración',
      label: 'Prueba del canal de administración',
      message: buildAdminChannelTestMessage(),
    },
    {
      id: 'personal',
      category: 'Gestión personal',
      label: 'Resumen personal',
      message: buildPersonalReminderMessage({
        ownerName: firstName,
        monthly: true,
        receivables: [{ borrowerName: 'Luis', description: 'Préstamo personal', amount: 50 }],
        payables: [
          { description: 'Arriendo', amount: 30, dueDate: '30/09/2026' },
          { description: 'Regalo de cumpleaños', amount: 25, dueDate: '18/09/2026', planned: true },
        ],
      }),
    },
  ];
}
