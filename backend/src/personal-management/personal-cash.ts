/**
 * Efectivo en la gestión personal (docs/efectivo.md). Fragmentos SQL que funcionan antes y después
 * de la migración 1789340000000: leen las columnas nuevas con `to_jsonb(alias)` (sin la columna
 * dan el valor de siempre: todo es del banco, nada es traspaso, no hay efectivo).
 */

/** La cuenta del movimiento: 'bank' o 'cash'. */
export const accountSql = (alias: string) => `COALESCE(to_jsonb(${alias}) ->> 'account', 'bank')`;
/** Solo los movimientos del banco. */
export const bankOnlySql = (alias: string) => `${accountSql(alias)} = 'bank'`;
/** Retirar o depositar: no es ingreso ni gasto. */
export const isTransferSql = (alias: string) => `(to_jsonb(${alias}) ->> 'transfer_id') IS NOT NULL`;
export const notTransferSql = (alias: string) => `(to_jsonb(${alias}) ->> 'transfer_id') IS NULL`;
/** Del perfil: si usa efectivo y con cuánto empezó. */
export const cashEnabledSql = (alias: string) => `COALESCE((to_jsonb(${alias}) ->> 'cash_enabled')::boolean, false)`;
export const cashOpeningSql = (alias: string) => `COALESCE((to_jsonb(${alias}) ->> 'cash_opening_balance')::numeric, 0)`;

export type TransferDirection = 'withdraw' | 'deposit';

/** Retirar = del banco al efectivo; depositar = del efectivo al banco. */
export function transferLegs(direction: TransferDirection): { from: 'bank' | 'cash'; to: 'bank' | 'cash' } {
    return direction === 'withdraw' ? { from: 'bank', to: 'cash' } : { from: 'cash', to: 'bank' };
}

export function transferDescription(direction: TransferDirection): string {
    return direction === 'withdraw' ? 'Retiro de efectivo' : 'Depósito de efectivo';
}
