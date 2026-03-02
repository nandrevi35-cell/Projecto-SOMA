import Link from 'next/link';
import { ArrowLeft, Wallet, TrendingUp } from 'lucide-react';

interface PaymentHeaderProps {
    slug: string;
    pendientePago: number;
}

export default function PaymentHeader({ slug, pendientePago }: PaymentHeaderProps) {
    return (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8">
            <div className="flex items-center gap-4">
                <Link
                    href={`/groups/${slug}`}
                    className="w-10 h-10 rounded-2xl bg-white border border-slate-200 flex items-center justify-center hover:bg-slate-50 transition-colors shadow-sm text-slate-400 hover:text-emerald-600"
                >
                    <ArrowLeft className="w-5 h-5" />
                </Link>
                <div>
                    <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">Realizar Pagos</h1>
                    <p className="text-slate-500 text-sm font-bold flex items-center gap-2">
                        <Wallet className="w-4 h-4 text-emerald-500" />
                        Gestión de pagos pendientes
                    </p>
                </div>
            </div>

            <div className="flex items-center gap-4 px-4 py-2 bg-emerald-50 border border-emerald-100 rounded-2xl">
                <div className="w-8 h-8 rounded-full bg-emerald-600 flex items-center justify-center text-white shadow-emerald-200 shadow-lg">
                    <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                    <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Estado General</p>
                    <p className="text-sm font-bold text-emerald-900">
                        {pendientePago > 0 ? 'Tienes pagos pendientes' : '¡Estás al día!'}
                    </p>
                </div>
            </div>
        </div>
    );
}
