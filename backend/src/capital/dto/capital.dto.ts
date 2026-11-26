import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsISO8601, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

// Cada propiedad lleva un decorador de class-validator: el ValidationPipe global rechaza
// cualquier campo no declarado (forbidNonWhitelisted). El frontend arma estos cuerpos con
// campos exactos en lib/apiPayloads.ts.

export class ExtraSavingsSettingsDto {
    @IsBoolean()
    enabled: boolean;

    @IsBoolean()
    depositsPaused: boolean;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(1)
    @Max(100000)
    minDeposit: number;

    @IsInt()
    @Min(1)
    @Max(12)
    lastDepositMonth: number;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(100)
    targetExtraPercent: number;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @Max(100)
    targetAgasajoPercent: number;
}

export class FundingPreviewQueryDto {
    @Type(() => Number)
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    amount: number;
}

export class RegisterExtraSavingsDepositDto {
    @IsUUID()
    userId: string;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    amount: number;

    @IsOptional()
    @IsISO8601()
    paidAt?: string;

    @IsOptional()
    @IsString()
    @MaxLength(100)
    transactionId?: string;

    @IsOptional()
    @IsString()
    @MaxLength(100)
    bankName?: string;

    @IsOptional()
    @IsString()
    @MaxLength(500)
    notes?: string;

    // "Pasar a ahorro extra" desde Revisar Pagos: el comprobante de WhatsApp que se resuelve.
    @IsOptional()
    @IsUUID()
    intakeId?: string;

    @IsOptional()
    @IsString()
    @MaxLength(20)
    receiptDate?: string;
}

export class RequestExtraSavingsWithdrawalDto {
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    amount: number;

    @IsOptional()
    @IsString()
    @MaxLength(500)
    reason?: string;
}

export class ApproveExtraSavingsWithdrawalDto {
    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    amount?: number;

    @IsOptional()
    @IsString()
    @MaxLength(500)
    note?: string;
}

export class RejectExtraSavingsWithdrawalDto {
    @IsString()
    @MaxLength(500)
    reason: string;
}

export class DeliverExtraSavingsWithdrawalDto {
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    amount: number;

    @IsIn(['cash', 'transfer', 'other'])
    method: 'cash' | 'transfer' | 'other';

    @IsOptional()
    @IsString()
    @MaxLength(200)
    reference?: string;

    @IsOptional()
    @IsString()
    @MaxLength(100)
    idempotencyKey?: string;

    @IsOptional()
    @IsISO8601()
    deliveredAt?: string;
}

export class RegisterExternalSaleDto {
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    amount: number;

    @IsOptional()
    @IsISO8601()
    soldAt?: string;

    @IsOptional()
    @IsString()
    @MaxLength(300)
    buyerNote?: string;

    @IsOptional()
    @IsString()
    @MaxLength(200)
    reference?: string;

    @IsOptional()
    @IsString()
    @MaxLength(100)
    idempotencyKey?: string;
}

export class ReverseExternalSaleDto {
    @IsString()
    @MaxLength(300)
    reason: string;
}
