import { IsOptional, IsString, MaxLength } from 'class-validator';

export class DismissIntakeDto {
    @IsOptional()
    @IsString()
    @MaxLength(255)
    reason?: string;
}
