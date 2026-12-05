import { fromCents, toCents } from '@/utils/money';

/**
 * «Crear valores del año» (cuota, gestión y agasajo en un solo panel). Todo lo que el panel
 * muestra sale de aquí, sin red: términos de la configuración del grupo, el plan por defecto,
 * qué es nuevo y qué ya existe, y el cuerpo exacto para `POST /groups/:id/cycle-charges`.
 * El backend (`plannedCycleCharges`) vuelve a calcular montos y vencimientos: esto es vista previa.
 */

export type CycleConcept = 'fee' | 'adminFee' | 'agasajo';
export const CYCLE_CONCEPTS: CycleConcept[] = ['fee', 'adminFee', 'agasajo'];

export const CONCEPT_NAMES: Record<CycleConcept, string> = {
    fee: 'Cuota de ahorro',
    adminFee: 'Gestión',
    agasajo: 'Agasajo',
};

export const MONTH_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MONTH_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

type ModuleConfig = Record<string, unknown> | undefined;
type GroupConfig = Record<string, ModuleConfig> | null | undefined;

export interface ConceptTerms {
    enabled: boolean;
    amount: number;
    dueDay: number;
}

export interface CycleTerms {
    fee: ConceptTerms & { skipDecember: boolean };
    adminFee: ConceptTerms;
    /** `dueMonth` 0-11: el agasajo se paga desde enero hasta el día de pago de ese mes. */
    agasajo: ConceptTerms & { dueMonth: number };
}

const num = (value: unknown, fallback = 0) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
};

export function cycleTerms(config: GroupConfig): CycleTerms {
    const fees = config?.fees ?? {};
    const adminFee = config?.adminFee ?? {};
    const agasajo = config?.agasajo ?? {};
    const day = (module: Record<string, unknown>, fallback?: unknown) => Math.min(31, Math.max(1, Math.trunc(num(module.paymentDayOfMonth || fallback, 15))));
    return {
        fee: {
            enabled: fees.enabled === true,
            amount: num(fees.amount),
            dueDay: day(fees),
            skipDecember: fees.skipDecember === true || fees.skipDecember === 'true',
        },
        adminFee: { enabled: adminFee.enabled === true, amount: num(adminFee.amount), dueDay: day(adminFee) },
        agasajo: {
            enabled: agasajo.enabled === true,
            amount: num(agasajo.amount),
            dueDay: day(agasajo, fees.paymentDayOfMonth),
            dueMonth: Math.min(12, Math.max(1, Math.trunc(num(agasajo.months, 1)))) - 1,
        },
    };
}

export const periodOf = (year: number, month0: number) => `${year}-${String(month0 + 1).padStart(2, '0')}`;

/** Meses que se pueden elegir por concepto (la cuota de diciembre no, si el grupo no la cobra). */
export function allowedMonths(terms: CycleTerms, concept: 'fee' | 'adminFee'): number[] {
    const months = Array.from({ length: 12 }, (_, m) => m);
    return concept === 'fee' && terms.fee.skipDecember ? months.slice(0, 11) : months;
}

export interface PlanMember {
    id: string;
    name: string;
    isSoma: boolean;
    /** Suspendido o liquidado: no se le crean valores. */
    inactive: boolean;
}

export interface CyclePlan {
    feeMonths: number[];
    adminFeeMonths: number[];
    agasajo: boolean;
    /** Conceptos de cada socio (id → conceptos). */
    members: Record<string, CycleConcept[]>;
}

/** SOMA no paga gestión. */
export const conceptsFor = (member: PlanMember, terms: CycleTerms): CycleConcept[] =>
    CYCLE_CONCEPTS.filter((c) => terms[c].enabled && !(c === 'adminFee' && member.isSoma));

/**
 * Todo el año, todos los socios activos, cada uno con lo que le corresponde. Un socio que ya
 * tiene valores del ciclo arranca solo con los conceptos que ya tiene.
 */
export function defaultPlan(terms: CycleTerms, members: PlanMember[], year = 0, existing: ExistingCharge[] = []): CyclePlan {
    return {
        feeMonths: terms.fee.enabled ? allowedMonths(terms, 'fee') : [],
        adminFeeMonths: terms.adminFee.enabled ? allowedMonths(terms, 'adminFee') : [],
        agasajo: terms.agasajo.enabled,
        members: Object.fromEntries(members.filter((m) => !m.inactive).map((m) => {
            // Quien ya tiene valores del ciclo conserva sus conceptos: si se le quitó el agasajo
            // o la gestión, al volver a abrir el panel no se le vuelve a proponer.
            const own = new Set(existing.filter((c) => c.user_id === m.id && c.period?.startsWith(`${year}-`)).map((c) => c.type));
            const eligible = conceptsFor(m, terms);
            return [m.id, own.size ? eligible.filter((c) => own.has(c)) : eligible];
        })),
    };
}

export interface ExistingCharge { user_id: string; type: string; period: string }

