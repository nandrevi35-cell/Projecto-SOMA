import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsISO8601, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, Min, ValidateNested } from 'class-validator';

export class ActivityAssignmentDto {
    @IsUUID()
    memberId: string;

    @IsNumber()
    @Min(0)
    quantity: number;

    @IsNumber()
    @Min(0)
    pricePerUnit: number;
}

export class CreateExtraActivityDto {
    @IsUUID()
    groupId: string;

    @IsString()
    name: string;

    @IsString()
    unitLabel: string;

    @IsInt()
    @Min(1)
    @Max(120)
    termMonths: number;

    @IsInt()
    @Min(1)
    @Max(31)
    paymentDeadlineDay: number;

    @IsNumber()
    @Min(0)
    investmentCost: number;

    @IsArray()
    @ArrayMinSize(1)
    @ValidateNested({ each: true })
    @Type(() => ActivityAssignmentDto)
    assignments: ActivityAssignmentDto[];

    @IsOptional()
    @IsISO8601()
    simulatedDate?: string;
}

export class UpdateExtraActivityDto extends CreateExtraActivityDto { }
