'use client';
import './mobile-management.css';
import { createContext, useContext } from 'react';
const Context = createContext(false);
export const useMobileAdminShell = () => useContext(Context);
export default function MobileAdminShell({
  enabled,
  children,
}: {
  enabled: boolean;
  children: React.ReactNode;
}) {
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
