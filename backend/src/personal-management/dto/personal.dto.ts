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
