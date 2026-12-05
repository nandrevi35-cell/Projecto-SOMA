import { useState, useEffect } from 'react';
import { validarCedula, validarNombre, validarTelefono, validarEmail } from '@/utils/validation';
import { toast } from 'sonner';
import { apiErrorMessage, registrationPayload } from '@/lib/apiPayloads';
import { PASSWORD_MIN_LENGTH, passwordChecks } from '@/lib/accountActivation';

export const useRegistrationLogic = () => {
    // Form State
    const [formData, setFormData] = useState({
        first_name: '',
        middle_name: '',
        last_name: '',
        second_last_name: '',
        cedula: '',
        fechaNacimiento: '',
        sexo: '',
        telefono: '',
        email: '',
        password: '',
        passwordConfirm: ''
    });

    // Validation Errors State
    const [errors, setErrors] = useState({
        first_name: '',
        middle_name: '',
        last_name: '',
        second_last_name: '',
        cedula: '',
        fechaNacimiento: '',
        sexo: '',
        telefono: '',
        email: '',
        password: '',
        passwordConfirm: ''
    });

    const [touched, setTouched] = useState<Record<string, boolean>>({});
    const [isSuccess, setIsSuccess] = useState(false);
    const [isVerified, setIsVerified] = useState(false);

    const validateField = (name: string, value: string) => {
        let error = '';
        switch (name) {
            case 'first_name':
            case 'last_name':
                if (!validarNombre(value)) error = 'Solo permite letras (min 2 caracteres).';
                break;
            case 'middle_name':
            case 'second_last_name':
                if (value && !validarNombre(value)) error = 'Solo permite letras.';
                break;
            case 'cedula':
                if (!validarCedula(value)) error = 'Cédula ecuatoriana inválida.';
                break;
            case 'telefono':
                if (!validarTelefono(value)) error = 'Debe empezar con 09 y tener 10 dígitos.';
                break;
            case 'email':
                if (!validarEmail(value)) error = 'Correo electrónico inválido.';
                break;
            case 'password':
                // Mismas reglas que /activar: 8+ caracteres y que no contenga la cédula.
                if (value.length < PASSWORD_MIN_LENGTH) error = `Mínimo ${PASSWORD_MIN_LENGTH} caracteres.`;
                else if (!passwordChecks(value, value, formData.cedula).find((c) => c.id === 'notCedula')?.ok) error = 'No uses tu número de cédula como contraseña.';
                break;
            case 'passwordConfirm':
                if (value !== formData.password) error = 'Las contraseñas no coinciden.';
                break;
            case 'fechaNacimiento':
                if (!value) error = 'Fecha requerida.';
                break;
            case 'sexo':
                if (value !== 'F' && value !== 'M') error = 'Elige una opción.';
                break;
        }
        return error;
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;

        // Real-time sanitization
        if (['first_name', 'middle_name', 'last_name', 'second_last_name'].includes(name) && !/^[a-zA-ZáéíóúÁÉÍÓÚñÑ\s]*$/.test(value)) {
            return;
        }
        if ((name === 'cedula' || name === 'telefono') && !/^\d*$/.test(value)) {
            return;
        }

        setFormData(prev => ({ ...prev, [name]: value }));

        if (touched[name]) {
            setErrors(prev => ({ ...prev, [name]: validateField(name, value) }));
        }
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setTouched(prev => ({ ...prev, [name]: true }));
        setErrors(prev => ({ ...prev, [name]: validateField(name, value) }));
    };

    const handleDateChange = (val: string, part: 'year' | 'month' | 'day') => {
        const parts = (formData.fechaNacimiento || '2000-01-01').split('-');
        if (part === 'year') parts[0] = val;
        if (part === 'month') parts[1] = val;
        if (part === 'day') parts[2] = val;

        const newValue = parts.join('-');
        setFormData(prev => ({ ...prev, fechaNacimiento: newValue }));

        // Custom validation trigger for date
        if (touched.fechaNacimiento) {
            setErrors(prev => ({ ...prev, fechaNacimiento: validateField('fechaNacimiento', newValue) }));
        }
    };

    const handleSexoChange = (value: 'F' | 'M') => {
        setFormData(prev => ({ ...prev, sexo: value }));
        setErrors(prev => ({ ...prev, sexo: '' }));
    };

    const isFormValid = () => {
        const newErrors = {
            first_name: validateField('first_name', formData.first_name),
            middle_name: validateField('middle_name', formData.middle_name),
            last_name: validateField('last_name', formData.last_name),
            second_last_name: validateField('second_last_name', formData.second_last_name),
            cedula: validateField('cedula', formData.cedula),
            fechaNacimiento: validateField('fechaNacimiento', formData.fechaNacimiento),
            sexo: validateField('sexo', formData.sexo),
            telefono: validateField('telefono', formData.telefono),
            email: validateField('email', formData.email),
            password: validateField('password', formData.password),
            passwordConfirm: validateField('passwordConfirm', formData.passwordConfirm),
        };
        setErrors(newErrors);

        // Mark all as touched to show errors
        const allTouched = Object.keys(formData).reduce((acc, key) => ({ ...acc, [key]: true }), {});
        setTouched(allTouched);

        return !Object.values(newErrors).some(err => err !== '');
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isFormValid()) {
            try {
                const response = await fetch('/api/auth/register', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(registrationPayload(formData)),
                });

                const result = await response.json();

                if (result.success) {
                    setIsSuccess(true);
                } else {
                    toast.error(apiErrorMessage(result, 'Error al registrar'));
                }
            } catch (error) {
                console.error("Registration error:", error);
                toast.error('Error de conexión con el servidor');
            }
        }
    };

    // Polling Effect
    useEffect(() => {
        if (!isSuccess || isVerified) return;

        let interval: NodeJS.Timeout;
        const maxTime = 10 * 60 * 1000;
        const startTime = Date.now();

        const checkStatus = async () => {
            if (Date.now() - startTime > maxTime) {
                if (interval) clearInterval(interval);
                return;
            }

            try {
                const response = await fetch(`/api/auth/status?cedula=${formData.cedula}`);
                const data = await response.json();

                if (data.found && data.whatsapp_verified) {
                    setIsVerified(true);
                    if (interval) clearInterval(interval);
                }
            } catch (error) {
                console.error("Error checking status:", error);
            }
        };

        const startPolling = () => {
            checkStatus();
            interval = setInterval(checkStatus, 3000);
        };

        const stopPolling = () => {
            if (interval) clearInterval(interval);
        };

        const handleVisibilityChange = () => {
            if (document.hidden) stopPolling();
            else { checkStatus(); startPolling(); }
        };

        if (!document.hidden) startPolling();
        document.addEventListener("visibilitychange", handleVisibilityChange);

        return () => {
            stopPolling();
            document.removeEventListener("visibilitychange", handleVisibilityChange);
        };
    }, [isSuccess, isVerified, formData.cedula]);

    return {
        formData,
        errors,
        isSuccess,
        isVerified,
        handleChange,
        handleBlur,
        handleDateChange,
        handleSexoChange,
        handleSubmit,
        setIsSuccess // Exposed in case we need to manually trigger for testing,
    };
};
