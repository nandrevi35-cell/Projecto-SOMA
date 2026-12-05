import { BadRequestException } from '@nestjs/common';

export type GroupConfig = Record<string, Record<string, unknown>>;

export function validateGroupConfig(config: GroupConfig): void {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new BadRequestException('Configuración de grupo inválida');
  }
  for (const key of ['fees', 'agasajo', 'loans', 'adminFee', 'extraActivity']) {
    const module = config[key];
    if (!module) continue;
    if (
      typeof module !== 'object' ||
      Array.isArray(module) ||
      typeof module.enabled !== 'boolean'
    ) {
      throw new BadRequestException(`Estado inválido del módulo ${key}`);
    }
    if (!module.enabled) continue;
    if (
      ['fees', 'adminFee'].includes(key) &&
      module.frequency &&
      module.frequency !== 'monthly'
    ) {
      throw new BadRequestException(
        'Los aportes del ciclo admiten periodicidad mensual',
      );
    }
    for (const field of [
      'amount',
      'interestRate',
      'maxAmount',
      'fineAmount',
      'finePercentage',
      'fineDailyPercentage',
      'fineInitialPercentage',
      'fineDailyPercentageStep',
    ]) {
      const value = module[field];
      if (
        value !== undefined &&
        value !== '' &&
        (!Number.isFinite(Number(value)) || Number(value) < 0)
      ) {
        throw new BadRequestException(`Valor inválido: ${key}.${field}`);
      }
    }
    if (
      ['fees', 'agasajo', 'adminFee'].includes(key) &&
      !(Number(module.amount) > 0)
    ) {
      throw new BadRequestException(
        `El monto de ${key} debe ser mayor que cero`,
      );
    }
    if (
      module.paymentDayOfMonth !== undefined &&
      module.paymentDayOfMonth !== '' &&
      (!Number.isInteger(Number(module.paymentDayOfMonth)) ||
        Number(module.paymentDayOfMonth) < 1 ||
        Number(module.paymentDayOfMonth) > 31)
    ) {
      throw new BadRequestException('El día de pago debe estar entre 1 y 31');
    }
    if (
      key === 'fees' &&
      module.skipDecember !== undefined &&
      ![true, false, 'true', 'false'].includes(module.skipDecember as never)
    ) {
      throw new BadRequestException('Valor inválido: fees.skipDecember');
    }
    if (
      key === 'agasajo' &&
      module.months !== undefined &&
      module.months !== '' &&
      (!Number.isInteger(Number(module.months)) ||
        Number(module.months) < 1 ||
        Number(module.months) > 12)
    ) {
      throw new BadRequestException(
        'El plazo de agasajo debe estar entre 1 y 12 meses',
      );
    }
    if (
      module.fineType &&
      (typeof module.fineType !== 'string' ||
        ![
          'none',
          'fixed',
          'percentage_fixed',
          'daily_simple',
          'step_cumulative',
        ].includes(module.fineType))
    ) {
      throw new BadRequestException('Tipo de multa inválido');
    }
  }
}

/**
 * "Sin cuota en diciembre" (`fees.skipDecember`): en diciembre se cierra el ciclo y
 * el ahorro se devuelve, así que pedir la cuota del 15 para entregarla días después
 * no tiene sentido. Sin el cargo no hay recordatorio ni multa; gestión, agasajo y
 * cuotas de préstamo siguen igual.
 */
export function skipsDecemberFee(config: GroupConfig | null | undefined): boolean {
  const flag = config?.fees?.skipDecember;
  return flag === true || flag === 'true';
}

export function groupDueDate(year: number, month0: number, day: number): Date {
  const lastDay = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month0, Math.min(day, lastDay) + 1, 5) - 1);
}

export function configuredGroupCharges(
  config: GroupConfig,
  cycleYear: number,
  memberIds: string[],
  months: string[],
) {
  validateGroupConfig(config);
  if (
    !months.length ||
    months.some(
      (month) => !new RegExp(`^${cycleYear}-(0[1-9]|1[0-2])$`).test(month),
    )
  ) {
    throw new BadRequestException(
      'Los cargos deben pertenecer al año del ciclo del grupo',
    );
  }
  const charges: {
    userId: string;
    type: string;
    amount: number;
    period: string;
    dueDate: Date;
  }[] = [];
  let skippedDecember = 0;
  for (const userId of new Set(memberIds)) {
    for (const period of new Set(months)) {
      const month0 = Number(period.slice(5)) - 1;
      for (const [key, type] of [
        ['fees', 'fee'],
        ['adminFee', 'adminFee'],
        ['agasajo', 'agasajo'],
      ]) {
        const module = config[key];
        if (!module?.enabled || (key === 'agasajo' && month0 !== 0)) continue;
        if (key === 'fees' && month0 === 11 && skipsDecemberFee(config)) {
          skippedDecember++;
          continue;
        }
        const dueMonth =
          key === 'agasajo' ? Number(module.months || 1) - 1 : month0;
        const dueDay = Number(
          module.paymentDayOfMonth ||
            (key === 'agasajo' ? config.fees?.paymentDayOfMonth : undefined) ||
            15,
        );
        charges.push({
          userId,
          type,
          amount: Number(module.amount),
          period,
          dueDate: groupDueDate(cycleYear, dueMonth, dueDay),
        });
      }
    }
  }
  if (!charges.length && skippedDecember)
    throw new BadRequestException(
      'Este grupo no cobra cuota en diciembre; no hay nada que generar',
    );
  if (!charges.length)
    throw new BadRequestException(
      'Activa y configura los aportes antes de generar cargos',
    );
  return charges;
}

