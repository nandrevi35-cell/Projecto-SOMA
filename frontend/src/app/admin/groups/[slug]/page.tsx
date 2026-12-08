"use client";

import React from 'react';
import dynamic from 'next/dynamic';
import { PageSkeleton } from '@/components/ui/LoadingSkeleton';
import Skeleton from '@/components/ui/LoadingSkeleton';
import { ArrowLeft } from 'lucide-react';
import AdminSidebar from '@/components/admin/Sidebar';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import { useState } from 'react';
import GroupHeader from '@/components/admin/groups/[slug]/GroupHeader';
import { useGroupPageLogic } from './useGroupPageLogic';
import { MODULES } from './constants';
import { formatMemberName } from '@/lib/memberName';

// Cada pestaña y cada modal se cargan cuando se abren. Antes viajaban todas juntas en un
// bloque de ~1 MB de JavaScript (272 KB comprimido) que un celular de gama baja tenía que
// descargar y compilar antes de mostrar la primera pestaña. Las pestañas de la barra
// inferior se precargan cuando la página queda en reposo, así cambiar de pestaña no espera,
// y la pestaña abierta se pide al montar (ver usePrefetchTabs).
function TabSkeleton() {
    return (
        <div role="status" className="space-y-4">
            <span className="sr-only">Cargando…</span>
            <Skeleton className="h-10 w-56" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-64 w-full" />
        </div>
    );
}
// `dynamic()` necesita el import() escrito dentro y las opciones literales (Turbopack).
const OverviewTab = dynamic(() => import('@/components/admin/groups/[slug]/OverviewTab'), { loading: TabSkeleton });
const PagosTab = dynamic(() => import('@/components/admin/groups/[slug]/PagosTab'), { loading: TabSkeleton });
const ReportsTab = dynamic(() => import('@/components/admin/groups/[slug]/ReportsTab'), { loading: TabSkeleton });
const GroupConfigTab = dynamic(() => import('@/components/admin/groups/[slug]/GroupConfigTab'), { loading: TabSkeleton });
const MemberReportPanel = dynamic(() => import('@/components/admin/groups/[slug]/MemberReportPanel'), { loading: TabSkeleton });
const GeneralSummaryTab = dynamic(() => import('@/components/admin/groups/[slug]/GeneralSummaryTab'), { loading: TabSkeleton });
const InterestDistributionTab = dynamic(() => import('@/components/admin/groups/[slug]/InterestDistributionTab'), { loading: TabSkeleton });
const SuspensionTab = dynamic(() => import('@/components/admin/groups/[slug]/SuspensionTab'), { loading: TabSkeleton });
const CapitalTab = dynamic(() => import('@/components/admin/groups/[slug]/capital/CapitalTab'), { loading: TabSkeleton });
const AddMembersModal = dynamic(() => import('@/components/admin/AddMembersModal'));
const ModuleConfigModal = dynamic(() => import('@/components/admin/ModuleConfigModal'));
const UnifiedConfigModal = dynamic(() => import('@/components/admin/UnifiedConfigModal'));
const MemberChargesModal = dynamic(() => import('@/components/admin/groups/[slug]/MemberChargesModal'));
const FineExplanationModal = dynamic(() => import('@/components/admin/groups/[slug]/FineExplanationModal'));

// Mismos módulos que los de dynamic(): el navegador baja cada uno una sola vez.
const TAB_MODULES: Record<string, () => Promise<unknown>> = {
    overview: () => import('@/components/admin/groups/[slug]/OverviewTab'),
    pagos: () => import('@/components/admin/groups/[slug]/PagosTab'),
    notificaciones: () => import('@/components/admin/groups/[slug]/PagosTab'),
    reportes: () => import('@/components/admin/groups/[slug]/ReportsTab'),
    config: () => import('@/components/admin/groups/[slug]/GroupConfigTab'),
    capital: () => import('@/components/admin/groups/[slug]/capital/CapitalTab'),
    summary: () => import('@/components/admin/groups/[slug]/GeneralSummaryTab'),
    distribucion: () => import('@/components/admin/groups/[slug]/InterestDistributionTab'),
    suspension: () => import('@/components/admin/groups/[slug]/SuspensionTab'),
    member: () => import('@/components/admin/groups/[slug]/SuspensionTab'),
    profile: () => import('@/components/admin/groups/[slug]/MemberReportPanel'),
};
const MAIN_TABS = ['overview', 'pagos', 'reportes', 'config'];

