// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { lazyComponent } from './lazyComponent';

function Hello({ name }: { name: string }) {
    return <p>Hola, {name}</p>;
}

describe('lazyComponent', () => {
    it('sin precargar: muestra el fallback y el componente apenas llega el código', async () => {
        const load = vi.fn(() => Promise.resolve({ default: Hello }));
        const Lazy = lazyComponent(load, <span>cargando</span>);
        render(<Lazy name="Ana" />);
        expect(screen.getByText('cargando')).toBeTruthy();
        expect(await screen.findByText('Hola, Ana')).toBeTruthy();
        expect(load).toHaveBeenCalledTimes(1);
    });

    it('precargado: se pinta en el primer render, sin pasar por el fallback', async () => {
        const load = vi.fn(() => Promise.resolve({ default: Hello }));
        const Lazy = lazyComponent(load, <span>cargando</span>);
        await act(async () => { await Lazy.preload(); });
        render(<Lazy name="Luis" />);
        expect(screen.queryByText('cargando')).toBeNull();
        expect(screen.getByText('Hola, Luis')).toBeTruthy();
    });

    it('pide el código una sola vez aunque se precargue y se monte varias veces', async () => {
        const load = vi.fn(() => Promise.resolve({ default: Hello }));
        const Lazy = lazyComponent(load);
        void Lazy.preload();
        render(<><Lazy name="A" /><Lazy name="B" /></>);
        expect(await screen.findByText('Hola, B')).toBeTruthy();
        expect(load).toHaveBeenCalledTimes(1);
    });

    it('si la descarga falla, la siguiente vez lo vuelve a intentar', async () => {
        const load = vi.fn<() => Promise<{ default: typeof Hello }>>()
            .mockImplementationOnce(() => Promise.reject(new Error('sin red')))
            .mockImplementation(() => Promise.resolve({ default: Hello }));
        const Lazy = lazyComponent(load, <span>cargando</span>);
        await expect(Lazy.preload()).rejects.toThrow('sin red');
        render(<Lazy name="Eva" />);
        expect(await screen.findByText('Hola, Eva')).toBeTruthy();
        expect(load).toHaveBeenCalledTimes(2);
    });
});
