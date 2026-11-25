"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import AdminSidebar from "@/components/admin/Sidebar";
import ConfirmationModal from "@/components/ui/ConfirmationModal";
import { formatMemberName } from "@/lib/memberName";
import { fmt } from "@/components/admin/personal/format";
import { GroupsDialog } from "@/components/admin/personal/GroupsDialog";
import { InterestPanel } from "@/components/admin/personal/InterestPanel";
import { CompletePlanForm, LoanForm, LoanPaymentForm, MovementForm, PlanForm, PostponeForm } from "@/components/admin/personal/Forms";
import { MonthNav } from "@/components/admin/personal/MonthNav";
import { MovementsPanel } from "@/components/admin/personal/MovementsPanel";
import { Overview } from "@/components/admin/personal/Overview";
import { PlanningPanel } from "@/components/admin/personal/PlanningPanel";
import { ReceivablesPanel } from "@/components/admin/personal/ReceivablesPanel";
import type { LinkedGroup, MovementKind, Obligation, PageActions, PersonalLoan, Plan, Tab } from "@/components/admin/personal/types";
import { api, usePersonalDashboard } from "@/components/admin/personal/usePersonal";
import { btnPrimary, Eyebrow } from "@/components/admin/personal/ui";

type Dialog =
  | null
  | { type: "movement" }
  | { type: "loan" }
  | { type: "groups" }
  | { type: "loanPayment"; loan: PersonalLoan }
  | { type: "postponeLoan"; loan: PersonalLoan }
  | { type: "postponeObligation"; obligation: Obligation }
  | { type: "plan"; kind: MovementKind; plan?: Plan }
  | { type: "completePlan"; plan: Plan };

type Confirm =
  | null
  | { type: "payment"; obligation: Obligation }
  | { type: "deleteObligation"; obligation: Obligation }
  | { type: "unlink"; group: LinkedGroup }
  | { type: "cancelPlan"; plan: Plan }
  | { type: "remove" };

const TABS: { id: Tab; label: string }[] = [
  { id: "summary", label: "Resumen" },
  { id: "planning", label: "Planificación" },
  { id: "interest", label: "Interés" },
  { id: "receivables", label: "Por cobrar" },
  { id: "movements", label: "Movimientos" },
];

