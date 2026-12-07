import { roundMoney } from '@/utils/money';
// Capa de cálculo compartida del panel de usuario (Resumen / Aportes / Préstamos).
// Toma los cargos crudos que devuelve /charges/user/:userId/group/:groupId y los
// convierte en las cifras "listas para mostrar" que consumen las tarjetas, gráficas
// y la matriz anual. La lógica de multa/mora se REUTILIZA de financialUtils
// (no se reimplementa aquí) para no crear otra copia de la fórmula.
import {
    calculateFine,
    calculateDaysOverdue,
    checkOverdue,
    getFineConfig,
    calculateFineFromDays,
} from '@/utils/financialUtils';

export type ChargeType =
    | 'fee'
    | 'agasajo'
    | 'adminFee'
    | 'loan_capital'
    | 'loan_interest'
    | 'loan_payment'
    | 'extra_activity'
    | 'fine';

export type LiveStatus = 'paid' | 'partial' | 'overdue' | 'pending';

export interface RawCharge {
    rules_config?: Record<string, any>;
    id: string;
    type: ChargeType | string;
    amount: string | number;
    paid_amount?: string | number;
    fine_amount?: string | number;
    status: string;
    due_date: string;
    period: string;
    paid_at?: string | null;
    notes?: string | null;
    loan_id?: string | null;
    interest_waived?: boolean;
    // Gestión ya entregada a la administración (docs/pago-de-gestion.md): lo que de ella sigue
    // cubierto con el ahorro de cuota, el de agasajo o el dinero del grupo hasta que la pague.
    admin_fee_settled?: boolean;
    admin_fee_cover_fee?: number;
    admin_fee_cover_agasajo?: number;
    admin_fee_cover_fund?: number;
}

export interface EnrichedCharge extends RawCharge {
    amountNum: number;
    paidNum: number;       // abono a la obligación, excluye multa cobrada
    pendingBase: number;   // base todavía adeudada (amount - abono sin multa, >= 0)
    fine: number;          // multa VIVA calculada sobre la base pendiente (0 si pagado)
    totalPending: number;  // pendingBase + fine
    liveStatus: LiveStatus;
    conceptKey: ConceptKey;
    daysOverdue: number;
}

// ── Paleta categórica por concepto ──────────────────────────────────────────
// Validada con dataviz/validate_palette.js (--mode light: ALL CHECKS PASS).
// Orden fijo, nunca ciclado. El panel de usuario es light-only.
export type ConceptKey = 'fee' | 'agasajo' | 'capital' | 'interest' | 'loan' | 'fine' | 'admin' | 'extra';

export interface ConceptMeta {
    key: ConceptKey;
    label: string;   // etiqueta completa
    short: string;   // etiqueta corta (para chips/tiles estrechos)
    color: string;
}

// Colores de marca (Dic 2026): validados con dataviz/validate_palette.js sobre blanco y sobre
// el papel #F6F5F0 en el orden de CONCEPT_ORDER (ALL CHECKS PASS; el dorado del interés da
// 2,9:1 sobre papel, por eso siempre va con su nombre al lado).
export const CONCEPTS: Record<ConceptKey, ConceptMeta> = {
    fee: { key: 'fee', label: 'Cuota mensual', short: 'Cuota', color: '#2E7D4F' },
    agasajo: { key: 'agasajo', label: 'Agasajo', short: 'Agasajo', color: '#9A6FC0' },
    capital: { key: 'capital', label: 'Capital préstamo', short: 'Capital', color: '#2F5FA8' },
    interest: { key: 'interest', label: 'Interés préstamo', short: 'Interés', color: '#B8892B' },
    loan: { key: 'loan', label: 'Cuota préstamo', short: 'Préstamo', color: '#2F5FA8' },
    fine: { key: 'fine', label: 'Multa por mora', short: 'Multa', color: '#C2412D' },
    admin: { key: 'admin', label: 'Gestión', short: 'Gestión', color: '#0F8FA6' },
    extra: { key: 'extra', label: 'Actividad extra', short: 'Actividad', color: '#A3466E' },
};

// Conceptos que pertenecen al préstamo (para separar deuda de aportes vs préstamo).
export const LOAN_CONCEPT_KEYS = new Set<ConceptKey>(['capital', 'interest', 'loan']);

// Orden de apilado (validado como adyacencias seguras para daltonismo).
export const CONCEPT_ORDER: ConceptKey[] = ['fee', 'agasajo', 'capital', 'interest', 'fine', 'admin', 'extra', 'loan'];

