import { describe, expect, it } from 'vitest';
import { backendPersonalPath } from './personalProxy';

describe('proxy de la gestión personal del usuario', () => {
  it('siempre apunta a la gestión de la sesión (me)', () => {
    expect(backendPersonalPath(['transactions'], '')).toBe('/personal-management/me/transactions');
    expect(backendPersonalPath(['plans', 'p1', 'complete'], '')).toBe('/personal-management/me/plans/p1/complete');
    expect(backendPersonalPath(['interest', 'projection'], '?months=12')).toBe('/personal-management/me/interest/projection?months=12');
  });
  it('los feriados son globales', () => {
    expect(backendPersonalPath(['interest', 'holidays'], '')).toBe('/personal-management/interest/holidays');
  });
  it('rechaza tramos que intentan salirse de la ruta', () => {
    expect(backendPersonalPath(['..', 'otro-id'], '')).toBeNull();
    expect(backendPersonalPath([], '')).toBeNull();
    expect(backendPersonalPath(['a/b'], '')).toBeNull();
  });
  it('codifica cada tramo', () => {
    expect(backendPersonalPath(['plans', 'a b'], '')).toBe('/personal-management/me/plans/a%20b');
  });
});
