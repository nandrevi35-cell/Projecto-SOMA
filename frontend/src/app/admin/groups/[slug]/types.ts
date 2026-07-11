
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
    status: string;
    due_date?: string;
    paid_at?: string;
    is_admin?: boolean;
    family_head_id?: string;
    family_head_name?: string;
    notification_mode?: 'own' | 'head_only' | 'both';
    // Recibe por WhatsApp las alertas de casos dudosos que el sistema automático de
    // pagos no puede resolver solo (Fase 8C) -- distinto del admin global de la app.
    is_group_admin?: boolean;
    // Tiene un cierre de cuenta activo (ver closeout.service.ts) -- ya no participa del
    // grupo, no se le generan cuotas nuevas ni recordatorios.
    is_closed?: boolean;

    // Additional properties used in OverviewTab
    fecha_nacimiento?: string;
    created_at: string;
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
    name: string;
    icon?: string;
    slug: string;
    created_at: string;
    member_count: number;
    members: Member[];
    modules_config?: any;
}

export interface Fee {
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
    vouchers?: any[];
    fine_amount?: string;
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
