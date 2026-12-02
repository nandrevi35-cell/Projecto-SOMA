"use client";

import { buildGroupRules } from '@/lib/memberPanel';
import { Card, Eyebrow } from './ui';

/** Grupo: las reglas que generan cada cargo y cada multa, en lenguaje simple. */
export default function GroupRules({ config, cycleYear, failedMonthsLimit }: { config: unknown; cycleYear?: number | string; failedMonthsLimit?: number }) {
    const rules = buildGroupRules(config, failedMonthsLimit);
    if (rules.length === 0) return null;
    return (
        <Card>
            <Eyebrow>Reglas del grupo{cycleYear ? ` · ciclo ${cycleYear}` : ''}</Eyebrow>
            <ul className="mt-3 space-y-4">
                {rules.map((rule) => (
                    <li key={rule.key} className="flex items-start gap-3">
                        <span className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 px-2 text-sm font-black text-emerald-700">{rule.badge}</span>
                        <div className="text-[15px] leading-relaxed text-slate-700">
                            <b className="text-slate-900">{rule.title}</b>
                            <p>{rule.text}</p>
                        </div>
                    </li>
                ))}
            </ul>
            <p className="mt-4 text-sm text-slate-500">El ciclo va de enero a diciembre. Al cierre, el grupo devuelve el ahorro y reparte el interés ganado.</p>
        </Card>
    );
}
