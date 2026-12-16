import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class BulkChargeItemDto {
    @IsUUID()
    group_id: string;

    @IsUUID()
    user_id: string;

    @IsString()
    type: string;

    @IsNumber()
    @Min(0)
    amount: number;

    @IsString()
    period: string;

    @IsOptional()
    @IsISO8601()
    due_date?: string;
}

export class CreateBulkChargesDto {
    @IsArray()
    @ArrayMinSize(1)
    @ValidateNested({ each: true })
    @Type(() => BulkChargeItemDto)
    charges: BulkChargeItemDto[];
}

export class BatchPayChargeItemDto {
    @IsUUID()
    id: string;

    @IsNumber()
    @Min(0.01)
    amount: number;

    @IsOptional()
    @IsNumber()
    @Min(0)
    fine?: number;
}

export class BatchPayDto {
    @IsArray()
    @ArrayMinSize(1)
    @ValidateNested({ each: true })
    @Type(() => BatchPayChargeItemDto)
    charges: BatchPayChargeItemDto[];

    // Ya no se guarda la imagen del comprobante (ver "Perf: Complete removal of
    // voucher images and OCR data storage") -- el frontend siempre envía null acá,
    // así que debe ser opcional/nullable o el ValidationPipe global rechaza toda la
    // request antes de llegar al controlador (sin loguear nada, ver CLAUDE.md).
    @IsOptional()
    @IsString()
    voucherUrl?: string | null;

    @IsString()
    notes: string;

    @IsISO8601()
    paidAt: string;

    @IsOptional()
    @IsString()
    transactionId?: string;

    // Fecha impresa dentro del comprobante (ya normalizada a ISO por receipt-parser.ts),
    // distinta de paidAt (el momento en que el admin confirma el pago).
    @IsOptional()
    @IsISO8601()
    receiptDate?: string;

    @IsOptional()
    @IsString()
    originName?: string;

    @IsOptional()
    @IsString()
    originAccount?: string;

    @IsOptional()
    @IsString()
    destinationName?: string;

    @IsOptional()
    @IsString()
    destinationAccount?: string;

    @IsOptional()
    @IsString()
    bankName?: string;

    @IsOptional()
    @IsString()
    rawText?: string;

    @IsOptional()
    @IsUUID()
    groupId?: string;

    // Presente solo cuando el pago viene de un comprobante de WhatsApp ya detectado y
    // matcheado por el sistema automático (ver ReceiptReviewService.getPendingForMember) --
    // permite marcar ese intake como resuelto y clasificar el voucher como whatsapp_auto
    // en vez del manual/admin_manual por defecto.
    @IsOptional()
    @IsUUID()
    intakeId?: string;

    // Pago registrado a mano: avisar al socio por WhatsApp (lo que pagó y lo que le falta).
    @IsOptional()
    @IsBoolean()
    notifyMember?: boolean;
}

export class DeleteVoucherReasonDto {
    @IsOptional()
    @IsString()
    reason?: string;
}

export class SettleMemberSavingsDto {
    @IsOptional()
    @IsISO8601()
    asOfDate?: string;

    @IsOptional()
    @IsArray()
    @IsUUID('4', { each: true })
    chargeIds?: string[];

    // Vínculo libre (Nivel 2): si se pasa, define exactamente qué socios del grupo
    // participan como fuente/destino de la liquidación en vez del default (familia de
    // user_id vía family_head_id).
    @IsOptional()
    @IsArray()
    @IsUUID('4', { each: true })
    linkedUserIds?: string[];
}

/** «Pagar con ahorro» desde el panel de pago (docs/pagar-con-ahorro.md). */
export class PayWithSavingsDto {
    /** Socio cuyo ahorro de cuota paga (puede ser el mismo socio). */
    @IsUUID('4')
    sourceUserId!: string;

    /** Cargos del socio a pagar, en el orden en que se pagan. */
    @IsArray()
    @ArrayMinSize(1)
    @IsUUID('4', { each: true })
    chargeIds!: string[];

    /** true = solo calcula lo que pasaría, no mueve nada. */
    @IsOptional()
    @IsBoolean()
    preview?: boolean;
}

export class DeletePendingFeesDto {
    @IsArray()
    @ArrayMinSize(1)
    @IsUUID('4', { each: true })
    chargeIds: string[];

    @IsOptional()
    @IsISO8601()
    asOfDate?: string;
}

export class UpdateDueDateByPeriodDto {
    @IsISO8601()
    due_date: string;

    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    types?: string[];
}

