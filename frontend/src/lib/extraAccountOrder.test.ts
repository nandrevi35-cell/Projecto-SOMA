import { describe, expect, it } from 'vitest';
import { extraAccountShortName, nestUnderOwner, shortNameInitials } from './extraAccountOrder';

const people = [
    { id: 'a', owner: null },
    { id: 'c2', owner: 'j' },
    { id: 'j', owner: null },
    { id: 'z', owner: null },
    { id: 'c3', owner: 'j' },
];
const nest = (list: typeof people) => nestUnderOwner(list, (p) => p.id, (p) => p.owner).map((p) => p.id);

describe('nestUnderOwner', () => {
    it('pone cada cuenta adicional justo debajo de su dueño, en orden', () => {
        expect(nest(people)).toEqual(['a', 'j', 'c2', 'c3', 'z']);
    });
    it('si el dueño no está en la lista, la cuenta queda donde estaba', () => {
        expect(nest(people.filter((p) => p.id !== 'j'))).toEqual(['a', 'c2', 'z', 'c3']);
    });
    it('no cambia una lista sin cuentas adicionales', () => {
        expect(nest(people.filter((p) => !p.owner))).toEqual(['a', 'j', 'z']);
    });
});

describe('extraAccountShortName', () => {
    it('debajo del dueño muestra solo el nombre de la cuenta', () => {
        expect(extraAccountShortName('Cuenta Molly Andrade')).toBe('Molly Andrade');
        expect(extraAccountShortName('Cuenta 2')).toBe('Cuenta 2');
        expect(shortNameInitials('Molly Andrade')).toBe('MA');
        expect(shortNameInitials('Cuenta 2')).toBe('C2');
        expect(shortNameInitials('Mateo')).toBe('MA');
    });
});
