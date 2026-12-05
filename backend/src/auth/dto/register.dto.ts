import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MinLength } from 'class-validator';

export class RegisterDto {
    @IsString()
    first_name: string;

    @IsOptional()
    @IsString()
    middle_name?: string;

    @IsString()
    last_name: string;

    @IsOptional()
    @IsString()
    second_last_name?: string;

    @IsString()
    @Length(10, 10)
    cedula: string;

    @IsOptional()
    @IsString()
    fechaNacimiento?: string;

    /** F o M (docs/familias-y-avales.md). */
    @IsOptional()
    @IsIn(['F', 'M'])
    sexo?: 'F' | 'M';

    // Mismo formato que exige el formulario. De este número depende reconocer de quién es
    // cada comprobante de WhatsApp (phone-resolution), así que no se acepta cualquier texto.
    @IsString()
    @Matches(/^09\d{8}$/, { message: 'El celular debe empezar con 09 y tener 10 dígitos.' })
    telefono: string;

    @IsEmail()
    email: string;

    @IsString()
    @MinLength(8)
    password: string;
}
