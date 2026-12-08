// Reglas de redacción que valen para TODOS los avisos (docs/whatsapp-messages.md →
// «Concordancia, persona y futuro»). Revisión del 2026-12-07, a partir de un caso real: un
// socio pagó su último $1 del grupo 2026 en diciembre y el mensaje le habló de «las cuotas de
// los próximos meses», que no existían.
import { buildReceiptConfirmationMessage, buildReceiptPendingReviewMessage, buildVoucherReversalMessage, payToFromConfig, payToLine } from './message-catalog';
import { buildGroupMonthStartMessage } from '../notifications/group-chat';
import { buildConsolidatedMessage, buildSuspendedDebtReminderMessage } from '../notifications/message-builder';
import { buildLoanPlanMessage } from '../loans/loan-message-builder';
import { buildFailedMonthMessage, buildFailedMonthsAdminMessage, buildFailedMonthsFamilyMessage } from '../charges/failed-months-message';
import { buildClosureReportMessage } from '../charges/closure-report';
import { buildAnnualCloseoutCorrectionMessage, buildAnnualCloseoutMessage } from '../charges/annual-closeout-message';
import {
    buildExtraSavingsDeliveryMessage,
    buildExtraSavingsDepositMessage,
    buildExtraSavingsWithdrawalApprovedMessage,
} from '../capital/extra-savings-message-builder';
import { buildGroupWelcomeMessage, summarizeWelcomeCharges } from '../charges/group-welcome';
import { buildLoanOfferAcceptedMessage, buildLoanOfferMessage } from '../loan-suggestions/loan-suggestion-message';

const head = { recipientName: 'Rosa' };
const soma = { isSoma: true, recipientName: 'Nixon' };
// Palabras de segunda persona que no pueden aparecer cuando el aviso habla de otra persona
// (excepto en el saludo y en «te escribimos» / «te confirmará»).
const SECOND_PERSON = /\b(tu|tus|tienes|debes|pagaste|recibiste|llevas|pagues|cumpliste|ahorraste|aportaste|entregarte|tenías)\b/i;
const body = (text: string) => text.split('\n').filter((line) => !/^Hola,/.test(line)).join('\n');

describe('futuro: solo con datos reales', () => {
    it('la confirmación nunca habla de «cuotas de los próximos meses»', () => {
        for (const nextDue of [undefined, null, { amount: 20, dueDate: '2027-01-13T04:59:59Z' }]) {
            const text = buildReceiptConfirmationMessage({ firstName: 'Ana', amount: 20, people: [{ name: 'Ana Vera', amount: 20 }], pendingAmount: 0, nextDue });
            expect(text).not.toContain('próximos meses');
        }
    });

    it('al socio suspendido en su último mes no le habla de «los próximos meses»', () => {
        const december = buildSuspendedDebtReminderMessage({ firstName: 'Ana', totalPending: 40, monthlyMinimum: 40, monthName: 'diciembre', seed: 0 });
        expect(december).toContain('Para terminar de pagarla, este mes (diciembre) paga *$40.00*.');
        expect(december).not.toContain('próximos meses');
        const october = buildSuspendedDebtReminderMessage({ firstName: 'Ana', totalPending: 120, monthlyMinimum: 40, monthName: 'octubre', seed: 0 });
        expect(october).toContain('Si pagas más, el mínimo de los próximos meses baja.');
    });
});

