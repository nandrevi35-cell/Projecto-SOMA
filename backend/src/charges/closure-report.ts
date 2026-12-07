import { roundMoney } from '../common/money';
// Construcción PURA del texto del "Informe de Cierre de Cuenta" (Panel de Suspensión).
// Antes vivía dentro de ChargesService.buildClosureReportText mezclada con 4 queries;
// se extrajo acá para poder testearla aislada y adelgazar charges.service.ts. El
// servicio solo hace las queries y le pasa los datos ya leídos -- ver
// buildClosureReportText. Los importes se mantienen; el texto prioriza el resultado.
import { ecDate, money, safeInline, title, noticeGreeting, readByOther, type NoticeReader } from '../messaging/message-catalog';

// Redondeo a centavos local (evita un import circular con charges.service, que a su vez
// importa este módulo). Misma fórmula que ChargesService.roundCents.
const roundCents = roundMoney;

// Siempre en hora de Ecuador. Con getDate()/getMonth() el servidor (UTC) mostraba un
// vencimiento del 15 como "16/oct" y la fecha del informe un día adelantada de noche.
export function formatShortDate(d: Date): string {
    return ecDate(d);
}

const longDate = (d: Date): string =>
    new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', day: 'numeric', month: 'long', year: 'numeric' }).format(d);

// Etiqueta de cuota a partir de notes tipo "Capital 2/4 - Préstamo <uuid>" ->
// "Capital 2/4". Si no calza el patrón (cargo legacy, notes vacío), cae al period.
export function installmentLabel(notes: string | null, period: string | null, fallback: string): string {
    const match = notes ? notes.match(/^(.*?)\s*-\s*Préstamo/) : null;
    return match ? match[1] : (period || fallback);
}

export interface ClosurePaidRow {
    type: string;
    notes: string | null;
    period: string | null;
    amount: number | string;
    fineAmount: number | string | null;
    status: string;
    savingsApplied: number | string;
}

export interface ClosurePendingRow {
    notes: string | null;
    period: string | null;
    amount: number | string;
    paidAmount: number | string | null;
    dueDate: string | Date;
}

export interface ClosureReportInput extends NoticeReader {
    firstName: string;
    groupName: string;
    ahorroPropio: number | string;
    deletedFeesCount: number;
    deletedFeesTotal: number;
    waivedInterestTotal: number;
    consolidated: boolean;
    paid: ClosurePaidRow[];
    pending: ClosurePendingRow[];
    now?: Date; // inyectable para tests; por defecto la fecha real
}

