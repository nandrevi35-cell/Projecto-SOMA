/**
 * Cuerpos de las peticiones que van a DTOs estrictos del backend. El ValidationPipe global
 * (`forbidNonWhitelisted`) rechaza la petición ENTERA si llega un campo que el DTO no
 * declara: así estuvieron rotos 4 meses el registro (mandaba `celular`) y la edición de
 * usuarios (mandaba la fila completa: id, created_at, group_names...). Se arma el cuerpo
 * con los campos exactos en vez de esparcir objetos.
 */

export interface RegistrationForm {
    first_name: string;
    middle_name: string;
    last_name: string;
    second_last_name: string;
    cedula: string;
    fechaNacimiento: string;
    sexo?: string;
    telefono: string;
    email: string;
    password: string;
}

/** Campos de RegisterDto (backend/src/auth/dto/register.dto.ts). */
export function registrationPayload(form: RegistrationForm) {
    return {
        first_name: form.first_name,
        middle_name: form.middle_name,
        last_name: form.last_name,
        second_last_name: form.second_last_name,
        cedula: form.cedula,
        fechaNacimiento: form.fechaNacimiento,
        ...(form.sexo === 'F' || form.sexo === 'M' ? { sexo: form.sexo } : {}),
        telefono: form.telefono,
        email: form.email,
        password: form.password,
    };
}

export interface EditableUser {
    first_name?: string;
    middle_name?: string;
    last_name?: string;
    second_last_name?: string;
    cedula?: string;
    email?: string;
    telefono?: string;
    fecha_nacimiento?: string;
    sexo?: string | null;
}

/** Campos de UpdateUserDto (backend/src/auth/dto/update-user.dto.ts). */
export function userUpdatePayload(user: EditableUser) {
    return {
        first_name: user.first_name ?? '',
        middle_name: user.middle_name ?? '',
        last_name: user.last_name ?? '',
        second_last_name: user.second_last_name ?? '',
        cedula: user.cedula ?? '',
        email: user.email ?? '',
        telefono: user.telefono ?? '',
        ...(user.fecha_nacimiento ? { fecha_nacimiento: user.fecha_nacimiento.split('T')[0] } : {}),
        ...(user.sexo === 'F' || user.sexo === 'M' ? { sexo: user.sexo } : {}),
    };
}

/** El backend responde `message` como texto o como lista (errores de validación). */
export function apiErrorMessage(data: unknown, fallback: string): string {
    const message = (data as { message?: unknown } | null)?.message;
    if (typeof message === 'string' && message.trim()) return message;
    if (Array.isArray(message) && message.length) return message.map(String).join('. ');
    return fallback;
}

/** Campos de CreateLoanRequestDto (backend/src/loans/dto/loans.dto.ts). El socio sale del JWT. */
export function loanRequestPayload(form: { groupId: string; amount: number | string; termMonths: number | string; reason?: string }) {
    const reason = (form.reason ?? '').trim();
    return {
        groupId: form.groupId,
        amount: Number(form.amount),
        termMonths: Number(form.termMonths),
        ...(reason ? { reason } : {}),
    };
}

/** Campos de ApproveLoanRequestDto: monto y plazo solo si la administración los cambió. */
export function loanRequestApprovalPayload(
    request: { amount: number; term_months: number },
    form: { amount: number | string; termMonths: number | string; note?: string },
) {
    const amount = Number(form.amount);
    const termMonths = Number(form.termMonths);
    const note = (form.note ?? '').trim();
    return {
        ...(amount !== Number(request.amount) ? { amount } : {}),
        ...(termMonths !== Number(request.term_months) ? { termMonths } : {}),
        ...(note ? { note } : {}),
    };
}

/** Campos de RejectLoanRequestDto. */
export function loanRequestRejectionPayload(form: { reason: string }) {
    return { reason: form.reason.trim() };
}

// ── Ahorro extra y bolsas de capital (docs/ahorro-extra.md) ─────────────────────────────

const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const optional = <K extends string>(key: K, value: unknown) => {
    const text = trimmed(value);
    return text ? ({ [key]: text } as Record<K, string>) : ({} as Record<K, string>);
};

/** Campos de ExtraSavingsSettingsDto. */
export function extraSavingsSettingsPayload(form: {
    enabled?: unknown; depositsPaused?: unknown; minDeposit?: unknown; lastDepositMonth?: unknown;
    targetExtraPercent?: unknown; targetAgasajoPercent?: unknown;
}) {
    return {
        enabled: form.enabled === true,
        depositsPaused: form.depositsPaused === true,
        minDeposit: Number(form.minDeposit),
        lastDepositMonth: Math.trunc(Number(form.lastDepositMonth)),
        targetExtraPercent: Number(form.targetExtraPercent),
        targetAgasajoPercent: Number(form.targetAgasajoPercent),
    };
}

/** Campos de RegisterExtraSavingsDepositDto. */
export function extraSavingsDepositPayload(form: {
    userId?: unknown; amount?: unknown; paidAt?: unknown; transactionId?: unknown; bankName?: unknown; notes?: unknown;
    intakeId?: unknown; receiptDate?: unknown;
}) {
    return {
        userId: trimmed(form.userId),
        amount: Number(form.amount),
        ...optional('paidAt', form.paidAt),
        ...optional('transactionId', form.transactionId),
        ...optional('bankName', form.bankName),
        ...optional('notes', form.notes),
        ...optional('intakeId', form.intakeId),
        ...optional('receiptDate', form.receiptDate),
    };
}

