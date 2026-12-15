import { describe, expect, it } from 'vitest';
import { accountQuery, selectedAccount } from './memberAccount';

const accounts = [{ id: 'a2', label: 'Cuenta 2', fullName: 'Pérez López - Cuenta 2 de Ana María' }];

describe('cuenta adicional en el panel del socio', () => {
    it('solo usa la cuenta guardada si es una de las suyas', () => {
        expect(selectedAccount('a2', accounts)?.label).toBe('Cuenta 2');
        expect(selectedAccount('otra', accounts)).toBeNull();
        expect(selectedAccount(null, accounts)).toBeNull();
        expect(selectedAccount('a2', [])).toBeNull();
    });

    it('agrega ?cuenta solo cuando mira la cuenta adicional', () => {
        expect(accountQuery(null)).toBe('');
        expect(accountQuery('a2')).toBe('?cuenta=a2');
    });
});