/** Conceptos que se crean desde «Crear valores del año»: cuota, gestión y agasajo. */
export const CYCLE_CHARGE_TYPES = ['fee', 'adminFee', 'agasajo'] as const;
export type CycleChargeType = (typeof CYCLE_CHARGE_TYPES)[number];

const MODULE_OF: Record<CycleChargeType, string> = { fee: 'fees', adminFee: 'adminFee', agasajo: 'agasajo' };
const LABEL_OF: Record<CycleChargeType, string> = { fee: 'La cuota', adminFee: 'La gestión', agasajo: 'El agasajo' };

export interface CycleChargePlan {
  /** Meses de la cuota de ahorro (`YYYY-MM`). */
  feeMonths: string[];
  /** Meses de la gestión (`YYYY-MM`). */
  adminFeeMonths: string[];
  /** Un solo cargo de agasajo, guardado en enero y con vencimiento en su último mes. */
  agasajo: boolean;
  /** Qué conceptos le tocan a cada socio. */
  members: { userId: string; types: CycleChargeType[] }[];
}

/**
 * Cargos del plan de «Crear valores del año»: cada concepto con sus propios meses y cada socio
 * con sus propios conceptos. Monto y vencimiento salen SIEMPRE de la configuración del grupo
 * (igual que `configuredGroupCharges`), nunca del cliente. El agasajo es un único cargo con
 * período enero que vence el día de pago de su último mes (`agasajo.months`): se puede pagar
 * por partes desde enero y la multa corre solo desde el día siguiente a ese vencimiento.
 * SOMA (`somaIds`) no paga gestión.
 */
export function plannedCycleCharges(
  config: GroupConfig,
  cycleYear: number,
  plan: CycleChargePlan,
  somaIds: ReadonlySet<string> = new Set(),
) {
  validateGroupConfig(config);
  const monthPattern = new RegExp(`^${cycleYear}-(0[1-9]|1[0-2])$`);
  const monthsOf: Record<CycleChargeType, string[]> = {
    fee: [...new Set(plan.feeMonths)].sort(),
    adminFee: [...new Set(plan.adminFeeMonths)].sort(),
    agasajo: plan.agasajo ? [`${cycleYear}-01`] : [],
  };
  for (const type of CYCLE_CHARGE_TYPES) {
    if (monthsOf[type].some((month) => !monthPattern.test(month))) {
      throw new BadRequestException('Los cargos deben pertenecer al año del ciclo del grupo');
    }
    if (monthsOf[type].length && !config[MODULE_OF[type]]?.enabled) {
      throw new BadRequestException(`${LABEL_OF[type]} no está activa en la configuración del grupo`);
    }
  }
  if (skipsDecemberFee(config) && monthsOf.fee.includes(`${cycleYear}-12`)) {
    throw new BadRequestException('Este grupo no cobra cuota en diciembre');
  }
  const charges: { userId: string; type: CycleChargeType; amount: number; period: string; dueDate: Date }[] = [];
  const seen = new Set<string>();
  for (const member of plan.members) {
    if (seen.has(member.userId)) continue;
    seen.add(member.userId);
    for (const type of CYCLE_CHARGE_TYPES) {
      if (!member.types.includes(type)) continue;
      if (type === 'adminFee' && somaIds.has(member.userId)) continue;
      const module = config[MODULE_OF[type]];
      const dueDay = Number(
        module.paymentDayOfMonth || (type === 'agasajo' ? config.fees?.paymentDayOfMonth : undefined) || 15,
      );
      for (const period of monthsOf[type]) {
        const dueMonth = type === 'agasajo'
          ? Math.min(12, Math.max(1, Number(module.months || 1))) - 1
          : Number(period.slice(5)) - 1;
        charges.push({
          userId: member.userId,
          type,
          amount: Number(module.amount),
          period,
          dueDate: groupDueDate(cycleYear, dueMonth, dueDay),
        });
      }
    }
  }
  if (!charges.length) throw new BadRequestException('Elige al menos un concepto y un socio');
  return charges;
}
