'use client';
import './mobile-management.css';
import { createContext, useContext, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { managementTarget } from '@/lib/mobileTargets';
const Context = createContext(false);
export const useMobileAdminShell = () => useContext(Context);
export default function MobileAdminShell({
  enabled,
  children,
}: {
  enabled: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  // La app Android mantiene esta página viva y cambia de pantalla llamando a __somaNavigate: el
  // grupo, el JavaScript y la sesión ya están cargados, así que pasar de Miembros a Caja es
  // instantáneo, como en la web. Solo rutas de gestión conocidas; lo demás lo resuelve la app.
  useEffect(() => {
    if (!enabled) return;
    const target = window as Window & { __somaNavigate?: (path: string) => boolean };
    target.__somaNavigate = (path: string) => {
      if (typeof path !== 'string' || !managementTarget(path)) return false;
      // replace: las pestañas de la app no acumulan historial; Atrás sigue llevando a la lista.
      router.replace(path);
      return true;
    };
    return () => {
      delete target.__somaNavigate;
    };
  }, [enabled, router]);
  return (
    <Context.Provider value={enabled}>
      <div data-soma-mobile-shell={enabled ? '' : undefined}>
        {enabled && (
          <style>{`[data-soma-mobile-shell] [data-management-content] {margin-left:0!important;padding-top:0!important;padding-bottom:0!important} [data-soma-mobile-shell] {min-height:100dvh}`}</style>
        )}
        {children}
      </div>
    </Context.Provider>
  );
}