export function buildClosureReportMessage(input: ClosureReportInput): string {
    const now = input.now ?? new Date();
    const firstName = safeInline(input.firstName, 'socio');

    // Lo que su ahorro pagó realmente, con el detalle capital/interés/mora por cuota.
    const loanLines: string[] = [];
    const otherLines: string[] = [];
    let totalCubiertoConAhorro = 0;
    for (const r of input.paid) {
        const applied = roundCents(Number(r.savingsApplied));
        totalCubiertoConAhorro = roundCents(totalCubiertoConAhorro + applied);
        const paidLabel = r.status === 'paid' ? '✔️ pagada completa' : 'pagado (parcial)';
        if (r.type === 'loan_capital' || r.type === 'loan_payment') {
            const label = installmentLabel(r.notes, r.period, 'Capital');
            loanLines.push(`- ${safeInline(label)}: ${money(applied)} ${paidLabel}`);
        } else if (r.type === 'loan_interest') {
            const base = roundCents(Number(r.amount));
            const fine = roundCents(Number(r.fineAmount || 0));
            const label = installmentLabel(r.notes, r.period, 'Interés');
            if (fine > 0) {
                const interestPortion = Math.min(base, applied);
                const moraPortion = roundCents(applied - interestPortion);
                loanLines.push(`- ${safeInline(label)}: ${money(interestPortion)} + mora ${money(moraPortion)} (por el atraso) = ${money(applied)} ${paidLabel}`);
            } else {
                loanLines.push(`- ${safeInline(label)}: ${money(applied)} ${paidLabel}`);
            }
        } else if (r.type === 'fine') {
            otherLines.push(`- Multa por atraso: ${money(applied)}`);
        } else if (r.type === 'adminFee') {
            otherLines.push(`- Cuota de gestión: ${money(applied)}`);
        }
    }

    const ahorroPropio = roundCents(Number(input.ahorroPropio));
    const excedenteFamiliar = roundCents(Math.max(0, ahorroPropio - totalCubiertoConAhorro));

    // Lo que sigue pendiente: únicamente capital de préstamo (nunca genera multa).
    const pendingLines: string[] = [];
    let totalPendiente = 0;
    for (const r of input.pending) {
        const remaining = roundCents(Number(r.amount) - Number(r.paidAmount || 0));
        totalPendiente = roundCents(totalPendiente + remaining);
        const label = installmentLabel(r.notes, r.period, 'Capital');
        const due = formatShortDate(new Date(r.dueDate));
        pendingLines.push(`- ${safeInline(label)}: ${money(remaining)} — vence el ${due}`);
    }

    const totalCondonado = roundCents(input.deletedFeesTotal + input.waivedInterestTotal);
    const fecha = longDate(now);
    // Lo lee el jefe de familia o el responsable de SOMA: todo en tercera persona («su ahorro»).
    const other = readByOther(input);
    const your = other ? 'su' : 'tu';
    const Your = other ? 'Su' : 'Tu';

    let text = `${title('Cierre de cuenta')}\nGrupo: ${safeInline(input.groupName)}\n${fecha}\n\n`;
    text += other
        ? `${noticeGreeting(input)} Este es el resultado de su cierre:\n\n`
        : `Hola, ${firstName}. Este es el resultado de tu cierre:\n\n`;
    text += `💰 Ahorro que ${other ? 'tenía' : 'tenías'}: ${money(ahorroPropio)}\n`;
    text += `✅ Total condonado: ${money(totalCondonado)}\n`;
    text += `✅ Cubierto con ${your} ahorro: ${money(totalCubiertoConAhorro)}\n`;
    text += `📌 Saldo final pendiente: *${money(totalPendiente)}*\n\n`;

    if (totalCondonado > 0) text += `*Condonado* significa que el grupo eliminó esa parte de la deuda; ya no ${other ? 'tiene' : 'tienes'} que pagarla.\n\n`;

    if (input.deletedFeesCount > 0 || input.waivedInterestTotal > 0) {
        text += `*Se ${other ? 'le' : 'te'} perdonó:*\n`;
        if (input.deletedFeesCount > 0) text += `- ${input.deletedFeesCount} ${input.deletedFeesCount === 1 ? 'cuota mensual' : 'cuotas mensuales'}: ${money(input.deletedFeesTotal)}\n`;
        if (input.waivedInterestTotal > 0) text += `- Interés futuro del préstamo: ${money(input.waivedInterestTotal)} → quedó en $0, nunca ${other ? 'lo va' : 'lo vas'} a pagar\n`;
        if (input.consolidated) text += `- ${Your} capital pendiente se consolidó en una sola cuota final\n`;
        text += `\n`;
    }

    if (loanLines.length > 0) {
        text += `*${Your} préstamo, pagado con ${your} ahorro:*\n${loanLines.join('\n')}\n\n`;
    }
    if (otherLines.length > 0) {
        text += `*También se cubrió con ${your} ahorro:*\n${otherLines.join('\n')}\n\n`;
    }
    if (excedenteFamiliar > 0) {
        text += `El excedente de ${your} ahorro (${money(excedenteFamiliar)}) se usó para ayudar a cubrir la deuda de ${other ? 'un' : 'tu'} familiar en el grupo.\n\n`;
    }

    if (pendingLines.length > 0) {
        const one = pendingLines.length === 1;
        text += `*Lo que SÍ ${other ? 'le' : 'te'} queda por pagar* (solo capital, sin interés ni mora):\n${pendingLines.join('\n')}\n\n`;
        text += `${one ? 'Este saldo es' : 'Estos saldos son'} solo capital y *no ${one ? 'genera' : 'generan'} multa por mora*.\n\n`;
    } else {
        text += other
            ? `✅ No tiene ningún saldo pendiente. Su cuenta queda cerrada sin deuda.\n\n`
            : `✅ No tienes ningún saldo pendiente. Tu cuenta queda cerrada sin deuda.\n\n`;
    }

    text += `Revisa el detalle en SOMA. Si algo no coincide, responde a este mensaje para que la administración lo revise.`;

    return text;
}
