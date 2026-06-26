'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
    Bell, User, Copy, Check, Send, RefreshCw, ChevronLeft, ChevronRight,
    TrendingUp, Calendar, Calculator, History, Megaphone, AlertTriangle,
    ShieldCheck, Loader2, Clock, Settings, Play, CalendarClock
} from 'lucide-react';
import { Member, Fee } from '@/app/admin/groups/[slug]/types';
import { toast } from 'sonner';
import { checkOverdue, calculateDaysOverdue, getFineConfig, calculateFineFromDays } from '@/utils/financialUtils';

interface NotificationsPanelProps {
    members: Member[];
    fees: Fee[];
    groupConfig: any;
    currentTime: Date;
    groupId?: string;
    loans?: any[];
}

// GENERATION MATRIX COMPONENTS — frases intercambiables para variar el mensaje y no repetir
// siempre el mismo patrón (ayuda a no ser detectado como bot por WhatsApp).
const MATRIX = {
    structures: [
        "{greeting}. {intro}\n\n{debt_list}\n\n💰 *Total a pagar: {total}*\n\n{policy}\n\n{instruction} {closing}",
        "{greeting}, {intro}\n\n{debt_list}\n\n💰 *Total a pagar: {total}*\n\n{policy}. {instruction} {closing}",
        "{intro} {greeting}.\n\n{debt_list}\n\n💰 *Total acumulado: {total}*\n\n{policy}\n\n{instruction}. {closing}",
        "{greeting}. {intro}\n\n{debt_list}\n\n💰 *Total: {total}*\n\n{policy}. {instruction}",
    ],
    greetings: [
        "¡Hola {name}! Te saludamos de SOMA 🚀",
        "Hola {name}, esperamos que estés bien. Te escribimos de SOMA 👋",
        "Saludos {name}, un gusto saludarte. Te contactamos de SOMA ✨",
        "Buen día {name}, te escribimos de la administración de SOMA 💼",
        "¡Hola {name}! ¿Cómo vas? Te hablamos desde SOMA 📈",
        "Hola {name}, es un gusto saludarte de parte de SOMA 😊",
        "Estimado {name}, te saludamos desde SOMA 🤝",
        "Hola {name}, te contactamos de SOMA para saludarte 👋",
        "¡Qué tal {name}! Recibe un saludo de parte de SOMA 🌟",
        "Hola {name}, te escribimos de SOMA con la información de este mes 📋",
    ],
    intros: [
        "Te recordamos tus valores pendientes acumulados a la fecha:",
        "Queríamos recordarte que tienes los siguientes valores pendientes por cancelar:",
        "Te compartimos el detalle de tus aportes y pagos que aún se encuentran pendientes:",
        "Por favor, revisa tus valores pendientes para estar al día con el grupo:",
        "Te enviamos el recordatorio de tus pagos acumulados por realizar:",
        "Adjuntamos el detalle de tus obligaciones pendientes según el registro actual:",
        "Te hacemos llegar el resumen de tus valores por cubrir en el grupo:",
        "Aquí tienes el desglose de tus pagos pendientes para tu revisión:",
        "Te enviamos esta información para que puedas estar al tanto de tus aportes:",
        "Es importante recordarte los valores que constan como pendientes a tu nombre:",
    ],
    policies: [
        "*Aviso:* Los Aportes y Préstamos son de cumplimiento obligatorio hasta la fecha máxima designada. Otros rubros no generan multas.",
        "*Recordatorio:* La fecha límite es obligatoria para Aportes y Préstamos. Los demás valores no aplican recargos.",
        "*Nota:* Solo los Aportes y Préstamos tienen fecha tope obligatoria. Gestión o Agasajo no generan mora.",
        "*Importante:* Aportes y Préstamos deben pagarse puntualmente para evitar multas. Los demás valores están exentos.",
        "*Regla:* Los valores por Aporte y Préstamo son obligatorios hasta la fecha designada. El resto no genera multas.",
        "*Información:* No olvides que Aportes y Préstamos tienen prioridad y fecha tope obligatoria. Otros no tienen multa.",
        "*Atención:* Los pagos de Aportes/Préstamos son obligatorios por fecha. Otros conceptos no cargan multa.",
        "*Dato:* La puntualidad es obligatoria en Aportes y Préstamos. Gestión/Agasajo no generan recargos por mora.",
    ],
    instructions: [
        "Por favor, recuerda realizar tu pago y reportarlo a la administración.",
        "Agradecemos tu compromiso. Estaremos atentos a tu aviso de pago.",
        "No olvides reportar tu transferencia o pago en efectivo a los encargados.",
        "Cualquier duda con los valores, estamos a las órdenes.",
        "Tu puntualidad ayuda al grupo. Por favor reporta tu pago al realizarlo.",
        "Favor confirmar tu pago con el administrador una vez realizado.",
        "Quedamos atentos a tu reporte de pago para actualizar el sistema.",
    ],
    closings: [
        "¡Muchas gracias! 🙌",
        "¡Saludos! 🤝",
        "¡Muchas gracias por tu apoyo! ✨",
        "¡Bonito día! ☀️",
        "SOMA.",
        "Cordialmente.",
        "¡Un saludo! ✅",
    ],
    fineStructures: [
        "{greeting}. {fineIntro}\n\n{debt_list}\n\n🚨 *Total a pagar: {total}*\n\n{fineInstruction} {closing}",
        "{greeting}, {fineIntro}\n\n{debt_list}\n\n🚨 *Total a pagar: {total}*\n\n{fineInstruction} {closing}",
    ],
    fineIntros: [
        "te informamos que se aplicó una multa por mora sobre los siguientes valores:",
        "queremos avisarte que tienes valores con multa por atraso en el pago:",
        "se generó un recargo por mora en tu cuenta, te detallamos los valores:",
    ],
    fineInstructions: [
        "Te recomendamos regularizar a la brevedad para evitar que la multa siga incrementando.",
        "Mientras más pronto se regularice, menor será el recargo acumulado. Quedamos atentos.",
        "Por favor acércate con la administración para coordinar el pago y evitar más recargos.",
    ],
};

