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

// Vista puramente informativa: nada de lo que se ve acá tiene un botón de "aplicar".
// El modo sombra (backend) nunca crea vouchers reales -- esto es para comparar contra
// lo que el admin termina registrando a mano en Pagos, y así calibrar el umbral de
// confianza antes de activar la autonomía real.
export default function ReceiptReviewPage() {
    const [rows, setRows] = useState<ReceiptReviewRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [expandedId, setExpandedId] = useState<string | null>(null);

    const load = async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch('/api/admin/receipt-review', { cache: 'no-store' });
            if (!res.ok) throw new Error('request failed');
            const data = await res.json();
            setRows(Array.isArray(data) ? data : []);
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
        <div className="p-6 max-w-7xl mx-auto">
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-slate-800">Revisión de comprobantes (modo sombra)</h1>
                    <p className="text-sm text-slate-500 mt-1 max-w-2xl">
                        Lo que el registro automático habría decidido para cada comprobante recibido por WhatsApp.
                        Nada se aplica solo todavía — es para comparar contra lo que registrás a mano en Pagos.
                    </p>
                </div>
                <button
                    onClick={load}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition shrink-0"
                >
                    <RefreshCw className="w-4 h-4" /> Actualizar
                </button>
            </div>

            {error && <div className="mb-4 p-4 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>}

            {loading ? (
                <div className="text-center py-20 text-slate-400">Cargando...</div>
            ) : rows.length === 0 ? (
                <div className="text-center py-20 text-slate-400">Todavía no llegó ningún comprobante por WhatsApp.</div>
            ) : (
                <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wide">
                            <tr>
                                <th className="px-4 py-3 text-left">Recibido</th>
                                <th className="px-4 py-3 text-left">Teléfono</th>
                                <th className="px-4 py-3 text-left">Miembro</th>
                                <th className="px-4 py-3 text-left">Grupo</th>
                                <th className="px-4 py-3 text-right">Monto</th>
                                <th className="px-4 py-3 text-left">Banco</th>
                                <th className="px-4 py-3 text-left">Tipo</th>
                                <th className="px-4 py-3 text-right">Confianza</th>
                                <th className="px-4 py-3 text-left">Estrategia</th>
                                <th className="px-4 py-3" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {rows.map((row) => (
                                <React.Fragment key={row.intake_id}>
                                    <tr className="hover:bg-slate-50">
                                        <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                                            {new Date(row.received_at).toLocaleString('es-EC')}
                                        </td>
                                        <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{row.phone}</td>
                                        <td className="px-4 py-3 font-medium text-slate-800 capitalize">{matchLabel(row)}</td>
                                        <td className="px-4 py-3 text-slate-600">{row.matched_group_name || '—'}</td>
                                        <td className="px-4 py-3 text-right text-slate-800 whitespace-nowrap">
                                            {row.parsed_amount !== null && row.parsed_amount !== undefined ? `$${Number(row.parsed_amount).toFixed(2)}` : '—'}
                                        </td>
                                        <td className="px-4 py-3 text-slate-600">{row.parsed_bank_name || '—'}</td>
                                        <td className="px-4 py-3 text-slate-600">{row.receipt_type || '—'}</td>
                                        <td className="px-4 py-3 text-right text-slate-800">{confidencePct(row)}</td>
                                        <td className="px-4 py-3 text-slate-600">{row.allocation_strategy || 'ninguna'}</td>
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
                                            <td colSpan={10} className="px-4 py-4 bg-slate-50">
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
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