/** Campos de RegisterVoluntarySavingsDto: ahorro voluntario de diciembre desde Revisar Pagos. */
export function voluntarySavingsPayload(form: {
    userId?: unknown; amount?: unknown; paidAt?: unknown; transactionId?: unknown; bankName?: unknown;
    intakeId?: unknown; receiptDate?: unknown;
}) {
    return {
        userId: trimmed(form.userId),
        amount: Number(form.amount),
        paidAt: trimmed(form.paidAt),
        ...optional('transactionId', form.transactionId),
        ...optional('bankName', form.bankName),
        ...optional('intakeId', form.intakeId),
        ...optional('receiptDate', form.receiptDate),
    };
}

/**
 * Campos de PayLiquidityWithSavingsDto: pagar egresos no oficiales con el ahorro de cuota de un
 * socio (Detalle de Capital, docs/pago-de-egreso-con-ahorro.md). Sin monto se paga todo lo pendiente.
 */
export function liquiditySavingsPaymentPayload(form: { movementIds?: unknown; userId?: unknown; amount?: unknown }) {
    const ids = Array.isArray(form.movementIds) ? form.movementIds.filter((id): id is string => typeof id === 'string') : [];
    const amount = Number(form.amount);
    return {
        movementIds: ids,
        userId: trimmed(form.userId),
        ...(Number.isFinite(amount) && amount > 0 ? { amount } : {}),
    };
}

/** Campos de RequestExtraSavingsWithdrawalDto (el socio sale del JWT). */
export function withdrawalRequestPayload(form: { amount?: unknown; reason?: unknown }) {
    return { amount: Number(form.amount), ...optional('reason', form.reason) };
}

export type WithdrawalAction = 'approve' | 'reject' | 'deliver' | 'cancel';

/** Cada acción sobre un retiro manda solo los campos de su DTO. */
export function withdrawalActionPayload(action: WithdrawalAction, form: Record<string, unknown>) {
    if (action === 'approve') {
        const amount = Number(form.amount);
        return { ...(Number.isFinite(amount) && amount > 0 ? { amount } : {}), ...optional('note', form.note) };
    }
    if (action === 'reject') return { reason: trimmed(form.reason) };
    if (action === 'deliver') {
        const method = ['cash', 'transfer', 'other'].includes(String(form.method)) ? String(form.method) : 'cash';
        return {
            amount: Number(form.amount),
            method,
            ...optional('reference', form.reference),
            ...optional('idempotencyKey', form.idempotencyKey),
            ...optional('deliveredAt', form.deliveredAt),
        };
    }
    return {};
}

/** Campos de RegisterExternalSaleDto. */
export function externalSalePayload(form: { amount?: unknown; soldAt?: unknown; buyerNote?: unknown; reference?: unknown; idempotencyKey?: unknown }) {
    return {
        amount: Number(form.amount),
        ...optional('soldAt', form.soldAt),
        ...optional('buyerNote', form.buyerNote),
        ...optional('reference', form.reference),
        ...optional('idempotencyKey', form.idempotencyKey),
    };
}

/** SOMA como socio ahorrador: solo el responsable (cualquier persona registrada). */
export function somaMemberPayload(form: { responsibleId?: unknown }) {
    return { responsibleId: String(form.responsibleId ?? '') };
}

/** Parentesco entre dos personas (docs/familias-y-avales.md). */
export function relationshipPayload(form: { personId?: unknown; relativeId?: unknown; role?: unknown; inverseRole?: unknown }) {
    return {
        personId: String(form.personId ?? ''),
        relativeId: String(form.relativeId ?? ''),
        role: String(form.role ?? ''),
        inverseRole: String(form.inverseRole ?? ''),
    };
}

/** Aval de un socio; null lo quita. */
export function guarantorPayload(form: { guarantorId?: unknown }) {
    return { guarantorId: form.guarantorId ? String(form.guarantorId) : null };
}

export function guarantorChargePayload(form: { preview?: unknown }) {
    return { preview: form.preview === true };
}

/** Varios parentescos juntos (SaveRelationshipsBatchDto). */
export function relationshipsBatchPayload(form: { items?: unknown }) {
    const items = Array.isArray(form.items) ? form.items : [];
    return { items: items.slice(0, 10).map((item) => relationshipPayload((item ?? {}) as Record<string, unknown>)) };
}

/** Campos de SetAdminFeePayoutDto (pago de la gestión al administrador). */
export function adminFeePayoutConfigBody(form: { enabled?: unknown; recipientUserId?: unknown; since?: unknown }) {
    const recipient = typeof form.recipientUserId === 'string' && form.recipientUserId ? form.recipientUserId : null;
    const since = typeof form.since === 'string' && form.since ? form.since : null;
    return { enabled: form.enabled === true, recipientUserId: recipient, since };
}

/** Nombre de una cuenta adicional (ExtraAccountNameDto); vacío = su número. */
export function extraAccountNamePayload(form: { name?: unknown }) {
    return { name: typeof form.name === 'string' ? form.name.trim().slice(0, 40) : '' };
}

/** «Pagar con ahorro» (PayWithSavingsDto): quién paga, qué cargos y si es solo vista previa. */
export function payWithSavingsPayload(form: { sourceUserId?: unknown; chargeIds?: unknown; preview?: unknown }) {
    const chargeIds = Array.isArray(form.chargeIds) ? form.chargeIds.filter((id): id is string => typeof id === 'string') : [];
    return { sourceUserId: String(form.sourceUserId ?? ''), chargeIds, preview: form.preview === true };
}