export default function PersonalDetailPage({ params }: { params: Promise<{ userId: string }> }) {
  const [userId, setUserId] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [tab, setTab] = useState<Tab>("summary");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [saving, setSaving] = useState(false);
  const { data, month, setMonth, loadError, load } = usePersonalDashboard(userId);

  useEffect(() => {
    params.then((value) => setUserId(value.userId));
  }, [params]);

  const actions: PageActions = useMemo(
    () => ({
      goTo: setTab,
      newMovement: () => setDialog({ type: "movement" }),
      newLoan: () => setDialog({ type: "loan" }),
      confirmObligation: (obligation) => setConfirm({ type: "payment", obligation }),
      postponeObligation: (obligation) => setDialog({ type: "postponeObligation", obligation }),
      deleteObligation: (obligation) => setConfirm({ type: "deleteObligation", obligation }),
      loanPayment: (loan) => setDialog({ type: "loanPayment", loan }),
      postponeLoan: (loan) => setDialog({ type: "postponeLoan", loan }),
      manageGroups: () => setDialog({ type: "groups" }),
      newPlan: (kind) => setDialog({ type: "plan", kind }),
      editPlan: (plan) => setDialog({ type: "plan", kind: plan.kind, plan }),
      completePlan: (plan) => setDialog({ type: "completePlan", plan }),
      cancelPlan: (plan) => setConfirm({ type: "cancelPlan", plan }),
    }),
    [],
  );

  const closeDialog = () => setDialog(null);

  /** Ejecuta la acción confirmada. Cada una envía solo lo necesario (p. ej. únicamente el vencimiento elegido). */
  const runConfirmed = async () => {
    if (!confirm || saving) return;
    setSaving(true);
    try {
      if (confirm.type === "payment") {
        await api(`/api/admin/personal/${userId}/obligations/${confirm.obligation.id}/confirm`, "POST", { dueOn: confirm.obligation.due_on.slice(0, 10) });
        toast.success("Pago confirmado.");
      } else if (confirm.type === "deleteObligation") {
        await api(`/api/admin/personal/${userId}/obligations/${confirm.obligation.id}/deactivate`, "POST", { dueOn: confirm.obligation.due_on.slice(0, 10) });
        toast.success("Pendiente eliminado.");
      } else if (confirm.type === "cancelPlan") {
        await api(`/api/admin/personal/${userId}/plans/${confirm.plan.id}/cancel`, "POST");
        toast.success("Planificación cancelada.");
      } else if (confirm.type === "unlink") {
        await api(`/api/admin/personal/${userId}/groups/${confirm.group.id}/unlink`, "POST");
        toast.success("Grupo desvinculado.");
      } else {
        await api(`/api/admin/personal/${userId}/remove`, "POST");
        window.location.href = "/admin/personal";
        return;
      }
      setConfirm(null);
      await load();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "No se pudo completar la acción.");
    } finally {
      setSaving(false);
    }
  };

  const confirmCopy = (() => {
    if (!confirm) return { title: "", message: "", text: "", type: "danger" as const };
    switch (confirm.type) {
      case "payment":
        return { type: "success" as const, title: "Confirmar pago realizado", text: "Sí, ya pagué",
          message: `${confirm.obligation.description}: se descontarán ${fmt(confirm.obligation.amount)} del dinero personal y se registrará el pago. Confirma únicamente si ya lo realizaste.` };
      case "deleteObligation":
        return { type: "danger" as const, title: "Eliminar pago pendiente", text: "Eliminar pendiente",
          message: `Se retirará ${confirm.obligation.description} (${fmt(confirm.obligation.amount)}) de los pendientes y no se volverán a programar sus pagos. Los pagos ya confirmados y el saldo registrado se conservarán.` };
      case "cancelPlan":
        return { type: "danger" as const, title: "Cancelar planificación", text: "Cancelar planificación",
          message: `${confirm.plan.description} (${fmt(confirm.plan.amount)}) dejará de contarse en la planificación. No se registra ni se borra ningún movimiento real.` };
      case "unlink":
        return { type: "danger" as const, title: "Desvincular grupo", text: "Desvincular",
          message: `El capital de ${confirm.group.name} dejará de formar parte de los valores personales.` };
      default:
        return { type: "danger" as const, title: "Eliminar gestión personal", text: "Eliminar gestión",
          message: "El historial se conservará y podrás habilitar nuevamente la gestión." };
    }
  })();

  const showMonth = tab === "summary" || tab === "movements";

  return (
    <div className="min-h-screen bg-[#f8fafc] font-sans">
      <AdminSidebar collapsed={collapsed} setCollapsed={setCollapsed} mobileTitle={data ? formatMemberName(data.profile) : "Gestión personal"} mobileSubtitle="Economía personal" />
      <main data-management-content className={`min-w-0 flex-1 pt-14 pb-[calc(4.5rem+env(safe-area-inset-bottom))] transition-all duration-300 lg:pt-0 lg:pb-0 ${collapsed ? "lg:ml-[80px]" : "lg:ml-[280px]"}`}>
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8 sm:py-8">
          <Link href="/admin/personal" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-emerald-700 hover:text-emerald-800">
            <ArrowLeft className="h-4 w-4" />
            Gestión personal
          </Link>

          {loadError ? (
            <div className="rounded-3xl bg-white p-10 text-center shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06]">
              <p className="text-slate-600">{loadError}</p>
              <button type="button" onClick={load} className={`${btnPrimary} mt-4`}>Reintentar</button>
            </div>
          ) : !data ? (
            <div className="animate-pulse space-y-5" aria-label="Cargando gestión personal">
              <div className="h-14 w-2/3 rounded-2xl bg-slate-200" />
              <div className="h-56 rounded-3xl bg-slate-200" />
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-2xl bg-slate-200" />)}</div>
            </div>
          ) : (
            <>
              <header className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <Eyebrow className="!text-emerald-600">Economía personal</Eyebrow>
                  <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-slate-900">{formatMemberName(data.profile)}</h1>
                  <p className="mt-1.5 text-sm text-slate-500">Tu dinero, tus compromisos y tus cobros en un solo lugar.</p>
                </div>
                <div className="flex items-center gap-2">
                  {showMonth && <MonthNav month={month} onChange={setMonth} />}
                  <details className="relative">
                    <summary aria-label="Opciones de gestión" className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-xl bg-white text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-slate-900/[0.06] hover:bg-slate-50">
                      <MoreHorizontal className="h-5 w-5" />
                    </summary>
                    <div className="absolute right-0 z-20 mt-2 w-60 rounded-2xl bg-white p-1.5 shadow-xl ring-1 ring-slate-900/10">
                      <button type="button" onClick={() => setDialog({ type: "groups" })} className="w-full rounded-xl px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-slate-50">Administrar grupos vinculados</button>
                      <button type="button" onClick={() => setConfirm({ type: "remove" })} className="w-full rounded-xl px-3 py-2.5 text-left text-sm text-rose-700 hover:bg-rose-50">Eliminar gestión personal</button>
                    </div>
                  </details>
                </div>
              </header>

              <nav aria-label="Secciones de gestión personal" className="sticky top-14 z-30 -mx-1 flex gap-1 overflow-x-auto rounded-2xl bg-slate-100 p-1.5 shadow-sm lg:static lg:shadow-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {TABS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    aria-current={tab === id ? "page" : undefined}
                    className={`min-h-11 flex-1 whitespace-nowrap rounded-xl px-4 text-sm font-semibold transition ${tab === id ? "bg-white text-emerald-700 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
                  >
                    {label}
                    {id === "interest" && data.interest?.settings.enabled && <span aria-hidden className="ml-2 inline-block h-1.5 w-1.5 rounded-full bg-teal-500 align-middle" />}
                  </button>
                ))}
              </nav>

              {tab === "summary" && <Overview data={data} actions={actions} />}
              {tab === "planning" && <PlanningPanel userId={userId} data={data} actions={actions} />}
              {tab === "interest" && <InterestPanel userId={userId} data={data} onChanged={load} />}
              {tab === "receivables" && <ReceivablesPanel data={data} actions={actions} />}
              {tab === "movements" && <MovementsPanel data={data} actions={actions} />}
            </>
          )}
        </div>
      </main>

      {data && dialog?.type === "movement" && <MovementForm userId={userId} data={data} onClose={closeDialog} onSaved={load} />}
      {dialog?.type === "loan" && <LoanForm userId={userId} onClose={closeDialog} onSaved={load} />}
      {dialog?.type === "loanPayment" && <LoanPaymentForm userId={userId} loan={dialog.loan} onClose={closeDialog} onSaved={load} />}
      {dialog?.type === "postponeLoan" && (
        <PostponeForm title="Posponer recordatorio de cobro" subtitle={dialog.loan.borrower_name} url={`/api/admin/personal/${userId}/loans/${dialog.loan.id}/postpone`} onClose={closeDialog} onSaved={load} />
      )}
      {dialog?.type === "postponeObligation" && (
        <PostponeForm title="Posponer recordatorio de pago" subtitle={dialog.obligation.description} url={`/api/admin/personal/${userId}/obligations/${dialog.obligation.id}/postpone`} onClose={closeDialog} onSaved={load} />
      )}
      {data && dialog?.type === "plan" && <PlanForm key={dialog.plan?.id ?? dialog.kind} userId={userId} data={data} plan={dialog.plan} initialKind={dialog.kind} onClose={closeDialog} onSaved={load} />}
      {dialog?.type === "completePlan" && <CompletePlanForm userId={userId} plan={dialog.plan} onClose={closeDialog} onSaved={load} />}
      {data && dialog?.type === "groups" && (
        <GroupsDialog userId={userId} data={data} onClose={closeDialog} onSaved={load} onUnlink={(group) => { closeDialog(); setConfirm({ type: "unlink", group }); }} />
      )}

      <ConfirmationModal
        loading={saving}
        isOpen={Boolean(confirm)}
        onClose={() => { if (!saving) setConfirm(null); }}
        onConfirm={runConfirmed}
        type={confirmCopy.type}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmText={confirmCopy.text}
      />
    </div>
  );
}
