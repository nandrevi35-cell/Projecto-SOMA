import { IsString, Length, MinLength } from 'class-validator';

export class RecoverRequestDto {
    @IsString()
    @Length(10, 10)
    cedula: string;
}

export class RecoverVerifyDto {
    @IsString()
    @Length(10, 10)
    cedula: string;

    @IsString()
    @Length(6, 6)
    otp: string;

    @IsString()
    @MinLength(8)
    newPassword: string;
}
