import { IsEmail, IsOptional, IsString, Length, MinLength } from 'class-validator';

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

    @IsString()
    telefono: string;

    @IsEmail()
    email: string;

    @IsString()
    @MinLength(6)
    password: string;
}
