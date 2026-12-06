"use client";

import { Sheet } from './ui';

// Cómo se paga hoy en SOMA: el socio transfiere y envía el comprobante al WhatsApp del
// sistema, que lo registra solo (módulo receipts). No hay pago dentro de la app.
export default function HowToPay({ onClose }: { onClose: () => void }) {
    const steps = [
        'Haz la transferencia o el depósito por el valor que vas a abonar.',
        'Envía la foto o captura del comprobante al WhatsApp de SOMA. Si pagas por otra persona de tu familia, escribe su nombre en el mismo mensaje.',
        'SOMA lo registra y te confirma por WhatsApp. Lo verás en Pagos → Pagados.',
    ];
    return (
        <Sheet title="Cómo pagar" onClose={onClose}>
            <ol className="space-y-3">
                {steps.map((text, index) => (
                    <li key={index} className="flex gap-3 text-[15px] leading-relaxed text-slate-700">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-black text-white">{index + 1}</span>
                        <span>{text}</span>
                    </li>
                ))}
            </ol>
            <p className="mt-4 rounded-2xl bg-slate-100 px-4 py-3 text-sm text-slate-600">
                Si puedes, paga primero lo atrasado: sus multas suben cada día.
            </p>
            <button type="button" onClick={onClose} className="press mt-4 min-h-12 w-full rounded-2xl bg-slate-900 text-sm font-black text-white">Entendido</button>
        </Sheet>
    );
}
