"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, Info, MessageSquareText } from "lucide-react";

/**
 * Avisos con el formato de SOMA en lugar de `window.confirm` / `alert` / `prompt`, que el
 * navegador —y la app de Android, que muestra estos paneles dentro de un WebView— dibuja como
 * una ventana gris del sistema (decisión del usuario 2026-12-16). Se usan igual que ellos, pero
 * con `await`:
 *
 *   if (!(await somaConfirm({ title: "¿Quitar…?", message: "…", danger: true }))) return;
 *
 * Una sola `<SomaDialogHost />` en el layout raíz los dibuja.
 */

type Request = { id: number } & (
  | { kind: "confirm"; title: string; message?: string; confirmText: string; cancelText: string; danger: boolean; resolve: (ok: boolean) => void }
  | { kind: "alert"; title: string; message?: string; confirmText: string; resolve: () => void }
  | { kind: "prompt"; title: string; message?: string; label: string; placeholder: string; confirmText: string; cancelText: string; resolve: (value: string | null) => void }
);
type NewRequest = Request extends infer R ? (R extends Request ? Omit<R, "id"> : never) : never;

let current: Request | null = null;
let nextId = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

function open(request: NewRequest) {
  // Uno a la vez: si quedara otro abierto, se toma como cancelado.
  if (current) settle(null);
  current = { ...request, id: ++nextId } as Request;
  emit();
}

function settle(answer: boolean | string | null) {
  const request = current;
  current = null;
  emit();
  if (!request) return;
  if (request.kind === "confirm") request.resolve(answer === true);
  else if (request.kind === "alert") request.resolve();
  else request.resolve(typeof answer === "string" ? answer : null);
}

export function somaConfirm(options: { title: string; message?: string; confirmText?: string; cancelText?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) =>
    open({ kind: "confirm", title: options.title, message: options.message, confirmText: options.confirmText ?? "Sí, continuar", cancelText: options.cancelText ?? "No, volver", danger: !!options.danger, resolve }),
  );
}

export function somaAlert(options: { title: string; message?: string; confirmText?: string }): Promise<void> {
  return new Promise((resolve) => open({ kind: "alert", title: options.title, message: options.message, confirmText: options.confirmText ?? "Entendido", resolve }));
}

/** Devuelve el texto escrito (sin espacios a los lados) o `null` si se canceló o quedó vacío. */
export function somaPrompt(options: { title: string; message?: string; label?: string; placeholder?: string; confirmText?: string; cancelText?: string }): Promise<string | null> {
  return new Promise((resolve) =>
    open({
      kind: "prompt",
      title: options.title,
      message: options.message,
      label: options.label ?? "Motivo",
      placeholder: options.placeholder ?? "",
      confirmText: options.confirmText ?? "Aceptar",
      cancelText: options.cancelText ?? "Cancelar",
      resolve: (value) => resolve(value && value.trim() ? value.trim() : null),
    }),
  );
}

export function SomaDialogHost() {
  const request = useSyncExternalStore(subscribe, () => current, () => null);
  // Cada aviso monta su propia tarjeta: lo escrito en uno no pasa al siguiente.
  return request ? <DialogCard key={request.id} request={request} /> : null;
}

function DialogCard({ request }: { request: Request }) {
  const [text, setText] = useState("");
  const confirmButton = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const focus = window.setTimeout(() => (request.kind === "prompt" ? input.current?.focus() : confirmButton.current?.focus()), 30);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") settle(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(focus);
      window.removeEventListener("keydown", onKey);
    };
  }, [request]);

  const danger = request.kind === "confirm" && request.danger;
  const Icon = request.kind === "prompt" ? MessageSquareText : danger ? AlertTriangle : Info;
  const canConfirm = request.kind !== "prompt" || text.trim().length > 0;
  const accept = () => {
    if (!canConfirm) return;
    settle(request.kind === "prompt" ? text : true);
  };

  return (
    <div className="soma-sheet fixed inset-0 z-[90] flex items-center justify-center p-4" role="presentation">
      <div className="absolute inset-0 bg-[#13251A]/45 backdrop-blur-sm" onClick={() => settle(null)} aria-hidden />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="soma-dialog-title"
        aria-describedby={request.message ? "soma-dialog-message" : undefined}
        className="relative w-full max-w-md rounded-[26px] bg-white p-6 shadow-[0_24px_60px_-20px_rgba(19,37,26,0.45)] animate-in fade-in zoom-in-95"
      >
        <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${danger ? "bg-rose-50 text-rose-700" : "bg-[#F5ECD3] text-[#1E4D2B]"}`}>
          <Icon className="h-6 w-6" aria-hidden />
        </span>
        <h2 id="soma-dialog-title" className="mt-4 font-display text-xl font-extrabold text-[#13251A]">{request.title}</h2>
        {request.message && <p id="soma-dialog-message" className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-slate-600">{request.message}</p>}
        {request.kind === "prompt" && (
          <label className="mt-4 block">
            <span className="mb-1.5 block text-sm font-semibold text-slate-700">{request.label}</span>
            <textarea
              ref={input}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  accept();
                }
              }}
              rows={3}
              maxLength={500}
              placeholder={request.placeholder}
              className="w-full rounded-2xl border border-slate-200 bg-[#F6F5F0] px-4 py-3 text-base text-[#13251A] outline-none focus:border-[#1E4D2B] focus:ring-2 focus:ring-[#1E4D2B]/15 sm:text-sm"
            />
          </label>
        )}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {request.kind !== "alert" && (
            <button type="button" onClick={() => settle(null)} className="press min-h-11 rounded-2xl bg-[#F1EFE7] px-5 text-sm font-bold text-[#1E4D2B] hover:bg-[#E8E4D8]">
              {request.cancelText}
            </button>
          )}
          <button
            ref={confirmButton}
            type="button"
            disabled={!canConfirm}
            onClick={accept}
            className={`press min-h-11 rounded-2xl px-5 text-sm font-bold text-white disabled:opacity-50 ${danger ? "bg-rose-700 hover:bg-rose-800" : "bg-[#1E4D2B] hover:bg-[#173D22]"}`}
          >
            {request.confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
