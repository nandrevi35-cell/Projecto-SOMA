// Fórmula única de "cuota plana" de un préstamo: capital repartido en partes iguales
// sobre el plazo, interés fijo mensual sobre el capital (nunca sobre saldo decreciente).
// Antes de este archivo, esta misma fórmula estaba duplicada ~15 veces entre SQL
// (charges.service.ts) y JS (loans.service.ts, frontend) con variantes divergentes
// (ver plan "Valores Independientes"). Los bloques SQL no pueden llamar a esta función
// directamente, pero deben usar la misma fórmula -- ver comentarios "fórmula única:
// ver loan-math.ts" en charges.service.ts.

export interface LoanLike {
    amount: number | string;
    interest_rate: number | string;
    term_months: number | string;
}

export interface LoanSplit {
    capitalPerMonth: number;
    interestPerMonth: number;
    totalPerMonth: number;
}

export function computeLoanSplit(loan: LoanLike): LoanSplit {
    const amount = Number(loan.amount);
    const rate = Number(loan.interest_rate);
    const termMonths = Number(loan.term_months) || 1;

    const capitalPerMonth = amount / termMonths;
    const interestPerMonth = amount * (rate / 100);

    return {
        capitalPerMonth,
        interestPerMonth,
        totalPerMonth: capitalPerMonth + interestPerMonth,
    };
}
