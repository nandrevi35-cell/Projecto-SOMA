import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type Session } from "../api";
import { loadWithCopy, peekCopy } from "../offline/store";

/**
 * Datos de una pantalla de gestión: se dibuja al instante la última copia (memoria o celular) y
 * la respuesta del servidor la reemplaza; `refreshKey` pide de nuevo. Un 401 cierra la sesión.
 */
export function useCopy<T>(session: Session, request: { path: string; key: string } | null, refreshKey: number, onSessionEnd: () => void) {
  const userId = session.user.id;
  const [data, setData] = useState<T | null>(() => (request ? peekCopy<T>(userId, request.key)?.data ?? null : null));
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  // Otro socio en la misma hoja: se ve su copia (si hay) en vez de la del anterior.
  const [shownKey, setShownKey] = useState(request?.key);
  if (shownKey !== request?.key) {
    setShownKey(request?.key);
    setData(request ? peekCopy<T>(userId, request.key)?.data ?? null : null);
  }
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  const path = request?.path;
  const key = request?.key;
  const load = useCallback(async () => {
    if (!path || !key) return;
    try {
      const value = await loadWithCopy<T>(path, session, key, (copy) => alive.current && setData((current) => current ?? copy.data));
      if (alive.current) {
        setData(value.data);
        setError("");
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionEnd();
      else if (alive.current) setError(err instanceof Error ? err.message : "No se pudo cargar la información.");
    }
  }, [path, key, session, onSessionEnd]);
  useEffect(() => {
    void load();
  }, [load, refreshKey]);
  const refresh = () => {
    setRefreshing(true);
    void load().finally(() => alive.current && setRefreshing(false));
  };
  return { data, error, refreshing, refresh };
}

