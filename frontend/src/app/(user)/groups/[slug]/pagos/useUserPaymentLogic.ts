import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useTime } from '@/context/TimeContext';

export interface UserCharge {
    id: string;
    type: 'fee' | 'agasajo' | 'adminFee';
    amount: string;
    status: 'pending' | 'paid';
    due_date: string;
    period: string;
    paid_at?: string;
    fine_amount?: string;
    created_at: string;
}

export type ChargeStatus = 'paid' | 'overdue' | 'pending';

export const useUserPaymentLogic = () => {
    const params = useParams();
    const router = useRouter();
    const { currentTime } = useTime();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [charges, setCharges] = useState<UserCharge[]>([]);
    const [groupConfig, setGroupConfig] = useState<any>({});
    const [userId, setUserId] = useState<string | null>(null);
    const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);
    const [fineExplanation, setFineExplanation] = useState<any>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    // Initial User Check
    useEffect(() => {
        const storedUser = localStorage.getItem('soma_user');
        if (storedUser) {
            const userData = JSON.parse(storedUser);
            setUserId(userData.id);
        } else {
            router.push('/login');
        }
    }, [router]);

    // Fetch Charges
    useEffect(() => {
        if (userId && params.slug) {
            fetchUserCharges();
        }
    }, [userId, params.slug]);

    const getStatus = (charge: UserCharge): ChargeStatus => {
        if (charge.status === 'paid') return 'paid';
        const due = new Date(charge.due_date);
        return currentTime > due ? 'overdue' : 'pending';
    };

    const fetchUserCharges = async () => {
        try {
            const res = await fetch(`/api/user/groups/details/${params.slug}/fees?userId=${userId}`);
            if (!res.ok) throw new Error('Error al cargar tus aportes');
            const data = await res.json();
            const fetchedCharges = data.fees || [];
            const config = data.groupConfig || {};

            // Filter charges based on active modules
            const activeCharges = fetchedCharges.filter((c: any) => {
                if (c.type === 'fee' && !config.fees?.enabled) return false;
                if (c.type === 'agasajo' && !config.agasajo?.enabled) return false;
                if (c.type === 'adminFee' && !config.adminFee?.enabled) return false;
                return true;
            });

            setCharges(activeCharges);
            setGroupConfig(config);

            // Smart Default Selection
            const sortedPeriods = Array.from(new Set(activeCharges.map((c: any) => c.period))).sort() as string[];
            if (sortedPeriods.length > 0) {
                let defaultPeriod = sortedPeriods[sortedPeriods.length - 1]; // Fallback to latest

                // Find status for all periods using LOCAL getStatus (which depends on currentTime)
                const periodStatuses = sortedPeriods.map(p => {
                    const pCharges = activeCharges.filter((c: any) => c.period === p);
                    // We need to re-implement getStatus logic here or hoist it. 
                    // Since getStatus uses currentTime from context, it is safe to use inside this effect/component scope? 
                    // Yes, but `getStatus` is defined above.
                    const someOverdue = pCharges.some((c: any) => {
                        if (c.status === 'paid') return false;
                        const due = new Date(c.due_date);
                        return currentTime > due;
                    });
                    const somePending = pCharges.some((c: any) => {
                        if (c.status === 'paid') return false;
                        const due = new Date(c.due_date);
                        return currentTime <= due;
                    });
                    return { period: p, someOverdue, somePending };
                });

                const firstOverdue = periodStatuses.find(ps => ps.someOverdue);
                if (firstOverdue) {
                    defaultPeriod = firstOverdue.period;
                } else {
                    const firstPending = periodStatuses.find(ps => ps.somePending);
                    if (firstPending) {
                        defaultPeriod = firstPending.period;
                    }
                }

                setSelectedPeriod(defaultPeriod);
            }
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const calculateFine = (chargeAmount: number, dueDateStr: string, type: string) => {
        const fineConfig = groupConfig.fees || {};
        const fineType = fineConfig.fineType || 'none';
        // Agasajo usually shares fine config or has its own? The original code used groupConfig.fees for everything?
        // Checking original code: `const fineConfig = groupConfig.fees || {};` was used generally.
        // Actually, let's start by assuming fees config applies to fees. Agasajo might have its own.
        // The original code used `groupConfig.fees` for ALL fine calculations. We will maintain that behavior for now.

        if (fineType === 'none' || type === 'adminFee') return 0;

        const now = new Date(currentTime.getFullYear(), currentTime.getMonth(), currentTime.getDate());
        const dueRaw = new Date(dueDateStr);
        const due = new Date(dueRaw.getFullYear(), dueRaw.getMonth(), dueRaw.getDate());
        const diffTime = now.getTime() - due.getTime();
        const daysOverdue = Math.max(0, Math.floor(diffTime / (1000 * 60 * 60 * 24)));

        if (daysOverdue === 0) return 0;

        switch (fineType) {
            case 'fixed':
                return parseFloat(fineConfig.fineAmount) || 0;
            case 'percentage_fixed':
                return chargeAmount * ((parseFloat(fineConfig.finePercentage) || 0) / 100);
            case 'daily_simple':
                return chargeAmount * ((parseFloat(fineConfig.fineDailyPercentage) || 0) / 100) * daysOverdue;
            case 'step_cumulative':
                const initial = chargeAmount * ((parseFloat(fineConfig.fineInitialPercentage) || 0) / 100);
                const daily = chargeAmount * ((parseFloat(fineConfig.fineDailyPercentageStep) || 0) / 100) * (daysOverdue - 1);
                return initial + Math.max(0, daily);
            default:
                return 0;
        }
    };

    // Summaries
    const totalAhorrado = charges
        .filter(c => c.status === 'paid' && c.type === 'fee')
        .reduce((sum, c) => sum + parseFloat(c.amount), 0);

    const pendientePago = charges
        .filter(c => c.status === 'pending')
        .reduce((sum, c) => {
            const amount = parseFloat(c.amount);
            const status = getStatus(c);
            const fine = status === 'overdue' ? calculateFine(amount, c.due_date, c.type) : 0;
            return sum + amount + fine;
        }, 0);

    const nextDue = charges
        .filter(c => c.status === 'pending')
        .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())[0];

    // Navigation
    const periods = Array.from(new Set(charges.map(c => c.period))).sort();

    const handlePrevPeriod = () => {
        if (!selectedPeriod) return;
        const idx = periods.indexOf(selectedPeriod);
        if (idx > 0) setSelectedPeriod(periods[idx - 1]);
    };

    const handleNextPeriod = () => {
        if (!selectedPeriod) return;
        const idx = periods.indexOf(selectedPeriod);
        if (idx < periods.length - 1) setSelectedPeriod(periods[idx + 1]);
    };

    const activeCharges = selectedPeriod ? charges.filter(c => c.period === selectedPeriod) : [];

    return {
        slug: params.slug,
        loading,
        error,
        totalAhorrado,
        pendientePago,
        nextDue,
        periods,
        selectedPeriod,
        setSelectedPeriod,
        activeCharges,
        handlePrevPeriod,
        handleNextPeriod,
        scrollContainerRef,
        fineExplanation,
        setFineExplanation,
        getStatus, // exposed for UI
        calculateFine, // exposed for UI
        groupConfig, // needed for fine explanation modal details
        currentTime
    };
};
