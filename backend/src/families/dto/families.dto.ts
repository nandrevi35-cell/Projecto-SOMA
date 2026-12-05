import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsOptional, IsString, IsUUID, MaxLength, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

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

/** Varios parentescos que se guardan juntos (p. ej. un hijo con sus dos padres). */
export class SaveRelationshipsBatchDto {
    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(10)
    @ValidateNested({ each: true })
    @Type(() => SaveRelationshipDto)
    items: SaveRelationshipDto[];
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
