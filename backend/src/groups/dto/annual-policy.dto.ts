import { IsNumber, IsOptional, Min, Max } from 'class-validator';
import { MAX_REWARD_PERCENT } from '../annual-policy';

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

  // Premios por buen desempeño (docs/ahorro-extra.md §2.9). Solo grupos 2027+.
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(MAX_REWARD_PERCENT)
  rewardPercent?: number;
}
