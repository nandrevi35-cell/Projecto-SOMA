'use client';

import { useEffect, useState } from 'react';

type Notice = { id:string; member_name?:string; message:string; status:string; delivery_id?:string; delivery_state?:string; delivered_at?:string; read_at?:string; created_at:string; error?:string; };
const labels:Record<string,string>={ queued:'En cola',processing:'En proceso',retry:'Reintentando',accepted:'Aceptado por WhatsApp',delivered:'Entregado',read:'Leído',review:'Requiere revisión',cancelled:'Cancelado' };
export default function NotificationDeliveryHistory({groupId}:{groupId?:string}) {
  const [open,setOpen]=useState(false),[rows,setRows]=useState<Notice[]>([]),[error,setError]=useState('');
  useEffect(()=>{
    if(!open||!groupId) return;
    let active=true;
    const load=()=>fetch(`/api/admin/groups/${groupId}/notifications/logs`,{cache:'no-store'})
      .then(async r=>{if(!r.ok)throw new Error('No se pudo consultar el historial');return r.json();})
      .then(data=>{if(active){setRows(Array.isArray(data)?data:[]);setError('');}})
      .catch(()=>{if(active)setError('No se pudo consultar el historial de entregas.');});
    void load();const timer=setInterval(load,15000);
    return()=>{active=false;clearInterval(timer);};
  },[groupId,open]);
  const physical=rows.filter((row,index)=>!row.delivery_id||rows.findIndex(other=>other.delivery_id===row.delivery_id)===index);
  return <section className="rounded-xl border border-slate-200 bg-white">
    <button type="button" className="min-h-11 w-full px-4 py-3 text-left text-sm font-bold text-slate-800" aria-expanded={open} onClick={()=>setOpen(!open)}>Historial de mensajes y entrega</button>
    {open&&<div className="space-y-3 border-t border-slate-100 p-4">
      <p className="text-xs text-slate-600">«Aceptado» indica que WhatsApp recibió el envío. «Entregado» y «Leído» requieren confirmación del proveedor. Los registros anteriores pueden no tener acuses.</p>
      {error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}
      {!error&&!physical.length&&<p className="text-sm text-slate-500">No hay mensajes registrados.</p>}
      {physical.slice(0,40).map(row=><article key={row.id} className="rounded-lg border border-slate-200 p-3">
        <div className="flex flex-wrap justify-between gap-2 text-xs"><strong>{row.member_name||'Mensaje del grupo'}</strong><span>{row.delivery_state?labels[row.delivery_state]||row.delivery_state:row.status==='sent'?'Envío registrado · sin acuse':row.status==='failed'?'Falló':row.status==='simulated'?'Simulado':'En cola'}</span></div>
        <p className="mt-2 whitespace-pre-wrap break-words text-xs text-slate-600">{row.message}</p>
        {row.error&&<p className="mt-2 text-xs text-rose-700">{row.error}</p>}
      </article>)}
    </div>}
  </section>;
}
