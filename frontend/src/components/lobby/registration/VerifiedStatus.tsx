import { CheckCircle, Lock } from 'lucide-react';

export default function VerifiedStatus() {
    return (
        <div className="w-full text-center">
            <div className="flex justify-center mb-6">
                <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center animate-pulse">
                    <CheckCircle className="w-10 h-10 text-emerald-600" />
                </div>
            </div>
            <h1 className="text-3xl font-extrabold text-slate-900 mb-4">¡Identidad Verificada!</h1>
            <p className="text-slate-500 mb-8 max-w-md mx-auto">
                Hemos confirmado tu número de WhatsApp. Tu cuenta está ahora en <span className="font-bold text-emerald-600">Revisión Administrativa</span>.
            </p>
            <div className="bg-slate-50 p-6 rounded-xl border border-slate-200 mb-6 text-left">
                <h3 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-emerald-600" />
                    Próximos Pasos:
                </h3>
                <ul className="text-sm text-slate-600 space-y-2 list-disc list-inside">
                    <li>Un administrador revisará tus datos.</li>
                    <li>Recibirás una notificación cuando tu cuenta sea activada.</li>
                    <li>Podrás iniciar sesión una vez aprobado.</li>
                </ul>
            </div>

            <button
                onClick={() => window.location.reload()}
                className="mt-2 text-slate-500 font-semibold hover:text-slate-700 underline text-sm"
            >
                Volver al Inicio
            </button>
        </div>
    );
}
