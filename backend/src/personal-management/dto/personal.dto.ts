import { IsDateString, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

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
    @IsNumber() @Min(1) @IsOptional() dayOfMonth?: number;
    @IsNumber() @Min(0) @IsOptional() dayOfWeek?: number;
    @IsString() @IsNotEmpty() @MaxLength(255) description!: string;
    @IsOptional() @IsString() categoryId?: string;
    @IsOptional() @IsDateString() endOn?: string;
}

export class CreateObligationDto {
    @IsIn(['income', 'expense']) kind!: 'income' | 'expense';
    @IsIn(['one_time', 'weekly', 'monthly', 'yearly']) frequency!: 'one_time' | 'weekly' | 'monthly' | 'yearly';
    @IsNumber() @Min(0.01) amount!: number;
    @IsDateString() dueOn!: string;
    @IsNumber() @Min(1) @IsOptional() dayOfMonth?: number;
    @IsNumber() @Min(0) @IsOptional() dayOfWeek?: number;
    @IsString() @IsNotEmpty() @MaxLength(255) description!: string;
    @IsOptional() @IsString() categoryId?: string;
}

export class PostponeObligationDto {
    @IsNumber() @Min(1) days!: number;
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
}
