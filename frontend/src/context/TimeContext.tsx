"use client";

import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';

// API Response type
interface TimeConfig {
    isSimulated: boolean;
    systemTime: string;
    realTime: string;
    offset: number;
}

interface TimeContextType {
    currentTime: Date;
    isSimulated: boolean;
    offset: number;
    setTime: (date: Date | null) => Promise<void>;
}

const TimeContext = createContext<TimeContextType | undefined>(undefined);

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

    // 2. Ticking Clock Logic
    useEffect(() => {
        // Update local clock every second
        const tick = () => {
            if (config) {
                // If simulated, logic is: RealNow + ServerOffset
                const realNow = Date.now();
                const time = config.isSimulated ? new Date(realNow + config.offset) : new Date();
                setCurrentTime(time);
            } else {
                setCurrentTime(new Date());
            }
        };

        const timer = setInterval(tick, 1000);
        tick(); // instant update

        return () => clearInterval(timer);
    }, [config]);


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
            isSimulated: config?.isSimulated || false,
            offset: config?.offset || 0,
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
