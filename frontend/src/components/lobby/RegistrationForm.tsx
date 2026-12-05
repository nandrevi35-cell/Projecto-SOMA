"use client";

import React from 'react';
import { ArrowRight } from 'lucide-react';
import { useRegistrationLogic } from './registration/useRegistrationLogic';
import PersonalSection from './registration/PersonalSection';
import ContactSection from './registration/ContactSection';
import AuthSection from './registration/AuthSection';
import RegistrationSuccess from './registration/RegistrationSuccess';
import VerifiedStatus from './registration/VerifiedStatus';

export const RegistrationForm = () => {
    const {
        formData,
        errors,
        isSuccess,
        isVerified,
        handleChange,
        handleBlur,
        handleDateChange,
        handleSexoChange,
        handleSubmit
    } = useRegistrationLogic();

    if (isVerified) return <VerifiedStatus />;
    if (isSuccess) return <RegistrationSuccess cedula={formData.cedula} telefono={formData.telefono} />;

    return (
        <div className="w-full">
            <form onSubmit={handleSubmit}>
                <PersonalSection
                    formData={formData}
                    errors={errors}
                    onChange={handleChange}
                    onBlur={handleBlur}
                    onDateChange={handleDateChange}
                    onSexoChange={handleSexoChange}
                />

                <AuthSection
                    formData={formData}
                    errors={errors}
                    onChange={handleChange}
                    onBlur={handleBlur}
                />

                <ContactSection
                    formData={formData}
                    errors={errors}
                    onChange={handleChange}
                    onBlur={handleBlur}
                />

                <button
                    type="submit"
                    className="w-full py-4 bg-emerald-600 text-white rounded-xl font-bold text-base hover:bg-emerald-700 hover:-translate-y-[2px] transition-all shadow-xl shadow-emerald-600/20 flex items-center justify-center gap-2 mt-4 cursor-pointer border-none active:scale-[0.98]"
                >
                    Crear Mi Cuenta
                    <ArrowRight className="w-5 h-5" />
                </button>

                <div className="text-center mt-6 text-slate-500 text-sm font-medium">
                    ¿Ya eres miembro? <a href="/login" className="text-emerald-600 font-bold hover:text-emerald-700 hover:underline transition-colors">Inicia Sesión</a>
                </div>
            </form>
        </div>
    );
};
