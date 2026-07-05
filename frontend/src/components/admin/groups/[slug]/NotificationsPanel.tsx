'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
    Bell, User, Send, RefreshCw, ChevronLeft, ChevronRight,
    Calendar, Calculator, History, Megaphone, AlertTriangle,
    Loader2, Clock, Settings, Play, CalendarClock, Search,
    X, Zap, ShieldCheck, Users, UserCheck
} from 'lucide-react';
import { Member, Fee } from '@/app/admin/groups/[slug]/types';
import { toast } from 'sonner';
import { checkOverdue, calculateDaysOverdue, getFineConfig, calculateFineFromDays } from '@/utils/financialUtils';

interface NotificationsPanelProps {
    members: Member[];
    allMembers?: Member[];
    onSetNotificationMode?: (memberId: string, mode: 'own' | 'head_only' | 'both') => Promise<any>;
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
        "Te recordamos los valores pendientes del ciclo {year} aún por cancelar:",
        "Aquí el detalle de tus obligaciones del año {year} que siguen pendientes:",
        "A continuación, los valores del período {year} que aún no han sido cubiertos:",
        "Te compartimos los pagos de {year} que constan como pendientes en el registro:",
        "Estos son los valores del ciclo {year} que están pendientes de regularización:",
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

// Nombre completo (apellidos primero, como en cédula): apellido, segundo apellido, nombre,
// segundo nombre. Se usa para MOSTRAR (no solo nombre+apellido) y para buscar.
const getMemberFullName = (m: Member) =>
    `${m.last_name || ''} ${m.second_last_name || ''} ${m.first_name || ''} ${m.middle_name || ''}`.replace(/\s+/g, ' ').trim();

// Búsqueda flexible por nombre: separa la consulta en palabras y exige que TODAS aparezcan
// en algún lugar del nombre completo (nombre, segundo nombre, apellido, segundo apellido),
// sin importar el orden -- así "vera je" o "je vera" encuentran a "Jenniffer Vera" igual.
const memberSearchable = (m: Member) =>
    `${m.first_name || ''} ${m.middle_name || ''} ${m.last_name || ''} ${m.second_last_name || ''}`.toLowerCase();

const matchesNameQuery = (searchable: string, query: string): boolean => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return tokens.every(t => searchable.includes(t));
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
    user_id?: string | null;
    member_name: string;
    phone: string;
    category: Category | 'custom' | 'consolidated';
    period: string | null;
    message: string;
    status: 'queued' | 'sent' | 'failed' | 'simulated';
    error: string | null;
    created_at: string;
    sent_at: string | null;
    notice_kind?: string | null;
}

