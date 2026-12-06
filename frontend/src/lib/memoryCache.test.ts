import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache, loadCache, peekCache } from './memoryCache';

describe('memoryCache', () => {
    beforeEach(() => clearCache());

    it('guarda lo último cargado por clave', async () => {
        expect(peekCache('a')).toBeUndefined();
        await loadCache('a', async () => ({ total: 155.23 }));
        expect(peekCache('a')).toEqual({ total: 155.23 });
        expect(peekCache('b')).toBeUndefined();
    });

    it('dos pantallas que piden lo mismo a la vez comparten una sola petición', async () => {
        const fetcher = vi.fn(async () => 1);
        const [x, y] = await Promise.all([loadCache('k', fetcher), loadCache('k', fetcher)]);
        expect(x).toBe(1);
        expect(y).toBe(1);
        expect(fetcher).toHaveBeenCalledTimes(1);
    });

    it('cada visita vuelve a pedir y reemplaza el dato (los saldos nunca se quedan viejos)', async () => {
        await loadCache('k', async () => 1);
        await loadCache('k', async () => 2);
        expect(peekCache('k')).toBe(2);
    });

    it('un error conserva el último dato bueno y no deja la petición colgada', async () => {
        await loadCache('k', async () => 'bueno');
        await expect(loadCache('k', async () => { throw new Error('sin red'); })).rejects.toThrow('sin red');
        expect(peekCache('k')).toBe('bueno');
        await expect(loadCache('k', async () => 'otra vez')).resolves.toBe('otra vez');
    });
});
