import { IsString, IsUUID, Matches, MinLength } from 'class-validator';

export class LoginDto {
    @IsString()
    identifier: string;

    @IsString()
    @MinLength(1)
    password: string;
}

/** Segundo paso del ingreso del administrador (código de WhatsApp). */
export class AdminLoginVerifyDto {
    @IsUUID()
    challengeId: string;

    @Matches(/^\d{6}$/)
    code: string;
}
