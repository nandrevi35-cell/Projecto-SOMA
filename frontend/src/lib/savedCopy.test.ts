// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { claimCopies, clearCopies, MAX_COPY_AGE_MS, readCopy, writeCopy } from './savedCopy';

describe('savedCopy', () => {
    beforeEach(() => localStorage.clear());

    it('guarda y devuelve la copia con la hora en que se guardó', () => {
        writeCopy('summary:g:u1', { total: 155.23 }, 1000);
        expect(readCopy('summary:g:u1', 2000)).toEqual({ data: { total: 155.23 }, savedAt: 1000 });
        expect(readCopy('summary:g:u2', 2000)).toBeNull();
    });

    it('una copia de más de una semana no se muestra y se borra', () => {
        writeCopy('k', 1, 0);
        expect(readCopy('k', MAX_COPY_AGE_MS + 1)).toBeNull();
        expect(localStorage.getItem('soma-copy:k')).toBeNull();
    });

    it('una copia dañada no rompe nada', () => {
        localStorage.setItem('soma-copy:k', '{no es json');
        expect(readCopy('k')).toBeNull();
    });

    it('cerrar sesión borra solo las copias, no lo demás', () => {
        writeCopy('a', 1);
        localStorage.setItem('otra-cosa', 'x');
        clearCopies();
        expect(readCopy('a')).toBeNull();
        expect(localStorage.getItem('otra-cosa')).toBe('x');
    });

    it('entrar con otra cuenta borra las copias; la misma persona las conserva', () => {
        claimCopies('u1');
        writeCopy('groups:u1', ['g']);
        claimCopies('u1');
        expect(readCopy('groups:u1')?.data).toEqual(['g']);
        claimCopies('u2');
        expect(readCopy('groups:u1')).toBeNull();
    });
});
