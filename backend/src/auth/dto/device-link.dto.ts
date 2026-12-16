import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

// Vincular la app (docs/vincular-cuenta.md). El celular inventa su `deviceId` una vez (UUID)
// y lo guarda; el secreto del vínculo lo genera el backend.

export class DeviceLinkStartDto {
    @IsString() @MinLength(1) @MaxLength(100)
    identifier: string;

    @IsString() @MinLength(1) @MaxLength(256)
    password: string;

    @IsUUID()
    deviceId: string;

    @IsOptional() @IsString() @MaxLength(100)
    deviceName?: string;
}

export class DeviceLinkVerifyDto {
    @IsUUID()
    challengeId: string;

    @IsString() @Matches(/^\d{6}$/)
    code: string;

    @IsUUID()
    deviceId: string;

    @IsOptional() @IsString() @MaxLength(100)
    deviceName?: string;
}

export class DeviceLinkUnlockDto {
    @IsUUID()
    linkId: string;

    @IsString() @MinLength(32) @MaxLength(128)
    secret: string;

    @IsIn(['password', 'biometric', 'pin'])
    method: 'password' | 'biometric' | 'pin';

    @IsOptional() @IsString() @Matches(/^\d{6}$/)
    pin?: string;
}

export class DeviceLoginDto {
    @IsUUID()
    linkId: string;

    @IsString() @MinLength(32) @MaxLength(128)
    secret: string;

    @IsOptional() @IsString() @Matches(/^\d{6}$/)
    pin?: string;
}

export class DeviceLinkRevokeDto {
    @IsUUID()
    linkId: string;

    @IsString() @MinLength(32) @MaxLength(128)
    secret: string;
}
