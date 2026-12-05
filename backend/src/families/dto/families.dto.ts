import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';

export class SaveRelationshipDto {
    @IsUUID()
    personId: string;

    @IsUUID()
    relativeId: string;

    /** Lo que personId es de relativeId («madre»). */
    @IsString()
    @MaxLength(30)
    role: string;

    /** Lo que relativeId es de personId («hijo»). */
    @IsString()
    @MaxLength(30)
    inverseRole: string;
}

export class SetGuarantorDto {
    /** null quita el aval. */
    @ValidateIf((_, value) => value !== null)
    @IsUUID()
    guarantorId: string | null;
}

export class GuarantorChargeDto {
    @IsOptional()
    @IsBoolean()
    preview?: boolean;
}
