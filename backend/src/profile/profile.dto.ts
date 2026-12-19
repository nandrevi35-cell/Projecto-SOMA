import { IsIn, IsObject, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { PROFILE_FIELDS } from './profile-rules';

/** Lo que el socio cambia por sí mismo. Cada campo es opcional: solo se toca lo que llega. */
export class UpdateProfileDto {
    @IsOptional() @IsString() @MaxLength(60) nickname?: string | null;
    @IsOptional() @IsString() @MaxLength(30) avatar?: string | null;
    @IsOptional() @IsString() @MaxLength(255) email?: string;
}

export class StartPhoneChangeDto {
    @IsString() @MaxLength(20) phone: string;
}

export class VerifyPhoneChangeDto {
    @IsString() @MaxLength(40) changeId: string;
    @IsString() @Matches(/^\d{6}$/, { message: 'El código tiene 6 dígitos.' }) code: string;
}

export class CreateProfileRequestDto {
    @IsIn([...PROFILE_FIELDS]) field: string;
    @IsObject() value: Record<string, unknown>;
    @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class ResolveProfileRequestDto {
    @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class RequestAccountDeletionDto {
    @IsOptional() @IsString() @MaxLength(300) reason?: string;
}
