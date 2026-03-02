import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';

interface GroupHeaderProps {
    savingConfig: boolean;
}

export default function GroupHeader({ savingConfig }: GroupHeaderProps) {
    const router = useRouter();

    return (
        <div className="flex items-center justify-between mb-6">
            <button
                onClick={() => router.back()}
                className="flex items-center gap-2 text-slate-500 hover:text-slate-900 transition-colors font-medium"
            >
                <ArrowLeft className="w-5 h-5" /> Volver a Grupos
            </button>
            {savingConfig && (
                <span className="text-xs font-bold text-emerald-600 bg-emerald-100 px-3 py-1 rounded-full animate-pulse">
                    Guardando cambios...
                </span>
            )}
        </div>
    );
}
