"use client";

import { useEffect, useState } from "react";
import { Layers, Link2, Unlink } from "lucide-react";
import { fmt } from "./format";
import { api, personalApi } from "./usePersonal";
import { btnPrimary, btnTiny, Empty, Modal, inputClass } from "./ui";
import type { Dashboard, LinkedGroup } from "./types";

interface AvailableGroup {
  id: string;
  name: string;
  linked: boolean;
}

/**
 * Los grupos vinculados aportan su capital físico al "Total bajo gestión". Un grupo solo puede
 * estar vinculado a una persona, y solo su administrador puede vincularlo.
 */
export function GroupsDialog({ userId, data, onClose, onSaved, onUnlink }: {
  userId: string; data: Dashboard; onClose: () => void; onSaved: () => Promise<void> | void; onUnlink: (group: LinkedGroup) => void;
}) {
  const [available, setAvailable] = useState<AvailableGroup[]>([]);
  const [groupId, setGroupId] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<AvailableGroup[]>(`${personalApi(userId)}/groups`).then(setAvailable).catch(() => setAvailable([]));
  }, [userId, data.linked_groups.length]);

  const link = async () => {
    if (!groupId) return;
    setError("");
    setSaving(true);
    try {
      await api(`${personalApi(userId)}/groups`, "POST", { groupId });
      setGroupId("");
      await onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo vincular el grupo.");
    } finally {
      setSaving(false);
    }
  };

  const linkable = available.filter((g) => !g.linked);
  return (
    <Modal title="Grupos vinculados" subtitle="Su capital se suma al total bajo gestión, separado de tu dinero personal." onClose={onClose} busy={saving}>
      {data.linked_groups.length ? (
        <ul className="divide-y divide-slate-100 rounded-2xl ring-1 ring-slate-900/[0.06]">
          {data.linked_groups.map((g) => (
            <li key={g.id} className="flex items-center gap-3 px-4 py-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><Layers className="h-4 w-4" /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900">{g.name}</p>
                <p className="text-xs text-slate-500">Capital disponible{(g.soma_fund ?? 0) > 0 ? ` · Fondo SOMA ${fmt(g.soma_fund ?? 0)}` : ""}</p>
              </div>
              <p className="text-sm font-semibold tabular-nums text-slate-900">{fmt(g.capital_available)}</p>
              <button type="button" aria-label={`Desvincular ${g.name}`} onClick={() => onUnlink(g)} className={`${btnTiny} text-slate-400 hover:bg-rose-50 hover:text-rose-600`}><Unlink className="h-3.5 w-3.5" /></button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon={<Layers className="h-6 w-6" />} title="Sin grupos vinculados" text="Vincula un grupo que administres para incluir su capital en el total." />
      )}
      {linkable.length > 0 && (
        <div className="mt-5 flex items-end gap-2">
          <div className="flex-1">
            <label className="mb-1.5 block text-xs font-semibold text-slate-600" htmlFor="link-group">Vincular otro grupo</label>
            <select id="link-group" value={groupId} onChange={(e) => setGroupId(e.target.value)} className={inputClass}>
              <option value="">Selecciona un grupo</option>
              {linkable.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </div>
          <button type="button" onClick={link} disabled={!groupId || saving} className={btnPrimary}><Link2 className="h-4 w-4" /> Vincular</button>
        </div>
      )}
      {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p>}
    </Modal>
  );
}
