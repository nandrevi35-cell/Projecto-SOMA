import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { type Session } from "./api";
import { readSession, saveSession } from "./session";

// La sesión vive aquí, no en una pantalla: el ingreso, el panel nativo del socio y la gestión
// son rutas distintas de expo-router y todas leen la misma sesión.
type SessionContextValue = {
  session: Session | null;
  boot: boolean;
  /** Motivo por el que terminó la sesión, para mostrarlo en el ingreso. */
  message: string;
  signIn: (session: Session) => Promise<void>;
  signOut: (message?: string) => Promise<void>;
  clearMessage: () => void;
};
const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [boot, setBoot] = useState(true);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let mounted = true;
    readSession()
      .then((value) => mounted && setSession(value))
      .catch(() => mounted && setMessage("No se pudo recuperar tu sesión. Vuelve a ingresar."))
      .finally(() => mounted && setBoot(false));
    return () => {
      mounted = false;
    };
  }, []);
  const signIn = useCallback(async (value: Session) => {
    await saveSession(value);
    setMessage("");
    setSession(value);
  }, []);
  const signOut = useCallback(async (reason = "") => {
    setSession(null);
    setMessage(reason);
    await saveSession(null);
  }, []);
  const clearMessage = useCallback(() => setMessage(""), []);
  const value = useMemo(
    () => ({ session, boot, message, signIn, signOut, clearMessage }),
    [session, boot, message, signIn, signOut, clearMessage],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession fuera de SessionProvider");
  return value;
}
