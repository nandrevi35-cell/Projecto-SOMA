type MemberStatusBadgeProps = {
  status?: string | null;
  isActive?: boolean;
};

export function getMemberStatus({ status, isActive }: MemberStatusBadgeProps) {
  if (status === 'suspended') {
    return { label: 'Suspendido', color: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' };
  }
  if (isActive === false) {
    return { label: 'Cuenta pendiente', color: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-500' };
  }
  if (status === 'active') {
    return { label: 'Activo', color: 'border-emerald-200 bg-emerald-50 text-emerald-800', dot: 'bg-emerald-500' };
  }
  return { label: 'Estado por verificar', color: 'border-slate-200 bg-slate-50 text-slate-700', dot: 'bg-slate-500' };
}

export default function MemberStatusBadge(props: MemberStatusBadgeProps) {
  const state = getMemberStatus(props);
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${state.color}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${state.dot}`} />
      {state.label}
    </span>
  );
}
