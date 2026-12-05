import { User, AlertCircle } from 'lucide-react';
import CustomDatePicker from '@/components/ui/CustomDatePicker';

interface PersonalSectionProps {
    formData: any;
    errors: any;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => void;
    onDateChange: (val: string, part: 'year' | 'month' | 'day') => void;
    onSexoChange: (value: 'F' | 'M') => void;
}

export default function PersonalSection({ formData, errors, onChange, onBlur, onDateChange, onSexoChange }: PersonalSectionProps) {
    return (
        <>
            {/* Nombres y Apellidos */}
            <div className="grid grid-cols-2 gap-4 mb-4">
                <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">Primer Nombre</label>
                    <div className="relative group">
                        <User className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-600 transition-colors h-5 w-5" />
                        <input
                            type="text"
                            name="first_name"
                            value={formData.first_name || ''}
                            onChange={onChange}
                            onBlur={onBlur}
                            className={`w-full pl-12 pr-4 py-4 bg-slate-50 border rounded-xl focus:ring-2 outline-none transition-all text-slate-900 placeholder-slate-400 font-medium ${errors.first_name ? 'border-red-500 focus:ring-red-200' : 'border-slate-200 focus:ring-emerald-500/20 focus:border-emerald-500'}`}
                            placeholder="Juan"
                        />
                    </div>
                    {errors.first_name && (
                        <p className="text-red-500 text-xs ml-1 flex items-center gap-1">
                            <AlertCircle className="h-3 w-3" /> {errors.first_name}
                        </p>
                    )}
                </div>
                <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">Segundo Nombre</label>
                    <div className="relative group">
                        <User className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-600 transition-colors h-5 w-5" />
                        <input
                            type="text"
                            name="middle_name"
                            value={formData.middle_name || ''}
                            onChange={onChange}
                            onBlur={onBlur}
                            className={`w-full pl-12 pr-4 py-4 bg-slate-50 border rounded-xl focus:ring-2 outline-none transition-all text-slate-900 placeholder-slate-400 font-medium ${errors.middle_name ? 'border-red-500 focus:ring-red-200' : 'border-slate-200 focus:ring-emerald-500/20 focus:border-emerald-500'}`}
                            placeholder="Carlos"
                        />
                    </div>
                    {errors.middle_name && (
                        <p className="text-red-500 text-xs ml-1 flex items-center gap-1">
                            <AlertCircle className="h-3 w-3" /> {errors.middle_name}
                        </p>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-4">
                <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">Primer Apellido</label>
                    <div className="relative group">
                        <User className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-600 transition-colors h-5 w-5" />
                        <input
                            type="text"
                            name="last_name"
                            value={formData.last_name || ''}
                            onChange={onChange}
                            onBlur={onBlur}
                            className={`w-full pl-12 pr-4 py-4 bg-slate-50 border rounded-xl focus:ring-2 outline-none transition-all text-slate-900 placeholder-slate-400 font-medium ${errors.last_name ? 'border-red-500 focus:ring-red-200' : 'border-slate-200 focus:ring-emerald-500/20 focus:border-emerald-500'}`}
                            placeholder="Pérez"
                        />
                    </div>
                    {errors.last_name && (
                        <p className="text-red-500 text-xs ml-1 flex items-center gap-1">
                            <AlertCircle className="h-3 w-3" /> {errors.last_name}
                        </p>
                    )}
                </div>
                <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-700 tracking-wider uppercase ml-1">Segundo Apellido</label>
                    <div className="relative group">
                        <User className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-emerald-600 transition-colors h-5 w-5" />
                        <input
                            type="text"
                            name="second_last_name"
                            value={formData.second_last_name || ''}
                            onChange={onChange}
                            onBlur={onBlur}
                            className={`w-full pl-12 pr-4 py-4 bg-slate-50 border rounded-xl focus:ring-2 outline-none transition-all text-slate-900 placeholder-slate-400 font-medium ${errors.second_last_name ? 'border-red-500 focus:ring-red-200' : 'border-slate-200 focus:ring-emerald-500/20 focus:border-emerald-500'}`}
                            placeholder="Gómez"
                        />
                    </div>
                    {errors.second_last_name && (
                        <p className="text-red-500 text-xs ml-1 flex items-center gap-1">
                            <AlertCircle className="h-3 w-3" /> {errors.second_last_name}
                        </p>
                    )}
                </div>
            </div>

            <div className="mb-4 space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider ml-1">Fecha de Nacimiento</label>
                <div className="grid grid-cols-[1fr_1.5fr_1fr] gap-2">
                    <CustomDatePicker
                        type="day"
                        value={formData.fechaNacimiento ? formData.fechaNacimiento.split('-')[2] : ''}
                        onChange={(val) => onDateChange(val, 'day')}
                    />
                    <CustomDatePicker
                        type="month"
                        value={formData.fechaNacimiento ? formData.fechaNacimiento.split('-')[1] : ''}
                        onChange={(val) => onDateChange(val, 'month')}
                    />
                    <CustomDatePicker
                        type="year"
                        value={formData.fechaNacimiento ? formData.fechaNacimiento.split('-')[0] : ''}
                        onChange={(val) => onDateChange(val, 'year')}
                    />
                </div>
                {errors.fechaNacimiento && <p className="text-[10px] text-red-500 font-bold ml-1">{errors.fechaNacimiento}</p>}
            </div>

            <fieldset className="mb-4 space-y-1.5">
                <legend className="mb-1.5 ml-1 block text-xs font-bold uppercase tracking-wider text-slate-700">Sexo</legend>
                <div className="grid grid-cols-2 gap-2">
                    {([['F', 'Mujer'], ['M', 'Hombre']] as const).map(([value, label]) => (
                        <button key={value} type="button" aria-pressed={formData.sexo === value} onClick={() => onSexoChange(value)}
                            className={`min-h-12 rounded-2xl border text-sm font-bold transition-colors ${formData.sexo === value ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300'}`}>
                            {label}
                        </button>
                    ))}
                </div>
                {errors.sexo && <p className="ml-1 text-xs font-bold text-red-500">{errors.sexo}</p>}
            </fieldset>
        </>
    );
}
