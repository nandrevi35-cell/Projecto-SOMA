import { IsArray, IsIn, IsISO8601, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';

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

    @IsNumber()
    @Min(1)
    termMonths: number;

    @IsOptional()
    @IsString()
    notes?: string;
}

export class UpdateLoanStatusDto {
    @IsIn(['approved', 'active', 'rejected', 'paid'])
    status: 'approved' | 'active' | 'rejected' | 'paid';
}

export class RestructureLoanDto {
    @IsNumber()
    @Min(1)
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
