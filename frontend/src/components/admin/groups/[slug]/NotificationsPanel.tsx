'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock, Loader2, Search, Shield, ShieldCheck, UserCheck, Users, X, Zap } from 'lucide-react';
import { Member } from '@/app/admin/groups/[slug]/types';
import { toast } from 'sonner';
import { formatMemberName } from '@/lib/memberName';
import MemberStatusBadge from '@/components/groups/MemberStatusBadge';

const displayMemberName = (member: Member) => (formatMemberName(member) || 'Socio').toLowerCase();
const memberSearchable = (member: Member) =>
    `${member.first_name || ''} ${member.middle_name || ''} ${member.last_name || ''} ${member.second_last_name || ''}`.toLowerCase();
const matchesNameQuery = (searchable: string, query: string): boolean =>
    query.trim().toLowerCase().split(/\s+/).filter(Boolean).every(token => searchable.includes(token));

export default function NotificationsPanel({ groupId, cycleYear }: { groupId?: string; cycleYear?: number }) {
    const [automation, setAutomation] = useState<AutomationState | null>(null);
    const [loadingAutomation, setLoadingAutomation] = useState(false);
    const [savingAutomation, setSavingAutomation] = useState(false);
    const [showAutomation, setShowAutomation] = useState(false);
    const [previewMonth, setPreviewMonth] = useState<Date>(() => new Date());

    useEffect(() => {
        if (cycleYear) setPreviewMonth(previous => new Date(cycleYear, previous.getFullYear() === cycleYear ? previous.getMonth() : 0, 1));
    }, [cycleYear]);

    useEffect(() => {
        if (!groupId) return;
        let cancelled = false;
        setLoadingAutomation(true);
        fetch(`/api/admin/groups/${groupId}/notifications/automation`)
            .then(response => { if (!response.ok) throw new Error('Failed'); return response.json(); })
            .then(data => {
                if (cancelled) return;
                setAutomation({
                    enabled: !!data.enabled,
                    day1_reminder_enabled: !!data.day1_reminder_enabled,
                    day15_reminder_enabled: !!data.day15_reminder_enabled,
                    payment_days: Array.isArray(data.payment_days) && data.payment_days.length > 0
                        ? data.payment_days.map(Number).sort((a: number, b: number) => a - b)
                        : [1, 15],
                    fine_notice_enabled: !!data.fine_notice_enabled,
                    fine_notice_interval_days: Number(data.fine_notice_interval_days) || 1,
                    dry_run: !!data.dry_run,
                });
            })
            .catch(() => { if (!cancelled) toast.error('No se pudo cargar la configuración de automatización'); })
            .finally(() => { if (!cancelled) setLoadingAutomation(false); });
        return () => { cancelled = true; };
    }, [groupId]);

    const saveAutomation = async (patch: Partial<AutomationState>) => {
        if (!groupId || !automation) return;
        const previous = automation;
        setAutomation({ ...automation, ...patch });
        setSavingAutomation(true);
        try {
            const response = await fetch(`/api/admin/groups/${groupId}/notifications/automation`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(patch),
            });
            if (!response.ok) throw new Error('Failed');
            toast.success('Configuración guardada');
        } catch {
            setAutomation(previous);
            toast.error('No se pudo guardar la configuración');
        } finally {
            setSavingAutomation(false);
        }
    };

    const computeMonthSchedule = (year: number, month0: number) => {
        const lastDay = new Date(year, month0 + 1, 0).getDate();
        const on = !!automation?.enabled;
        const anchors = [...new Set(automation?.payment_days || [])]
            .filter(day => day >= 1 && day <= lastDay).sort((a, b) => a - b);
        const payment = new Set<number>();
        if (on) anchors.forEach(day => payment.add(day));
        const fine = new Set<number>();
        if (on && automation?.fine_notice_enabled) {
            const step = Math.max(1, automation.fine_notice_interval_days || 1);
            for (let i = 0; i < anchors.length; i++) {
                const end = i + 1 < anchors.length ? anchors[i + 1] : lastDay + 1;
                for (let day = anchors[i]; day < end && day <= lastDay; day += step) fine.add(day);
            }
        }
        return { payment, fine, lastDay };
    };

    return <>
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-xl font-black text-slate-900">Avisos automáticos</h2>
                {automation && <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${automation.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{automation.enabled ? 'Activos' : 'Desactivados'}</span>}
            </div>
            <p className="mt-2 text-sm text-slate-600">Define los días de recordatorio y los avisos de multa enviados automáticamente.</p>
            <button type="button" onClick={() => setShowAutomation(true)} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-4 font-bold text-white hover:bg-emerald-800">
                <Zap className="h-4 w-4" /> Configurar automatización
            </button>
        </div>
        {showAutomation && <AutomationModal
            cycleYear={cycleYear}
            automation={automation}
            loading={loadingAutomation}
            saving={savingAutomation}
            previewMonth={previewMonth}
            setPreviewMonth={setPreviewMonth}
            computeMonthSchedule={computeMonthSchedule}
            onSave={saveAutomation}
            onClose={() => setShowAutomation(false)}
        />}
    </>;
}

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
    cycleYear?: number;
    automation: AutomationState | null;
    loading: boolean;
    saving: boolean;
    previewMonth: Date;
    setPreviewMonth: React.Dispatch<React.SetStateAction<Date>>;
    computeMonthSchedule: (year: number, month0: number) => { payment: Set<number>; fine: Set<number>; lastDay: number };
    onSave: (patch: Partial<AutomationState>) => void;
    onClose: () => void;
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
    automation, loading, saving,
    previewMonth, setPreviewMonth, computeMonthSchedule, cycleYear,
    onSave, onClose,
}: AutomationModalProps) {
    const enabled = !!automation?.enabled;
    const fineOn = !!automation?.fine_notice_enabled;
    const interval = automation?.fine_notice_interval_days || 1;
    const anchors = [...(automation?.payment_days || [])].sort((a, b) => a - b);
    const MAX_ANCHORS = 4;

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

    const shiftMonth = (delta: number) => setPreviewMonth(new Date(cycleYear ?? year, Math.max(0, Math.min(11, month0 + delta)), 1));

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
                                    <li className="flex gap-2"><span className="text-emerald-500 font-black">·</span> Simula &ldquo;escribiendo…&rdquo; antes de enviar.</li>
                                    <li className="flex gap-2"><span className="text-emerald-500 font-black">·</span> Texto variado en cada envío, nunca idéntico.</li>
                                    <li className="flex gap-2"><span className="text-emerald-500 font-black">·</span> Tope diario y pausa automática si algo falla.</li>
                                </ul>
                            </div>

                        </div>

                        {/* PREVIEW CALENDARIO */}
                        <div className="p-6 bg-slate-50/70 border-t md:border-t-0 md:border-l border-slate-100">
                            <div className="flex items-center justify-between mb-4">
                                <button onClick={() => shiftMonth(-1)} disabled={month0 === 0} className="w-8 h-8 rounded-lg border border-slate-200 bg-white grid place-items-center text-slate-400 hover:text-slate-700 hover:border-slate-300 transition-all disabled:opacity-30" aria-label="Mes anterior">
                                    <ChevronLeft className="w-5 h-5" />
                                </button>
                                <div className="text-center">
                                    <p className="text-sm font-black text-slate-800 tracking-tight">{MESES_LARGOS[month0]} {year}</p>
                                    <p className="text-[10px] font-semibold text-slate-400">{lastDay} días</p>
                                </div>
                                <button onClick={() => shiftMonth(1)} disabled={month0 === 11} className="w-8 h-8 rounded-lg border border-slate-200 bg-white grid place-items-center text-slate-400 hover:text-slate-700 hover:border-slate-300 transition-all disabled:opacity-30" aria-label="Mes siguiente">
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

                {/* Footer */}
                <div className="flex items-center gap-3 flex-wrap px-6 py-4 border-t border-slate-100 bg-slate-50/70">
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        <Clock className="w-4 h-4 text-emerald-600" />
                        Evaluación diaria · <b className="text-slate-700 font-black">09:00 hora Ecuador</b> <span className="text-slate-400">(independiente del reloj simulado)</span>
                    </div>
                    <button
                        onClick={onClose}
                        className="ml-auto px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-lg shadow-emerald-200 transition-all active:scale-95"
                    >
                        Listo
                    </button>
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

export function RecipientsModal({ allMembers, initialMember, onSetNotificationMode, onSetGroupAdmin, onClose, getAvatarColor, onOpenSuspensionDetails }: {
    allMembers: Member[];
    initialMember?: Member;
    onSetNotificationMode: (memberId: string, mode: 'own' | 'head_only' | 'both') => Promise<unknown>;
    onSetGroupAdmin: (memberId: string, isGroupAdmin: boolean) => Promise<unknown>;
    onClose: () => void;
    getAvatarColor: (first: string, last: string) => string;
    onOpenSuspensionDetails?: (memberId: string) => void;
}) {
    const [searchQuery, setSearchQuery] = useState(() => initialMember ? memberSearchable(initialMember).trim() : '');
    const [savingId, setSavingId] = useState<string | null>(null);
    const [savingAdminId, setSavingAdminId] = useState<string | null>(null);

    const fullName = (m: Member) => displayMemberName(m);

    const dependentsOf = useCallback((headId: string) => allMembers.filter(m => m.family_head_id === headId), [allMembers]);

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
            .sort((a, b) => displayMemberName(a).localeCompare(displayMemberName(b)));
    }, [allMembers, searchQuery, dependentsOf]);

    const handleChangeMode = async (memberId: string, mode: 'own' | 'head_only' | 'both') => {
        setSavingId(memberId);
        try {
            await onSetNotificationMode(memberId, mode);
        } finally {
            setSavingId(null);
        }
    };

    const handleToggleGroupAdmin = async (memberId: string, current: boolean) => {
        setSavingAdminId(memberId);
        try {
            await onSetGroupAdmin(memberId, !current);
        } finally {
            setSavingAdminId(null);
        }
    };

    const AdminBadge = ({ member }: { member: Member }) => {
        const memberId = member.user_id || member.id;
        const isAdmin = !!member.is_group_admin;
        const saving = savingAdminId === memberId;
        return (
            <button
                type="button"
                disabled={saving}
                onClick={() => handleToggleGroupAdmin(memberId, isAdmin)}
                title={isAdmin ? 'Administrador del grupo -- recibe alertas del sistema automático de pagos' : 'Marcar como administrador del grupo'}
                className={`shrink-0 flex items-center gap-1 px-2 py-1 rounded-lg text-[9.5px] font-black uppercase tracking-wide transition-all disabled:opacity-50 ${isAdmin
                    ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-100 text-slate-400 border border-transparent hover:text-slate-600'
                    }`}
            >
                {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Shield className="w-3 h-3" />}
                Admin
            </button>
        );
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
                                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-xs shadow-sm border-2 border-white shrink-0 ${getAvatarColor(head.first_name || '', head.last_name || '')}`}>
                                        {head.first_name?.[0]}{head.last_name?.[0]}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="font-bold text-slate-800 text-sm truncate capitalize">{fullName(head)}</div>
                                        {head.status === 'suspended' && <MemberStatusBadge status={head.status} isActive={head.is_active} />}
                                        {head.status === 'suspended' && onOpenSuspensionDetails && <button type="button" onClick={() => onOpenSuspensionDetails(headId)} className="block rounded-lg py-1 text-left text-xs font-bold text-rose-800 underline underline-offset-2 hover:text-rose-950">Ver detalle de suspensión</button>}
                                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest flex items-center gap-1">
                                            <UserCheck className="w-3 h-3" /> {dependents.length > 0 ? 'Jefe de familia' : 'Independiente'}
                                        </div>
                                    </div>
                                    <AdminBadge member={head} />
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
                                                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center font-black text-[10px] shadow-sm border-2 border-white shrink-0 ${getAvatarColor(dep.first_name || '', dep.last_name || '')}`}>
                                                            {dep.first_name?.[0]}{dep.last_name?.[0]}
                                                        </div>
                                                        <span className="text-[13px] font-semibold text-slate-700 truncate capitalize">{fullName(dep)}</span>
                                                        {dep.status === 'suspended' && <MemberStatusBadge status={dep.status} isActive={dep.is_active} />}
                                                        {dep.status === 'suspended' && onOpenSuspensionDetails && <button type="button" onClick={() => onOpenSuspensionDetails(depId)} className="rounded-lg py-1 text-xs font-bold text-rose-800 underline underline-offset-2 hover:text-rose-950">Ver detalle de suspensión</button>}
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
                                                    <AdminBadge member={dep} />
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
