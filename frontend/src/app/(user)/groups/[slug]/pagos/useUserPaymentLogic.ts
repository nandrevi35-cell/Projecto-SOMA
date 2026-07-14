import { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useTime } from '@/context/TimeContext';
import {
    RawCharge, EnrichedCharge, enrichAll, LiveStatus,
} from '@/lib/memberFinance';
import { getFineConfig } from '@/utils/financialUtils';

// Panel "Aportes": detalle por periodo de todo lo que NO es préstamo
// (cuota, agasajo, gestión, multa congelada, actividad extra). Los préstamos
// viven en su propia página. Reutiliza la capa memberFinance para que parciales,
// abonos y multas vivas se reflejen correctamente (antes trataba todo como
// pending/paid binario con monto completo).
const LOAN_TYPES = new Set(['loan_capital', 'loan_interest', 'loan_payment']);

export const useUserPaymentLogic = () => {
    const params = useParams();
    const router = useRouter();
    const { currentTime } = useTime();

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [raw, setRaw] = useState<RawCharge[]>([]);
    const [groupConfig, setGroupConfig] = useState<any>({});
    const [userId, setUserId] = useState<string | null>(null);
    const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);
    const [fineExplanation, setFineExplanation] = useState<any>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const stored = localStorage.getItem('soma_user');
        if (stored) { try { setUserId(JSON.parse(stored).id); } catch { router.push('/login'); } }
        else router.push('/login');
    }, [router]);

    useEffect(() => {
        if (!userId || !params.slug) return;
        (async () => {
            try {
                const res = await fetch(`/api/user/groups/details/${params.slug}/fees?userId=${userId}`);
                if (!res.ok) throw new Error('Error al cargar tus aportes');
                const data = await res.json();
                setRaw(data.fees || []);
                setGroupConfig(data.groupConfig || {});
            } catch (err: any) {
                setError(err.message);
            } finally {
                setLoading(false);
            }
        })();
    }, [userId, params.slug]);

    // Cargos de aportes (no préstamo), respetando módulos activos.
    const charges = useMemo(() => {
        const enriched = enrichAll(raw, groupConfig, currentTime);
        return enriched.filter((c) => {
            if (LOAN_TYPES.has(String(c.type))) return false;
            if (c.type === 'fee' && groupConfig.fees && !groupConfig.fees.enabled) return false;
            if (c.type === 'agasajo' && groupConfig.agasajo && !groupConfig.agasajo.enabled) return false;
            if (c.type === 'adminFee' && groupConfig.adminFee && !groupConfig.adminFee.enabled) return false;
            return true;
        });
    }, [raw, groupConfig, currentTime]);

    const periods = useMemo(
        () => Array.from(new Set(charges.map((c) => c.period))).sort(),
        [charges],
    );

    // Selección inteligente inicial: primer periodo con mora, si no con pendiente,
    // si no el más reciente.
    useEffect(() => {
        if (selectedPeriod || periods.length === 0) return;
        const statusOf = (p: string): LiveStatus[] => charges.filter((c) => c.period === p).map((c) => c.liveStatus);
        const firstOverdue = periods.find((p) => statusOf(p).includes('overdue'));
        const firstOpen = periods.find((p) => statusOf(p).some((s) => s !== 'paid'));
        setSelectedPeriod(firstOverdue || firstOpen || periods[periods.length - 1]);
    }, [periods, charges, selectedPeriod]);

    const totalAhorrado = useMemo(
        () => charges.filter((c) => (c.type === 'fee' || c.type === 'agasajo')).reduce((s, c) => s + c.paidNum, 0),
        [charges],
    );
    const pendientePago = useMemo(
        () => charges.filter((c) => c.liveStatus !== 'paid').reduce((s, c) => s + c.totalPending, 0),
        [charges],
    );
    const nextDue = useMemo(
        () => charges.filter((c) => c.liveStatus !== 'paid')
            .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())[0] || undefined,
        [charges],
    );

    const activeCharges = useMemo(
        () => (selectedPeriod ? charges.filter((c) => c.period === selectedPeriod) : []),
        [charges, selectedPeriod],
    );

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

    // Abre el modal de multa con la config de multa RESUELTA para ese tipo de cargo
    // (fee/agasajo/extra pueden tener configuraciones distintas).
    const openFineExplanation = (charge: EnrichedCharge) => {
        setFineExplanation({
            chargeType: charge.type === 'fee' ? 'Cuota Mensual'
                : charge.type === 'agasajo' ? 'Aporte Agasajo'
                : charge.type === 'adminFee' ? 'Gasto Administrativo'
                : charge.type === 'extra_activity' ? 'Actividad Extra' : 'Cargo',
            amount: charge.pendingBase,
            dueDate: charge.due_date,
            daysOverdue: charge.daysOverdue,
            fineAmount: charge.fine,
            config: getFineConfig(String(charge.type), groupConfig),
        });
    };

    return {
        slug: params.slug as string,
        loading, error,
        totalAhorrado, pendientePago, nextDue,
        periods, selectedPeriod, setSelectedPeriod,
        activeCharges,
        handlePrevPeriod, handleNextPeriod,
        scrollContainerRef,
        fineExplanation, setFineExplanation, openFineExplanation,
        groupConfig, currentTime,
    };
};