export interface PlannedItem { userId: string; type: CycleConcept; period: string; amount: number }

/** Cargos que pide el plan, marcando cuáles ya existen (esos se saltan al crear). */
export function plannedItems(plan: CyclePlan, terms: CycleTerms, year: number, existing: ExistingCharge[]) {
    const has = new Set(existing.map((c) => `${c.user_id}|${c.type}|${c.period}`));
    const fresh: PlannedItem[] = [];
    let already = 0;
    for (const [userId, concepts] of Object.entries(plan.members)) {
        const periods: Record<CycleConcept, string[]> = {
            fee: plan.feeMonths.map((m) => periodOf(year, m)),
            adminFee: plan.adminFeeMonths.map((m) => periodOf(year, m)),
            agasajo: plan.agasajo ? [periodOf(year, 0)] : [],
        };
        for (const type of concepts) {
            if (!terms[type].enabled) continue;
            for (const period of periods[type]) {
                if (has.has(`${userId}|${type}|${period}`)) already++;
                else fresh.push({ userId, type, period, amount: terms[type].amount });
            }
        }
    }
    return { fresh, already };
}

export interface PlanSummary {
    fresh: number;
    already: number;
    byType: Record<CycleConcept, number>;
    members: number;
    /** Suma de los cargos nuevos (centavos exactos). */
    total: number;
}

export function summarizePlan(plan: CyclePlan, terms: CycleTerms, year: number, existing: ExistingCharge[]): PlanSummary {
    const { fresh, already } = plannedItems(plan, terms, year, existing);
    const byType: Record<CycleConcept, number> = { fee: 0, adminFee: 0, agasajo: 0 };
    let cents = 0;
    for (const item of fresh) { byType[item.type]++; cents += toCents(item.amount); }
    return { fresh: fresh.length, already, byType, members: new Set(fresh.map((i) => i.userId)).size, total: fromCents(cents) };
}

/** Lo que paga en el año un socio con todos los conceptos del plan. */
export function yearlyTotalFor(concepts: CycleConcept[], plan: CyclePlan, terms: CycleTerms): number {
    let cents = 0;
    if (concepts.includes('fee')) cents += toCents(terms.fee.amount) * plan.feeMonths.length;
    if (concepts.includes('adminFee')) cents += toCents(terms.adminFee.amount) * plan.adminFeeMonths.length;
    if (concepts.includes('agasajo') && plan.agasajo) cents += toCents(terms.agasajo.amount);
    return fromCents(cents);
}

/** «de enero a noviembre», «enero, marzo y mayo», «enero». */
export function describeMonths(months: number[]): string {
    const sorted = [...new Set(months)].sort((a, b) => a - b);
    if (!sorted.length) return 'ningún mes';
    const consecutive = sorted.every((m, i) => i === 0 || m === sorted[i - 1] + 1);
    if (sorted.length > 2 && consecutive) return `de ${MONTH_LONG[sorted[0]]} a ${MONTH_LONG[sorted[sorted.length - 1]]}`;
    const names = sorted.map((m) => MONTH_LONG[m]);
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

export const agasajoDeadline = (terms: CycleTerms) => `${terms.agasajo.dueDay} de ${MONTH_LONG[terms.agasajo.dueMonth]}`;

/** Cuerpo EXACTO de `POST /groups/:id/cycle-charges` (CreateCycleChargesDto). */
export function cycleChargesPayload(plan: CyclePlan, year: number) {
    return {
        feeMonths: [...plan.feeMonths].sort((a, b) => a - b).map((m) => periodOf(year, m)),
        adminFeeMonths: [...plan.adminFeeMonths].sort((a, b) => a - b).map((m) => periodOf(year, m)),
        agasajo: plan.agasajo,
        members: Object.entries(plan.members)
            .filter(([, types]) => types.length > 0)
            .map(([userId, types]) => ({ userId, types: CYCLE_CONCEPTS.filter((c) => types.includes(c)) })),
    };
}

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Rearma en el proxy el cuerpo EXACTO del DTO a partir de lo que llegó (nada de campos de más). */
export function sanitizeCycleChargesBody(raw: unknown) {
    const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const periods = (value: unknown) => (Array.isArray(value) ? value : []).filter((p): p is string => typeof p === 'string' && PERIOD.test(p));
    const members = (Array.isArray(body.members) ? body.members : [])
        .map((m) => (m && typeof m === 'object' ? m : {}) as Record<string, unknown>)
        .filter((m) => typeof m.userId === 'string' && m.userId.length > 0)
        .map((m) => ({
            userId: m.userId as string,
            types: CYCLE_CONCEPTS.filter((c) => Array.isArray(m.types) && m.types.includes(c)),
        }))
        .filter((m) => m.types.length > 0);
    return { feeMonths: periods(body.feeMonths), adminFeeMonths: periods(body.adminFeeMonths), agasajo: body.agasajo === true, members };
}