describe('singular y plural', () => {
    it('el recordatorio no dice «tus valores» ni «multas» cuando hay uno solo', () => {
        const text = buildConsolidatedMessage({
            firstName: 'Ana', seed: 0, variant: 0,
            items: [{ concept: 'Cuota mensual', pending: 20, fine: 2, period: '2026-11', dueShort: '12/11', fineGrowsDaily: true }],
        });
        expect(text).toContain('Esto es lo que tienes por pagar:');
        expect(text).toContain('⚠️ El total incluye una multa por pagar después de la fecha límite. Esa multa sube cada día hasta que se pague.');
        expect(text).not.toMatch(/Estos son|multas/);
        const two = buildConsolidatedMessage({
            firstName: 'Ana', seed: 0, variant: 0,
            items: [
                { concept: 'Cuota mensual', pending: 20, fine: 2, period: '2026-10', dueShort: '12/10' },
                { concept: 'Cuota mensual', pending: 20, fine: 1, period: '2026-11', dueShort: '12/11' },
            ],
        });
        expect(two).toContain('⚠️ El total incluye multas por pagar después de la fecha límite.');
    });

    it('meses con atraso: «este pago» / «estos pagos» y «1 mes»', () => {
        const item = { type: 'fee', amount: 20, dueDate: '2027-03-13T04:59:59Z', paidAt: null, daysLate: 3 };
        const one = buildFailedMonthMessage({ firstName: 'Ana', groupName: 'G', period: '2027-03', items: [item], count: 1, limit: 1 });
        expect(one).toContain('Este pago de *marzo* no se completó');
        expect(one).toContain('Llevas *1 mes* con atraso');
        const two = buildFailedMonthMessage({ firstName: 'Ana', groupName: 'G', period: '2027-03', items: [item, { ...item, type: 'loan_interest' }], count: 1, limit: 3 });
        expect(two).toContain('Estos pagos de *marzo* no se completaron');
        expect(buildFailedMonthsAdminMessage({ memberName: 'Vera - Ana', groupName: 'G', periods: ['2027-03'], limit: 1 }))
            .toContain('llegó a *1 mes con atraso*');
        const family = buildFailedMonthsFamilyMessage({ recipientName: 'Rosa', groupName: 'G', limit: 3, entries: [{ firstName: 'Eva', own: false, period: '2027-03', items: [item], count: 1 }] });
        expect(family).toContain('este pago no se completó');
    });

    it('cierre anual: un préstamo en singular y ninguno sin «tus préstamos»', () => {
        const member = {
            userId: 'u', fullName: 'Vera - Ana', status: 'active', feeRefund: 100, interestRefund: 5, agasajoRefund: 0,
            loanCount: 0, loanCapitalDisbursed: 0, interestGenerated: 0, finesRegistered: 0, finesPaid: 0,
            interestBreakdown: {
                calculationMode: 'standard', attributedInterest: 10, personalThreshold: 6.5, ownInterest: 0, reachesThreshold: false,
                thresholdExtra: 0, bonus: 5, group: { qualifierCount: 2, policy: { thresholdPercent: 65, bonusPercent: 10, suspensionRetentionPercent: 50 } },
            },
        };
        const text = buildAnnualCloseoutMessage({
            groupName: 'G', year: 2026, member: member as never, groupMembers: [member as never], amount: 105, feeAmount: 100, interestAmount: 5,
            agasajoAmount: 0, paidTotal: 105, paidAt: new Date('2026-12-20T15:00:00Z'), reference: 'T1',
        });
        expect(text).toContain('necesitabas préstamos propios que generaran al menos $6.50');
        expect(text).toContain('Este año no tuviste préstamos.');
        expect(text).toContain('• Por eso recibes una bonificación de $5.00');
        expect(text).not.toMatch(/tus propios préstamos|Generaron \$0/);
    });
});

