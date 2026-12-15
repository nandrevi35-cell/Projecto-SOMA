import { ArrayMinSize, IsArray, IsBoolean, IsIn, IsISO8601, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, Min, Matches, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class CreateGroupDto {
    @IsString()
    name: string;

    @IsInt()
    @Min(2000)
    @Max(2100)
    cycleYear: number;

    @IsArray()
    @IsUUID('all', { each: true })
    members: string[];

    @IsOptional()
    @IsString()
    icon?: string;
}

export class AddMembersDto {
    @IsArray()
    @ArrayMinSize(1)
    @IsUUID('all', { each: true })
    members: string[];
}

export class AssignFamilyHeadDto {
    @IsOptional()
    @IsUUID()
    headId: string | null;
}

export class SetSomaMemberDto {
    @IsUUID()
    responsibleId: string;
}

export class SetNotificationModeDto {
    @IsIn(['own', 'head_only', 'both'])
    mode: 'own' | 'head_only' | 'both';
}

export class SetGroupAdminDto {
    @IsBoolean()
    isGroupAdmin: boolean;
}

export class SetMemberSuspensionDto {
    @IsBoolean()
    suspended: boolean;

    @IsOptional()
    @IsString()
    reason?: string;
}

export class GenerateFeesDto {
    @IsNumber()
    year: number;

    @IsArray()
    @IsString({ each: true })
    months: string[];

    @IsArray()
    @IsUUID('all', { each: true })
    members: string[];

    @IsNumber()
    @Min(0)
    baseAmount: number;

    @IsNumber()
    @Min(0)
    adminFee: number;

    @IsNumber()
    @Min(0)
    agasajoAmount: number;

    @IsNumber()
    dueDateDay: number;
}

export class AddLiquidityMovementDto {
    @IsIn(['in', 'out'])
    type: 'in' | 'out';

    @IsNumber()
    @Min(0.01)
    amount: number;

    @IsString()
    description: string;

    @IsString()
    period: string;

    @IsOptional()
    @IsISO8601()
    date?: string;
}

export class PayLiquidityMovementDto {
    @IsNumber()
    @Min(0.01)
    amount: number;
}

/** Un pago sobre el total de varios egresos (Detalle de Capital → una persona). */
export class PayLiquidityMovementsDto {
    @IsArray()
    @ArrayMinSize(1)
    @IsUUID('all', { each: true })
    movementIds: string[];

    /** Sin monto se paga todo lo pendiente de esos egresos. */
    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    amount?: number;
}

export class GenerateConfiguredFeesDto {
    @IsArray()
    @ArrayMinSize(1)
    @IsUUID('all', { each: true })
    memberIds: string[];

    @IsArray()
    @ArrayMinSize(1)
    @IsString({ each: true })
    months: string[];
}

export class ReceiptAutomationDto {
    @IsOptional()
    @IsString()
    @MaxLength(160)
    destinationName?: string;

    @IsOptional()
    @IsString()
    @Matches(/^(?:[0-9]{4,30})?$/)
    destinationAccount?: string;

    @IsBoolean()
    enabled: boolean;

    @IsInt()
    @Min(1)
    @Max(500)
    dailyCap: number;

    // Monto máximo que un comprobante puede registrar solo; null = sin tope.
    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(1)
    @Max(100000)
    maxAmount?: number | null;
}

/** Un cargo copiado de los demás socios para uno que entra tarde (tipo + mes). */
export class MemberChargeItemDto {
    @IsIn(['fee', 'adminFee', 'agasajo'])
    type: string;

    @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
    period: string;
}

export class AssignMemberChargesDto {
    @IsArray()
    @ArrayMinSize(1)
    @ValidateNested({ each: true })
    @Type(() => MemberChargeItemDto)
    items: MemberChargeItemDto[];
}

/** Un socio y los conceptos que le tocan en «Crear valores del año». */
export class CycleChargeMemberDto {
    @IsUUID()
    userId: string;

    @IsArray()
    @IsIn(['fee', 'adminFee', 'agasajo'], { each: true })
    types: ('fee' | 'adminFee' | 'agasajo')[];
}

export class CreateCycleChargesDto {
    @IsArray()
    @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { each: true })
    feeMonths: string[];

    @IsArray()
    @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { each: true })
    adminFeeMonths: string[];

    @IsBoolean()
    agasajo: boolean;

    @IsArray()
    @ArrayMinSize(1)
    @ValidateNested({ each: true })
    @Type(() => CycleChargeMemberDto)
    members: CycleChargeMemberDto[];
}

export class SetGroupWelcomeDto {
    @IsBoolean()
    enabled: boolean;
}

export class SetWelcomeDocumentDto {
    @IsString()
    @MaxLength(180)
    fileName: string;

    @IsString()
    @MaxLength(7000000)
    contentBase64: string;
}

/** Pago de egresos con el ahorro de cuota de un socio (docs/pago-de-egreso-con-ahorro.md). */
export class PayLiquidityWithSavingsDto {
    @IsArray()
    @ArrayMinSize(1)
    @IsUUID('all', { each: true })
    movementIds: string[];

    /** Socio que paga con su ahorro. */
    @IsUUID()
    userId: string;

    /** Sin monto se paga todo lo pendiente de esos egresos. */
    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    amount?: number;
}

/** Nombre de una cuenta adicional («Mateo» → «Cuenta Mateo»); vacío = su número (docs/cuenta-adicional.md). */
export class ExtraAccountNameDto {
    @IsOptional()
    @IsString()
    @MaxLength(40)
    name?: string;
}
