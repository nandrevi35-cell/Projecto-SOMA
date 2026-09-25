"use client";

import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

interface ProposedAllocation {
    chargeId: string;
    amount: number;
    fine: number;
}

interface ReceiptReviewRow {
    intake_id: string;
    phone: string;
    caption: string | null;
    mimetype: string;
    received_at: string;
    processed_at: string | null;
    voucher_id: string | null;
    dismissed_at: string | null;
    dismissed_by: string | null;
    voucher_source: string | null;
    phone_match_count: number | null;
    matched_group_id: string | null;
    receipt_type: string | null;
    confidence_score: string | null;
    parsed_amount: string | null;
    parsed_date: string | null;
    parsed_bank_name: string | null;
    parsed_transaction_id: string | null;
    allocation_strategy: string | null;
    proposed_allocations: ProposedAllocation[] | null;
    leftover_amount: string | null;
    matched_first_name: string | null;
    matched_last_name: string | null;
    matched_group_name: string | null;
}

interface WindowMetrics {
    ingested: number;
    autoApplied: number;
    manual: number;
    pending: number;
    unidentified: number;
    duplicates: number;
    unreadable: number;
}
interface HealthMetrics {
    last24h: WindowMetrics;
    last7d: WindowMetrics;
}

interface Calibration {
    windowDays: number;
    resolved: number;
    autoApplied: number;
    manual: number;
    coverage: number | null;
    proposalAccuracy: { eligible: number; matched: number; rate: number | null };
}

type Outcome = { label: string; tone: 'green' | 'blue' | 'amber' | 'rose' | 'slate' };

// Desenlace real de cada comprobante (ya no es solo "modo sombra": la autonomía aplica
// pagos de verdad). Se deriva de las columnas del intake + el voucher asociado.
function outcomeOf(row: ReceiptReviewRow): Outcome {
    if (row.voucher_source === 'auto_applied') return { label: 'Auto-aplicado', tone: 'green' };
    if (row.voucher_id) return { label: 'Registrado a mano', tone: 'blue' };
    if (row.dismissed_by === 'auto') return { label: 'Duplicado', tone: 'slate' };
    if (row.dismissed_at) return { label: 'Descartado', tone: 'slate' };
    if (row.phone_match_count === 1) return { label: 'Pendiente', tone: 'amber' };
    return { label: 'Sin identificar', tone: 'rose' };
}

const TONE_CLASSES: Record<Outcome['tone'], string> = {
    green: 'bg-emerald-50 text-emerald-700',
    blue: 'bg-blue-50 text-blue-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
    slate: 'bg-slate-100 text-slate-600',
};

// Postgres entrega los timestamps históricos sin offset. En SOMA se guardan en UTC;
// añadirlo explícitamente evita que el navegador interprete "18:21" como hora local.
export function formatReceiptReceivedAt(value: string): string {
    const utcValue = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)
        ? value
        : `${value.replace(' ', 'T')}Z`;
    const date = new Date(utcValue);
    if (Number.isNaN(date.getTime())) return 'Fecha no disponible';
    return new Intl.DateTimeFormat('es-EC', {
        timeZone: 'America/Guayaquil',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).format(date);
}

const METRIC_TILES: { key: keyof WindowMetrics; label: string; accent: string }[] = [
    { key: 'ingested', label: 'Recibidos', accent: 'text-slate-800' },
    { key: 'autoApplied', label: 'Auto-aplicados', accent: 'text-emerald-600' },
    { key: 'manual', label: 'A mano', accent: 'text-blue-600' },
    { key: 'pending', label: 'Pendientes', accent: 'text-amber-600' },
    { key: 'unidentified', label: 'Sin identificar', accent: 'text-rose-600' },
    { key: 'duplicates', label: 'Duplicados', accent: 'text-slate-500' },
    { key: 'unreadable', label: 'Ilegibles', accent: 'text-slate-500' },
];

