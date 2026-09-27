"use client";

import React from 'react';
import { Banknote, ArrowLeft, Bell, CreditCard } from 'lucide-react';
import AdminSidebar from '@/components/admin/Sidebar';
import ConfirmationModal from '@/components/ui/ConfirmationModal';
import AddMembersModal from '@/components/admin/AddMembersModal';
import ModuleConfigModal from '@/components/admin/ModuleConfigModal';
import UnifiedConfigModal from '@/components/admin/UnifiedConfigModal'; // New Import
import OverviewTab from '@/components/admin/groups/[slug]/OverviewTab';
import ConfigTab from '@/components/admin/groups/[slug]/ConfigTab';
import GeneralSummaryTab from '@/components/admin/groups/[slug]/GeneralSummaryTab';
import InterestDistributionTab from '@/components/admin/groups/[slug]/InterestDistributionTab';
import ReportsTab from '@/components/admin/groups/[slug]/ReportsTab';
import PagosTab from '@/components/admin/groups/[slug]/PagosTab';
import NotificationsPanel from '@/components/admin/groups/[slug]/NotificationsPanel';
import SuspensionTab from '@/components/admin/groups/[slug]/SuspensionTab';
import GroupHeader from '@/components/admin/groups/[slug]/GroupHeader';
import FineExplanationModal from '@/components/admin/groups/[slug]/FineExplanationModal';
import { useGroupPageLogic } from './useGroupPageLogic';
import { MODULES } from './constants';