/**
 * El código de la pestaña abierta se pide al montar, junto con los datos del grupo: si se
 * esperara a que lleguen los datos para pedirlo, serían dos esperas seguidas (medido: con
 * caché, Caja pasaba de 0,74 s a 0,98 s). Las demás pestañas de la barra inferior se
 * precargan cuando la página queda en reposo.
 */
function usePrefetchTabs(openTab: string, ready: boolean) {
    React.useEffect(() => {
        void TAB_MODULES[openTab]?.();
    }, [openTab]);
    React.useEffect(() => {
        if (!ready) return;
        const prefetch = () => { for (const tab of MAIN_TABS) void TAB_MODULES[tab](); };
        if (typeof window.requestIdleCallback === 'function') {
            const id = window.requestIdleCallback(prefetch, { timeout: 4000 });
            return () => window.cancelIdleCallback(id);
        }
        const timer = window.setTimeout(prefetch, 1500);
        return () => window.clearTimeout(timer);
    }, [ready]);
}

export default function GroupDetailPage() {
    const [initialConfigModule, setInitialConfigModule] = useState('fees');
    // Socios recién agregados a los que se les ofrecen las cuotas de los demás.
    const [newMemberIds, setNewMemberIds] = useState<string[]>([]);
    const {
        // State
        group, loading, collapsed, setCollapsed,
        fees, activeTab,
        groupConfig, savingConfig,
        selectedModuleKey, setSelectedModuleKey,
        showUnifiedConfig, setShowUnifiedConfig, // New state
        memberToRemove, setMemberToRemove,
        showAddModal, setShowAddModal,
        selectedMonthDate,
        showEditDueDateModal, setShowEditDueDateModal,
        newDueDate, setNewDueDate,
        selectedDueDateTypes, setSelectedDueDateTypes,
        updatingDueDate,
        fineExplanation, setFineExplanation,

        // Data & Derived
        sortedMembers,
        currentTime,

        // Handlers
        fetchGroupDetails,
        fetchFees,
        handleConfigUpdate,
        handleBulkConfigUpdate,
        handleRemoveMember,
        handleUpdateMember,
        getAvatarColor,
        calculateAge,
        handleUpdateDueDate,
        handleChargesCreated,
        handleDeleteMonthlyCharges,
        handleAssignFamilyHead,
        handleSetNotificationMode,
        handleSetGroupAdmin,
        handleSetMemberSuspension,
        handleDeletePendingFees,
        handleWaiveLoanInterest,
        handleConsolidateLoanCapital,
        handleSettleMemberSavings,
        handleUndoMemberAction,
        handleSendClosureReport,

        // Loans
        loans, liquidity, loanToDelete, setLoanToDelete,
        handleLoanRequest, handleDeleteLoan,
        loanRequests, handleApproveLoanRequest, handleRejectLoanRequest,
        handleRestructureSuccess,

        navigateMonth,
        router,
        searchParams,
        params
    } = useGroupPageLogic();
    const openTab = searchParams.get('profile') ? 'profile' : searchParams.get('member') ? 'member' : activeTab;
    usePrefetchTabs(openTab, !loading && !!group);

    // Los enlaces antiguos a Avisos llevan a Caja sin dejar una vista vacía.
    const legacyAvisosLink = activeTab === 'notificaciones' || searchParams.get('view') === 'avisos';
    // «Responsables» fue una pestaña propia; ahora es una tarjeta de Configuración.
    React.useEffect(() => {
        if (activeTab === 'responsables') router.replace(`/admin/groups/${params.slug}?tab=config`);
    }, [activeTab, params.slug, router]);
    const legacyMemberId = searchParams.get('member');
    React.useEffect(() => {
        if (!legacyAvisosLink) return;
        router.replace(`/admin/groups/${params.slug}?tab=pagos${legacyMemberId ? `&member=${encodeURIComponent(legacyMemberId)}` : ''}`);
    }, [legacyAvisosLink, legacyMemberId, params.slug, router]);

    if (loading) {
        return (
            <div className="min-h-screen bg-[#f8fafc] lg:pl-[280px]" role="status">
                <span className="sr-only">Cargando grupo…</span>
                <PageSkeleton />
            </div>
        );
    }

    if (!group) return <div>Group not found</div>;

    const enabledModules = group.modules_config ? Object.keys(group.modules_config).filter(k => group.modules_config[k].enabled) : [];
    const focusedMemberId = searchParams.get('member');
    const profileMemberId = searchParams.get('profile');
    const profileMember = group.members.find(member => member.id === profileMemberId);
    const showCash = activeTab === 'pagos' || activeTab === 'notificaciones';
    const notificationsEnabled = true;
    const groupPath = `/admin/groups/${params.slug}`;
    const detailTab = activeTab === 'notificaciones' ? 'pagos' : activeTab;
    const detailReturnPath = `${groupPath}?tab=${detailTab}`;
    const openSuspensionDetails = (memberId: string) => router.push(`${detailReturnPath}&member=${encodeURIComponent(memberId)}`);
    const detailReturnLabel = activeTab === 'reportes' ? 'Reportes' : showCash ? 'Caja' : 'Miembros';
    const renderSuspension = (memberId?: string) => (
        <SuspensionTab
            key={memberId || 'all-members'}
            focusedMemberId={memberId}
            groupId={group.id}
            members={group.members}
            fees={fees}
            loans={loans}
            groupConfig={groupConfig}
            currentTime={currentTime}
            getAvatarColor={getAvatarColor}
            handleSetMemberSuspension={handleSetMemberSuspension}
            handleDeletePendingFees={handleDeletePendingFees}
            handleWaiveLoanInterest={handleWaiveLoanInterest}
            handleConsolidateLoanCapital={handleConsolidateLoanCapital}
            handleSettleMemberSavings={handleSettleMemberSavings}
            handleUndoMemberAction={handleUndoMemberAction}
            handleSendClosureReport={handleSendClosureReport}
            onRefresh={() => { void fetchFees(); void fetchGroupDetails(); }}
        />
    );

    return (
        <div className="min-h-screen bg-[#f8fafc] flex font-sans">
            <AdminSidebar collapsed={collapsed} setCollapsed={setCollapsed} enabledModules={group.capital_books ? [...enabledModules, 'capitalBooks'] : enabledModules} mobileTitle={group.name} mobileSubtitle={`Ciclo ${group.cycle_year} · enero a diciembre`} />

            <div data-management-content className={`min-w-0 flex-1 pt-14 pb-[calc(4.5rem+env(safe-area-inset-bottom))] transition-all duration-300 lg:pt-0 lg:pb-0 ${collapsed ? 'lg:ml-[80px]' : 'lg:ml-[280px]'}`}>
                <div className="mx-auto w-full min-w-0 max-w-[1600px] px-4 py-4 sm:px-6 lg:py-6 lg:px-8 2xl:px-12">

                    <GroupHeader savingConfig={savingConfig} cycleYear={group.cycle_year} />

                    {/* Content */}
                    {/* Cada pestaña entra con un fundido corto (sin transform al terminar: ver globals.css). */}
                    <div key={`${activeTab}:${focusedMemberId ?? ""}:${profileMemberId ?? ""}`} className="tab-enter">
                    {activeTab === 'overview' && profileMemberId ? (
                        <div>
                            {profileMember ? <MemberReportPanel key={profileMember.id} groupId={group.id} member={profileMember} cycleYear={group.cycle_year} groupConfig={group.modules_config} onBack={() => router.push(`${groupPath}?tab=overview`)} /> : <div className="rounded-xl bg-white p-6 text-slate-600"><p>Este socio no pertenece al grupo.</p><button type="button" onClick={() => router.push(`${groupPath}?tab=overview`)} className="mt-3 font-bold text-emerald-700 hover:underline">Volver a Miembros</button></div>}
                        </div>
                    ) : focusedMemberId && (activeTab === 'overview' || activeTab === 'reportes' || showCash) ? (
                        <div className="space-y-5">
                            <button type="button" onClick={() => router.push(detailReturnPath)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"><ArrowLeft className="h-4 w-4" /> Volver a {detailReturnLabel}</button>
                            <div><h1 className="text-2xl font-black text-slate-900">Estado y suspensión</h1><p className="text-sm text-slate-600">Revisa el estado, los compromisos y el historial de este socio.</p></div>
                            {renderSuspension(focusedMemberId)}
                        </div>
                    ) : activeTab === 'overview' ? (
                        <OverviewTab
                            group={group}
                            setShowAddModal={setShowAddModal}
                            setMemberToRemove={setMemberToRemove}
                            getAvatarColor={getAvatarColor}
                            calculateAge={calculateAge}
                            onAssignFamilyHead={handleAssignFamilyHead}
                            onUpdateMember={handleUpdateMember}
                            onManageMemberStatus={memberId => router.push(`${groupPath}?tab=overview&member=${encodeURIComponent(memberId)}`)}
                            onOpenMemberReport={memberId => router.push(`${groupPath}?tab=overview&profile=${encodeURIComponent(memberId)}`)}
                            onSetNotificationMode={handleSetNotificationMode}
                            onSetGroupAdmin={handleSetGroupAdmin}
                            notificationsEnabled={notificationsEnabled}
                            onRefresh={fetchGroupDetails}
                        />
                    ) : activeTab === 'config' ? (
                        <GroupConfigTab
                            group={group}
                            groupConfig={groupConfig}
                            onRefresh={fetchGroupDetails}
                            setSelectedModuleKey={setInitialConfigModule}
                            setShowUnifiedConfig={setShowUnifiedConfig}
                        />
                    ) : activeTab === 'capital' ? (
                        <CapitalTab groupId={group.id} />
                    ) : activeTab === 'reportes' ? (
                        <ReportsTab
                            groupId={group.id}
                            cycleYear={group.cycle_year}
                            groupConfig={groupConfig}
                            loansEnabled={enabledModules.includes('loans')}
                            onOpenSuspensionDetails={openSuspensionDetails}
                        />
                    ) : activeTab === 'summary' ? (
                        <GeneralSummaryTab
                            groupConfig={groupConfig}
                            groupId={group.id}
                            cycleYear={group.cycle_year}
                        />
                    ) : showCash ? (
                        <PagosTab
                            fees={fees}
                            members={sortedMembers as any}
                            rosterMembers={group.members}
                            onOpenSuspensionDetails={openSuspensionDetails}
                            groupConfig={groupConfig}
                            groupName={group.name}
                            slug={group.slug}
                            currentTime={currentTime}
                            groupId={group.id}
                            cycleYear={group.cycle_year}
                            capitalBooks={group.capital_books === true}
                            fetchFees={fetchFees}
                            loans={loans}
                            liquidity={liquidity}
                            selectedMonthDate={selectedMonthDate}
                            navigateMonth={navigateMonth}
                            getAvatarColor={getAvatarColor}
                            setFineExplanation={setFineExplanation}
                            onChargesCreated={handleChargesCreated}
                            handleDeleteMonthlyCharges={handleDeleteMonthlyCharges}
                            setShowUnifiedConfig={setShowUnifiedConfig}
                            newDueDate={newDueDate}
                            setNewDueDate={setNewDueDate}
                            selectedDueDateTypes={selectedDueDateTypes}
                            setSelectedDueDateTypes={setSelectedDueDateTypes}
                            updatingDueDate={updatingDueDate}
                            handleUpdateDueDate={handleUpdateDueDate}
                            showEditDueDateModal={showEditDueDateModal}
                            setShowEditDueDateModal={setShowEditDueDateModal}
                            handleLoanRequest={handleLoanRequest}
                            handleRestructureSuccess={handleRestructureSuccess}
                            loanToDelete={loanToDelete}
                            setLoanToDelete={setLoanToDelete}
                            handleDeleteLoan={handleDeleteLoan}
                            loanRequests={loanRequests}
                            handleApproveLoanRequest={handleApproveLoanRequest}
                            handleRejectLoanRequest={handleRejectLoanRequest}
                        />
                    ) : activeTab === 'distribucion' ? (
                        <InterestDistributionTab
                            groupId={group.id}
                            cycleYear={group.cycle_year}
                        />
                    ) : activeTab === 'suspension' ? (
                        renderSuspension()
                    ) : null}
                    </div>
                </div>
            </div>

            {/* Modals */}
            {selectedModuleKey && (
                <ModuleConfigModal
                    isOpen={!!selectedModuleKey}
                    onClose={() => setSelectedModuleKey(null)}
                    title={MODULES[selectedModuleKey as keyof typeof MODULES].title}
                    moduleKey={selectedModuleKey}
                    schema={MODULES[selectedModuleKey as keyof typeof MODULES].schema}
                    currentConfig={groupConfig[selectedModuleKey]}
                    onSave={(key, config) => {
                        handleConfigUpdate(key, config);
                        setSelectedModuleKey(null);
                    }}
                    saving={savingConfig}
                />
            )}

            {showUnifiedConfig && (
                <UnifiedConfigModal
                    isOpen={showUnifiedConfig}
                    initialModule={initialConfigModule}
                    onClose={() => setShowUnifiedConfig(false)}
                    groupConfig={groupConfig}
                    onSave={async (updatedConfig) => {
                        if (await handleBulkConfigUpdate(updatedConfig)) setShowUnifiedConfig(false);
                    }}
                    saving={savingConfig}
                />
            )}

            <ConfirmationModal
                isOpen={!!memberToRemove}
                title="¿Eliminar Miembro?"
                message={`¿Estás seguro de que deseas eliminar a ${memberToRemove ? formatMemberName(memberToRemove) : ''} de este grupo?`}
                confirmText="Eliminar"
                onConfirm={handleRemoveMember}
                onClose={() => setMemberToRemove(null)}
                type="danger"
            />

            {showAddModal && <AddMembersModal
                isOpen={showAddModal}
                onClose={() => setShowAddModal(false)}
                onSuccess={(addedIds) => {
                    setShowAddModal(false);
                    fetchGroupDetails();
                    // Si el grupo ya tiene cuotas, se ofrecen las mismas a quien entra.
                    if (fees.length > 0 && addedIds.length > 0) setNewMemberIds(addedIds);
                }}
                groupSlug={group.slug}
                existingMemberIds={new Set(group.members.map(m => m.id))}
            />}

            {newMemberIds.length > 0 && (
                <MemberChargesModal
                    groupSlug={group.slug}
                    memberIds={newMemberIds}
                    onClose={() => setNewMemberIds([])}
                    onAssigned={fetchGroupDetails}
                />
            )}

            {fineExplanation && <FineExplanationModal
                fineExplanation={fineExplanation}
                onClose={() => setFineExplanation(null)}
                groupConfig={groupConfig}
            />}
        </div>
    );
}
