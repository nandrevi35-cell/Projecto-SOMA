import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsInt,
  Min,
  Max,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';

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

export class UpdateAutomationDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() dry_run?: boolean;
  @IsOptional() @IsBoolean() fine_notice_enabled?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(10) fine_notice_interval_days?: number;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(31, { each: true })
  payment_days?: number[];
}
