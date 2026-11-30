// Escenarios de la simulación del año 2027. Las cifras de "base" salen del grupo 2026 real
// (medido el 2026-11-28, solo agregados): 26 socios, cuota $20 el día 15, agasajo $20,
// gestión $0.50, préstamos al 5 % mensual (48 en el año, mediana $200, plazos 1–3 meses),
// 97 % de cuotas a tiempo, pagos entre el 11 y el 15, 38 % de los pagos por WhatsApp,
// 3 suspendidos, 9 familias con 10 dependientes y 48 salidas de liquidez (24 % devuelto).

export type Profile = 'puntual' | 'tardio' | 'moroso';

export interface ActivityPlan {
    month: number;
    name: string;
    unitLabel: string;
    cost: number;
    quantity: number;
    price: number;
    /** Ventas a personas de fuera del grupo (se cobran el día 20). */
    externalSales: number[];
    /** Fracción de socios que no pagan su parte de la actividad. */
    unpaidShare: number;
}

export interface Scenario {
    name: string;
    label: string;
    seed: number;
    members: number;
    profileMix: Record<Profile, number>;
    whatsappShare: number;
    /** Préstamos que se entregan cada mes (enero..diciembre). */
    loansPerMonth: number[];
    loanAmounts: number[];
    loanTerms: Array<[number, number]>;
    loanRequestShare: number;
    /** Socios que dejan de pagar un préstamo (desde el mes indicado) y pagan recién después del cierre. */
    defaulters: Array<{ fromMonth: number }>;
    extraAdoption: number;
    extraAmounts: number[];
    extraWhatsappShare: number;
    withdrawals: Array<{ month: number; count: number; share: number }>;
    activities: ActivityPlan[];
    liquidityOut: { perMonth: number; amounts: number[]; repayRate: number };
    suspensions: Array<{ month: number }>;
    /** Fracción de lo que no volvió que el Fondo SOMA intenta cubrir en el cierre. */
    coverageShare: number;
    rewardPercent: number;
    /** Casos de borde que se inyectan (solo el escenario "bordes"). */
    edgeCases: boolean;
}

const base: Scenario = {
    name: 'base',
    label: 'Como el grupo 2026, con ahorro extra',
    seed: 2027,
    members: 26,
    profileMix: { puntual: 0.78, tardio: 0.15, moroso: 0.07 },
    whatsappShare: 0.38,
    loansPerMonth: [5, 2, 12, 4, 4, 4, 4, 5, 2, 3, 2, 0],
    loanAmounts: [50, 100, 100, 150, 200, 200, 200, 250, 300, 300, 400, 500, 600],
    loanTerms: [[1, 37], [2, 15], [3, 27], [4, 8], [5, 4], [6, 4], [7, 2], [8, 2]],
    loanRequestShare: 0.2,
    defaulters: [{ fromMonth: 10 }],
    extraAdoption: 0.35,
    extraAmounts: [20, 30, 50, 50, 100],
    extraWhatsappShare: 0.4,
    withdrawals: [{ month: 7, count: 2, share: 0.5 }],
    activities: [
        { month: 4, name: 'Rifa del día de la madre', unitLabel: 'boletos', cost: 120, quantity: 4, price: 2.5, externalSales: [40, 25], unpaidShare: 0 },
    ],
    liquidityOut: { perMonth: 2, amounts: [20, 40, 50, 80, 100], repayRate: 0.8 },
    suspensions: [{ month: 8 }],
    coverageShare: 1,
    rewardPercent: 10,
    edgeCases: false,
};

const estres: Scenario = {
    ...base,
    name: 'estres',
    label: 'Año difícil: más atrasos, morosos, una actividad que pierde y caja corta',
    seed: 4040,
    profileMix: { puntual: 0.5, tardio: 0.28, moroso: 0.22 },
    whatsappShare: 0.5,
    loansPerMonth: [7, 4, 15, 6, 6, 6, 6, 6, 4, 4, 2, 0],
    defaulters: [{ fromMonth: 6 }, { fromMonth: 9 }, { fromMonth: 10 }],
    extraAdoption: 0.6,
    extraAmounts: [20, 50, 100, 150, 200],
    withdrawals: [{ month: 5, count: 3, share: 0.8 }, { month: 9, count: 3, share: 1 }],
    activities: [
        { month: 3, name: 'Rifa', unitLabel: 'boletos', cost: 100, quantity: 4, price: 2.5, externalSales: [30], unpaidShare: 0.1 },
        { month: 9, name: 'Chancho', unitLabel: 'lb', cost: 260, quantity: 3, price: 3, externalSales: [20], unpaidShare: 0.25 },
    ],
    liquidityOut: { perMonth: 4, amounts: [20, 50, 86, 100, 172, 400], repayRate: 0.25 },
    suspensions: [{ month: 6 }, { month: 9 }],
    coverageShare: 1,
};

const bordes: Scenario = {
    ...base,
    name: 'bordes',
    label: 'Casos límite inyectados sobre un año normal',
    seed: 77,
    edgeCases: true,
};

export const SCENARIOS: Record<string, Scenario> = { base, estres, bordes };
