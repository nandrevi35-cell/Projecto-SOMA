import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export const REVIEWED_CAUSES = [
  'document_quality',
  'unsupported_format',
  'identity_resolution',
  'allocation_rule',
  'configuration_limit',
  'system_failure',
  'not_a_payment',
  'duplicate',
  'other',
] as const;

export class ReviewDiagnosisDto {
  @IsIn(REVIEWED_CAUSES)
  cause: (typeof REVIEWED_CAUSES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