export function conceptKeyForCharge(type: string): ConceptKey {
    switch (type) {
        case 'fee': return 'fee';
        case 'agasajo': return 'agasajo';
        case 'loan_capital': return 'capital';
        case 'loan_interest': return 'interest';
        case 'loan_payment': return 'loan';
        case 'fine': return 'fine';
        case 'adminFee': return 'admin';
        case 'extra_activity': return 'extra';
        default: return 'fee';
    }
}

const round2 = (n: number) => roundMoney(n);

// Tipos que representan "ahorro" del miembro (dinero que le pertenece / recuperable).
const SAVINGS_TYPES = new Set(['fee', 'agasajo']);
const LOAN_TYPES = new Set(['loan_capital', 'loan_interest', 'loan_payment']);

// ── Enriquecimiento ─────────────────────────────────────────────────────────
interface FineLoan { id: string; amount: number | string; interest_rate: number | string }

export function enrichCharge(c: RawCharge, groupConfig: any, currentTime: Date, loans: FineLoan[] = []): EnrichedCharge {
    const amountNum = Number(c.amount) || 0;
    const paidNum = Math.max(0, round2((Number(c.paid_amount) || 0) - (Number(c.fine_amount) || 0)));
    const pendingBase = Math.max(0, round2(amountNum - paidNum));

    // Multa viva: solo si sigue pendiente/parcial y el tipo genera mora.
    // checkOverdue ya excluye adminFee / fine / loan_capital.
    let fine = 0;
    let daysOverdue = 0;
    const isOpen = c.status === 'pending' || c.status === 'partial';
    if (isOpen && pendingBase > 0) {
        const due = new Date(c.due_date);
        daysOverdue = calculateDaysOverdue(due, currentTime);
        if (checkOverdue(c as any, currentTime)) {
            const loan = loans.find(l => l.id === c.loan_id || (!c.loan_id && c.notes?.includes(l.id)));
            const fineBase = c.type === 'loan_payment' && loan
                ? Number(loan.amount) * Number(loan.interest_rate) / 100
                : pendingBase;
            fine = round2(calculateFine(fineBase, due, String(c.type), c.rules_config ?? groupConfig, currentTime));
        }
    }

    // "En mora" = vencido e impago, genere o no multa (un capital de préstamo o una
    // gestión atrasada siguen siendo mora aunque checkOverdue no les cobre multa).
    let liveStatus: LiveStatus;
    if (c.status === 'paid' || pendingBase <= 0) liveStatus = 'paid';
    else if (daysOverdue > 0) liveStatus = 'overdue';
    else if (paidNum > 0) liveStatus = 'partial';
    else liveStatus = 'pending';

    return {
        ...c,
        amountNum,
        paidNum,
        pendingBase,
        fine,
        totalPending: round2(pendingBase + fine),
        liveStatus,
        conceptKey: conceptKeyForCharge(String(c.type)),
        daysOverdue,
    };
}

export function enrichAll(raw: RawCharge[], groupConfig: any, currentTime: Date, loans: FineLoan[] = []): EnrichedCharge[] {
    return raw.map((c) => enrichCharge(c, groupConfig, currentTime, loans));
}

// ── KPIs ────────────────────────────────────────────────────────────────────
export interface MemberKpis {
    ahorroTotal: number;     // fee + agasajo efectivamente pagados
    ahorroCuotas: number;    // solo cuotas mensuales pagadas
    ahorroAgasajo: number;   // solo agasajo pagado
    deudaPendiente: number;  // base + multa viva de todo lo abierto
    deudaBase: number;       // solo base (sin multa)
    deudaMulta: number;      // solo multa viva
    saldoPrestamo: number;   // capital + interés de préstamo aún pendiente
    prestamoCapital: number; // solo capital pendiente
    prestamoInteres: number; // solo interés pendiente
    cumplimiento: number;    // % de cargos ya vencidos que están pagados (0-100)
    proximoVencimiento: EnrichedCharge | null;
    enMora: number;          // # de cargos en mora
}

