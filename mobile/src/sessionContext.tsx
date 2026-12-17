import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { api, ApiError, type Session } from "./api";
import { loadAccounts, readSecret, renameAccount } from "./access/links";
import { sendQueued } from "./offline/store";
import { readSession, saveSession } from "./session";

// La sesión vive aquí, no en una pantalla: el ingreso, el panel nativo del socio y la gestión
// son rutas distintas de expo-router y todas leen la misma sesión.
//
// Bloqueo (decisión del usuario, 2026-12-16): una cuenta vinculada a este celular no queda
// abierta. Al abrir la app, o al volver después de un minuto fuera, se pide otra vez la huella,
// el PIN o la contraseña, como en la app de un banco.
//
// Sin internet (docs/app-sin-internet.md): una cuenta de socio puede entrar con su huella o su
// PIN y ver lo último guardado. Mientras tanto se intenta reconectar cada 20 s; al lograrlo la
// sesión pasa a ser real y se manda lo anotado sin conexión.
export const LOCK_AFTER_MS = 60_000;
const RECONNECT_MS = 20_000;

export type OfflineUnlock = { linkId: string; pin?: string };

type SessionContextValue = {
  session: Session | null;
  boot: boolean;
  /** Motivo por el que terminó la sesión, para mostrarlo en el ingreso. */
  message: string;
  /** La cuenta que se bloqueó: el ingreso abre directo en ella. */
  lockedSubject: string | null;
  /** Sube cada vez que se envió algo de la cola: las pantallas vuelven a pedir sus datos. */
  syncVersion: number;
  signIn: (session: Session) => Promise<void>;
  signInOffline: (session: Session, unlock: OfflineUnlock) => void;
  signOut: (message?: string) => Promise<void>;
  clearMessage: () => void;
  /** El perfil cambió el apodo o el avatar: la sesión y la cuenta vinculada lo recuerdan. */
  updateUser: (patch: { firstName: string; nickname: string | null; avatar: string | null }) => Promise<void>;
  /** Manda lo que quedó pendiente (si hay sesión real). */
  syncNow: () => Promise<void>;
};
const SessionContext = createContext<SessionContextValue | null>(null);

async function isLinked(subject: string) {
  return (await loadAccounts()).some((account) => account.subject === subject);
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [boot, setBoot] = useState(true);
  const [message, setMessage] = useState("");
  const [lockedSubject, setLockedSubject] = useState<string | null>(null);
  const [syncVersion, setSyncVersion] = useState(0);
  const offlineUnlock = useRef<OfflineUnlock | null>(null);
  const current = useRef<Session | null>(null);
  useEffect(() => {
    current.current = session;
  }, [session]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const value = await readSession();
      if (value && (await isLinked(value.user.id))) {
        // Cuenta vinculada: se entra otra vez con la huella, el PIN o la contraseña.
        await saveSession(null);
        if (mounted) setLockedSubject(value.user.id);
        return;
      }
      if (mounted) setSession(value);
    })()
      .catch(() => mounted && setMessage("No se pudo recuperar tu sesión. Vuelve a ingresar."))
      .finally(() => mounted && setBoot(false));
    return () => {
      mounted = false;
    };
  }, []);

  const signIn = useCallback(async (value: Session) => {
    offlineUnlock.current = null;
    await saveSession(value);
    setMessage("");
    setLockedSubject(null);
    setSession(value);
  }, []);

  const signInOffline = useCallback((value: Session, unlock: OfflineUnlock) => {
    offlineUnlock.current = unlock;
    setMessage("");
    setLockedSubject(null);
    setSession({ ...value, offline: true });
  }, []);

  const signOut = useCallback(async (reason = "") => {
    offlineUnlock.current = null;
    setSession(null);
    setMessage(reason);
    await saveSession(null);
  }, []);
  const clearMessage = useCallback(() => setMessage(""), []);

  const updateUser = useCallback(async (patch: { firstName: string; nickname: string | null; avatar: string | null }) => {
    const active = current.current;
    if (!active) return;
    const next = { ...active, user: { ...active.user, ...patch } };
    setSession(next);
    if (!next.offline) await saveSession(next);
    await renameAccount(next.user.id, patch.firstName);
  }, []);

  const syncNow = useCallback(async () => {
    const active = current.current;
    if (!active || active.offline || active.role !== "user") return;
    const sent = await sendQueued(active).catch(() => 0);
    if (sent > 0) setSyncVersion((v) => v + 1);
  }, []);

  // Con sesión real, lo anotado sin internet se manda solo.
  useEffect(() => {
    if (session && !session.offline) void syncNow();
  }, [session, syncNow]);

  // Bloqueo al volver después de un minuto fuera de la app.
  const leftAt = useRef<number | null>(null);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      const active = current.current;
      if (state === "background") {
        leftAt.current = Date.now();
        return;
      }
      if (state !== "active") return;
      const away = leftAt.current === null ? 0 : Date.now() - leftAt.current;
      leftAt.current = null;
      if (!active) return;
      if (away < LOCK_AFTER_MS) {
        if (!active.offline) void syncNow();
        return;
      }
      void isLinked(active.user.id).then((linked) => {
        if (!linked || current.current !== active) return;
        offlineUnlock.current = null;
        setLockedSubject(active.user.id);
        setSession(null);
        void saveSession(null);
      });
    });
    return () => sub.remove();
  }, [syncNow]);

  // Sin internet: probar cada 20 s si ya hay conexión, con el mismo vínculo del celular.
  useEffect(() => {
    if (!session?.offline) return;
    let stopped = false;
    const attempt = async () => {
      const unlock = offlineUnlock.current;
      if (!unlock || stopped) return;
      const secret = await readSecret(unlock.linkId);
      if (!secret) return;
      try {
        const real = await api<Session>("auth/device-login", null, { linkId: unlock.linkId, secret, ...(unlock.pin ? { pin: unlock.pin } : {}) });
        if (!stopped && current.current?.offline) await signIn(real);
      } catch (error) {
        if (stopped) return;
        // El vínculo ya no sirve (revocado, PIN cambiado…): se vuelve al ingreso.
        if (error instanceof ApiError && (error.code === "LINK_REVOKED" || error.status === 401 || error.status === 403)) {
          await signOut(error.code === "LINK_REVOKED" ? error.message : "Vuelve a ingresar para actualizar tus datos.");
        }
      }
    };
    const timer = setInterval(() => void attempt(), RECONNECT_MS);
    const sub = AppState.addEventListener("change", (state) => state === "active" && void attempt());
    return () => {
      stopped = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [session?.offline, signIn, signOut]);

  const value = useMemo(
    () => ({ session, boot, message, lockedSubject, syncVersion, signIn, signInOffline, signOut, clearMessage, syncNow, updateUser }),
    [session, boot, message, lockedSubject, syncVersion, signIn, signInOffline, signOut, clearMessage, syncNow, updateUser],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession fuera de SessionProvider");
  return value;
}