export default function NotificationsPanel({ members, allMembers, onSetNotificationMode, fees, groupConfig, currentTime, groupId, loans = [] }: NotificationsPanelProps) {
    const [view, setView] = useState<'enviar' | 'historial' | 'automatizacion'>('enviar');
    const [automation, setAutomation] = useState<{
        enabled: boolean;
        day1_reminder_enabled: boolean;
        day15_reminder_enabled: boolean;
        payment_days: number[];
        fine_notice_enabled: boolean;
        fine_notice_interval_days: number;
        dry_run: boolean;
    } | null>(null);
    const [loadingAutomation, setLoadingAutomation] = useState(false);
    const [savingAutomation, setSavingAutomation] = useState(false);
    const [runningNow, setRunningNow] = useState(false);
    const [randomSeed, setRandomSeed] = useState(0);
    const [categoryFilter, setCategoryFilter] = useState<'all' | Category>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [sending, setSending] = useState(false);
    const [logs, setLogs] = useState<LogRow[]>([]);
    const [loadingLogs, setLoadingLogs] = useState(false);
    const [queueSize, setQueueSize] = useState(0);
    const [showAutomation, setShowAutomation] = useState(false);
    const [showRecipients, setShowRecipients] = useState(false);
    const [previewMonth, setPreviewMonth] = useState<Date>(() => new Date(currentTime.getFullYear(), currentTime.getMonth(), 1));
    const [logsByUser, setLogsByUser] = useState<Record<string, LogRow[]>>({});
    const [detailUser, setDetailUser] = useState<{ id: string; name: string } | null>(null);
    const [confirm, setConfirm] = useState<null | { title: string; message: string; confirmLabel: string; tone: 'emerald' | 'amber'; onConfirm: () => void }>(null);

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
                        const initialAmt = (base * initialPct / 100);
                        const dailyRate = (base * dailyPct / 100);
                        // El acumulado se calcula como (fine - initialAmt), no dailyRate*extraDays,
                        // para que los montos mostrados sumen exacto al total (sin desfase de
                        // redondeo al multiplicar la tasa diaria ya redondeada a 2 decimales).
                        const accruedAmt = fine - initialAmt;
                        return `   ↳ Multa: $${initialAmt.toFixed(2)} inicial (${initialPct}%) + $${accruedAmt.toFixed(2)} por atraso (${dailyPct}%/día × ${extraDays} días, ≈ $${dailyRate.toFixed(2)}/día) = $${fine.toFixed(2)}`;
                    }
                    default:
                        return '';
                }
            };

            const buildDebtList = (list: typeof sortedPending, withBreakdown = false) => {
                let debtList = "";
                let total = 0;

                const MESES = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
                const periodAbbr = (period: string) => {
                    const p = period?.split('-') || [];
                    return p.length >= 2 ? (MESES[parseInt(p[1]) - 1] ?? p[1]) : (period || '');
                };
                // includeYear: muestra el año solo en el primer grupo para establecer contexto
                const formatPeriods = (periods: string[], includeYear = false) => {
                    if (periods.length === 0) return '';
                    const sorted = [...new Set(periods)].sort();
                    const year = sorted[0].split('-')[0];
                    const abbrs = sorted.map(p => periodAbbr(p));
                    const nums = sorted.map(p => parseInt(p.split('-')[1] || '0'));
                    const consecutive = nums.length >= 3 && nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
                    const yearSuffix = includeYear ? ` ${year}` : '';
                    if (consecutive) return `${abbrs[0]}-${abbrs[abbrs.length - 1]}${yearSuffix}`;
                    return abbrs.join(', ') + yearSuffix;
                };

                // Agrupar todos los ítems por tipo (con y sin multa juntos)
                type Group = { pending: number; fines: number; count: number; concept: string; periods: string[]; fineItems: typeof list };
                const groups = new Map<string, Group>();
                list.forEach(f => {
                    const pending = Number(f.amount) - Number(f.paid_amount || 0);
                    const fine = f.liveFine;
                    if (!groups.has(f.type)) {
                        groups.set(f.type, { pending: 0, fines: 0, count: 0, concept: getTypeLabel(f.type), periods: [], fineItems: [] });
                    }
                    const g = groups.get(f.type)!;
                    g.pending += pending;
                    g.fines += fine;
                    g.count += 1;
                    if (f.period) g.periods.push(f.period);
                    if (fine > 0) g.fineItems.push(f);
                    total += pending + fine;
                });

                for (const [, g] of groups) {
                    const periodsLabel = g.periods.length > 0 ? formatPeriods(g.periods) : '';
                    const meta = [periodsLabel, g.count > 1 ? `${g.count} cuotas` : ''].filter(Boolean).join(' · ');
                    const metaStr = meta ? ` (${meta})` : '';
                    const fineLabel = g.fines > 0 ? ` + $${g.fines.toFixed(2)} multa` : '';
                    debtList += `• ${g.concept}${metaStr}: $${g.pending.toFixed(2)}${fineLabel}\n`;

                    // Desglose completo de fórmula por cada cuota con multa, prefijado con el mes
                    if (withBreakdown && g.fineItems.length > 0) {
                        g.fineItems.forEach(f => {
                            const mes = f.period ? periodAbbr(f.period) : '';
                            let dueLabel = '';
                            if (f.due_date) {
                                try {
                                    const p = f.due_date.split('T')[0].split('-');
                                    if (p.length === 3) dueLabel = ` (venc. ${p[2]}/${p[1]})`;
                                } catch { /* ignore */ }
                            }
                            const breakdown = buildFineBreakdownLine(f);
                            if (breakdown) {
                                const label = mes ? `${mes}${dueLabel}` : '';
                                const prefixed = label ? breakdown.replace('↳ Multa', `↳ ${label}`) : breakdown;
                                debtList += `${prefixed}\n`;
                            }
                        });
                    }
                }

                return { debtList: debtList.trim(), total };
            };

            // Mensaje consolidado: UN solo mensaje por persona que combina el bloque de
            // recordatorio de pago + el bloque de multa (solo si tiene multas activas).
            // Si pagan sus multas el bloque de multa desaparece automáticamente.
            const greeting = MATRIX.greetings[s % MATRIX.greetings.length].replace('{name}', firstName);
            const closing = MATRIX.closings[s % MATRIX.closings.length];

            const blocks: string[] = [greeting];

            // Lista unificada: desglose de multa inline bajo el ítem correspondiente
            const { debtList: paymentDebtList, total: paymentTotal } = buildDebtList(sortedPending, true);
            const year = selectedMonth.split('-')[0] ?? new Date().getFullYear().toString();
            const intro = MATRIX.intros[s % MATRIX.intros.length].replace('{year}', year);
            const policy = MATRIX.policies[s % MATRIX.policies.length];
            const instruction = MATRIX.instructions[s % MATRIX.instructions.length];
            blocks.push(`${intro}\n\n${paymentDebtList}\n\n💰 *Total a pagar: $${paymentTotal.toFixed(2)}*\n\n${policy}\n\n${instruction}`);

            // Si hay multas activas, agregar una línea de aviso antes del cierre
            if (finedFees.length > 0) {
                const fineInstruction = MATRIX.fineInstructions[s % MATRIX.fineInstructions.length];
                blocks.push(`🚨 ${fineInstruction}`);
            }

            blocks.push(closing);
            const consolidatedMessage = blocks.join('\n\n').trim();

            result.push({
                id: `${m.user_id || m.id}-consolidated`,
                name: getMemberFullName(m),
                firstName,
                total: paymentTotal,
                message: consolidatedMessage,
                category: finedFees.length > 0 ? 'fine_notice' : 'payment_reminder',
                count: sortedPending.length,
                phone,
                period: selectedMonth,
            });
        });

        return result.sort((a, b) => a.name.localeCompare(b.name));
    }, [members, fees, randomSeed, selectedMonth, loans, groupConfig, currentTime]);

    const filteredCandidates = useMemo(() => {
        let result = categoryFilter === 'all' ? candidates : candidates.filter(c => c.category === categoryFilter);
        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            result = result.filter(c => c.name.toLowerCase().includes(q));
        }
        return result;
    }, [candidates, categoryFilter, searchQuery]);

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

    // Trae los envíos del mes seleccionado y los agrupa por socio, para el badge de
    // "veces enviado" y el detalle por tarjeta.
    const fetchMonthLogs = async () => {
        if (!groupId) return;
        try {
            const res = await fetch(`/api/admin/groups/${groupId}/notifications/logs?period=${selectedMonth}`);
            if (!res.ok) return;
            const data: LogRow[] = await res.json();
            const map: Record<string, LogRow[]> = {};
            (Array.isArray(data) ? data : []).forEach(l => {
                const uid = l.user_id || '';
                if (!uid) return;
                if (!map[uid]) map[uid] = [];
                map[uid].push(l);
            });
            setLogsByUser(map);
        } catch { /* ignore */ }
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
                payment_days: Array.isArray(data.payment_days) && data.payment_days.length > 0
                    ? data.payment_days.map((d: any) => Number(d)).sort((a: number, b: number) => a - b)
                    : [1, 15],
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

    const runAutomationNow = async (userIds?: string[], clearTodayDuplicates?: boolean) => {
        if (!groupId) return;
        setRunningNow(true);
        try {
            const res = await fetch(`/api/admin/groups/${groupId}/notifications/automation/run`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(userIds && userIds.length > 0 ? { userIds, clearTodayDuplicates: !!clearTodayDuplicates } : {}),
            });
            if (!res.ok) throw new Error('Failed');
            const data = await res.json();
            toast.success(`Evaluados ${data.evaluated} socio${data.evaluated === 1 ? '' : 's'}${userIds ? ' seleccionado' + (data.evaluated === 1 ? '' : 's') : ' con deuda'}, ${data.sent} notificaciones generadas`);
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

    useEffect(() => {
        fetchMonthLogs();
    }, [groupId, selectedMonth]);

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
                userId: c.id.replace(/-(payment|fine|consolidated)$/, ''),
                name: c.name,
                phone: c.phone,
                message: c.message,
                category: c.category,
                period: c.period,
            }));

            const res = await fetch(`/api/admin/groups/${groupId}/notifications/send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ recipients, dryRun: false }),
            });
            if (!res.ok) throw new Error('Failed to send');

            toast.success(`${selected.length} notificaciones encoladas para envío`);
            fetchQueueSize();
            setSelectedIds(new Set());
            setTimeout(fetchMonthLogs, 1500);
        } catch (err) {
            console.error(err);
            toast.error('Error al enviar las notificaciones');
        } finally {
            setSending(false);
        }
    };

    const fmt = (n: number) => '$' + n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const openAutomation = () => {
        setShowAutomation(true);
        if (!automation) fetchAutomation();
    };

    // Confirmación antes de disparar envíos reales (ya no hay modo simulación).
    const requestSend = () => {
        const n = selectedIds.size;
        setConfirm({
            title: `Enviar ${n} ${n === 1 ? 'mensaje' : 'mensajes'}`,
            message: `Se enviarán mensajes reales por WhatsApp a ${n} ${n === 1 ? 'socio seleccionado' : 'socios seleccionados'}. Saldrán de forma escalonada (20–90s cada uno) para cuidar el número. ¿Continuar?`,
            confirmLabel: 'Sí, enviar',
            tone: 'emerald',
            onConfirm: () => { setConfirm(null); handleSend(); },
        });
    };

    const requestRun = () => {
        setConfirm({
            title: 'Ejecutar automatización ahora',
            message: 'Esto evaluará a TODOS los socios con deuda de hoy y les enviará notificaciones reales por WhatsApp (uno por persona). No hay simulación. ¿Continuar?',
            confirmLabel: 'Sí, ejecutar',
            tone: 'amber',
            onConfirm: () => { setConfirm(null); runAutomationNow(); },
        });
    };

    // Corre EXACTAMENTE la misma lógica de automatización (estructura de mensaje, dedup,
    // gatillos de multa/pago) pero solo para los socios elegidos -- para poder probar el
    // comportamiento real con WhatsApp real sin avisarle a todo el grupo.
    const requestRunTest = (userIds: string[], names: string[], clearTodayDuplicates: boolean) => {
        if (userIds.length === 0) return;
        setConfirm({
            title: `Probar con ${userIds.length} ${userIds.length === 1 ? 'socio' : 'socios'}`,
            message: clearTodayDuplicates
                ? `Se borrará el registro de HOY de estos socios y se ejecutará la automatización real (mismo mensaje y reglas del cron) SOLO para: ${names.join(', ')}. Se enviará un WhatsApp real a cada uno si les corresponde algún aviso hoy. ¿Continuar?`
                : `Se ejecutará la automatización real (mismo mensaje y reglas del cron) SOLO para: ${names.join(', ')}. Si ya recibieron un aviso hoy, se les saltará (no habrá reenvío). ¿Continuar?`,
            confirmLabel: 'Sí, probar',
            tone: 'amber',
            onConfirm: () => { setConfirm(null); runAutomationNow(userIds, clearTodayDuplicates); },
        });
    };

    // Espejo EXACTO del algoritmo del backend (computeFineDays + anclas de pago):
    // la grilla de multa re-ancla en cada día fijo elegido. Solo para previsualizar.
    const computeMonthSchedule = (year: number, month0: number) => {
        const lastDay = new Date(year, month0 + 1, 0).getDate();
        const on = !!automation?.enabled;
        const anchors = [...new Set(automation?.payment_days || [])]
            .filter(d => d >= 1 && d <= lastDay).sort((a, b) => a - b);
        const payment = new Set<number>();
        if (on) anchors.forEach(d => payment.add(d));
        const fine = new Set<number>();
        if (on && automation?.fine_notice_enabled) {
            const step = Math.max(1, automation.fine_notice_interval_days || 1);
            for (let i = 0; i < anchors.length; i++) {
                const start = anchors[i];
                const end = i + 1 < anchors.length ? anchors[i + 1] : lastDay + 1;
                for (let d = start; d < end && d <= lastDay; d += step) fine.add(d);
            }
        }
        return { payment, fine, lastDay };
    };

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
                    {allMembers && onSetNotificationMode && (
                        <button
                            onClick={() => setShowRecipients(true)}
                            className="flex items-center gap-2 px-5 py-2.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-black uppercase tracking-wider shadow-sm transition-all active:scale-95"
                        >
                            <Users className="w-4 h-4 text-violet-600" /> Destinatarios
                        </button>
                    )}
                    <button
                        onClick={openAutomation}
                        className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-slate-900 hover:bg-black text-white text-xs font-black uppercase tracking-wider shadow-lg transition-all active:scale-95"
                    >
                        <Zap className="w-4 h-4" /> Automatización
                    </button>
                </div>
            </div>

            {view === 'enviar' ? (
                <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                    {/* Toolbar: mes centrado + variar mensajes */}
                    <div className="px-6 py-4 border-b border-slate-100 grid grid-cols-3 items-center gap-4 bg-slate-50/50">
                        <div />
                        <div className="flex items-center justify-center gap-2">
                            <button
                                onClick={() => selectedMonthIndex > 0 && setSelectedMonthIndex(p => p - 1)}
                                disabled={selectedMonthIndex === 0}
                                className="w-9 h-9 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-white border border-transparent hover:border-slate-200 transition-all disabled:opacity-20"
                            >
                                <ChevronLeft className="w-5 h-5" />
                            </button>
                            <div className="flex items-center gap-2 px-5 py-2.5 bg-white rounded-xl border border-slate-200 shadow-sm min-w-[190px] justify-center">
                                <Calendar className="w-4 h-4 text-emerald-600" />
                                <span className="text-sm font-black text-slate-800">{selectedMonthObj.label}</span>
                            </div>
                            <button
                                onClick={() => selectedMonthIndex < availableMonths.length - 1 && setSelectedMonthIndex(p => p + 1)}
                                disabled={selectedMonthIndex === availableMonths.length - 1}
                                className="w-9 h-9 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-white border border-transparent hover:border-slate-200 transition-all disabled:opacity-20"
                            >
                                <ChevronRight className="w-5 h-5" />
                            </button>
                        </div>
                        <div className="flex justify-end">
                            <button
                                onClick={shuffleMessages}
                                className="px-4 py-2.5 bg-white rounded-xl text-slate-500 hover:text-emerald-600 hover:shadow-sm border border-slate-200 transition-all flex items-center gap-2 text-xs font-bold"
                            >
                                <RefreshCw className="w-4 h-4" /> Variar Mensajes
                            </button>
                        </div>
                    </div>

                    {/* Barra de búsqueda */}
                    <div className="px-6 pt-4 pb-0">
                        <div className="relative">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                                placeholder="Buscar persona..."
                                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-400 transition-all"
                            />
                        </div>
                    </div>

                    {/* Filtros + selección + envío */}
                    <div className="px-6 py-3 border-b border-slate-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2 flex-wrap">
                            <button
                                onClick={() => setCategoryFilter('all')}
                                className={`px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide transition-all border ${categoryFilter === 'all' ? 'bg-slate-900 text-white border-slate-900 shadow-sm' : 'bg-white text-slate-500 border-slate-200 hover:border-slate-400 hover:text-slate-700'}`}
                            >
                                Todos
                            </button>
                            <button
                                onClick={() => setCategoryFilter('fine_notice')}
                                className={`px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide transition-all border flex items-center gap-1.5 ${categoryFilter === 'fine_notice' ? 'bg-rose-600 text-white border-rose-600 shadow-sm' : 'bg-white text-slate-500 border-slate-200 hover:border-rose-300 hover:text-rose-600'}`}
                            >
                                <AlertTriangle className="w-3.5 h-3.5" /> Con Multas
                            </button>
                            <button
                                onClick={toggleSelectAll}
                                className="px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide transition-all border bg-white text-slate-500 border-slate-200 hover:border-slate-400 hover:text-slate-700"
                            >
                                {selectedIds.size === filteredCandidates.length ? 'Deseleccionar todos' : 'Seleccionar todos'}
                            </button>
                        </div>
                        <button
                            onClick={requestSend}
                            disabled={sending || selectedIds.size === 0}
                            className="px-8 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-lg shadow-emerald-200 transition-all active:scale-95 disabled:opacity-40 flex items-center gap-2.5"
                        >
                            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                            Enviar ({selectedIds.size})
                        </button>
                    </div>

                    {/* List */}
                    <div className="p-6 bg-slate-50/30 space-y-3 max-h-[600px] overflow-y-auto">
                        {filteredCandidates.length === 0 ? (
                            <div className="py-20 text-center text-slate-400">
                                <Calculator className="w-16 h-16 mx-auto mb-4 opacity-20" />
                                <p className="text-lg font-bold">Sin candidatos para este filtro.</p>
                            </div>
                        ) : (
                            filteredCandidates.map((c) => {
                                const uid = c.id.replace(/-consolidated$/, '');
                                const sends = logsByUser[uid] || [];
                                const sendCount = sends.length;
                                return (
                                <div key={c.id} className={`bg-white rounded-2xl border shadow-sm overflow-hidden transition-all ${selectedIds.has(c.id) ? 'border-emerald-200' : 'border-slate-100 opacity-60'}`}>
                                    <div className="p-4 flex items-center justify-between gap-3 bg-white border-b border-slate-50">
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
                                        <button
                                            onClick={() => setDetailUser({ id: uid, name: c.name })}
                                            title="Ver registro de envíos de esta persona"
                                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-black transition-all shrink-0 ${sendCount > 0 ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'border-slate-200 bg-white text-slate-400 hover:border-slate-300'}`}
                                        >
                                            <Send className="w-3 h-3" />
                                            {sendCount > 0 ? `${sendCount} ${sendCount === 1 ? 'envío' : 'envíos'}` : 'Sin envíos'}
                                        </button>
                                    </div>
                                    <div className="p-4 bg-slate-50/50">
                                        <div className="bg-emerald-50/50 border border-emerald-100/50 rounded-xl p-3 text-[13px] text-slate-600 whitespace-pre-wrap font-medium leading-relaxed italic">
                                            {c.message}
                                        </div>
                                    </div>
                                </div>
                                );
                            })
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
            ) : null}

            {showAutomation && (
                <AutomationModal
                    automation={automation}
                    loading={loadingAutomation}
                    saving={savingAutomation}
                    running={runningNow}
                    previewMonth={previewMonth}
                    setPreviewMonth={setPreviewMonth}
                    computeMonthSchedule={computeMonthSchedule}
                    onSave={saveAutomation}
                    onRun={requestRun}
                    onClose={() => setShowAutomation(false)}
                    members={members}
                    onRunTest={requestRunTest}
                />
            )}

            {showRecipients && allMembers && onSetNotificationMode && (
                <RecipientsModal
                    allMembers={allMembers}
                    onSetNotificationMode={onSetNotificationMode}
                    onClose={() => setShowRecipients(false)}
                />
            )}

            {confirm && (
                <ConfirmDialog
                    title={confirm.title}
                    message={confirm.message}
                    confirmLabel={confirm.confirmLabel}
                    tone={confirm.tone}
                    onConfirm={confirm.onConfirm}
                    onCancel={() => setConfirm(null)}
                />
            )}

            {detailUser && (
                <SendHistoryModal
                    name={detailUser.name}
                    logs={logsByUser[detailUser.id] || []}
                    onClose={() => setDetailUser(null)}
                />
            )}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Diálogo de confirmación reutilizable (antes de disparar envíos reales).