export default function ReceiptReviewPage() {
    const [rows, setRows] = useState<ReceiptReviewRow[]>([]);
    const [health, setHealth] = useState<HealthMetrics | null>(null);
    const [calibration, setCalibration] = useState<Calibration | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [expandedId, setExpandedId] = useState<string | null>(null);

    const load = async () => {
        setLoading(true);
        setError(null);
        try {
            const [listRes, healthRes, calRes] = await Promise.all([
                fetch('/api/admin/receipt-review', { cache: 'no-store' }),
                fetch('/api/admin/receipt-review/health', { cache: 'no-store' }),
                fetch('/api/admin/receipt-review/calibration?days=90', { cache: 'no-store' }),
            ]);
            if (!listRes.ok) throw new Error('request failed');
            const data = await listRes.json();
            setRows(Array.isArray(data) ? data : []);
            if (healthRes.ok) setHealth(await healthRes.json());
            if (calRes.ok) setCalibration(await calRes.json());
        } catch {
            setError('No se pudieron cargar los comprobantes.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, []);

    const matchLabel = (row: ReceiptReviewRow) => {
        if (!row.phone_match_count) return 'sin coincidencia';
        if (row.phone_match_count > 1) return `ambiguo (${row.phone_match_count} grupos)`;
        if (row.matched_first_name) return `${row.matched_first_name} ${row.matched_last_name || ''}`.trim();
        return '—';
    };

    const confidencePct = (row: ReceiptReviewRow) => {
        if (row.confidence_score === null || row.confidence_score === undefined) return '—';
        return `${Math.round(Number(row.confidence_score) * 100)}%`;
    };

    return (
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-2xl font-bold text-slate-800">Comprobantes de WhatsApp</h1>
                    <p className="text-sm text-slate-500 mt-1 max-w-2xl">
                        Salud del registro automático y qué pasó con cada comprobante recibido. Los que quedan
                        <span className="text-rose-600 font-medium"> sin identificar</span> o
                        <span className="text-amber-600 font-medium"> pendientes</span> son los que necesitan tu atención.
                    </p>
                </div>
                <button
                    onClick={load}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition shrink-0"
                >
                    <RefreshCw className="w-4 h-4" /> Actualizar
                </button>
            </div>

            {health && (
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mb-6">
                    {METRIC_TILES.map((tile) => (
                        <div key={tile.key} className="bg-white rounded-2xl shadow-sm border border-slate-100 px-4 py-3">
                            <div className="text-xs text-slate-500">{tile.label}</div>
                            <div className={`text-2xl font-bold ${tile.accent}`}>{health.last7d[tile.key]}</div>
                            <div className="text-[11px] text-slate-400">24h: {health.last24h[tile.key]}</div>
                        </div>
                    ))}
                </div>
            )}
            {health && (
                <p className="text-xs text-slate-400 mb-6 -mt-3">Número grande: últimos 7 días · pequeño: últimas 24h.</p>
            )}

            {calibration && calibration.resolved > 0 && (
                <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-5 mb-6">
                    <h2 className="text-sm font-semibold text-slate-700 mb-1">Calibración de la autonomía · últimos {calibration.windowDays} días</h2>
                    <p className="text-xs text-slate-500 mb-4 max-w-3xl">
                        Cuánto trabajo ahorra el registro automático y qué tan confiable es. La <span className="font-medium">exactitud</span> compara,
                        en los pagos que resolviste manualmente, la propuesta del sistema frente a lo que finalmente asignaste.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="rounded-xl bg-slate-50 px-4 py-3">
                            <div className="text-xs text-slate-500">Cobertura</div>
                            <div className="text-3xl font-bold text-emerald-600">
                                {calibration.coverage !== null ? `${Math.round(calibration.coverage * 100)}%` : '—'}
                            </div>
                            <div className="text-xs text-slate-400 mt-1">
                                {calibration.autoApplied} de {calibration.resolved} pagos resueltos los aplicó la máquina sola.
                            </div>
                        </div>
                        <div className="rounded-xl bg-slate-50 px-4 py-3">
                            <div className="text-xs text-slate-500">Exactitud de la propuesta</div>
                            <div className="text-3xl font-bold text-blue-600">
                                {calibration.proposalAccuracy.rate !== null ? `${Math.round(calibration.proposalAccuracy.rate * 100)}%` : '—'}
                            </div>
                            <div className="text-xs text-slate-400 mt-1">
                                {calibration.proposalAccuracy.rate !== null
                                    ? `En ${calibration.proposalAccuracy.matched} de ${calibration.proposalAccuracy.eligible} pagos manuales con propuesta limpia, la máquina había acertado exacto.`
                                    : 'Aún no hay pagos manuales con una propuesta limpia para comparar.'}
                            </div>
                        </div>
                    </div>
                    {calibration.proposalAccuracy.rate !== null && calibration.proposalAccuracy.rate >= 0.9 && calibration.proposalAccuracy.eligible >= 10 && (
                        <p className="text-xs text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2 mt-3">
                            La máquina viene acertando muy seguido — hay margen para ampliar la autonomía con confianza.
                        </p>
                    )}
                </div>
            )}

            {error && <div className="mb-4 p-4 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>}

            {loading ? (
                <div className="text-center py-20 text-slate-400">Cargando...</div>
            ) : rows.length === 0 ? (
                <div className="text-center py-20 text-slate-400">Todavía no llegó ningún comprobante por WhatsApp.</div>
            ) : (
                <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
                    <div className="divide-y divide-slate-100 lg:hidden">
                        {rows.map(row => { const outcome = outcomeOf(row); return <details key={row.intake_id} className="p-4"><summary className="cursor-pointer list-none"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-bold text-slate-900">{matchLabel(row)}</p><p className="mt-1 text-xs text-slate-500">{formatReceiptReceivedAt(row.received_at)} · {row.matched_group_name || 'Sin grupo'}</p></div><span className={`shrink-0 rounded-lg px-2 py-1 text-xs font-semibold ${TONE_CLASSES[outcome.tone]}`}>{outcome.label}</span></div><p className="mt-3 font-mono text-lg font-bold text-slate-900">{row.parsed_amount !== null && row.parsed_amount !== undefined ? `$${Number(row.parsed_amount).toFixed(2)}` : 'Monto sin leer'}</p><p className="mt-1 text-xs text-indigo-700">Toca para ver el comprobante y detalles</p></summary><div className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600"><p>Teléfono: {row.phone}</p><p>Banco: {row.parsed_bank_name || '—'}</p><p>Confianza: {confidencePct(row)}</p><p>Transacción: {row.parsed_transaction_id || '—'}</p><p>Fecha parseada: {row.parsed_date || '—'}</p><p>Tipo: {row.receipt_type || '—'}</p><p className="break-words">Mensaje: {row.caption || '—'}</p>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={`/api/admin/receipt-review/${row.intake_id}/image`} alt="Comprobante" className="mt-3 max-h-96 w-full rounded-xl border border-slate-200 object-contain" /></div></details>; })}
                    </div>
                    <div className="hidden overflow-x-auto lg:block">
                    <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wide">
                            <tr>
                                <th className="px-4 py-3 text-left">Recibido</th>
                                <th className="px-4 py-3 text-left">Desenlace</th>
                                <th className="px-4 py-3 text-left">Teléfono</th>
                                <th className="px-4 py-3 text-left">Miembro</th>
                                <th className="px-4 py-3 text-left">Grupo</th>
                                <th className="px-4 py-3 text-right">Monto</th>
                                <th className="px-4 py-3 text-left">Banco</th>
                                <th className="px-4 py-3 text-right">Confianza</th>
                                <th className="px-4 py-3" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {rows.map((row) => {
                                const outcome = outcomeOf(row);
                                const rowTint = outcome.tone === 'rose' ? 'bg-rose-50/40' : outcome.tone === 'amber' ? 'bg-amber-50/40' : '';
                                return (
                                    <React.Fragment key={row.intake_id}>
                                        <tr className={`hover:bg-slate-50 ${rowTint}`}>
                                            <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                                                {formatReceiptReceivedAt(row.received_at)}
                                            </td>
                                            <td className="px-4 py-3 whitespace-nowrap">
                                                <span className={`inline-block px-2 py-1 rounded-lg text-xs font-medium ${TONE_CLASSES[outcome.tone]}`}>
                                                    {outcome.label}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{row.phone}</td>
                                            <td className="px-4 py-3 font-medium text-slate-800 capitalize">{matchLabel(row)}</td>
                                            <td className="px-4 py-3 text-slate-600">{row.matched_group_name || '—'}</td>
                                            <td className="px-4 py-3 text-right text-slate-800 whitespace-nowrap">
                                                {row.parsed_amount !== null && row.parsed_amount !== undefined ? `$${Number(row.parsed_amount).toFixed(2)}` : '—'}
                                            </td>
                                            <td className="px-4 py-3 text-slate-600">{row.parsed_bank_name || '—'}</td>
                                            <td className="px-4 py-3 text-right text-slate-800">{confidencePct(row)}</td>
                                            <td className="px-4 py-3 text-right">
                                                <button
                                                    onClick={() => setExpandedId(expandedId === row.intake_id ? null : row.intake_id)}
                                                    className="text-indigo-600 hover:underline text-xs font-medium"
                                                >
                                                    {expandedId === row.intake_id ? 'Ocultar' : 'Ver'}
                                                </button>
                                            </td>
                                        </tr>
                                        {expandedId === row.intake_id && (
                                            <tr>
                                                <td colSpan={9} className="px-4 py-4 bg-slate-50">
                                                    <div className="flex flex-col sm:flex-row gap-6">
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img
                                                            src={`/api/admin/receipt-review/${row.intake_id}/image`}
                                                            alt="Comprobante"
                                                            className="max-w-xs w-full sm:w-64 rounded-lg border border-slate-200 object-contain"
                                                        />
                                                        <div className="text-xs text-slate-600 space-y-1">
                                                            <p><span className="font-semibold">N° comprobante:</span> {row.parsed_transaction_id || '—'}</p>
                                                            <p><span className="font-semibold">Fecha parseada:</span> {row.parsed_date || '—'}</p>
                                                            <p><span className="font-semibold">Tipo:</span> {row.receipt_type || '—'}</p>
                                                            <p><span className="font-semibold">Estrategia:</span> {row.allocation_strategy || 'ninguna'}</p>
                                                            <p><span className="font-semibold">Caption del mensaje:</span> {row.caption || '—'}</p>
                                                            <p><span className="font-semibold">Sobrante:</span> {row.leftover_amount !== null && row.leftover_amount !== undefined ? `$${Number(row.leftover_amount).toFixed(2)}` : '—'}</p>
                                                            <div>
                                                                <span className="font-semibold">Asignación propuesta:</span>
                                                                {row.proposed_allocations && row.proposed_allocations.length > 0 ? (
                                                                    <ul className="list-disc list-inside mt-1">
                                                                        {row.proposed_allocations.map((a) => (
                                                                            <li key={a.chargeId}>
                                                                                Cargo {a.chargeId.slice(0, 8)}… — ${a.amount.toFixed(2)} (multa ${a.fine.toFixed(2)})
                                                                            </li>
                                                                        ))}
                                                                    </ul>
                                                                ) : (
                                                                    <span> ninguna</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                    </React.Fragment>
                                );
                            })}
                        </tbody>
                    </table>
                    </div>
                </div>
            )}
        </div>
    );
}
