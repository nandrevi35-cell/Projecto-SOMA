export interface AnnualPolicy {
  thresholdPercent: number;
  bonusPercent: number;
  suspensionRetentionPercent: number;
  /**
   * % del interés del año que se separa como fondo de premios por buen desempeño
   * (docs/ahorro-extra.md §2.9). Solo grupos 2027+; ausente = 0 (sin premios).
   */
  rewardPercent?: number;
}

/** Tope del porcentaje de premios: la mayor parte del interés debe volver a quienes lo ganaron. */
export const MAX_REWARD_PERCENT = 50;

/**
 * Normas tal como se guardan y se muestran: los grupos sin bolsas de capital no llevan premios
 * (la clave se descarta); los que las usan siempre la traen (0 si no se fijó).
 */
export function policyForCycle(value: Partial<AnnualPolicy> | null | undefined, capitalBooks: boolean): AnnualPolicy {
  const { rewardPercent, ...rest } = annualPolicy(value);
  if (!capitalBooks) return rest;
  return { ...rest, rewardPercent: Number(rewardPercent ?? 0) };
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
