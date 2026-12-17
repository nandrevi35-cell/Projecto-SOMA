import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { ApiError } from "../api";
import { loadWithCopy } from "../offline/store";
import { useSession } from "../sessionContext";
import { type MemberGroupView } from "./types";

// Caché en memoria: al volver a una pestaña los datos aparecen al instante y se refrescan por
// detrás (como lib/memoryCache.ts en la web).
// Además, la última respuesta de cada grupo se guarda en el celular para verla sin internet
// (docs/app-sin-internet.md); `savedAt` dice de cuándo es cuando se está viendo esa copia.
type Loaded = { data: MemberGroupView; savedAt: number | null };
const cache = new Map<string, Loaded>();
const inflight = new Map<string, Promise<Loaded>>();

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
  const [loaded, setLoaded] = useState<Loaded | null>(() => cache.get(key) ?? null);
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
          request = loadWithCopy<MemberGroupView>(`member/groups/${encodeURIComponent(slug)}`, session, `group-${slug}`);
          inflight.set(key, request);
          void request.finally(() => inflight.delete(key)).catch(() => undefined);
        }
        const value = await request;
        cache.set(key, value);
        if (alive.current) {
          setLoaded(value);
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
      if (cached) setLoaded(cached);
      void load();
    }, [load, key]),
  );
  return { data: loaded?.data ?? null, savedAt: loaded?.savedAt ?? null, error, refreshing, refresh: () => load(true) };
}