export function computeKpis(charges: EnrichedCharge[], currentTime: Date): MemberKpis {
    const ahorroCuotas = round2(charges.filter((c) => c.type === 'fee').reduce((s, c) => s + c.paidNum, 0));
    const ahorroAgasajo = round2(charges.filter((c) => c.type === 'agasajo').reduce((s, c) => s + c.paidNum, 0));
    const ahorroTotal = round2(ahorroCuotas + ahorroAgasajo);

    const open = charges.filter((c) => c.liveStatus !== 'paid');
    const deudaBase = round2(open.reduce((s, c) => s + c.pendingBase, 0));
    const deudaMulta = round2(open.reduce((s, c) => s + c.fine, 0));
    const deudaPendiente = round2(deudaBase + deudaMulta);

    const prestamoCapital = round2(
        open.filter((c) => c.type === 'loan_capital' || c.type === 'loan_payment').reduce((s, c) => s + c.pendingBase, 0),
    );
    const prestamoInteres = round2(
        open.filter((c) => c.type === 'loan_interest').reduce((s, c) => s + c.pendingBase, 0),
    );
    const saldoPrestamo = round2(prestamoCapital + prestamoInteres);

    // Cumplimiento: de los cargos cuya fecha ya venció, cuántos están pagados.
    const dueSoFar = charges.filter((c) => new Date(c.due_date) <= currentTime);
    const paidOfDue = dueSoFar.filter((c) => c.liveStatus === 'paid').length;
    const cumplimiento = dueSoFar.length > 0 ? Math.round((paidOfDue / dueSoFar.length) * 100) : 100;

    const proximoVencimiento =
        open.sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())[0] || null;

    const enMora = charges.filter((c) => c.liveStatus === 'overdue').length;

    return {
        ahorroTotal, ahorroCuotas, ahorroAgasajo,
        deudaPendiente, deudaBase, deudaMulta,
        saldoPrestamo, prestamoCapital, prestamoInteres,
        cumplimiento, proximoVencimiento, enMora,
    };
}

// ── Crecimiento del ahorro (acumulado por periodo) ──────────────────────────
export interface SavingsPoint {
    period: string;    // YYYY-MM
    label: string;     // "Ene 25"
    monthly: number;   // ahorro pagado en ese periodo
    cumulative: number;
}

export function savingsSeries(charges: EnrichedCharge[]): SavingsPoint[] {
    const byPeriod = new Map<string, number>();
    for (const c of charges) {
        if (!SAVINGS_TYPES.has(String(c.type)) || c.paidNum <= 0) continue;
        byPeriod.set(c.period, round2((byPeriod.get(c.period) || 0) + c.paidNum));
    }
    const periods = Array.from(byPeriod.keys()).sort();
    let acc = 0;
    return periods.map((p) => {
        const monthly = byPeriod.get(p) || 0;
        acc = round2(acc + monthly);
        return { period: p, label: periodLabel(p), monthly, cumulative: acc };
    });
}

// Serie apilada del ahorro diferenciando cuota vs agasajo (acumulado por concepto).
export interface StackedSavingsPoint {
    period: string;
    label: string;
    cuota: number;          // pagado en cuotas ese mes
    agasajo: number;        // pagado en agasajo ese mes
    cumCuota: number;
    cumAgasajo: number;
    cumTotal: number;
}

export function savingsSeriesStacked(charges: EnrichedCharge[]): StackedSavingsPoint[] {
    const byPeriod = new Map<string, { cuota: number; agasajo: number }>();
    for (const c of charges) {
        if (c.paidNum <= 0) continue;
        if (c.type !== 'fee' && c.type !== 'agasajo') continue;
        const cur = byPeriod.get(c.period) || { cuota: 0, agasajo: 0 };
        if (c.type === 'fee') cur.cuota = round2(cur.cuota + c.paidNum);
        else cur.agasajo = round2(cur.agasajo + c.paidNum);
        byPeriod.set(c.period, cur);
    }
    const periods = Array.from(byPeriod.keys()).sort();
    let cc = 0, ca = 0;
    return periods.map((p) => {
        const v = byPeriod.get(p)!;
        cc = round2(cc + v.cuota); ca = round2(ca + v.agasajo);
        return { period: p, label: periodLabel(p), cuota: v.cuota, agasajo: v.agasajo, cumCuota: cc, cumAgasajo: ca, cumTotal: round2(cc + ca) };
    });
}

// ── Desglose por concepto (todo diferenciado en un solo lugar) ──────────────
export interface ConceptStat {
    key: ConceptKey;
    label: string;
    color: string;
    paid: number;     // efectivamente pagado
    pending: number;  // base pendiente
    fine: number;     // multa viva acumulada en este concepto
    count: number;    // # de cargos
    total: number;    // monto total emitido (amount)
}