export default function GroupDetailPage() {
    const {
        // State
        group, loading, collapsed, setCollapsed,
        fees, activeTab,
        groupConfig, savingConfig,
        selectedModuleKey, setSelectedModuleKey,
        showUnifiedConfig, setShowUnifiedConfig, // New state
        memberToRemove, setMemberToRemove,
        showAddModal, setShowAddModal,
        showGenerateFeesModal, setShowGenerateFeesModal,
        showDeleteFeesModal, setShowDeleteFeesModal,
        feeSearchQuery, setFeeSearchQuery,
        selectedMonthDate, setSelectedMonthDate,
        selectedLoanMonthDate, setSelectedLoanMonthDate,
        showEditDueDateModal, setShowEditDueDateModal,
        newDueDate, setNewDueDate,
        selectedDueDateTypes, setSelectedDueDateTypes,
        updatingDueDate,
        paymentInfo, setPaymentInfo,
        fineExplanation, setFineExplanation,
        showVoucherModal, setShowVoucherModal,
        selectedVoucherMemberId, setSelectedVoucherMemberId,

        // Data & Derived
        groupGlobalSummary,
        periodData,
        sortedMembers,
        showAgasajoColumn,
        showAdminColumn,
        currentTime,
        calculateFine,
        loanChargesMonthly,
        monthlyCashFlow,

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
        handleDeleteCharge,
        handleGenerateFees,
        handleDeleteMonthlyCharges,
        handleProcessPayment,
        handleTogglePayCharge,
        handleAnalyzeVoucher,
        handleConfirmVoucher,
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

        showChargeDeleteConfirm,
        setShowChargeDeleteConfirm,
        confirmDeleteCharge,

        // Voucher Handlers
        handleViewVoucher,
        handleDeleteVoucher,
        voucherPreview,
        setVoucherPreview,

        // Loans
        loans, liquidity, loadingLoans,
        loanToDelete, setLoanToDelete,
        handleLoanRequest, handleDeleteLoan,
        handleRestructureSuccess,

        navigateMonth,
        navigateLoanMonth,
        navigateActivityMonth,
        selectedActivityMonthDate,
        router,
        searchParams,
        params
    } = useGroupPageLogic();

    if (loading) {
        return (
            <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center">
                <div className="flex flex-col items-center gap-4 animate-pulse">
                    <div className="w-12 h-12 bg-emerald-200 rounded-full" />
                    <div className="text-slate-400 font-medium">Cargando grupo...</div>
                </div>
            </div>
        );
    }

    if (!group) return <div>Group not found</div>;

    const enabledModules = group.modules_config ? Object.keys(group.modules_config).filter(k => group.modules_config[k].enabled) : [];
    const focusedMemberId = searchParams.get('member');
    const cashView = activeTab === 'notificaciones' || searchParams.get('view') === 'avisos' ? 'avisos' : 'cobros';
    const showCash = activeTab === 'pagos' || activeTab === 'notificaciones';
    const notificationsEnabled = enabledModules.includes('fees');
    const groupPath = `/admin/groups/${params.slug}`;
    const detailTab = activeTab === 'notificaciones' ? 'pagos' : activeTab;
    const detailReturnPath = `${groupPath}?tab=${detailTab}${cashView === 'avisos' && showCash ? '&view=avisos' : ''}`;
    const openSuspensionDetails = (memberId: string) => router.push(`${detailReturnPath}&member=${encodeURIComponent(memberId)}`);
    const detailReturnLabel = activeTab === 'reportes' ? 'Reportes' : showCash ? 'Caja' : 'Miembros';
    const renderNotifications = (mode: 'center' | 'settings') => (
        <NotificationsPanel
            mode={mode}
            cycleYear={group.cycle_year}
            allMembers={group.members}
            onSetNotificationMode={handleSetNotificationMode}
            onSetGroupAdmin={handleSetGroupAdmin}
            groupId={group.id}
            getAvatarColor={getAvatarColor}
            onOpenSuspensionDetails={mode === 'center' ? openSuspensionDetails : undefined}
        />
    );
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
        />
    );

    return (
        <div className="min-h-screen bg-[#f8fafc] flex font-sans">
            <AdminSidebar collapsed={collapsed} setCollapsed={setCollapsed} enabledModules={enabledModules} />

            <div className={`min-w-0 flex-1 pt-16 transition-all duration-300 lg:pt-0 ${collapsed ? 'lg:ml-[80px]' : 'lg:ml-[280px]'}`}>
                <div className="mx-auto w-full min-w-0 max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8 2xl:px-12">

                    <GroupHeader savingConfig={savingConfig} cycleYear={group.cycle_year} />

                    {/* Content */}
                    {showCash && notificationsEnabled && !focusedMemberId && <nav aria-label="Secciones de Caja" className="mb-6 flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
                        <button type="button" onClick={() => router.push(`${groupPath}?tab=pagos`)} aria-current={cashView === 'cobros' ? 'page' : undefined} className={`flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold ${cashView === 'cobros' ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}><CreditCard className="h-4 w-4" /> Cobros</button>
                        <button type="button" onClick={() => router.push(`${groupPath}?tab=pagos&view=avisos`)} aria-current={cashView === 'avisos' ? 'page' : undefined} className={`flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold ${cashView === 'avisos' ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}><Bell className="h-4 w-4" /> Avisos</button>
                    </nav>}
                    {focusedMemberId && (activeTab === 'overview' || activeTab === 'reportes' || showCash) ? (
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
                            onSetNotificationMode={handleSetNotificationMode}
                            onSetGroupAdmin={handleSetGroupAdmin}
                            notificationsEnabled={notificationsEnabled}
                        />
                    ) : activeTab === 'config' ? (
                        <div className="space-y-8">
                        <ConfigTab
                            groupConfig={groupConfig}
                            setSelectedModuleKey={setSelectedModuleKey}
                            setShowUnifiedConfig={setShowUnifiedConfig}
                        />
                        {notificationsEnabled && renderNotifications('settings')}
                        </div>

                    ) : activeTab === 'reportes' ? (
                        <ReportsTab
                            groupId={group.id}
                            cycleYear={group.cycle_year}
                            loansEnabled={enabledModules.includes('loans')}
                            onOpenSuspensionDetails={openSuspensionDetails}
                        />
                    ) : activeTab === 'summary' ? (
                        <GeneralSummaryTab
                            groupId={group.id}
                            cycleYear={group.cycle_year}
                        />
                    ) : showCash && cashView === 'cobros' ? (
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
                            fetchFees={fetchFees}
                            loans={loans}
                            liquidity={liquidity}
                            selectedMonthDate={selectedMonthDate}
                            navigateMonth={navigateMonth}
                            getAvatarColor={getAvatarColor}
                            setFineExplanation={setFineExplanation}
                            handleGenerateFees={handleGenerateFees}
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
                        />
                    ) : activeTab === 'distribucion' ? (
                        <InterestDistributionTab
                            groupId={group.id}
                            cycleYear={group.cycle_year}
                        />
                    ) : showCash && cashView === 'avisos' ? (
                        renderNotifications('center')
                    ) : activeTab === 'suspension' ? (
                        renderSuspension()
                    ) : null}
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
                    onClose={() => setShowUnifiedConfig(false)}
                    groupConfig={groupConfig}
                    onSave={(updatedConfig) => {
                        handleBulkConfigUpdate(updatedConfig);
                        setShowUnifiedConfig(false);
                    }}
                    saving={savingConfig}
                />
            )}

            <ConfirmationModal
                isOpen={!!memberToRemove}
                title="¿Eliminar Miembro?"
                message={`¿Estás seguro de que deseas eliminar a ${memberToRemove?.first_name} de este grupo?`}
                confirmText="Eliminar"
                onConfirm={handleRemoveMember}
                onClose={() => setMemberToRemove(null)}
                type="danger"
            />

            <AddMembersModal
                isOpen={showAddModal}
                onClose={() => setShowAddModal(false)}
                onSuccess={() => {
                    setShowAddModal(false);
                    fetchGroupDetails();
                }}
                groupSlug={group.slug}
                existingMemberIds={new Set(group.members.map(m => m.id))}
            />

            <FineExplanationModal
                fineExplanation={fineExplanation}
                onClose={() => setFineExplanation(null)}
                groupConfig={groupConfig}
            />
        </div>
    );
}
