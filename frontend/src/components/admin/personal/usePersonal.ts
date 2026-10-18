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
      const next = await api<Dashboard>(`/api/admin/personal/${userId}?month=${month}`);
      if (mine === sequence.current) setData(next);
    } catch {
      if (mine === sequence.current) {
        setLoadError("No se pudo cargar la gestión personal. Revisa tu conexión e intenta nuevamente.");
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