export class CreateInterestSimulationAdjustmentDto {
    @IsIn(['collected', 'planned'])
    target: 'collected' | 'planned';

    @IsNumber({ maxDecimalPlaces: 2 })
    amount: number;

    @IsString()
    description: string;

    @IsISO8601()
    effectiveDate: string;
}

export class SetCloseoutAgasajoDto {
    @IsIn(['none', 'all', 'selected'])
    mode: 'none' | 'all' | 'selected';

    @IsArray()
    @IsUUID('4', { each: true })
    userIds: string[];
}

export class CloseoutRewardWinnerDto {
    @IsUUID()
    userId: string;

    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    percent?: number;

    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    amount?: number;
}

/** Premios del cierre 2027+ (docs/ahorro-extra.md §2.9). */
export class SetCloseoutRewardsDto {
    @IsIn(['proportional', 'equal', 'manual_percent', 'manual_amount'])
    mode: 'proportional' | 'equal' | 'manual_percent' | 'manual_amount';

    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => CloseoutRewardWinnerDto)
    winners: CloseoutRewardWinnerDto[];
}

export class CloseoutCoverageItemDto {
    @IsString()
    @MaxLength(60)
    key: string;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    amount: number;
}

/** Cuánto cubre el Fondo SOMA de cada préstamo o actividad que no volvió (§2.7). */
export class SetCloseoutCoverageDto {
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => CloseoutCoverageItemDto)
    coverage: CloseoutCoverageItemDto[];
}

export class RecordCloseoutPayoutDto {
    @IsUUID('4')
    userId: string;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    amount: number;

    @IsISO8601()
    paidAt: string;

    @IsIn(['cash', 'transfer', 'other'])
    method: 'cash' | 'transfer' | 'other';

    @IsString()
    reference: string;

    @IsUUID('4')
    idempotencyKey: string;

    @IsOptional()
    @IsUUID('4')
    proofId?: string;

    @IsBoolean()
    debtReviewed: boolean;

    /** Solo para la vista previa del aviso: ¿irá con comprobante adjunto? */
    @IsOptional()
    @IsBoolean()
    hasProof?: boolean;
}

/** Descontar del fondo del cierre para pagar valores pendientes (docs/fondo-del-cierre.md). */
export class CloseoutFundDebitDto {
    @IsUUID('4')
    userId: string;

    @IsOptional()
    @IsUUID('4')
    beneficiaryUserId?: string;

    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(200)
    @IsUUID('4', { each: true })
    chargeIds: string[];

    @IsOptional()
    @IsBoolean()
    preview?: boolean;

    @IsUUID('4')
    idempotencyKey: string;
}

export class UploadCloseoutProofDto {
    @IsUUID('4')
    userId: string;

    @IsString()
    @MaxLength(180)
    fileName: string;

    @IsIn(['image/jpeg', 'image/png', 'application/pdf'])
    mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';

    @IsString()
    @MaxLength(7000000)
    contentBase64: string;
}

export class ReverseCloseoutPayoutDto {
    @IsString()
    reason: string;

    @IsBoolean()
    cashRestored: boolean;
}

/** Meses fallados que llevan a "para suspender" (0 = sin control). */
export class SetFailedMonthsLimitDto {
    @IsInt()
    @Min(0)
    @Max(12)
    limit: number;
}

/** Tarjeta «Multas al Fondo SOMA» (docs/multas-al-fondo-soma.md). */
export class SetSomaFinesDto {
    @IsBoolean()
    enabled: boolean;
}

/** Tarjeta «Pago de gestión al administrador» (docs/pago-de-gestion.md). */
export class SetAdminFeePayoutDto {
    @IsBoolean()
    enabled: boolean;

    @IsOptional()
    @IsUUID()
    recipientUserId?: string | null;

    @IsOptional()
    @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
    since?: string | null;
}

export class ReverseAdminFeePayoutDto {
    @IsString()
    @MinLength(5)
    @MaxLength(500)
    reason: string;
}

/** Ahorro voluntario de diciembre desde Revisar Pagos (docs/ahorro-voluntario-diciembre.md). */
export class RegisterVoluntarySavingsDto {
    @IsUUID()
    userId: string;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    amount: number;

    @IsISO8601()
    paidAt: string;

    @IsOptional()
    @IsString()
    @MaxLength(100)
    transactionId?: string;

    @IsOptional()
    @IsString()
    @MaxLength(100)
    bankName?: string;

    @IsOptional()
    @IsUUID()
    intakeId?: string;

    @IsOptional()
    @IsString()
    @MaxLength(20)
    receiptDate?: string;
}
