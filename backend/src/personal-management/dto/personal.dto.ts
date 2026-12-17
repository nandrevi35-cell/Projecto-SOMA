import { IsBoolean, IsDateString, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class CreateProfileDto {
    @IsNumber() openingBalance!: number;
    @IsDateString() openingBalanceDate!: string;
}

export class CreateTransactionDto {
    @IsIn(['income', 'expense']) kind!: 'income' | 'expense';
    @IsNumber() @Min(0.01) amount!: number;
    @IsDateString() occurredOn!: string;
    @IsString() @IsNotEmpty() @MaxLength(255) description!: string;
    @IsOptional() @IsString() categoryId?: string;
    @IsOptional() @IsString() @MaxLength(2000) notes?: string;
    /** Clave de la app para no duplicar un movimiento anotado sin internet si el envío se repite. */
    @IsOptional() @IsUUID() requestId?: string;
    /** De qué cuenta sale o a cuál entra (docs/efectivo.md). Sin decir nada, el banco. */
    @IsOptional() @IsIn(['bank', 'cash']) account?: 'bank' | 'cash';
}

/** Usar efectivo o dejar de usarlo, con cuánto efectivo empieza (docs/efectivo.md). */
export class SetCashDto {
    @IsBoolean() enabled!: boolean;
    @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) openingAmount?: number;
}

/** Retirar (banco → efectivo) o depositar (efectivo → banco). */
export class CashTransferDto {
    @IsIn(['withdraw', 'deposit']) direction!: 'withdraw' | 'deposit';
    @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) amount!: number;
    @IsDateString() occurredOn!: string;
    @IsOptional() @IsString() @MaxLength(255) description?: string;
    @IsOptional() @IsUUID() requestId?: string;
}

export class CreateCategoryDto {
    @IsIn(['income', 'expense']) kind!: 'income' | 'expense';
    @IsString() @IsNotEmpty() @MaxLength(80) name!: string;
    @IsOptional() @IsString() @MaxLength(20) color?: string;
}

export class LinkGroupDto {
    @IsString() @IsNotEmpty() groupId!: string;
}

export class CreateRecurrenceDto {
    @IsIn(['income', 'expense']) kind!: 'income' | 'expense';
    @IsIn(['weekly', 'monthly', 'yearly']) frequency!: 'weekly' | 'monthly' | 'yearly';
    @IsNumber() @Min(0.01) amount!: number;
    @IsDateString() startOn!: string;
    @IsInt() @Min(1) @Max(31) @IsOptional() dayOfMonth?: number;
    @IsInt() @Min(0) @Max(6) @IsOptional() dayOfWeek?: number;
    @IsString() @IsNotEmpty() @MaxLength(255) description!: string;
    @IsOptional() @IsString() categoryId?: string;
    @IsOptional() @IsDateString() endOn?: string;
}

export class CreateObligationDto {
    @IsIn(['income', 'expense']) kind!: 'income' | 'expense';
    @IsIn(['one_time', 'weekly', 'monthly', 'yearly']) frequency!: 'one_time' | 'weekly' | 'monthly' | 'yearly';
    @IsNumber() @Min(0.01) amount!: number;
    @IsDateString() dueOn!: string;
    @IsInt() @Min(1) @Max(31) @IsOptional() dayOfMonth?: number;
    @IsInt() @Min(0) @Max(6) @IsOptional() dayOfWeek?: number;
    @IsString() @IsNotEmpty() @MaxLength(255) description!: string;
    @IsOptional() @IsString() categoryId?: string;
}

export class PostponeObligationDto {
    @IsInt() @Min(1) @Max(365) days!: number;
}

export class ConfirmObligationDto {
    @IsDateString() dueOn!: string;
}

export class DeactivateObligationDto {
    @IsDateString() dueOn!: string;
}

export class CreatePersonalLoanDto {
    @IsString() @IsNotEmpty() @MaxLength(120) borrowerName!: string;
    @IsNumber() @Min(0.01) amount!: number;
    @IsDateString() lentOn!: string;
    @IsOptional() @IsDateString() reminderOn?: string;
    @IsOptional() @IsString() @MaxLength(255) description?: string;
}

export class CreatePersonalLoanPaymentDto {
    @IsNumber() @Min(0.01) amount!: number;
    @IsDateString() paidOn!: string;
    @IsOptional() @IsString() @MaxLength(2000) notes?: string;
    @IsOptional() @IsUUID() requestId?: string;
}

export class SetPersonalCategoryBudgetDto {
    @IsString() @IsNotEmpty() categoryId!: string;
    @IsString() @IsNotEmpty() period!: string;
    @IsNumber() @Min(0.01) amount!: number;
}

export class UpdateInterestSettingsDto {
    @IsOptional() @IsBoolean() enabled?: boolean;
    /** Tasa EFECTIVA anual del tarifario, como fracción: 0,0475 = 4,75 %. La nominal se deriva de ella. */
    @IsOptional() @IsNumber({ maxDecimalPlaces: 6 }) @Min(0.0001) @Max(0.5) effectiveRate?: number;
    /** Tasa nominal anual como fracción (alternativa: si falta la efectiva). 0,046496 = 4,6496 %. */
    @IsOptional() @IsNumber({ maxDecimalPlaces: 6 }) @Min(0.0001) @Max(0.5) annualRate?: number;
    @IsOptional() @IsIn([360, 365]) dayBasis?: 360 | 365;
    @IsOptional() @IsBoolean() includeGroupCapital?: boolean;
    @IsOptional() @IsDateString() startOn?: string;
    @IsOptional() @IsString() @MaxLength(80) accountLabel?: string;
}

export class ReconcileInterestDto {
    @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(1000000) bankAmount!: number;
}

export class HolidayDto {
    @IsDateString() date!: string;
    @IsString() @IsNotEmpty() @MaxLength(80) name!: string;
}

export class PersonalPlanDto {
    @IsIn(['income', 'expense']) kind!: 'income' | 'expense';
    @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(10_000_000) amount!: number;
    @IsDateString() plannedOn!: string;
    @IsString() @IsNotEmpty() @MaxLength(255) description!: string;
    @IsOptional() @IsString() categoryId?: string;
    @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

/** Monto y fecha REALES al cumplir; si faltan se usan el monto planificado y la fecha de hoy. */
export class CompletePersonalPlanDto {
    @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(10_000_000) amount?: number;
    @IsOptional() @IsDateString() occurredOn?: string;
    @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

/** Meta de ahorro: nombre, cuánto juntar y (opcional) para cuándo. */
export class PersonalGoalDto {
    @IsString() @IsNotEmpty() @MaxLength(80) name!: string;
    @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(10_000_000) targetAmount!: number;
    @IsOptional() @IsDateString() targetOn?: string;
}

/** Apartar (`deposit`) o sacar (`withdrawal`) dinero de una meta. No mueve el saldo real. */
export class PersonalGoalMovementDto {
    @IsIn(['deposit', 'withdrawal']) kind!: 'deposit' | 'withdrawal';
    @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(10_000_000) amount!: number;
    @IsOptional() @IsString() @MaxLength(255) note?: string;
}
