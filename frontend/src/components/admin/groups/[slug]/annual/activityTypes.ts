// Tipos compartidos de Actividad Extra (antes locales en ExtraActivityTab).
export interface ActivityAssignment {
    memberId: string;
    quantity: number;
    pricePerUnit: number;
}

export interface ExtraActivity {
    id: string;
    name: string;
    unitLabel: string;
    termMonths: number;
    paymentDeadlineDay: number;
    investmentCost: number;
    assignments: ActivityAssignment[];
    createdAt: Date;
    status: 'active' | 'completed' | 'archived';
}
