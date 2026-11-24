import { IsArray, IsIn, IsISO8601, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateLoanDto {
    @IsUUID()
    groupId: string;

    @IsUUID()
    userId: string;

    @IsNumber()
    @Min(0.01)
    amount: number;

    @IsNumber()
    @Min(0)
    interestRate: number;

    @IsInt()
    @Min(1)
    @Max(120)
    termMonths: number;

    @IsOptional()
    @IsString()
    notes?: string;

    // LoanRequestModal.tsx siempre lo manda (currentTime.toISOString(), para que el
    // cronograma de cuotas respete el Reloj Global simulado) -- faltaba declararlo acá,
    // así que el ValidationPipe global (whitelist+forbidNonWhitelisted) rechazaba TODA
    // solicitud de préstamo con "property simulatedDate should not exist" antes de que
    // LoansService.createLoan (que sí lo soporta) llegara siquiera a ejecutarse.
    @IsOptional()
    @IsISO8601()
    simulatedDate?: string;
}

export class UpdateLoanStatusDto {
    @IsIn(['approved', 'active', 'rejected', 'paid'])
    status: 'approved' | 'active' | 'rejected' | 'paid';
}

export class RestructureLoanDto {
    @IsInt()
    @Min(1)
    @Max(120)
    newTermMonths: number;
}

export class WaiveInterestDto {
    @IsOptional()
    @IsArray()
    @IsUUID('4', { each: true })
    chargeIds?: string[];
}

export class ConsolidateLoanCapitalDto {
    @IsOptional()
    @IsISO8601()
    asOfDate?: string;
}

export class NotifyLoanPlansThisMonthDto {
    // Opcional: acota el envío a un solo grupo. Omitido, notifica los préstamos de este
    // mes de todos los grupos.
    @IsOptional()
    @IsUUID()
    groupId?: string;
}

// ── Solicitudes de préstamo (loan-requests.controller.ts) ──────────────────────────────
// Campos exactos que mandan los proxies del frontend (frontend/src/lib/apiPayloads.ts):
// el ValidationPipe rechaza la petición entera si llega uno no declarado.

export class CreateLoanRequestDto {
    @IsUUID()
    groupId: string;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(1)
    amount: number;

    // Las cuotas empiezan el mes siguiente y no pasan de diciembre: nunca más de 11.
    @IsInt()
    @Min(1)
    @Max(12)
    termMonths: number;

    @IsOptional()
    @IsString()
    @MaxLength(500)
    reason?: string;
}

export class ApproveLoanRequestDto {
    // Omitidos, el préstamo se crea con lo que pidió el socio.
    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(1)
    amount?: number;

    @IsOptional()
    @IsInt()
    @Min(1)
    @Max(12)
    termMonths?: number;

    @IsOptional()
    @IsString()
    @MaxLength(500)
    note?: string;
}

export class RejectLoanRequestDto {
    @IsString()
    @MinLength(3)
    @MaxLength(500)
    reason: string;
}
