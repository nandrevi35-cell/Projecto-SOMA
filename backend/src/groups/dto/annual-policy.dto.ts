import { IsNumber, Min, Max } from 'class-validator';

export class AnnualPolicyDto {
  @IsNumber()
  @Min(0)
  @Max(100)
  thresholdPercent!: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  bonusPercent!: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  suspensionRetentionPercent!: number;
}