describe('tercera persona cuando lo lee el jefe de familia o el responsable de SOMA', () => {
    it('plan de préstamo', () => {
        const text = buildLoanPlanMessage({
            ...head, firstName: 'Eva', amount: 100, interestRate: 5, termMonths: 1,
            installments: [{ period: '2026-11', dueDate: '2026-11-13T04:59:59Z', capital: 100, interest: 5 }],
        });
        expect(text).toContain('Te escribimos por Eva. Su préstamo quedó registrado.');
        expect(text).toContain('💵 *El pago*');
        expect(text).toContain('Revisa el plan en SOMA y envía el comprobante cuando pague.');
        expect(body(text)).not.toMatch(SECOND_PERSON);
    });

    it('socio suspendido', () => {
        const text = buildSuspendedDebtReminderMessage({ ...head, firstName: 'Eva', totalPending: 120, monthlyMinimum: 40, monthName: 'octubre', seed: 0 });
        expect(text).toContain('La cuenta de Eva en el grupo está suspendida y todavía debe *$120.00*.');
        expect(text).toContain('Si paga más, el mínimo de los próximos meses baja.');
        expect(body(text)).not.toMatch(SECOND_PERSON);
    });

    it('propuesta de préstamo', () => {
        const input = {
            firstName: 'Eva', groupName: 'G', attributed: 30, goal: 19.5, own: 5, gap: 14.5, thresholdPercent: 65,
            options: [
                { amount: 150, termMonths: 2, interest: 15, monthly: 82.5, reachesGoal: true },
                { amount: 300, termMonths: 1, interest: 15, monthly: 315, reachesGoal: true },
            ],
            payoutIfReach: 31.2, payoutIfNot: 10.3, expiresAt: '2027-06-14T15:30:00Z',
        };
        const text = buildLoanOfferMessage({ ...head, ...input });
        expect(text).toContain('Los ahorros de cuota y agasajo de Eva van a ganar unos $30.00');
        expect(text).toContain('Eva tiene que pagar al menos $19.50 de interés en sus propios préstamos');
        expect(text).toContain('Le reservamos uno de estos préstamos:');
        expect(text).toContain('Si llega, en diciembre recibiría unos $31.00 de interés; si no, unos $10.00.');
        expect(text).toContain('registramos la solicitud a nombre de Eva');
        expect(body(text)).not.toMatch(SECOND_PERSON);
        const own = buildLoanOfferMessage(input);
        expect(own).toContain('Con tus préstamos del año llevas $5.00: te faltan *$14.50*.');
        expect(own).toContain('*1.* $150.00 a 2 meses: $82.50 al mes ($15.00 de interés)');
        expect(own).toContain('*2.* $300.00 a 1 mes: un solo pago de $315.00 ($15.00 de interés)');
        expect(own).toContain('Responde *1* o *2* para pedirlo, o *NO* si no interesa.');
        expect(own).toContain('Esperamos la respuesta hasta el 14/06/2027 a las 10:30.');
        const one = buildLoanOfferMessage({ ...input, options: [input.options[1]] });
        expect(one).toContain('Te reservamos este préstamo:');
        expect(one).toContain('Responde *1* para pedirlo');
        const accepted = buildLoanOfferAcceptedMessage({ ...head, firstName: 'Eva', groupName: 'G', amount: 150, termMonths: 2 });
        expect(accepted).toContain('a nombre de Eva');
        expect(body(accepted)).not.toMatch(SECOND_PERSON);
    });

    it('mes con atraso', () => {
        const item = { type: 'fee', amount: 20, dueDate: '2027-03-13T04:59:59Z', paidAt: null, daysLate: 3 };
        const text = buildFailedMonthMessage({ ...head, firstName: 'Eva', groupName: 'G', period: '2027-03', items: [item], count: 2, limit: 3 });
        expect(text).toContain('Eva lleva *2 de 3* meses con atraso este año. *Le queda uno:*');
        expect(text).toContain('la suspensión de la cuenta de Eva');
        expect(body(text)).not.toMatch(SECOND_PERSON);
    });

    it('cierre de cuenta', () => {
        const text = buildClosureReportMessage({
            ...head, firstName: 'Eva', groupName: 'G', now: new Date('2026-07-15T17:00:00Z'), ahorroPropio: 80,
            deletedFeesCount: 1, deletedFeesTotal: 20, waivedInterestTotal: 5, consolidated: true, paid: [],
            pending: [{ notes: null, period: '2026-08', amount: 50, paidAmount: 0, dueDate: '2026-08-13T04:59:59Z' }],
        });
        expect(text).toContain('Ahorro que tenía: $80.00');
        expect(text).toContain('*Se le perdonó:*');
        expect(text).toContain('Este saldo es solo capital y *no genera multa por mora*.');
        expect(body(text)).not.toMatch(SECOND_PERSON);
    });

    it('cierre anual (también al responsable de SOMA) y su corrección', () => {
        const member = { userId: 'u', fullName: 'Vera - Eva', status: 'active', feeRefund: 100, interestRefund: 0, agasajoRefund: 20, loanCount: 2, loanCapitalDisbursed: 300, interestGenerated: 30, finesRegistered: 0, finesPaid: 0, outstandingDebt: 10 };
        for (const reader of [head, soma]) {
            const text = buildAnnualCloseoutMessage({
                ...reader, groupName: 'G', year: 2026, member, groupMembers: [member], amount: 60, feeAmount: 60, interestAmount: 0,
                agasajoAmount: 0, paidTotal: 60, paidAt: new Date('2026-12-20T15:00:00Z'), reference: 'T1',
            });
            expect(text).toContain('*A Eva le corresponden $120.00 en total:*');
            expect(text).toContain('*Transferimos $60.00*');
            expect(text).toContain('Hasta hoy Eva recibió $60.00; *falta entregarle $60.00*.');
            expect(text).toContain('Recibió 2 préstamos por $300.00 en total');
            expect(body(text)).not.toMatch(SECOND_PERSON);
        }
        const correction = buildAnnualCloseoutCorrectionMessage({ ...head, fullName: 'Vera - Eva', groupName: 'G', year: 2026, amount: 60, reference: 'T1', reason: 'Error' });
        expect(correction).toContain('ya no cuenta como dinero que recibió Eva');
    });

    it('ahorro extra', () => {
        const deposit = buildExtraSavingsDepositMessage({ ...head, firstName: 'Eva', groupName: 'G', amount: 50, date: '2027-03-10T15:00:00Z', extraBalance: 150 });
        expect(deposit).toContain('Registramos el depósito de ahorro extra de Eva');
        const approved = buildExtraSavingsWithdrawalApprovedMessage({ ...head, firstName: 'Eva', groupName: 'G', amount: 100, freeNow: 40, deliveryDate: '2027-06-13T04:59:59Z' });
        const delivery = buildExtraSavingsDeliveryMessage({ ...head, firstName: 'Eva', groupName: 'G', amount: 40, date: '2027-06-13T04:59:59Z', remaining: 60, extraBalance: 110 });
        for (const text of [deposit, approved, delivery]) expect(body(text)).not.toMatch(SECOND_PERSON);
    });

    it('bienvenida', () => {
        const summary = summarizeWelcomeCharges([
            { type: 'fee', period: '2027-01', amount: 20, due_date: '2027-01-13T04:59:59Z', status: 'pending' },
            { type: 'agasajo', period: '2027-01', amount: 20, due_date: '2027-04-13T04:59:59Z', status: 'pending' },
        ]);
        const text = buildGroupWelcomeMessage({ ...head, firstName: 'Eva', groupName: 'G', summary });
        expect(text).toContain('Si Eva no puede pagar el agasajo en enero');
        expect(text).toContain('*Lo que Eva tiene por pagar en el ciclo:*');
        expect(text).toContain('En la app ves lo que Eva debe y lo que lleva ahorrado');
    });

    it('pago anulado', () => {
        const text = buildVoucherReversalMessage({ ...head, firstName: 'Eva', amount: 20, reason: 'Duplicado' });
        expect(text).toContain('ya no cuenta como pagado en la cuenta de Eva');
        expect(body(text)).not.toMatch(SECOND_PERSON);
    });
});

