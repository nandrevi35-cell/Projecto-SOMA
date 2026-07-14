// Paleta determinista para diferenciar préstamos secuenciales de un socio (borde izquierdo).
// Las clases son literales completas para que el JIT de Tailwind las detecte.
const LOAN_BORDERS = [
    'border-l-blue-500', 'border-l-violet-500', 'border-l-teal-500', 'border-l-orange-500',
    'border-l-pink-500', 'border-l-cyan-600', 'border-l-lime-600', 'border-l-fuchsia-500',
];

export const loanBorderColor = (loanId: string): string => {
    let h = 0;
    for (let i = 0; i < loanId.length; i++) h = (h * 31 + loanId.charCodeAt(i)) >>> 0;
    return LOAN_BORDERS[h % LOAN_BORDERS.length];
};