export function conceptBreakdown(charges: EnrichedCharge[]): ConceptStat[] {
    const map = new Map<ConceptKey, ConceptStat>();
    const ensure = (k: ConceptKey): ConceptStat => {
        let s = map.get(k);
        if (!s) { s = { key: k, label: CONCEPTS[k].label, color: CONCEPTS[k].color, paid: 0, pending: 0, fine: 0, count: 0, total: 0 }; map.set(k, s); }
        return s;
    };
    for (const c of charges) {
        const s = ensure(c.conceptKey);
        s.count += 1;
        s.paid = round2(s.paid + c.paidNum);
        s.total = round2(s.total + c.amountNum);
        if (c.liveStatus !== 'paid') s.pending = round2(s.pending + c.pendingBase);
        s.fine = round2(s.fine + c.fine);
    }
    return CONCEPT_ORDER.filter((k) => map.has(k)).map((k) => map.get(k)!);
}

// ── Composición de la deuda pendiente por concepto ──────────────────────────
export interface CompositionSlice {
    key: ConceptKey;
    label: string;
    color: string;
    amount: number;
    count: number;
}

export function pendingComposition(charges: EnrichedCharge[]): CompositionSlice[] {
    const byConcept = new Map<ConceptKey, number>();
    const counts = new Map<ConceptKey, number>();
    for (const c of charges) {
        if (c.liveStatus === 'paid') continue;
        // La base pendiente va a su concepto; la multa viva va al bucket "fine".
        byConcept.set(c.conceptKey, round2((byConcept.get(c.conceptKey) || 0) + c.pendingBase));
        counts.set(c.conceptKey, (counts.get(c.conceptKey) || 0) + 1);
        if (c.fine > 0) {
            byConcept.set('fine', round2((byConcept.get('fine') || 0) + c.fine));
            counts.set('fine', (counts.get('fine') || 0) + 1);
        }
    }
    return CONCEPT_ORDER.filter((k) => (byConcept.get(k) || 0) > 0).map((k) => ({
        key: k,
        label: CONCEPTS[k].label,
        color: CONCEPTS[k].color,
        amount: byConcept.get(k) || 0,
        count: counts.get(k) || 0,
    }));
}

// ── Matriz anual concepto × mes ─────────────────────────────────────────────
export interface MatrixCell {
    status: LiveStatus | 'none';
    amount: number;      // monto base del/los cargo(s) del concepto en ese mes
    fine: number;
    charges: EnrichedCharge[];
}
export interface MatrixRow {
    key: ConceptKey;
    label: string;
    color: string;
    cells: MatrixCell[]; // 12 (ene..dic)
    total: number;
}

export function availableYears(charges: EnrichedCharge[]): number[] {
    const set = new Set<number>();
    for (const c of charges) {
        const y = parseInt(c.period.split('-')[0], 10);
        if (!Number.isNaN(y)) set.add(y);
    }
    return Array.from(set).sort((a, b) => b - a);
}

export function buildMatrix(charges: EnrichedCharge[], year: number): MatrixRow[] {
    const present = new Set<ConceptKey>();
    for (const c of charges) {
        if (parseInt(c.period.split('-')[0], 10) === year) present.add(c.conceptKey);
    }
    const rows: MatrixRow[] = [];
    for (const key of CONCEPT_ORDER) {
        if (!present.has(key)) continue;
        const cells: MatrixCell[] = Array.from({ length: 12 }, () => ({ status: 'none', amount: 0, fine: 0, charges: [] }));
        let total = 0;
        for (const c of charges) {
            if (c.conceptKey !== key) continue;
            const [y, m] = c.period.split('-').map((n) => parseInt(n, 10));
            if (y !== year || !m || m < 1 || m > 12) continue;
            const cell = cells[m - 1];
            cell.charges.push(c);
            cell.amount = round2(cell.amount + c.amountNum);
            cell.fine = round2(cell.fine + c.fine);
            total = round2(total + c.amountNum);
        }
        for (const cell of cells) {
            if (cell.charges.length === 0) continue;
            cell.status = worstStatus(cell.charges.map((c) => c.liveStatus));
        }
        rows.push({ key, label: CONCEPTS[key].label, color: CONCEPTS[key].color, cells, total });
    }
    return rows;
}

