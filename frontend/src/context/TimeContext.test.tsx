// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveClockText, TimeProvider, msUntilNextMinute, useNow, useTime } from './TimeContext';

/** Al tocarlo muestra la hora de `now()` en ese instante (como al registrar un pago). */
function StampButton() {
    const now = useNow();
    const [stamp, setStamp] = useState('');
    return <button type="button" onClick={() => setStamp(now().toISOString())}>{stamp}</button>;
}

describe('msUntilNextMinute', () => {
    it('espera hasta el próximo borde de minuto', () => {
        expect(msUntilNextMinute(new Date('2026-12-08T10:15:00.000Z'))).toBe(60_020);
        expect(msUntilNextMinute(new Date('2026-12-08T10:15:59.500Z'))).toBe(520);
        expect(msUntilNextMinute(new Date('2026-12-08T10:15:30.000Z'))).toBe(30_020);
    });
});

describe('TimeProvider', () => {
    let renders = 0;
    function Reader() {
        const { currentTime } = useTime();
        renders++;
        return <span data-testid="minute">{currentTime.toISOString().slice(0, 16)}</span>;
    }

    beforeEach(() => {
        renders = 0;
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-09T04:59:58.000Z')); // 23:59:58 en Ecuador
        vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {}))); // /api/time sin respuesta: hora real
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('renueva a quien lee la hora una vez por minuto, justo en el cambio de día', () => {
        render(<TimeProvider><Reader /></TimeProvider>);
        const afterMount = renders;
        expect(screen.getByTestId('minute').textContent).toBe('2026-12-09T04:59');

        act(() => { vi.advanceTimersByTime(1_000); }); // 23:59:59: sin cambios
        expect(renders).toBe(afterMount);

        act(() => { vi.advanceTimersByTime(1_100); }); // 00:00:00.1 en Ecuador: día nuevo
        expect(screen.getByTestId('minute').textContent).toBe('2026-12-09T05:00');
        expect(renders).toBe(afterMount + 1);

        act(() => { vi.advanceTimersByTime(59_000); }); // dentro del mismo minuto
        expect(renders).toBe(afterMount + 1);
    });

    it('now() da la hora exacta del instante, no la del último minuto', () => {
        render(<TimeProvider><StampButton /></TimeProvider>);
        act(() => { vi.advanceTimersByTime(1_234); });
        fireEvent.click(screen.getByRole('button'));
        expect(screen.getByRole('button').textContent).toBe('2026-12-09T04:59:59.234Z');
    });

    it('el reloj con segundos se renueva solo, sin renovar a los demás', () => {
        render(<TimeProvider><Reader /><span data-testid="clock"><LiveClockText /></span></TimeProvider>);
        const before = renders;
        const first = screen.getByTestId('clock').textContent;
        act(() => { vi.advanceTimersByTime(1_000); });
        expect(screen.getByTestId('clock').textContent).not.toBe(first);
        expect(renders).toBe(before);
    });
});

describe('useNow fuera de un TimeProvider', () => {
    it('devuelve la hora real', () => {
        render(<StampButton />);
        fireEvent.click(screen.getByRole('button'));
        expect(Math.abs(Date.parse(screen.getByRole('button').textContent ?? '') - Date.now())).toBeLessThan(1000);
    });
});
