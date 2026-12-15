
export interface Member {
    id: string; // Add back id
    user_id: string;
    first_name: string;
    last_name: string;
    document_number: string;
    cedula: string;
    middle_name?: string;
    second_last_name?: string;
    telefono?: string;
    phone?: string;
    pendingAmount: number;
    monthlyPending?: number; // Added for monthly view total
    status: 'active' | 'suspended' | string;
    due_date?: string;
    paid_at?: string;
    is_admin?: boolean;
    family_head_id?: string;
    family_head_name?: string;
    // SOMA como socio ahorrador: su family_head_* es su responsable (puede no ser socio).
    is_soma?: boolean;
    /** Cuenta adicional de otro socio (docs/cuenta-adicional.md): sus avisos van a su dueño. */
    is_extra_account?: boolean;
    family_head_phone?: string | null;
    notification_mode?: 'own' | 'head_only' | 'both';
    // Recibe por WhatsApp las alertas de casos dudosos que el sistema automático de
    // pagos no puede resolver solo (Fase 8C) -- distinto del admin global de la app.
    is_group_admin?: boolean;
    suspended_at?: string;
    suspended_reason?: string;

    // Additional properties used in OverviewTab
    fecha_nacimiento?: string;
    created_at: string;
    joined_at?: string;
    whatsapp_verified?: boolean;
    is_active?: boolean;
    email: string;


    charges: {
        [key: string]: {
            id: string;
            amount: number;
            paid_amount: number;
            status: string;
            due_date: string;
            fine: number;
            fine_type: string;
            type: string;
            period?: string; // Added period
            voucher_url?: string;
            paid_at?: string;
            notes?: string;
            daysOverdue?: number;
            vouchers?: any[];
        };
    };
}

export interface GroupDetails {
    id: string;
    cycle_year: number;
    /** Bolsas de capital (opción del grupo; fija desde su primer préstamo, actividad o depósito extra). */
    capital_books?: boolean;
    capital_books_locked_since?: string | null;
    /** Meses fallados que llevan a "para suspender" (0 = sin control; docs/meses-fallados.md). */
    failed_months_limit?: number;
    name: string;
    icon?: string;
    slug: string;
    created_at: string;
    member_count: number;
    members: Member[];
    modules_config?: any;
}

export interface Fee {
    rules_config?: Record<string, any>;
    id: string;
    user_id: string;
    amount: string;
    paid_amount: string;
    type: string;
    status: string;
    period: string;
    due_date: string;
    paid_at?: string;
    voucher_url?: string;
    notes?: string;
    loan_id?: string;
    vouchers?: any[];
    fine_amount?: string;
    interest_waived?: boolean;
    transferred_out?: string;
    first_name?: string;
    second_name?: string;
    last_name?: string;
    second_last_name?: string;
    telefono?: string;
}

export interface GroupSummaryCategory {
    amount: number;
    count: number;
}

export interface GroupGlobalSummary {
    paid: {
        total: number;
        fees: GroupSummaryCategory;
        agasajo: GroupSummaryCategory;
        fines: GroupSummaryCategory;
        admin: GroupSummaryCategory;
    };
    pending: {
        total: number;
        fees: GroupSummaryCategory;
        agasajo: GroupSummaryCategory;
        fines: GroupSummaryCategory;
        admin: GroupSummaryCategory;
    };
}

// Formas sueltas que llegan del backend sin tipar todavía (modules_config del grupo y filas de
// préstamos). Un solo alias en vez de repetir `any` en cada firma que las recibe
// (useGroupPageLogic y groupPageDerived); tiparlas de verdad es una tarea aparte.
export type GroupConfig = any;
export type LoanRecord = any;