function worstStatus(statuses: LiveStatus[]): LiveStatus {
    if (statuses.includes('overdue')) return 'overdue';
    if (statuses.includes('partial')) return 'partial';
    if (statuses.includes('pending')) return 'pending';
    return 'paid';
}

// ── Amortización de un préstamo ─────────────────────────────────────────────
export interface AmortInstallment {
    period: string;
    label: string;
    capital: EnrichedCharge | null;
    interest: EnrichedCharge | null;
    // legacy combinado
    combined: EnrichedCharge | null;
    capitalAmt: number;
    interestAmt: number;
    totalAmt: number;
    totalPending: number;
    status: LiveStatus;
    due_date: string;
}

export interface LoanView {
    id: string;
    original: number;
    rate: number;
    term: number;
    status: string;
    notes?: string | null;
    installments: AmortInstallment[];
    capitalPaid: number;
    capitalTotal: number;
    interestPaid: number;
    interestTotal: number;
    remaining: number;
    progress: number; // 0-100 capital
}

export function buildLoanViews(loans: any[], charges: EnrichedCharge[]): LoanView[] {
    return loans.map((loan) => {
        const mine = charges.filter((c) => c.loan_id === loan.id);
        const byPeriod = new Map<string, AmortInstallment>();
        for (const c of mine) {
            let inst = byPeriod.get(c.period);
            if (!inst) {
                inst = {
                    period: c.period, label: periodLabel(c.period),
                    capital: null, interest: null, combined: null,
                    capitalAmt: 0, interestAmt: 0, totalAmt: 0, totalPending: 0,
                    status: 'paid', due_date: c.due_date,
                };
                byPeriod.set(c.period, inst);
            }
            if (c.type === 'loan_capital') { inst.capital = c; inst.capitalAmt += c.amountNum; }
            else if (c.type === 'loan_interest') { inst.interest = c; inst.interestAmt += c.amountNum; }
            else if (c.type === 'loan_payment') { inst.combined = c; inst.capitalAmt += c.amountNum; }
            inst.totalAmt = round2(inst.capitalAmt + inst.interestAmt);
            inst.totalPending = round2(inst.totalPending + c.totalPending);
        }
        const installments = Array.from(byPeriod.values()).sort((a, b) => a.period.localeCompare(b.period));
        for (const inst of installments) {
            const parts = [inst.capital, inst.interest, inst.combined].filter(Boolean) as EnrichedCharge[];
            inst.status = worstStatus(parts.map((p) => p.liveStatus));
        }

        const capitalCharges = mine.filter((c) => c.type === 'loan_capital' || c.type === 'loan_payment');
        const interestCharges = mine.filter((c) => c.type === 'loan_interest');
        const capitalTotal = round2(capitalCharges.reduce((s, c) => s + c.amountNum, 0));
        const capitalPaid = round2(capitalCharges.reduce((s, c) => s + c.paidNum, 0));
        const interestTotal = round2(interestCharges.reduce((s, c) => s + c.amountNum, 0));
        const interestPaid = round2(interestCharges.reduce((s, c) => s + c.paidNum, 0));
        const remaining = round2(capitalTotal - capitalPaid + (interestTotal - interestPaid));

        return {
            id: loan.id,
            original: Number(loan.original_amount) || Number(loan.amount) || capitalTotal,
            rate: Number(loan.interest_rate) || 0,
            term: Number(loan.term_months) || installments.length,
            status: loan.status,
            notes: loan.notes,
            installments,
            capitalPaid, capitalTotal, interestPaid, interestTotal, remaining,
            progress: capitalTotal > 0 ? Math.min(100, Math.round((capitalPaid / capitalTotal) * 100)) : 0,
        };
    });
}

// ── Helpers de formato ──────────────────────────────────────────────────────
const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
export const MONTHS_INITIAL = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export function periodLabel(period: string): string {
    const [y, m] = period.split('-').map((n) => parseInt(n, 10));
    if (!m || m < 1 || m > 12) return period;
    return `${MONTHS_SHORT[m - 1]} ${String(y).slice(2)}`;
}

// Muestra centavos solo cuando no son redondos (misma regla que la matriz del admin).
export function fmtMoney(n: number): string {
    const v = Number(n) || 0;
    return Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`;
}

export function fmtMoney2(n: number): string {
    return `$${(Number(n) || 0).toFixed(2)}`;
}

export { calculateFineFromDays, getFineConfig };
