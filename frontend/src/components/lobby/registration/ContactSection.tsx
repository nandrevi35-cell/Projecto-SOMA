
interface ContactSectionProps {
    formData: any;
    errors: any;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => void;
}

export default function ContactSection({ formData, errors, onChange, onBlur }: ContactSectionProps) {
    return (
        <div className="grid grid-cols-2 gap-4 mb-6">
            {/* Telefono */}
            <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider ml-1">Celular</label>
                <input
                    type="tel"
                    name="telefono"
                    maxLength={10}
                    value={formData.telefono}
                    onChange={onChange}
                    onBlur={onBlur}
                    placeholder="0991234567"
                    className={`w-full px-4 py-3 rounded-xl border-2 ${errors.telefono ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'} focus:bg-white focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 outline-none transition-all text-slate-800 placeholder:text-slate-400 font-medium tracking-wide`}
                />
                {errors.telefono && <p className="text-[10px] text-red-500 font-bold ml-1">{errors.telefono}</p>}
            </div>

            {/* Email */}
            <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider ml-1">Correo Electrónico</label>
                <input
                    type="email"
                    name="email"
                    value={formData.email}
                    onChange={onChange}
                    onBlur={onBlur}
                    placeholder="nombre@email.com"
                    className={`w-full px-4 py-3 rounded-xl border-2 ${errors.email ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'} focus:bg-white focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 outline-none transition-all text-slate-800 placeholder:text-slate-400 font-medium`}
                />
                {errors.email && <p className="text-[10px] text-red-500 font-bold ml-1">{errors.email}</p>}
            </div>
        </div>
    );
}
