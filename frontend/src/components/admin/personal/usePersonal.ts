"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ecuadorToday } from "./format";
import type { Dashboard } from "./types";

/** `fetch` JSON que lanza un `Error` legible con el mensaje del backend (o uno genérico). */
export async function api<T = unknown>(url: string, method: "GET" | "POST" | "PUT" | "DELETE" = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const result = await res.json().catch(() => ({}));
    const message = Array.isArray(result?.message) ? result.message.join(" ") : result?.message;
    throw new Error(message || "No se pudo completar la acción.");
  }
  return (await res.json().catch(() => ({}))) as T;
}

/** Id de ruta con el que el propio usuario abre SU gestión (el backend lo resuelve con la sesión). */
export const OWN_PERSONAL = "me";

/**
 * Base de las rutas de la gestión personal. El admin entra por `/api/admin/personal/:userId`
 * (bloqueado para socios por el middleware); el propio usuario por `/api/user/personal`, que
 * el backend resuelve a su sesión y nunca a otro id.
 */
export function personalApi(userId: string): string {
  return userId === OWN_PERSONAL ? "/api/user/personal" : `/api/admin/personal/${userId}`;
}

export function usePersonalDashboard(userId: string) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [month, setMonth] = useState(ecuadorToday().slice(0, 7));
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  // Descarta respuestas viejas si el usuario cambia de mes más rápido de lo que responde el servidor.
  const sequence = useRef(0);

  const load = useCallback(async () => {
    if (!userId) return;
    const mine = ++sequence.current;
    setLoadError("");
    setRefreshing(true);
    try {
      const next = await api<Dashboard>(`${personalApi(userId)}?month=${month}`);
      if (mine === sequence.current) setData(next);
    } catch (caught) {
      if (mine === sequence.current) {
        const disabled = caught instanceof Error && caught.message.includes("no está habilitada");
        setLoadError(disabled
          ? "La gestión personal no está habilitada para esta cuenta. Consulta con el administrador."
          : "No se pudo cargar la gestión personal. Revisa tu conexión e intenta nuevamente.");
      }
    } finally {
      if (mine === sequence.current) setRefreshing(false);
    }
  }, [userId, month]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, month, setMonth, loadError, refreshing, load };
}
