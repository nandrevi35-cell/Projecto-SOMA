export interface AnnualPolicy {
  thresholdPercent: number;
  bonusPercent: number;
  suspensionRetentionPercent: number;
}

export const DEFAULT_ANNUAL_POLICY: AnnualPolicy = {
  thresholdPercent: 65,
  bonusPercent: 10,
  suspensionRetentionPercent: 50,
};

export function annualPolicy(
  value?: Partial<AnnualPolicy> | null,
): AnnualPolicy {
  return { ...DEFAULT_ANNUAL_POLICY, ...value };
}
