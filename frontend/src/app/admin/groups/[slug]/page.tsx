"use client";

import React from 'react';
import { Banknote } from 'lucide-react';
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

    return (
        <div className="min-h-screen bg-[#f8fafc] flex font-sans">
            <AdminSidebar collapsed={collapsed} setCollapsed={setCollapsed} enabledModules={enabledModules} />

            <div className={`min-w-0 flex-1 pt-16 transition-all duration-300 lg:pt-0 ${collapsed ? 'lg:ml-[80px]' : 'lg:ml-[280px]'}`}>
                <div className="mx-auto w-full min-w-0 max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8 2xl:px-12">

                    <GroupHeader savingConfig={savingConfig} cycleYear={group.cycle_year} />

                    {/* Content */}
                    {activeTab === 'overview' ? (
                        <OverviewTab
                            group={group}
                            setShowAddModal={setShowAddModal}
                            setMemberToRemove={setMemberToRemove}
                            getAvatarColor={getAvatarColor}
                            calculateAge={calculateAge}
                            onAssignFamilyHead={handleAssignFamilyHead}
                            onUpdateMember={handleUpdateMember}
                        />
                    ) : activeTab === 'config' ? (
                        <ConfigTab
                            groupConfig={groupConfig}
                            setSelectedModuleKey={setSelectedModuleKey}
                            setShowUnifiedConfig={setShowUnifiedConfig}
                        />

                    ) : activeTab === 'reportes' ? (
                        <ReportsTab
                            groupId={group.id}
                            cycleYear={group.cycle_year}
                            loansEnabled={enabledModules.includes('loans')}
                        />
                    ) : activeTab === 'summary' ? (
                        <GeneralSummaryTab
                            groupId={group.id}
                            cycleYear={group.cycle_year}
                        />
                    ) : activeTab === 'pagos' ? (
                        <PagosTab
                            fees={fees}
                            members={sortedMembers as any}
                            rosterMembers={group.members}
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
                    ) : activeTab === 'notificaciones' ? (
                        <NotificationsPanel
                            cycleYear={group.cycle_year}
                            allMembers={group.members}
                            onSetNotificationMode={handleSetNotificationMode}
                            onSetGroupAdmin={handleSetGroupAdmin}
                            groupId={group.id}
                            getAvatarColor={getAvatarColor}
                        />
                    ) : activeTab === 'suspension' ? (
                        <SuspensionTab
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
