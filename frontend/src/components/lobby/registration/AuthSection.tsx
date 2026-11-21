import { useState } from 'react';
import { CreditCard, Lock, Eye, EyeOff, AlertCircle, Check } from 'lucide-react';
import { passwordChecks } from '@/lib/accountActivation';

interface AuthSectionProps {
    formData: any;
    errors: any;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => void;
}

export default function AuthSection({ formData, errors, onChange, onBlur }: AuthSectionProps) {
    const [showPassword, setShowPassword] = useState(false);

    return (
        <>
            {/* Cédula */}
            <div className="space-y-2 mb-4">
                <label className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">Cédula de Identidad</label>
                <div className="relative group">
                    <CreditCard className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-600 transition-colors h-5 w-5" />
                    <input
                        type="text"
                        name="cedula"
                        value={formData.cedula || ''}
                        onChange={(e) => {
                            // Only clean numbers wrapper
                            const val = e.target.value.replace(/\D/g, '');
                            if (val.length <= 10) onChange({ target: { name: 'cedula', value: val } } as any);
                        }}
                        onBlur={onBlur}
                        className={`w-full pl-12 pr-4 py-4 bg-slate-50 border rounded-xl focus:ring-2 outline-none transition-all text-slate-900 placeholder-slate-400 font-medium tracking-widest ${errors.cedula ? 'border-red-500 focus:ring-red-200' : 'border-slate-200 focus:ring-emerald-500/20 focus:border-emerald-500'}`}
                        placeholder="1712345678"
                    />
                </div>
                {errors.cedula && (
                    <p className="text-red-500 text-xs ml-1 flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" /> {errors.cedula}
                    </p>
                )}
            </div>

            {/* Contraseña */}
            <div className="space-y-2 mb-4">
                <label className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">Contraseña</label>
                <div className="relative group">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-600 transition-colors h-5 w-5" />
                    <input
                        type={showPassword ? "text" : "password"}
                        name="password"
                        value={formData.password || ''}
                        onChange={onChange}
                        onBlur={onBlur}
                        className={`w-full pl-12 pr-12 py-4 bg-slate-50 border rounded-xl focus:ring-2 outline-none transition-all text-slate-900 placeholder-slate-400 font-medium ${errors.password ? 'border-red-500 focus:ring-red-200' : 'border-slate-200 focus:ring-emerald-500/20 focus:border-emerald-500'}`}
                        placeholder="••••••••"
                    />
                    <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                    >
                        {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                </div>
                {errors.password && (
                    <p className="text-red-500 text-xs ml-1 flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" /> {errors.password}
                    </p>
                )}
            </div>

            {/* Repetir contraseña: mismas reglas que /activar */}
            <div className="space-y-2 mb-4">
                <label className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">Repite la contraseña</label>
                <div className="relative group">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-600 transition-colors h-5 w-5" />
                    <input
                        type={showPassword ? "text" : "password"}
                        name="passwordConfirm"
                        autoComplete="new-password"
                        value={formData.passwordConfirm || ''}
                        onChange={onChange}
                        onBlur={onBlur}
                        className={`w-full pl-12 pr-4 py-4 bg-slate-50 border rounded-xl focus:ring-2 outline-none transition-all text-slate-900 placeholder-slate-400 font-medium ${errors.passwordConfirm ? 'border-red-500 focus:ring-red-200' : 'border-slate-200 focus:ring-emerald-500/20 focus:border-emerald-500'}`}
                        placeholder="••••••••"
                    />
                </div>
                {errors.passwordConfirm && (
                    <p className="text-red-500 text-xs ml-1 flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" /> {errors.passwordConfirm}
                    </p>
                )}
                <ul className="ml-1 space-y-1" aria-label="Requisitos de la contraseña">
                    {passwordChecks(formData.password || '', formData.passwordConfirm || '', formData.cedula || '').map((check) => (
                        <li key={check.id} className={`flex items-center gap-2 text-sm ${check.ok ? 'text-emerald-700' : 'text-slate-500'}`}>
                            <Check className={`h-4 w-4 ${check.ok ? 'opacity-100' : 'opacity-30'}`} />
                            {check.label}
                        </li>
                    ))}
                </ul>
            </div>
        </>
    );
}