// ─────────────────────────────────────────────────────────────────────────────
function ConfirmDialog({ title, message, confirmLabel, tone, onConfirm, onCancel }: {
    title: string; message: string; confirmLabel: string; tone: 'emerald' | 'amber';
    onConfirm: () => void; onCancel: () => void;
}) {
    const toneCls = tone === 'amber'
        ? { chip: 'bg-amber-100 text-amber-600', btn: 'bg-amber-500 hover:bg-amber-600 shadow-amber-200' }
        : { chip: 'bg-emerald-100 text-emerald-600', btn: 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-200' };
    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4" onClick={onCancel}>
            <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
                <div className="p-6">
                    <div className={`w-12 h-12 rounded-2xl grid place-items-center mb-4 ${toneCls.chip}`}>
                        <Send className="w-5 h-5" />
                    </div>
                    <h3 className="text-lg font-black text-slate-800 tracking-tight">{title}</h3>
                    <p className="text-[13px] text-slate-500 mt-2 leading-relaxed">{message}</p>
                </div>
                <div className="flex gap-3 px-6 pb-6">
                    <button onClick={onCancel} className="flex-1 py-3 rounded-2xl border border-slate-200 bg-white text-slate-600 font-black text-sm hover:border-slate-300 hover:text-slate-800 transition-all">
                        Cancelar
                    </button>
                    <button onClick={onConfirm} className={`flex-1 py-3 rounded-2xl text-white font-black text-sm shadow-lg transition-all active:scale-95 ${toneCls.btn}`}>
                        {confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Modal de registro de envíos de una persona (se abre desde su tarjeta).
// ─────────────────────────────────────────────────────────────────────────────
const NOTICE_KIND_LABELS: Record<string, { label: string; cls: string }> = {
    'day1': { label: 'Recordatorio (día 1)', cls: 'bg-blue-50 text-blue-600 border-blue-200' },
    'day15': { label: 'Último aviso (día 15)', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    'fine': { label: 'Aviso de multa', cls: 'bg-rose-50 text-rose-600 border-rose-200' },
    'day1+fine': { label: 'Recordatorio + multa', cls: 'bg-violet-50 text-violet-600 border-violet-200' },
    'day15+fine': { label: 'Último aviso + multa', cls: 'bg-violet-50 text-violet-600 border-violet-200' },
};

function noticeKindTag(kind?: string | null) {
    if (!kind) return { label: 'Envío', cls: 'bg-slate-100 text-slate-500 border-slate-200' };
    return NOTICE_KIND_LABELS[kind] || { label: 'Envío', cls: 'bg-slate-100 text-slate-500 border-slate-200' };
}

function SendHistoryModal({ name, logs, onClose }: { name: string; logs: LogRow[]; onClose: () => void }) {
    const sorted = [...logs].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const statusLabel: Record<string, { label: string; cls: string }> = {
        queued: { label: 'En cola', cls: 'bg-amber-50 text-amber-700 border-amber-100' },
        sent: { label: 'Enviado', cls: 'bg-emerald-50 text-emerald-700 border-emerald-100' },
        failed: { label: 'Falló', cls: 'bg-rose-50 text-rose-700 border-rose-100' },
        simulated: { label: 'Simulado', cls: 'bg-slate-100 text-slate-500 border-slate-200' },
    };
    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 backdrop-blur-sm p-4 sm:p-8" onClick={onClose}>
            <div className="w-full max-w-2xl bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden my-4" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center gap-4 px-6 py-5 border-b border-slate-100 bg-gradient-to-b from-slate-50 to-white">
                    <div className="w-11 h-11 rounded-2xl grid place-items-center bg-slate-900 text-white shrink-0 font-black text-xs">
                        {name.split(' ').filter(n => n.length > 0).map(n => n[0]).slice(0, 2).join('')}
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-base font-black text-slate-800 tracking-tight leading-tight truncate">{name}</h2>
                        <p className="text-xs text-slate-500 font-medium">{sorted.length} {sorted.length === 1 ? 'envío registrado' : 'envíos registrados'} este mes</p>
                    </div>
                    <button onClick={onClose} className="ml-auto w-9 h-9 rounded-xl grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all" aria-label="Cerrar">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <div className="p-6 max-h-[65vh] overflow-y-auto space-y-3 bg-slate-50/40">
                    {sorted.length === 0 ? (
                        <div className="py-16 text-center text-slate-400">
                            <Send className="w-12 h-12 mx-auto mb-3 opacity-20" />
                            <p className="font-bold">Todavía no se le ha enviado ninguna notificación este mes.</p>
                        </div>
                    ) : (
                        sorted.map(log => {
                            const kind = noticeKindTag(log.notice_kind);
                            const st = statusLabel[log.status] || statusLabel.queued;
                            return (
                                <div key={log.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                    <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-50 flex-wrap">
                                        <span className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full border ${kind.cls}`}>{kind.label}</span>
                                        <span className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full border ${st.cls}`}>{st.label}</span>
                                        <span className="ml-auto text-[11px] font-bold text-slate-400 tabular-nums">
                                            {new Date(log.created_at).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                    </div>
                                    <div className="p-4">
                                        <p className="text-[12.5px] text-slate-600 whitespace-pre-wrap leading-relaxed">{log.message}</p>
                                        {log.error && <p className="mt-2 text-[11px] text-rose-500 font-semibold">Error: {log.error}</p>}
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Modal de Automatización — controles + previsualización del calendario del mes.
// Los cambios se guardan en vivo (onSave persiste cada toggle).
// ─────────────────────────────────────────────────────────────────────────────
interface AutomationState {
    enabled: boolean;
    day1_reminder_enabled: boolean;
    day15_reminder_enabled: boolean;
    payment_days: number[];
    fine_notice_enabled: boolean;
    fine_notice_interval_days: number;
    dry_run: boolean;
}

interface AutomationModalProps {
    automation: AutomationState | null;
    loading: boolean;
    saving: boolean;
    running: boolean;
    previewMonth: Date;
    setPreviewMonth: React.Dispatch<React.SetStateAction<Date>>;
    computeMonthSchedule: (year: number, month0: number) => { payment: Set<number>; fine: Set<number>; lastDay: number };
    onSave: (patch: Partial<AutomationState>) => void;
    onRun: () => void;
    onClose: () => void;
    members: Member[];
    onRunTest: (userIds: string[], names: string[], clearTodayDuplicates: boolean) => void;
}

const MESES_LARGOS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function Switch({ checked, onClick, tone = 'emerald' }: { checked: boolean; onClick: () => void; tone?: 'emerald' | 'amber' }) {
    const onColor = tone === 'amber' ? 'bg-amber-400' : 'bg-emerald-600';
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            onClick={onClick}
            className={`w-11 h-6 rounded-full transition-all relative shrink-0 ${checked ? onColor : 'bg-slate-300'}`}
        >
            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${checked ? 'translate-x-5' : ''}`} />
        </button>
    );
}

function AutomationModal({
    automation, loading, saving, running,
    previewMonth, setPreviewMonth, computeMonthSchedule,
    onSave, onRun, onClose, members, onRunTest,
}: AutomationModalProps) {
    const enabled = !!automation?.enabled;
    const fineOn = !!automation?.fine_notice_enabled;
    const interval = automation?.fine_notice_interval_days || 1;
    const anchors = [...(automation?.payment_days || [])].sort((a, b) => a - b);
    const MAX_ANCHORS = 4;

    const [testOpen, setTestOpen] = useState(false);
    const [testQuery, setTestQuery] = useState('');
    const [testIds, setTestIds] = useState<Set<string>>(new Set());
    const [testClearDupes, setTestClearDupes] = useState(false);

    const testCandidates = useMemo(() => {
        return members
            .map(m => ({ id: m.user_id || m.id, name: getMemberFullName(m) || 'Socio', searchable: memberSearchable(m) }))
            .filter(m => matchesNameQuery(m.searchable, testQuery))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [members, testQuery]);

    const toggleTestId = (id: string) => {
        setTestIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    };

    const handleRunTest = () => {
        const chosen = members.filter(m => testIds.has(m.user_id || m.id));
        onRunTest(chosen.map(m => m.user_id || m.id), chosen.map(m => m.first_name || 'Socio'), testClearDupes);
    };

    // Alterna un día como fijo (recordatorio). Máx 4, mínimo 1.
    const toggleAnchor = (day: number) => {
        if (!automation) return;
        const has = anchors.includes(day);
        if (has) {
            if (anchors.length <= 1) { toast.error('Debe quedar al menos 1 día fijo'); return; }
            onSave({ payment_days: anchors.filter(d => d !== day) });
        } else {
            if (anchors.length >= MAX_ANCHORS) { toast.error(`Máximo ${MAX_ANCHORS} días fijos`); return; }
            onSave({ payment_days: [...anchors, day].sort((a, b) => a - b) });
        }
    };

    const changeInterval = (n: number) => {
        const v = Math.min(10, Math.max(1, n));
        onSave({ fine_notice_interval_days: v });
    };

    const year = previewMonth.getFullYear();
    const month0 = previewMonth.getMonth();
    const { payment, fine, lastDay } = automation
        ? computeMonthSchedule(year, month0)
        : { payment: new Set<number>(), fine: new Set<number>(), lastDay: 30 };

    const fineDaysList = [...fine].sort((a, b) => a - b);
    const payDaysList = [...payment].sort((a, b) => a - b);
    const firstDow = (new Date(year, month0, 1).getDay() + 6) % 7; // lunes = 0

    const classify = (d: number) => {
        const p = payment.has(d), f = fine.has(d);
        if (p && f) return 'both';
        if (p) return 'pay';
        if (f) return 'fine';
        return 'plain';
    };
    const cellCls: Record<string, string> = {
        both: 'bg-violet-50 text-violet-600 border-violet-300 font-black',
        pay: 'bg-blue-50 text-blue-600 border-blue-200',
        fine: 'bg-rose-50 text-rose-600 border-rose-200',
        plain: 'bg-white text-slate-300 border-slate-100',
    };

    const shiftMonth = (delta: number) => setPreviewMonth(new Date(year, month0 + delta, 1));

    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 backdrop-blur-sm p-4 sm:p-8" onClick={onClose}>
            <div
                className="w-full max-w-4xl bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden my-4"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center gap-4 px-6 py-5 border-b border-slate-100 bg-gradient-to-b from-slate-50 to-white">
                    <div className="w-11 h-11 rounded-2xl grid place-items-center bg-emerald-100 text-emerald-700 border border-emerald-200 shrink-0">
                        <Zap className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-lg font-black text-slate-800 tracking-tight leading-tight">Automatización de Notificaciones</h2>
                        <p className="text-xs text-slate-500 font-medium">Envíos programados por WhatsApp · hora Ecuador</p>
                    </div>
                    {saving && <Loader2 className="w-4 h-4 text-slate-300 animate-spin ml-auto" />}
                    <button
                        onClick={onClose}
                        className={`w-9 h-9 rounded-xl grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all ${saving ? '' : 'ml-auto'}`}
                        aria-label="Cerrar"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {loading || !automation ? (
                    <div className="py-24 flex justify-center">
                        <Loader2 className="w-8 h-8 text-slate-300 animate-spin" />
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2">
                        {/* CONTROLES */}
                        <div className="p-6 flex flex-col gap-5">
                            {/* Master */}
                            <div className={`flex items-center gap-3 p-4 rounded-2xl border transition-all ${enabled ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'}`}>
                                <div>
                                    <p className="text-sm font-black text-slate-800">Automatización activa</p>
                                    <p className="text-[11px] text-slate-500">El sistema evalúa deudas y envía solo</p>
                                </div>
                                <div className="ml-auto">
                                    <Switch checked={enabled} onClick={() => onSave({ enabled: !enabled })} />
                                </div>
                            </div>

                            {/* Días fijos de recordatorio */}
                            <div className={`space-y-3 transition-opacity ${enabled ? '' : 'opacity-40 pointer-events-none'}`}>
                                <div className="flex items-center gap-2">
                                    <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" />
                                    <h3 className="text-[11px] font-black uppercase tracking-widest text-slate-500">Días fijos de recordatorio</h3>
                                    <span className="ml-auto text-[10px] font-black text-slate-400">{anchors.length}/{MAX_ANCHORS}</span>
                                </div>
                                <p className="text-[11px] text-slate-400 leading-relaxed -mt-1">
                                    Haz clic en el calendario para fijar hasta {MAX_ANCHORS} días de recordatorio. La grilla de multa se re-ancla en cada uno.
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    {anchors.length === 0 ? (
                                        <span className="text-[12px] text-slate-400 italic">Sin días fijos — elige al menos uno en el calendario.</span>
                                    ) : anchors.map(d => (
                                        <button
                                            key={d}
                                            onClick={() => toggleAnchor(d)}
                                            title="Quitar este día fijo"
                                            className="flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-xl border border-blue-200 bg-blue-50 text-blue-600 text-[12px] font-black hover:bg-blue-100 transition-all"
                                        >
                                            Día {d}
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Avisos de multa */}
                            <div className={`space-y-3 transition-opacity ${enabled ? '' : 'opacity-40 pointer-events-none'}`}>
                                <div className="flex items-center gap-2">
                                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                                    <h3 className="text-[11px] font-black uppercase tracking-widest text-slate-500">Avisos de multa</h3>
                                    <div className="ml-auto">
                                        <Switch checked={fineOn} onClick={() => onSave({ fine_notice_enabled: !fineOn })} />
                                    </div>
                                </div>
                                <p className="text-[11px] text-slate-400 leading-relaxed -mt-1">
                                    Recurrentes mientras la deuda siga vencida. La cadencia <b className="text-violet-500">re-ancla</b> en cada día fijo y rellena los huecos con el intervalo.
                                </p>
                                <div className={`flex items-center gap-3 p-2 pl-4 rounded-xl border border-slate-200 bg-white transition-opacity ${fineOn ? '' : 'opacity-40 pointer-events-none'}`}>
                                    <div className="flex flex-col">
                                        <span className="text-[13px] font-black text-slate-700">Cada {interval} {interval === 1 ? 'día' : 'días'}</span>
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">intervalo de multa</span>
                                    </div>
                                    <div className="ml-auto flex items-center gap-1.5">
                                        <button
                                            onClick={() => changeInterval(interval - 1)}
                                            disabled={interval <= 1}
                                            className="w-9 h-9 rounded-lg border border-slate-200 bg-white grid place-items-center text-slate-500 hover:text-rose-600 hover:border-rose-300 transition-all disabled:opacity-30 text-lg font-black"
                                            aria-label="Menos días"
                                        >−</button>
                                        <span className="w-8 text-center text-lg font-black text-slate-800 tabular-nums">{interval}</span>
                                        <button
                                            onClick={() => changeInterval(interval + 1)}
                                            disabled={interval >= 10}
                                            className="w-9 h-9 rounded-lg border border-slate-200 bg-white grid place-items-center text-slate-500 hover:text-rose-600 hover:border-rose-300 transition-all disabled:opacity-30 text-lg font-black"
                                            aria-label="Más días"
                                        >+</button>
                                    </div>
                                </div>
                            </div>

                            {/* Protocolo de envío natural (rellena y explica el comportamiento anti-baneo) */}
                            <div className="mt-auto rounded-2xl border border-slate-200 bg-gradient-to-b from-white to-slate-50 p-4">
                                <div className="flex items-center gap-2 mb-2.5">
                                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                                    <h3 className="text-[11px] font-black uppercase tracking-widest text-slate-500">Envío natural</h3>
                                </div>
                                <ul className="space-y-1.5 text-[11.5px] text-slate-500 leading-snug">
                                    <li className="flex gap-2"><span className="text-emerald-500 font-black">·</span> Pausas aleatorias de 20–90s entre cada mensaje.</li>
                                    <li className="flex gap-2"><span className="text-emerald-500 font-black">·</span> Simula "escribiendo…" antes de enviar.</li>
                                    <li className="flex gap-2"><span className="text-emerald-500 font-black">·</span> Texto variado en cada envío, nunca idéntico.</li>
                                    <li className="flex gap-2"><span className="text-emerald-500 font-black">·</span> Tope diario y pausa automática si algo falla.</li>
                                </ul>
                            </div>

                        </div>

                        {/* PREVIEW CALENDARIO */}
                        <div className="p-6 bg-slate-50/70 border-t md:border-t-0 md:border-l border-slate-100">
                            <div className="flex items-center justify-between mb-4">
                                <button onClick={() => shiftMonth(-1)} className="w-8 h-8 rounded-lg border border-slate-200 bg-white grid place-items-center text-slate-400 hover:text-slate-700 hover:border-slate-300 transition-all" aria-label="Mes anterior">
                                    <ChevronLeft className="w-5 h-5" />
                                </button>
                                <div className="text-center">
                                    <p className="text-sm font-black text-slate-800 tracking-tight">{MESES_LARGOS[month0]} {year}</p>
                                    <p className="text-[10px] font-semibold text-slate-400">{lastDay} días</p>
                                </div>
                                <button onClick={() => shiftMonth(1)} className="w-8 h-8 rounded-lg border border-slate-200 bg-white grid place-items-center text-slate-400 hover:text-slate-700 hover:border-slate-300 transition-all" aria-label="Mes siguiente">
                                    <ChevronRight className="w-5 h-5" />
                                </button>
                            </div>

                            <div className="grid grid-cols-7 gap-1.5 mb-1.5">
                                {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(d => (
                                    <span key={d} className="text-center text-[9px] font-black uppercase tracking-wide text-slate-400">{d}</span>
                                ))}
                            </div>
                            <div className="grid grid-cols-7 gap-1.5">
                                {Array.from({ length: firstDow }).map((_, i) => <div key={`e${i}`} />)}
                                {Array.from({ length: lastDay }).map((_, i) => {
                                    const d = i + 1;
                                    const kind = classify(d);
                                    const isAnchor = anchors.includes(d);
                                    return (
                                        <button
                                            key={d}
                                            onClick={() => toggleAnchor(d)}
                                            disabled={!enabled}
                                            title={isAnchor ? 'Quitar día fijo' : 'Fijar como día de recordatorio'}
                                            className={`aspect-square rounded-lg border flex items-center justify-center text-[13px] font-bold tabular-nums relative transition-all ${cellCls[kind]} ${isAnchor ? 'ring-2 ring-current ring-offset-1 ring-offset-slate-50' : 'hover:border-slate-400'} ${enabled ? 'cursor-pointer' : 'cursor-default'}`}
                                        >
                                            {d}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Leyenda */}
                            <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-4">
                                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500"><i className="w-3 h-3 rounded bg-blue-50 border border-blue-500 inline-block" /> Pago (día fijo)</span>
                                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500"><i className="w-3 h-3 rounded bg-rose-50 border border-rose-500 inline-block" /> Multa</span>
                                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500"><i className="w-3 h-3 rounded bg-violet-50 border border-violet-500 inline-block" /> Ambos</span>
                            </div>

                            {/* Resumen */}
                            <div className="mt-4 p-3.5 rounded-xl border border-dashed border-slate-300 bg-white text-[11.5px] text-slate-500 leading-relaxed">
                                {!enabled ? (
                                    <><b className="text-slate-700">Automatización desactivada.</b> No se programará ningún envío este mes.</>
                                ) : (
                                    <>
                                        Este mes: {fineOn ? <><b className="text-slate-700">{fineDaysList.length}</b> días de multa</> : 'multa desactivada'} · {payDaysList.length ? <><b className="text-slate-700">{payDaysList.length}</b> de pago ({payDaysList.join(', ')})</> : 'sin recordatorios de pago'}.
                                        {fineOn && <div className="mt-1.5 tabular-nums">Multa cada {interval} días → <b className="text-slate-700">{fineDaysList.join(', ')}</b></div>}
                                        {fineOn && anchors.length > 0 && <div className="mt-1 text-violet-500 font-semibold">↺ La grilla re-ancla en cada día fijo ({anchors.join(', ')}).</div>}
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* Modo prueba: correr la automatización real solo para socios elegidos */}
                {!loading && automation && (
                    <div className="border-t border-slate-100">
                        <button
                            onClick={() => setTestOpen(o => !o)}
                            className="w-full flex items-center gap-2 px-6 py-3 text-left hover:bg-slate-50 transition-all"
                        >
                            <ShieldCheck className="w-4 h-4 text-violet-600 shrink-0" />
                            <span className="text-[11px] font-black uppercase tracking-widest text-slate-500">
                                Modo prueba — probar con socios específicos
                            </span>
                            <span className="ml-auto text-[10px] font-bold text-slate-400">{testOpen ? 'Ocultar' : 'Mostrar'}</span>
                        </button>
                        {testOpen && (
                            <div className="px-6 pb-5">
                                <p className="text-[11px] text-slate-400 leading-relaxed mb-3">
                                    Corre la MISMA lógica del cron (estructura de mensaje, gatillos de multa/pago, control de duplicados) pero envía WhatsApp real solo a los socios que marques abajo — así puedes revisar el resultado sin avisarle a todo el grupo.
                                </p>
                                <div className="relative mb-2">
                                    <Search className="w-3.5 h-3.5 text-slate-300 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        value={testQuery}
                                        onChange={(e) => setTestQuery(e.target.value)}
                                        placeholder="Buscar socio..."
                                        className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-[12px] font-medium focus:outline-none focus:ring-2 focus:ring-violet-200"
                                    />
                                </div>
                                <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                                    {testCandidates.length === 0 ? (
                                        <p className="p-3 text-[12px] text-slate-400 italic">Sin resultados.</p>
                                    ) : testCandidates.map(m => (
                                        <label key={m.id} className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-slate-50">
                                            <input
                                                type="checkbox"
                                                checked={testIds.has(m.id)}
                                                onChange={() => toggleTestId(m.id)}
                                                className="w-3.5 h-3.5 rounded accent-violet-600"
                                            />
                                            <span className="text-[12.5px] font-semibold text-slate-700">{m.name}</span>
                                        </label>
                                    ))}
                                </div>
                                <label className="flex items-center gap-2.5 mt-3 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={testClearDupes}
                                        onChange={(e) => setTestClearDupes(e.target.checked)}
                                        className="w-3.5 h-3.5 rounded accent-violet-600"
                                    />
                                    <span className="text-[11.5px] font-semibold text-slate-600">
                                        Ignorar duplicados de hoy <span className="text-slate-400 font-normal">(borra su registro de hoy antes de probar, para poder reenviar)</span>
                                    </span>
                                </label>
                                <div className="flex items-center gap-3 mt-3">
                                    <span className="text-[11px] font-bold text-slate-400">{testIds.size} seleccionado{testIds.size === 1 ? '' : 's'}</span>
                                    <button
                                        onClick={handleRunTest}
                                        disabled={running || testIds.size === 0}
                                        className="ml-auto px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-black uppercase tracking-wide shadow-lg shadow-violet-200 transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none flex items-center gap-2"
                                    >
                                        {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                                        Probar con seleccionados
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* Footer */}
                <div className="flex items-center gap-3 flex-wrap px-6 py-4 border-t border-slate-100 bg-slate-50/70">
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <Clock className="w-4 h-4 text-emerald-600" />
                        Evaluación diaria · <b className="text-slate-700 font-black">09:00 hora Ecuador</b> <span className="text-slate-400">(independiente del reloj simulado)</span>
                    </div>
                    <div className="ml-auto flex items-center gap-2">
                        <button
                            onClick={onRun}
                            disabled={running || !automation}
                            className="px-5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-black hover:text-slate-900 hover:border-slate-300 transition-all flex items-center gap-2 disabled:opacity-50"
                        >
                            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                            Ejecutar ahora
                        </button>
                        <button
                            onClick={onClose}
                            className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-lg shadow-emerald-200 transition-all active:scale-95"
                        >
                            Listo
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Modal "Destinatarios": decide a qué teléfono le llegan las notificaciones de cada
// dependiente. Reutiliza la relación Cabeza de Familia que ya existe (misma que ve
// Préstamos/Pagos) -- NO redirige automáticamente por tener jefe asignado, ya que ese
// vínculo a veces existe solo para agrupar préstamos con dependientes adultos que
// quieren seguir recibiendo sus propios avisos. El modo se elige explícitamente aquí.
// ─────────────────────────────────────────────────────────────────────────────
const NOTIFICATION_MODES: { value: 'own' | 'head_only' | 'both'; label: string; hint: string }[] = [
    { value: 'own', label: 'Propios', hint: 'Recibe sus propios avisos' },
    { value: 'head_only', label: 'Al jefe', hint: 'Van solo al jefe de familia' },
    { value: 'both', label: 'Ambos', hint: 'Jefe y dependiente reciben' },
];

function RecipientsModal({ allMembers, onSetNotificationMode, onClose }: {
    allMembers: Member[];
    onSetNotificationMode: (memberId: string, mode: 'own' | 'head_only' | 'both') => Promise<any>;
    onClose: () => void;
}) {
    const [searchQuery, setSearchQuery] = useState('');
    const [savingId, setSavingId] = useState<string | null>(null);

    const fullName = (m: Member) => getMemberFullName(m) || 'Socio';

    const dependentsOf = (headId: string) => allMembers.filter(m => m.family_head_id === headId);

    // Solo se listan como "familia" arriba los que NO son dependientes de alguien más --
    // sus dependientes (si tienen) se muestran anidados debajo.
    const topLevel = useMemo(() => {
        return allMembers
            .filter(m => !m.family_head_id)
            .filter(m => {
                if (!searchQuery.trim()) return true;
                const deps = dependentsOf(m.user_id || m.id);
                return matchesNameQuery(memberSearchable(m), searchQuery) || deps.some(d => matchesNameQuery(memberSearchable(d), searchQuery));
            })
            .sort((a, b) => fullName(a).localeCompare(fullName(b)));
    }, [allMembers, searchQuery]);

    const handleChangeMode = async (memberId: string, mode: 'own' | 'head_only' | 'both') => {
        setSavingId(memberId);
        try {
            await onSetNotificationMode(memberId, mode);
        } finally {
            setSavingId(null);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 backdrop-blur-sm p-4 sm:p-8" onClick={onClose}>
            <div
                className="w-full max-w-2xl bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden my-4"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center gap-4 px-6 py-5 border-b border-slate-100 bg-gradient-to-b from-slate-50 to-white">
                    <div className="w-11 h-11 rounded-2xl grid place-items-center bg-violet-100 text-violet-700 border border-violet-200 shrink-0">
                        <Users className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-lg font-black text-slate-800 tracking-tight leading-tight">Destinatarios de Notificación</h2>
                        <p className="text-xs text-slate-500 font-medium">Quién recibe el WhatsApp de cada socio</p>
                    </div>
                    <button
                        onClick={onClose}
                        className="w-9 h-9 rounded-xl grid place-items-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all ml-auto"
                        aria-label="Cerrar"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <div className="px-6 pt-4 pb-2">
                    <p className="text-[11.5px] text-slate-400 leading-relaxed mb-3">
                        Esto es opcional y no depende de tener un jefe de familia asignado para Préstamos -- solo se aplica a quien elijas explícitamente aquí abajo.
                    </p>
                    <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-300 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Buscar socio o familiar..."
                            className="w-full pl-8 pr-3 py-2.5 rounded-xl border border-slate-200 text-[12.5px] font-medium focus:outline-none focus:ring-2 focus:ring-violet-200"
                        />
                    </div>
                </div>

                <div className="max-h-[55vh] overflow-y-auto px-6 pb-6 space-y-3">
                    {topLevel.length === 0 ? (
                        <p className="text-center text-slate-400 text-sm py-10">Sin resultados.</p>
                    ) : topLevel.map(head => {
                        const headId = head.user_id || head.id;
                        const dependents = dependentsOf(headId);
                        return (
                            <div key={headId} className="rounded-2xl border border-slate-200 overflow-hidden">
                                <div className="flex items-center gap-3 p-3 bg-slate-50/70">
                                    <div className="w-9 h-9 rounded-xl bg-slate-200 text-slate-600 flex items-center justify-center font-black text-xs shadow-sm shrink-0">
                                        {head.first_name?.[0]}{head.last_name?.[0]}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="font-bold text-slate-800 text-sm truncate">{fullName(head)}</div>
                                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest flex items-center gap-1">
                                            <UserCheck className="w-3 h-3" /> {dependents.length > 0 ? 'Jefe de familia' : 'Independiente'}
                                        </div>
                                    </div>
                                </div>

                                {dependents.length > 0 && (
                                    <div className="divide-y divide-slate-100">
                                        {dependents.map(dep => {
                                            const depId = dep.user_id || dep.id;
                                            const mode = dep.notification_mode || 'own';
                                            const saving = savingId === depId;
                                            return (
                                                <div key={depId} className="p-3 pl-4 flex flex-col sm:flex-row sm:items-center gap-2.5">
                                                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                                        <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-black text-[10px] shrink-0">
                                                            {dep.first_name?.[0]}{dep.last_name?.[0]}
                                                        </div>
                                                        <span className="text-[13px] font-semibold text-slate-700 truncate">{fullName(dep)}</span>
                                                        {saving && <Loader2 className="w-3.5 h-3.5 text-slate-300 animate-spin shrink-0" />}
                                                    </div>
                                                    <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-1 shrink-0">
                                                        {NOTIFICATION_MODES.map(opt => (
                                                            <button
                                                                key={opt.value}
                                                                title={opt.hint}
                                                                disabled={saving}
                                                                onClick={() => handleChangeMode(depId, opt.value)}
                                                                className={`px-3 py-1.5 rounded-lg text-[10.5px] font-black uppercase tracking-wide transition-all disabled:opacity-50 ${mode === opt.value
                                                                    ? 'bg-violet-600 text-white shadow-sm'
                                                                    : 'text-slate-500 hover:text-slate-800 hover:bg-white'
                                                                    }`}
                                                            >
                                                                {opt.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
