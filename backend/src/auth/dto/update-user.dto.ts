import { IsEmail, IsOptional, IsString, Length } from 'class-validator';

export class UpdateUserDto {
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

    @IsEmail()
    email: string;

    @IsString()
    telefono: string;

    @IsOptional()
    @IsString()
    fecha_nacimiento?: string;
}
