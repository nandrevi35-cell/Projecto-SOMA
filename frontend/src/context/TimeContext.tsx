"use client";

import React, { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, ReactNode } from 'react';

// API Response type
interface TimeConfig {
    isSimulated: boolean;
    systemTime: string;
    realTime: string;
    offset: number;
}

interface TimeContextType {
    /**
     * Hora del sistema (real o simulada) que se renueva en cada cambio de MINUTO, justo en el
     * borde. Las multas y vencimientos se calculan por día de Ecuador, y el cambio de día cae
     * siempre en un borde de minuto, así que dan lo mismo que con un reloj por segundo.
     * Para registrar una acción (fecha de un pago, de un préstamo…) usa `now()`, no esto.
     */
    currentTime: Date;
    /** La hora exacta del sistema (real o simulada) en este instante. */
    now: () => Date;
    isSimulated: boolean;
    offset: number;
    setTime: (date: Date | null) => Promise<void>;
}

const TimeContext = createContext<TimeContextType | undefined>(undefined);

/** Milisegundos hasta el próximo cambio de minuto del reloj dado (con un margen mínimo). */
export function msUntilNextMinute(time: Date): number {
    return 60_000 - (time.getTime() % 60_000) + 20;
}

export function TimeProvider({ children }: { children: ReactNode }) {
    const [config, setConfig] = useState<TimeConfig | null>(null);
    const [currentTime, setCurrentTime] = useState<Date>(new Date());

    // 1. Fetch Config from Server
    const fetchConfig = async () => {
        try {
            const res = await fetch('/api/time');
            const data = await res.json();
            setConfig(data);
        } catch (error) {
            console.error('Failed to fetch time config:', error);
        }
    };

    useEffect(() => {
        fetchConfig();
    }, []);

    const isSimulated = config?.isSimulated === true;
    const offset = config?.offset || 0;
    const now = useCallback(
        () => (isSimulated ? new Date(Date.now() + offset) : new Date()),
        [isSimulated, offset],
    );

    // 2. Reloj por minuto. Antes se renovaba cada segundo, y cada renovación volvía a
    // renderizar todo lo que lee la hora: la página entera del grupo en la administración
    // y el recálculo de multas del panel del socio, sesenta veces por minuto. En un celular
    // de gama baja eso ocupaba el hilo principal y demoraba los toques. Los relojes que
    // muestran segundos usan <LiveClockText>, que se renueva solo a sí mismo.
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const tick = () => {
            const time = now();
            setCurrentTime(time);
            timer = setTimeout(tick, msUntilNextMinute(time));
        };
        tick();
        // Los navegadores frenan los temporizadores de una pestaña en segundo plano:
        // al volver se renueva de inmediato.
        const onVisible = () => {
            if (document.visibilityState !== 'visible') return;
            clearTimeout(timer);
            tick();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [now]);


    // 3. Set Time Action
    const setTime = async (date: Date | null) => {
        try {
            const body = JSON.stringify({ targetDate: date ? date.toISOString() : null });
            const res = await fetch('/api/time', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body
            });
            const newData = await res.json();
            setConfig(newData);
        } catch (error) {
            console.error('Error setting time:', error);
        }
    };

    return (
        <TimeContext.Provider value={{
            currentTime,
            now,
            isSimulated,
            offset,
            setTime
        }}>
            {children}
        </TimeContext.Provider>
    );
}

export function useTime() {
    const context = useContext(TimeContext);
    if (!context) {
        throw new Error('useTime must be used within a TimeProvider');
    }
    return context;
}

/**
 * La hora exacta para registrar una acción. Fuera de un TimeProvider (pruebas) es la real.
 */
export function useNow(): () => Date {
    const context = useContext(TimeContext);
    return context?.now ?? realNow;
}

function realNow() {
    return new Date();
}

const TIME_FORMAT: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit' };

function subscribeSeconds(onChange: () => void) {
    const timer = setInterval(onChange, 1000);
    return () => clearInterval(timer);
}
const currentSecond = () => Math.floor(Date.now() / 1000);
const noSecondOnServer = () => -1;

/**
 * Hora con segundos que se renueva sola cada segundo, sin volver a renderizar a quien la
 * muestra. En el HTML del servidor y al hidratar muestra `placeholder`.
 *
 * La hora se calcula a partir del segundo que entrega el store (y del desfase simulado), no
 * llamando a `now()` al renderizar: con React Compiler la salida se memoriza según lo que el
 * render usa, y una llamada a `now()` no cuenta como cambio (el reloj quedaba congelado).
 */
export function LiveClockText({ placeholder = '--:--:--', lowercase = false }: { placeholder?: string; lowercase?: boolean }) {
    const context = useContext(TimeContext);
    const offset = context?.isSimulated ? context.offset : 0;
    const second = useSyncExternalStore(subscribeSeconds, currentSecond, noSecondOnServer);
    if (second < 0) return <>{placeholder}</>;
    const text = new Date(second * 1000 + offset).toLocaleTimeString([], TIME_FORMAT);
    return <>{lowercase ? text.toLowerCase() : text}</>;
}
