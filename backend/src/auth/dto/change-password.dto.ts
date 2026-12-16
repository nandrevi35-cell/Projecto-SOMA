import { IsString, Length, MaxLength, MinLength } from 'class-validator';

/** POST /auth/change-password (docs/activacion-de-cuentas.md). */
export class ChangePasswordDto {
    @IsString()
    @Length(10, 10)
    cedula: string;

    @IsString()
    @MinLength(1)
    @MaxLength(200)
    currentPassword: string;

    @IsString()
    @MinLength(8)
    @MaxLength(200)
    newPassword: string;
}