type Category = 'payment_reminder' | 'fine_notice';

interface CandidateMember {
    id: string;
    name: string;
    firstName: string;
    total: number;
    message: string;
    category: Category;
    count: number;
    phone: string;
    period: string;
}

interface LogRow {
    id: string;
    member_name: string;
    phone: string;
    category: Category | 'custom' | 'consolidated';
    period: string | null;
    message: string;
    status: 'queued' | 'sent' | 'failed' | 'simulated';
    error: string | null;
    created_at: string;
    sent_at: string | null;
}

export default function NotificationsPanel({ members, fees, groupConfig, currentTime, groupId, loans = [] }: NotificationsPanelProps) {
    const [view, setView] = useState<'enviar' | 'historial' | 'automatizacion'>('enviar');
    const [automation, setAutomation] = useState<{
        enabled: boolean;
        day1_reminder_enabled: boolean;
        day15_reminder_enabled: boolean;
        fine_notice_enabled: boolean;
        fine_notice_interval_days: number;
        dry_run: boolean;
    } | null>(null);
    const [loadingAutomation, setLoadingAutomation] = useState(false);
    const [savingAutomation, setSavingAutomation] = useState(false);
    const [runningNow, setRunningNow] = useState(false);
    const [randomSeed, setRandomSeed] = useState(0);
    const [categoryFilter, setCategoryFilter] = useState<'all' | Category>('all');
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [dryRun, setDryRun] = useState(true);
    const [sending, setSending] = useState(false);
    const [logs, setLogs] = useState<LogRow[]>([]);
    const [loadingLogs, setLoadingLogs] = useState(false);
    const [queueSize, setQueueSize] = useState(0);

    const availableMonths = useMemo(() => {
        const months = [];
        const currentYear = currentTime.getFullYear();
        for (let i = 0; i < 12; i++) {
            const d = new Date(currentYear, i, 1);
            const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const label = d.toLocaleString('es-ES', { month: 'long', year: 'numeric' })
                .replace(/^\w/, c => c.toUpperCase())
                .replace(' de ', ' De ');
            months.push({ label, value: val, date: new Date(d) });
        }
        return months;
    }, [currentTime]);

    const [selectedMonthIndex, setSelectedMonthIndex] = useState(() => {
        const currentVal = `${currentTime.getFullYear()}-${String(currentTime.getMonth() + 1).padStart(2, '0')}`;
        const idx = availableMonths.findIndex(m => m.value === currentVal);
        return idx !== -1 ? idx : currentTime.getMonth();
    });

    const selectedMonthObj = availableMonths[selectedMonthIndex];
    const selectedMonth = selectedMonthObj.value;

    const getMemberFullName = (m: Member) => {
        return `${m.last_name || ''} ${m.second_last_name || ''} ${m.first_name || ''} ${m.middle_name || ''}`.replace(/\s+/g, ' ').trim();
    };

    const getTypeLabel = (type: string) => {
        switch (type) {
            case 'fee': case 'Cuota': return 'Aporte';
            case 'agasajo': case 'Agasajo': return 'Agasajo';
            case 'adminFee': case 'admin_fee': case 'Gestión': return 'Gestión';
            case 'loan_payment': return 'Préstamo';
            default: return type;
        }
    };

    // Genera, para cada socio con deuda, DOS candidatos posibles: uno de recordatorio de pago
    // (solo el monto pendiente) y uno de aviso de multa (solo si tiene multa > 0).
    //
    // La multa de un cargo vencido se calcula EN VIVO (días de atraso x config), igual que en
    // Préstamos/Pagos -- fine_amount en la base solo se llena cuando el cargo ya se pagó, así
    // que no sirve para detectar multas de cargos todavía pendientes.
    const candidates = useMemo(() => {
        const loansMap = new Map(loans.map((l: any) => [l.id, l]));
        const userActiveLoanMap = new Map();
        loans.forEach((l: any) => {
            if (l.status === 'active' || l.status === 'approved') {
                userActiveLoanMap.set(l.user_id, l);
            }
        });

        // Devuelve no solo el monto de la multa, sino la base y los días usados para calcularla,
        // para poder explicarle al socio de dónde sale ese número (igual que el modal "Detalle
        // de Multa" que ya usan los admins en Préstamos/Pagos).
        const fineDetailsFor = (f: Fee) => {
            const config = getFineConfig(f.type, groupConfig);
            if (!checkOverdue(f, currentTime)) {
                return { fine: Number(f.fine_amount || 0), base: Number(f.amount), days: 0, config };
            }
            let base = Number(f.amount);
            if (f.type === 'loan_payment') {
                const loanId = (f as any).loan_id || f.notes?.match(/Préstamo\s+([a-f0-9-]+)/)?.[1];
                const loan = loanId ? loansMap.get(loanId) : userActiveLoanMap.get(f.user_id);
                if (loan && Number(loan.amount) > 0) {
                    base = Number(loan.amount) * (Number(loan.interest_rate) / 100);
                }
            }
            const days = calculateDaysOverdue(new Date(f.due_date), currentTime);
            const fine = calculateFineFromDays(base, days, config);
            return { fine, base, days, config };
        };

        type FeeWithFine = Fee & { liveFine: number; fineBase: number; fineDays: number; fineConfig: ReturnType<typeof getFineConfig> };
        const userDebtsMap: Record<string, FeeWithFine[]> = {};
        fees.forEach(f => {
            if (f.status !== 'paid' && (f.period || '') <= selectedMonth) {
                const pending = Number(f.amount) - Number(f.paid_amount || 0);
                if (pending > 0) {
                    if (!userDebtsMap[f.user_id]) userDebtsMap[f.user_id] = [];
                    const details = fineDetailsFor(f);
                    userDebtsMap[f.user_id].push({
                        ...f,
                        liveFine: details.fine,
                        fineBase: details.base,
                        fineDays: details.days,
                        fineConfig: details.config,
                    });
                }
            }
        });

        const result: CandidateMember[] = [];

        members.forEach((m, index) => {
            const pendingFees = userDebtsMap[m.user_id || m.id] || [];
            if (pendingFees.length === 0) return;

            const sortedPending = [...pendingFees].sort((a, b) => (a.period || '').localeCompare(b.period || ''));
            const firstName = m.first_name || 'Miembro';
            const phone = m.phone || m.telefono || '';
            const monthSeed = selectedMonth.split('-').reduce((acc, val) => acc + Number(val), 0);
            const s = index + randomSeed + monthSeed;

            const finedFees = sortedPending.filter(f => f.liveFine > 0);
            const unfinedFees = sortedPending;

            // Explica de dónde sale el monto de la multa (mismo desglose que ve el admin en el
            // modal "Detalle de Multa"), para que el socio no tenga que preguntar por qué es ese valor.
            const buildFineBreakdownLine = (f: typeof sortedPending[number]): string => {
                const { fineBase: base, fineDays: days, fineConfig: config, liveFine: fine } = f;
                const fineType = config.fineType || 'none';
                switch (fineType) {
                    case 'fixed':
                        return `   ↳ Multa fija: $${(parseFloat(String(config.fineAmount)) || 0).toFixed(2)}`;
                    case 'percentage_fixed': {
                        const pct = parseFloat(String(config.finePercentage)) || 0;
                        return `   ↳ Multa: $${base.toFixed(2)} × ${pct}% = $${fine.toFixed(2)}`;
                    }
                    case 'daily_simple': {
                        const dailyPct = parseFloat(String(config.fineDailyPercentage)) || 0;
                        return `   ↳ Multa: $${base.toFixed(2)} × ${dailyPct}%/día × ${days} días = $${fine.toFixed(2)}`;
                    }
                    case 'step_cumulative': {
                        const initialPct = parseFloat(String(config.fineInitialPercentage)) || 0;
                        const dailyPct = parseFloat(String(config.fineDailyPercentageStep)) || 0;
                        const extraDays = Math.max(0, days - 1);
                        return `   ↳ Multa: ${initialPct}% inicial + ${dailyPct}%/día × ${extraDays} días adicionales = $${fine.toFixed(2)}`;
                    }
                    default:
                        return '';
                }
            };

            const buildDebtList = (list: typeof sortedPending, withBreakdown = false) => {
                let debtList = "";
                let total = 0;
                list.forEach(f => {
                    const pending = Number(f.amount) - Number(f.paid_amount || 0);
                    const fine = f.liveFine;
                    const concept = getTypeLabel(f.type);
                    let dueDateInfo = "";
                    if (f.due_date) {
                        try {
                            const dateParts = f.due_date.split('T')[0].split('-');
                            if (dateParts.length === 3) {
                                dueDateInfo = ` *(Límite: ${dateParts[2]}/${dateParts[1]}/${dateParts[0]})*`;
                            }
                        } catch { /* ignore */ }
                    }
                    total += pending + fine;
                    debtList += `• ${concept}: $${pending.toFixed(2)}${dueDateInfo}${fine > 0 ? ` (+ $${fine.toFixed(2)} multa)` : ''}\n`;
                    if (withBreakdown && fine > 0) {
                        debtList += `${buildFineBreakdownLine(f)}\n`;
                    }
                });
                return { debtList: debtList.trim(), total };
            };

            // Candidato: Recordatorio de pago (todo lo pendiente)
            const { debtList: paymentDebtList, total: paymentTotal } = buildDebtList(unfinedFees);
            const structure = MATRIX.structures[s % MATRIX.structures.length];
            const greeting = MATRIX.greetings[s % MATRIX.greetings.length].replace('{name}', firstName);
            const intro = MATRIX.intros[s % MATRIX.intros.length];
            const policy = MATRIX.policies[s % MATRIX.policies.length];
            const instruction = MATRIX.instructions[s % MATRIX.instructions.length];
            const closing = MATRIX.closings[s % MATRIX.closings.length];
            const paymentMessage = structure
                .replace(/{greeting}/g, greeting)
                .replace(/{intro}/g, intro)
                .replace(/{debt_list}/g, paymentDebtList)
                .replace(/{total}/g, `$${paymentTotal.toFixed(2)}`)
                .replace(/{policy}/g, policy)
                .replace(/{instruction}/g, instruction)
                .replace(/{closing}/g, closing)
                .trim();

            result.push({
                id: `${m.user_id || m.id}-payment`,
                name: getMemberFullName(m),
                firstName,
                total: paymentTotal,
                message: paymentMessage,
                category: 'payment_reminder',
                count: unfinedFees.length,
                phone,
                period: selectedMonth,
            });

            // Candidato: Aviso de multa (solo cargos con multa > 0)
            if (finedFees.length > 0) {
                const { debtList: fineDebtList, total: fineTotal } = buildDebtList(finedFees, true);
                const fineStructure = MATRIX.fineStructures[s % MATRIX.fineStructures.length];
                const fineIntro = MATRIX.fineIntros[s % MATRIX.fineIntros.length];
                const fineInstruction = MATRIX.fineInstructions[s % MATRIX.fineInstructions.length];
                const fineMessage = fineStructure
                    .replace(/{greeting}/g, greeting)
                    .replace(/{fineIntro}/g, fineIntro)
                    .replace(/{debt_list}/g, fineDebtList)
                    .replace(/{total}/g, `$${fineTotal.toFixed(2)}`)
                    .replace(/{fineInstruction}/g, fineInstruction)
                    .replace(/{closing}/g, closing)
                    .trim();

                result.push({
                    id: `${m.user_id || m.id}-fine`,
                    name: getMemberFullName(m),
                    firstName,
                    total: fineTotal,
                    message: fineMessage,
                    category: 'fine_notice',
                    count: finedFees.length,
                    phone,
                    period: selectedMonth,
                });
            }
        });

        return result.sort((a, b) => a.name.localeCompare(b.name));
    }, [members, fees, randomSeed, selectedMonth, loans, groupConfig, currentTime]);

    const filteredCandidates = useMemo(() => {
        if (categoryFilter === 'all') return candidates;
        return candidates.filter(c => c.category === categoryFilter);
    }, [candidates, categoryFilter]);

    // Selección por defecto: todos los visibles según el filtro actual
    useEffect(() => {
        setSelectedIds(new Set(filteredCandidates.map(c => c.id)));
    }, [selectedMonth, categoryFilter, randomSeed]);

    const toggleSelected = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const toggleSelectAll = () => {
        if (selectedIds.size === filteredCandidates.length) {
            setSelectedIds(new Set());
        } else {
            setSelectedIds(new Set(filteredCandidates.map(c => c.id)));
        }
    };

    const shuffleMessages = () => {
        setRandomSeed(prev => prev + 1);
        toast.info('Mensajes variados');
    };

    const fetchLogs = async () => {
        if (!groupId) return;
        setLoadingLogs(true);
        try {
            const res = await fetch(`/api/admin/groups/${groupId}/notifications/logs`);
            if (!res.ok) throw new Error('Failed');
            const data = await res.json();
            setLogs(Array.isArray(data) ? data : []);
        } catch (err) {
            console.error(err);
            toast.error('No se pudo cargar el historial');
        } finally {
            setLoadingLogs(false);
        }
    };

    const fetchQueueSize = async () => {
        if (!groupId) return;
        try {
            const res = await fetch(`/api/admin/groups/${groupId}/notifications/queue-size`);
            if (!res.ok) return;
            const data = await res.json();
            setQueueSize(Number(data?.size) || 0);
        } catch { /* ignore */ }
    };

    const fetchAutomation = async () => {
        if (!groupId) return;
        setLoadingAutomation(true);
        try {
            const res = await fetch(`/api/admin/groups/${groupId}/notifications/automation`);
            if (!res.ok) throw new Error('Failed');
            const data = await res.json();
            setAutomation({
                enabled: !!data.enabled,
                day1_reminder_enabled: !!data.day1_reminder_enabled,
                day15_reminder_enabled: !!data.day15_reminder_enabled,
                fine_notice_enabled: !!data.fine_notice_enabled,
                fine_notice_interval_days: Number(data.fine_notice_interval_days) || 1,
                dry_run: !!data.dry_run,
            });
        } catch (err) {
            console.error(err);
            toast.error('No se pudo cargar la configuración de automatización');
        } finally {
            setLoadingAutomation(false);
        }
    };

    const saveAutomation = async (patch: Partial<NonNullable<typeof automation>>) => {
        if (!groupId || !automation) return;
        const next = { ...automation, ...patch };
        setAutomation(next);
        setSavingAutomation(true);
        try {
            const res = await fetch(`/api/admin/groups/${groupId}/notifications/automation`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(patch),
            });
            if (!res.ok) throw new Error('Failed');
            toast.success('Configuración guardada');
        } catch (err) {
            console.error(err);
            toast.error('No se pudo guardar la configuración');
        } finally {
            setSavingAutomation(false);
        }
    };

    const runAutomationNow = async () => {
        if (!groupId) return;
        setRunningNow(true);
        try {
            const res = await fetch(`/api/admin/groups/${groupId}/notifications/automation/run`, { method: 'POST' });
            if (!res.ok) throw new Error('Failed');
            const data = await res.json();
            toast.success(`Evaluados ${data.evaluated} socios con deuda, ${data.sent} notificaciones generadas`);
            fetchQueueSize();
        } catch (err) {
            console.error(err);
            toast.error('No se pudo ejecutar la automatización');
        } finally {
            setRunningNow(false);
        }
    };

    useEffect(() => {
        if (view === 'historial') fetchLogs();
        if (view === 'automatizacion' && !automation) fetchAutomation();
    }, [view, groupId]);

    useEffect(() => {
        fetchQueueSize();
        const interval = setInterval(fetchQueueSize, 15000);
        return () => clearInterval(interval);
    }, [groupId]);

    const handleSend = async () => {
        if (!groupId) return;
        const selected = filteredCandidates.filter(c => selectedIds.has(c.id));
        if (selected.length === 0) {
            toast.error('Selecciona al menos un socio');
            return;
        }

        setSending(true);
        try {
            const recipients = selected.map(c => ({
                userId: c.id.replace(/-(payment|fine)$/, ''),
                name: c.name,
                phone: c.phone,
                message: c.message,
                category: c.category,
                period: c.period,
            }));

            const res = await fetch(`/api/admin/groups/${groupId}/notifications/send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ recipients, dryRun }),
            });
            if (!res.ok) throw new Error('Failed to send');

            toast.success(
                dryRun
                    ? `${selected.length} notificaciones simuladas (modo prueba, no se envió nada real)`
                    : `${selected.length} notificaciones encoladas para envío`
            );
            fetchQueueSize();
            setView('historial');
            fetchLogs();
        } catch (err) {
            console.error(err);
            toast.error('Error al enviar las notificaciones');
        } finally {
            setSending(false);
        }
    };

    const fmt = (n: number) => '$' + n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const statusBadge = (status: LogRow['status']) => {
        const map: Record<LogRow['status'], { label: string; cls: string }> = {
            queued: { label: 'En cola', cls: 'bg-amber-50 text-amber-700 border-amber-100' },
            sent: { label: 'Enviado', cls: 'bg-emerald-50 text-emerald-700 border-emerald-100' },
            failed: { label: 'Falló', cls: 'bg-rose-50 text-rose-700 border-rose-100' },
            simulated: { label: 'Simulado', cls: 'bg-slate-100 text-slate-500 border-slate-200' },
        };
        const conf = map[status] || map.queued;
        return (
            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${conf.cls}`}>
                {conf.label}
            </span>
        );
    };

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-6 mb-2 w-full">
                <div>
                    <h2 className="text-3xl font-black text-slate-800 tracking-tighter flex items-center gap-3">
                        <Bell className="w-8 h-8 text-emerald-600" />
                        Centro de Notificaciones
                    </h2>
                    <p className="text-slate-500 font-medium mt-1">Recordatorios de pago y avisos de multa por WhatsApp.</p>
                </div>

                <div className="flex items-center gap-3">
                    {queueSize > 0 && (
                        <div className="flex items-center gap-2 px-4 py-2 bg-amber-50 border border-amber-100 rounded-2xl text-amber-700 text-xs font-bold">
                            <Clock className="w-4 h-4" />
                            {queueSize} en cola de envío
                        </div>
                    )}
                    <div className="flex bg-slate-100 rounded-2xl p-1">
                        <button
                            onClick={() => setView('enviar')}
                            className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 ${view === 'enviar' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                        >
                            <Megaphone className="w-4 h-4" /> Enviar
                        </button>
                        <button
                            onClick={() => setView('historial')}
                            className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 ${view === 'historial' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                        >
                            <History className="w-4 h-4" /> Historial
                        </button>
                        <button
                            onClick={() => setView('automatizacion')}
                            className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 ${view === 'automatizacion' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                        >
                            <Settings className="w-4 h-4" /> Automatización
                        </button>
                    </div>
                </div>
            </div>

            {view === 'enviar' ? (
                <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                    {/* Toolbar */}
                    <div className="p-6 border-b border-slate-100 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 bg-slate-50/50">
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => selectedMonthIndex > 0 && setSelectedMonthIndex(p => p - 1)}
                                disabled={selectedMonthIndex === 0}
                                className="w-9 h-9 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 hover:bg-white transition-all disabled:opacity-20"
                            >
                                <ChevronLeft className="w-5 h-5" />
                            </button>
                            <div className="flex items-center gap-2 px-4 py-2 bg-white rounded-xl border border-slate-200 min-w-[180px] justify-center">
                                <Calendar className="w-4 h-4 text-emerald-600" />
                                <span className="text-sm font-black text-slate-800">{selectedMonthObj.label}</span>
                            </div>
                            <button
                                onClick={() => selectedMonthIndex < availableMonths.length - 1 && setSelectedMonthIndex(p => p + 1)}
                                disabled={selectedMonthIndex === availableMonths.length - 1}
                                className="w-9 h-9 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 hover:bg-white transition-all disabled:opacity-20"
                            >
                                <ChevronRight className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="flex bg-white rounded-xl p-1 border border-slate-200">
                            <button
                                onClick={() => setCategoryFilter('all')}
                                className={`px-4 py-2 rounded-lg text-[11px] font-black uppercase tracking-wide transition-all ${categoryFilter === 'all' ? 'bg-slate-900 text-white' : 'text-slate-400 hover:text-slate-600'}`}
                            >
                                Todos
                            </button>
                            <button
                                onClick={() => setCategoryFilter('payment_reminder')}
                                className={`px-4 py-2 rounded-lg text-[11px] font-black uppercase tracking-wide transition-all flex items-center gap-1.5 ${categoryFilter === 'payment_reminder' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-600'}`}
                            >
                                <TrendingUp className="w-3.5 h-3.5" /> Recordatorio de Pago
                            </button>
                            <button
                                onClick={() => setCategoryFilter('fine_notice')}
                                className={`px-4 py-2 rounded-lg text-[11px] font-black uppercase tracking-wide transition-all flex items-center gap-1.5 ${categoryFilter === 'fine_notice' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-slate-600'}`}
                            >
                                <AlertTriangle className="w-3.5 h-3.5" /> Aviso de Multa
                            </button>
                        </div>

                        <button
                            onClick={shuffleMessages}
                            className="px-4 py-2.5 bg-white rounded-xl text-slate-400 hover:text-emerald-600 hover:shadow-sm border border-slate-200 transition-all flex items-center gap-2 text-xs font-bold"
                        >
                            <RefreshCw className="w-4 h-4" /> Variar Mensajes
                        </button>
                    </div>

                    {/* Dry run + select all + send */}
                    <div className="p-6 border-b border-slate-100 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
                        <div className="flex items-center gap-4">
                            <label className="flex items-center gap-3 cursor-pointer select-none">
                                <button
                                    type="button"
                                    onClick={() => setDryRun(prev => !prev)}
                                    className={`w-11 h-6 rounded-full transition-all relative ${dryRun ? 'bg-amber-400' : 'bg-emerald-600'}`}
                                >
                                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${dryRun ? '' : 'translate-x-5'}`} />
                                </button>
                                <span className="text-xs font-black text-slate-600 flex items-center gap-1.5">
                                    {dryRun ? <ShieldCheck className="w-4 h-4 text-amber-500" /> : <Send className="w-4 h-4 text-emerald-600" />}
                                    {dryRun ? 'Modo prueba (no envía mensajes reales)' : 'Envío real activado'}
                                </span>
                            </label>
                            <button
                                onClick={toggleSelectAll}
                                className="text-xs font-bold text-slate-400 hover:text-slate-600 underline"
                            >
                                {selectedIds.size === filteredCandidates.length ? 'Deseleccionar todos' : 'Seleccionar todos'}
                            </button>
                        </div>

                        <button
                            onClick={handleSend}
                            disabled={sending || selectedIds.size === 0}
                            className={`px-8 py-3 rounded-2xl text-white font-black text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 flex items-center gap-2.5 ${dryRun ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-200' : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-200'}`}
                        >
                            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                            {dryRun ? 'Simular Envío' : 'Enviar'} ({selectedIds.size})
                        </button>
                    </div>

                    {dryRun ? (
                        <div className="px-6 py-3 bg-amber-50 border-b border-amber-100 flex items-center gap-2.5 text-amber-700 text-xs font-bold">
                            <ShieldCheck className="w-4 h-4 shrink-0" />
                            Modo prueba activo: al enviar NO se manda ningún WhatsApp real. Se guarda en el Historial con estado &quot;Simulado&quot; para que veas exactamente qué se habría enviado. Apaga el switch cuando quieras enviar de verdad.
                        </div>
                    ) : (
                        <div className="px-6 py-3 bg-emerald-50 border-b border-emerald-100 flex items-center gap-2.5 text-emerald-700 text-xs font-bold">
                            <Send className="w-4 h-4 shrink-0" />
                            Envío real activo: al enviar, los mensajes se encolan y se mandan de verdad por WhatsApp (uno cada 10-60s). Revisa el Historial para ver el resultado de cada uno.
                        </div>
                    )}

                    {/* List */}
                    <div className="p-6 bg-slate-50/30 space-y-3 max-h-[600px] overflow-y-auto">
                        {filteredCandidates.length === 0 ? (
                            <div className="py-20 text-center text-slate-400">
                                <Calculator className="w-16 h-16 mx-auto mb-4 opacity-20" />
                                <p className="text-lg font-bold">Sin candidatos para este filtro.</p>
                            </div>
                        ) : (
                            filteredCandidates.map((c) => (
                                <div key={c.id} className={`bg-white rounded-2xl border shadow-sm overflow-hidden transition-all ${selectedIds.has(c.id) ? 'border-emerald-200' : 'border-slate-100 opacity-60'}`}>
                                    <div className="p-4 flex items-center justify-between bg-white border-b border-slate-50">
                                        <div className="flex items-center gap-3">
                                            <input
                                                type="checkbox"
                                                checked={selectedIds.has(c.id)}
                                                onChange={() => toggleSelected(c.id)}
                                                className="w-4 h-4 rounded accent-emerald-600"
                                            />
                                            <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center border-2 border-white shadow-sm font-black text-slate-500 text-xs">
                                                {c.name.split(' ').filter(n => n.length > 0).map(n => n[0]).slice(0, 2).join('')}
                                            </div>
                                            <div>
                                                <p className="font-bold text-slate-800 text-sm leading-none flex items-center gap-2">
                                                    {c.name}
                                                    {c.category === 'fine_notice' ? (
                                                        <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-100">Multa</span>
                                                    ) : (
                                                        <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-100">Pago</span>
                                                    )}
                                                </p>
                                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-tighter mt-1">
                                                    {fmt(c.total)} • {c.count} RECIBOS {!c.phone && '• SIN TELÉFONO'}
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="p-4 bg-slate-50/50">
                                        <div className="bg-emerald-50/50 border border-emerald-100/50 rounded-xl p-3 text-[13px] text-slate-600 whitespace-pre-wrap font-medium leading-relaxed italic">
                                            {c.message}
                                        </div>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            ) : view === 'historial' ? (
                <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                        <h3 className="text-sm font-black text-slate-700 uppercase tracking-wide">Historial de Notificaciones</h3>
                        <button onClick={fetchLogs} className="text-xs font-bold text-slate-400 hover:text-slate-600 flex items-center gap-1.5">
                            <RefreshCw className="w-3.5 h-3.5" /> Actualizar
                        </button>
                    </div>
                    <div className="overflow-x-auto">
                        {loadingLogs ? (
                            <div className="py-20 flex justify-center">
                                <Loader2 className="w-8 h-8 text-slate-300 animate-spin" />
                            </div>
                        ) : logs.length === 0 ? (
                            <div className="py-20 text-center text-slate-400">
                                <History className="w-16 h-16 mx-auto mb-4 opacity-20" />
                                <p className="text-lg font-bold">Aún no se ha enviado ninguna notificación.</p>
                            </div>
                        ) : (
                            <table className="w-full text-left">
                                <thead className="bg-slate-50 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                    <tr>
                                        <th className="px-6 py-3">Socio</th>
                                        <th className="px-6 py-3">Categoría</th>
                                        <th className="px-6 py-3">Período</th>
                                        <th className="px-6 py-3">Estado</th>
                                        <th className="px-6 py-3">Fecha</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50 text-sm">
                                    {logs.map(log => (
                                        <tr key={log.id} className="hover:bg-slate-50/50">
                                            <td className="px-6 py-3 font-bold text-slate-700 flex items-center gap-2">
                                                <User className="w-4 h-4 text-slate-300" /> {log.member_name}
                                            </td>
                                            <td className="px-6 py-3 text-slate-500">
                                                {log.category === 'fine_notice' ? 'Aviso de Multa' : log.category === 'payment_reminder' ? 'Recordatorio de Pago' : log.category === 'consolidated' ? 'Automático (Consolidado)' : 'Personalizado'}
                                            </td>
                                            <td className="px-6 py-3 text-slate-500">{log.period || '—'}</td>
                                            <td className="px-6 py-3">{statusBadge(log.status)}</td>
                                            <td className="px-6 py-3 text-slate-400 text-xs">
                                                {new Date(log.created_at).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>
                </div>
            ) : (
                <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                        <div>
                            <h3 className="text-sm font-black text-slate-700 uppercase tracking-wide flex items-center gap-2">
                                <CalendarClock className="w-4 h-4 text-emerald-600" /> Automatización
                            </h3>
                            <p className="text-xs text-slate-400 font-medium mt-1">
                                Día 1 y 15: recordatorio de pago. Desde el día 16 (1er día de atraso): aviso de multa, consolidado en un solo mensaje por persona por día.
                            </p>
                        </div>
                        {savingAutomation && <Loader2 className="w-4 h-4 text-slate-300 animate-spin" />}
                    </div>

                    {loadingAutomation || !automation ? (
                        <div className="py-20 flex justify-center">
                            <Loader2 className="w-8 h-8 text-slate-300 animate-spin" />
                        </div>
                    ) : (
                        <div className="p-6 space-y-5">
                            <div className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border border-slate-100">
                                <div>
                                    <p className="text-sm font-black text-slate-700">Automatización activa</p>
                                    <p className="text-xs text-slate-400 mt-0.5">Si está apagado, nada se evalúa ni se envía automáticamente.</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => saveAutomation({ enabled: !automation.enabled })}
                                    className={`w-11 h-6 rounded-full transition-all relative shrink-0 ${automation.enabled ? 'bg-emerald-600' : 'bg-slate-300'}`}
                                >
                                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${automation.enabled ? 'translate-x-5' : ''}`} />
                                </button>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <label className="flex items-center justify-between p-4 bg-white border border-slate-200 rounded-2xl cursor-pointer">
                                    <span className="text-sm font-bold text-slate-600">Recordatorio día 1 del mes</span>
                                    <input
                                        type="checkbox"
                                        checked={automation.day1_reminder_enabled}
                                        onChange={(e) => saveAutomation({ day1_reminder_enabled: e.target.checked })}
                                        className="w-4 h-4 accent-emerald-600"
                                    />
                                </label>
                                <label className="flex items-center justify-between p-4 bg-white border border-slate-200 rounded-2xl cursor-pointer">
                                    <span className="text-sm font-bold text-slate-600">Recordatorio día 15 (último día)</span>
                                    <input
                                        type="checkbox"
                                        checked={automation.day15_reminder_enabled}
                                        onChange={(e) => saveAutomation({ day15_reminder_enabled: e.target.checked })}
                                        className="w-4 h-4 accent-emerald-600"
                                    />
                                </label>
                                <label className="flex items-center justify-between p-4 bg-white border border-slate-200 rounded-2xl cursor-pointer">
                                    <span className="text-sm font-bold text-slate-600">Aviso de multa automático</span>
                                    <input
                                        type="checkbox"
                                        checked={automation.fine_notice_enabled}
                                        onChange={(e) => saveAutomation({ fine_notice_enabled: e.target.checked })}
                                        className="w-4 h-4 accent-emerald-600"
                                    />
                                </label>
                                <div className="flex items-center justify-between p-4 bg-white border border-slate-200 rounded-2xl">
                                    <span className="text-sm font-bold text-slate-600">Repetir aviso de multa cada</span>
                                    <div className="flex items-center gap-2">
                                        <input
                                            type="number"
                                            min={1}
                                            max={30}
                                            value={automation.fine_notice_interval_days}
                                            onChange={(e) => saveAutomation({ fine_notice_interval_days: Math.max(1, Number(e.target.value) || 1) })}
                                            className="w-16 px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-bold text-center"
                                        />
                                        <span className="text-xs font-bold text-slate-400">días</span>
                                    </div>
                                </div>
                            </div>

                            <label className="flex items-center justify-between p-4 bg-amber-50 border border-amber-100 rounded-2xl cursor-pointer">
                                <span className="text-sm font-bold text-amber-700 flex items-center gap-2">
                                    <ShieldCheck className="w-4 h-4" /> Modo prueba para la automatización (no envía mensajes reales)
                                </span>
                                <button
                                    type="button"
                                    onClick={() => saveAutomation({ dry_run: !automation.dry_run })}
                                    className={`w-11 h-6 rounded-full transition-all relative shrink-0 ${automation.dry_run ? 'bg-amber-400' : 'bg-emerald-600'}`}
                                >
                                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${automation.dry_run ? '' : 'translate-x-5'}`} />
                                </button>
                            </label>

                            <div className="flex items-center justify-between pt-2">
                                <p className="text-xs text-slate-400 max-w-md">
                                    El cron real corre todos los días. Usa "Ejecutar ahora" para probar la evaluación de hoy sin esperar al cron (respeta el modo prueba de arriba).
                                </p>
                                <button
                                    onClick={runAutomationNow}
                                    disabled={runningNow}
                                    className="px-6 py-3 bg-slate-900 hover:bg-black text-white text-xs font-black uppercase tracking-wider rounded-2xl shadow-lg transition-all active:scale-95 disabled:opacity-50 flex items-center gap-2 shrink-0"
                                >
                                    {runningNow ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                                    Ejecutar Ahora
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
