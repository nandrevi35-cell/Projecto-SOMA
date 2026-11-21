import { Smartphone } from 'lucide-react';

interface RegistrationSuccessProps {
    cedula: string;
    telefono: string;
}

export default function RegistrationSuccess({ cedula, telefono }: RegistrationSuccessProps) {
    const handleWhatsAppClick = () => {
        const phoneNumber = "593979400335"; // Admin Number
        const message = `Hola SOMA, solicito validación. Mi cédula es: ${cedula}`;
        const encodedMessage = encodeURIComponent(message);
        const whatsappUrl = `https://wa.me/${phoneNumber}?text=${encodedMessage}`;
        window.open(whatsappUrl, '_blank');
    };

    return (
        <div className="w-full text-center">
            <div className="flex justify-center mb-6">
                <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center animate-bounce">
                    <Smartphone className="w-10 h-10 text-emerald-600" />
                </div>
            </div>
            <h1 className="text-3xl font-extrabold text-slate-900 mb-4">Casi Listo...</h1>
            <p className="text-slate-500 mb-8 max-w-md mx-auto">
                Tu cuenta ha sido creada. Para activarla, necesitamos verificar tu número de WhatsApp.
            </p>

            <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4 mb-8">
                <p className="text-sm text-yellow-800 font-medium">
                    Haz clic abajo para enviarnos un mensaje predeterminado
                    {' '}<span className="font-bold">desde el WhatsApp del número que registraste ({telefono})</span>.
                    Si lo envías desde otro número no podremos verificarte.
                    <br />
                    <span className="font-bold">¡No cierres esta página!</span> Detectaremos tu verificación automáticamente.
                </p>
            </div>

            <button
                onClick={handleWhatsAppClick}
                className="w-full py-4 bg-[#25D366] hover:bg-[#128C7E] text-white rounded-xl font-bold text-lg transition-all shadow-xl shadow-emerald-600/20 flex items-center justify-center gap-3 mb-4 cursor-pointer"
            >
                <Smartphone className="w-6 h-6" />
                Verificar en WhatsApp
            </button>
        </div>
    );
}
