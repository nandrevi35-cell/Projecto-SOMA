'use client';

import { useEffect, useState } from 'react';
import { MessagesSquare } from 'lucide-react';
import ModuleCard from '@/components/admin/ModuleCard';
import { SettingDialog } from './config/brand';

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
  return <>
    <ModuleCard title="Historial de mensajes" icon={MessagesSquare} enabled
      description="Lo que se envió por WhatsApp y si llegó, leyó o falló."
      statusLabel="Últimos 40" actionLabel="Ver mensajes" onClick={()=>setOpen(true)} />
    {open&&<SettingDialog interactive label="Historial de mensajes y entrega" onClose={()=>setOpen(false)}>
    <div className="space-y-3">
      <p className="text-[13px] leading-snug text-[#4B5A50]">«Aceptado» indica que WhatsApp recibió el envío. «Entregado» y «Leído» requieren confirmación del proveedor. Los registros anteriores pueden no tener acuses.</p>
      {error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}
      {!error&&!physical.length&&<p className="text-sm text-[#4B5A50]">No hay mensajes registrados.</p>}
      {physical.slice(0,40).map(row=>{
        const state=row.delivery_state?labels[row.delivery_state]||row.delivery_state:row.status==='sent'?'Envío registrado · sin acuse':row.status==='failed'?'Falló':row.status==='simulated'?'Simulado':'En cola';
        const tone=row.status==='failed'||row.delivery_state==='review'?'bg-[#F6DCD5] text-[#7A2A18]':row.delivery_state==='read'||row.delivery_state==='delivered'?'bg-[#D3E8DA] text-[#174A2D]':'bg-[#EFEDE6] text-[#3F433D]';
        return <article key={row.id} className="rounded-2xl bg-[#F6F7F4] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><strong className="text-sm text-[#13251A]">{row.member_name||'Mensaje del grupo'}</strong><span className={`rounded-full px-2.5 py-1 font-bold ${tone}`}>{state}</span></div>
          <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-snug text-[#4B5A50]">{row.message}</p>
          {row.error&&<p className="mt-2 text-xs text-rose-700">{row.error}</p>}
        </article>;
      })}
    </div>
    </SettingDialog>}
  </>;
}
