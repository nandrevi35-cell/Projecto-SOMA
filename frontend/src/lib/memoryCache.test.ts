// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache, loadCache, peekCache, useCachedResource } from './memoryCache';
import { readCopy, writeCopy } from './savedCopy';
import { act, renderHook, waitFor } from '@testing-library/react';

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

describe('memoryCache con copia guardada', () => {
    beforeEach(() => { clearCache(); localStorage.clear(); });

    it('con persist, lo que llega del servidor queda como copia en el navegador', async () => {
        await loadCache('summary:g:u1', async () => ({ total: 1 }), true);
        expect(readCopy('summary:g:u1')?.data).toEqual({ total: 1 });
        await loadCache('otra', async () => 2);
        expect(readCopy('otra')).toBeNull();
    });
});

describe('useCachedResource con copia guardada', () => {
    beforeEach(() => { clearCache(); localStorage.clear(); });

    it('al abrir muestra la copia marcada y la reemplaza con lo del servidor', async () => {
        writeCopy('groups:u1', ['viejo'], Date.now() - 60_000);
        let resolve!: (value: string[]) => void;
        const { result } = renderHook(() => useCachedResource<string[]>('groups:u1', () => new Promise((r) => { resolve = r; }), { persist: true }));
        await waitFor(() => expect(result.current.data).toEqual(['viejo']));
        expect(result.current.savedAt).not.toBeNull();
        await act(async () => { resolve(['nuevo']); });
        expect(result.current.data).toEqual(['nuevo']);
        expect(result.current.savedAt).toBeNull();
    });

    it('sin persist no lee la copia', async () => {
        writeCopy('k2', 'viejo');
        const { result } = renderHook(() => useCachedResource<string>('k2', () => new Promise(() => undefined)));
        await act(async () => undefined);
        expect(result.current.data).toBeUndefined();
        expect(result.current.loading).toBe(true);
    });
});