describe('cuenta para pagar y avisos de comprobante (decisiones del 2026-12-07)', () => {
    const payTo = { account: '2200001111', holder: 'Caja Prueba' };
    const line = '*Cuenta para pagar:* N.º 2200001111, a nombre de Caja Prueba.';

    it('solo aparece si la cuenta está registrada', () => {
        expect(payToLine(payTo)).toBe(line);
        expect(payToLine({ account: '2200001111' })).toBe('*Cuenta para pagar:* N.º 2200001111.');
        expect(payToLine(null)).toBeNull();
        expect(payToLine({ account: '' , holder: 'X' })).toBeNull();
        expect(payToFromConfig({ receipts: { destinationAccount: '22-0000 1111', destinationName: ' Caja Prueba ' } })).toEqual(payTo);
        expect(payToFromConfig({ receipts: { destinationAccount: '' } })).toBeNull();
    });

    it('va en el aviso del suspendido, la bienvenida y el inicio de mes del chat', () => {
        expect(buildSuspendedDebtReminderMessage({ firstName: 'Ana', totalPending: 40, monthlyMinimum: 20, monthName: 'noviembre', seed: 0, payTo })).toContain(line);
        const summary = summarizeWelcomeCharges([{ type: 'fee', period: '2027-01', amount: 20, due_date: '2027-01-13T04:59:59Z', status: 'pending' }]);
        expect(buildGroupWelcomeMessage({ firstName: 'Ana', groupName: 'G', summary, payTo })).toContain(line);
        expect(buildGroupMonthStartMessage({ month0: 2, firstOfCycle: false, membersNotified: true, rulesSent: false, dueDay: 12, payTo })).toContain(line);
        expect(buildGroupMonthStartMessage({ month0: 2, firstOfCycle: false, membersNotified: true, rulesSent: false, dueDay: 12 })).not.toContain('Cuenta para pagar');
    });

    it('el suspendido con multas: el total las incluye y no dice que «no genera multas»', () => {
        const text = buildSuspendedDebtReminderMessage({ firstName: 'Ana', totalPending: 45, fineAmount: 5, onlyCapital: false, monthlyMinimum: 45, monthName: 'diciembre', seed: 0 });
        expect(text).toContain('todavía debes *$45.00*. Incluye $5.00 de multa por atraso.');
        expect(text).not.toContain('no genera multas');
        const capital = buildSuspendedDebtReminderMessage({ firstName: 'Ana', totalPending: 45, onlyCapital: true, monthlyMinimum: 15, monthName: 'octubre', seed: 0 });
        expect(capital).toContain('Esta deuda no genera multas ni intereses.');
    });

    it('«Comprobante en revisión» saluda y dice de qué grupo es', () => {
        const text = buildReceiptPendingReviewMessage({ amount: 20, reference: '123', firstName: 'Nixon', groupName: 'Grupo 2026', detail: 'En este grupo la administración registra cada pago a mano.' });
        expect(text).toContain('Grupo: Grupo 2026');
        expect(text).toContain('Hola, Nixon.');
        expect(text).toContain('En este grupo la administración registra cada pago a mano.');
    });
});
