import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { api, ApiError } from "../api";
import { useSession } from "../sessionContext";
import { type MemberGroupView } from "./types";

// Caché en memoria: al volver a una pestaña los datos aparecen al instante y se refrescan por
// detrás (como lib/memoryCache.ts en la web). Nunca se guarda dinero en el disco del teléfono.
const cache = new Map<string, MemberGroupView>();
const inflight = new Map<string, Promise<MemberGroupView>>();

export function sessionEndMessage(error: unknown) {
  if (!(error instanceof ApiError) || error.status !== 401) return null;
  return error.code === "SESSION_REPLACED"
    ? "Se inició sesión en otro dispositivo. Vuelve a ingresar para continuar aquí."
    : "Tu sesión terminó. Vuelve a ingresar.";
}

// El grupo abierto lo fija app/socio/[slug]/_layout.tsx: dentro de las pestañas (js-tabs)
// useLocalSearchParams no trae el [slug] del padre.
export const MemberGroupSlug = createContext("");

export function useMemberGroup() {
  const slug = useContext(MemberGroupSlug);
  const { session, signOut } = useSession();
  const key = session ? `${session.sessionId}:${slug}` : "";
  const [data, setData] = useState<MemberGroupView | null>(() => cache.get(key) ?? null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const load = useCallback(
    async (manual = false) => {
      if (!session || !slug) return;
      if (manual) setRefreshing(true);
      try {
        let request = inflight.get(key);
        if (!request) {
          request = api<MemberGroupView>(`member/groups/${encodeURIComponent(slug)}`, session);
          inflight.set(key, request);
          void request.finally(() => inflight.delete(key)).catch(() => undefined);
        }
        const value = await request;
        cache.set(key, value);
        if (alive.current) {
          setData(value);
          setError("");
        }
      } catch (err) {
        const ended = sessionEndMessage(err);
        if (ended) void signOut(ended);
        else if (alive.current) setError(err instanceof Error ? err.message : "No se pudo cargar tu información.");
      } finally {
        if (alive.current) setRefreshing(false);
      }
    },
    [session, slug, key, signOut],
  );
  // Cada vez que la pestaña vuelve a verse, datos frescos (los de la caché se ven mientras tanto).
  useFocusEffect(
    useCallback(() => {
      const cached = cache.get(key);
      if (cached) setData(cached);
      void load();
    }, [load, key]),
  );
  return { data, error, refreshing, refresh: () => load(true) };
}
