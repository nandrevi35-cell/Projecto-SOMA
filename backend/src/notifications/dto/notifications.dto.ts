import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsOptional, IsString, ValidateNested } from 'class-validator';

export class NotificationRecipientDto {
    @IsString()
    userId: string;

    @IsString()
    name: string;

    @IsString()
    phone: string;

    @IsString()
    message: string;

    @IsIn(['payment_reminder', 'fine_notice', 'custom', 'consolidated'])
    category: 'payment_reminder' | 'fine_notice' | 'custom' | 'consolidated';

    @IsOptional()
    @IsString()
    period?: string;
}

export class SendNotificationsDto {
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => NotificationRecipientDto)
    recipients: NotificationRecipientDto[];

    @IsOptional()
    @IsBoolean()
    dryRun?: boolean;
}

export class RunAutomationDto {
    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    userIds?: string[];

    @IsOptional()
    @IsBoolean()
    clearTodayDuplicates?: boolean;
}

export class PreviewAutomationDto {
    @IsArray()
    @IsString({ each: true })
    userIds: string[];

    @IsOptional()
    @IsBoolean()
    ignoreDedup?: boolean;
}
