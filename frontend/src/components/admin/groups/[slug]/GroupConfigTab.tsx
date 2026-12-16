"use client";

import ConfigTab, { cardGridClass } from './ConfigTab';
import ResponsibilitiesSetting from './responsibilities/ResponsibilitiesSetting';
import CapitalBooksSetting from './CapitalBooksSetting';
import FailedMonthsSetting from './FailedMonthsSetting';
import WhatsappGroupSetting from './WhatsappGroupSetting';
import ReceiptAutomationSettings from './ReceiptAutomationSettings';
import { SectionLabel } from './config/brand';
import WelcomeMessageSetting from './WelcomeMessageSetting';
import BirthdaySetting from './BirthdaySetting';
import GroupChatMessagesSetting from './GroupChatMessagesSetting';
import LoanSuggestionsSetting from './LoanSuggestionsSetting';
import AdminFeePayoutSetting from './admin-fee/AdminFeePayoutSetting';
import SomaFinesSetting from './SomaFinesSetting';
import NotificationsPanel from './NotificationsPanel';
import type { GroupConfig } from '@/app/admin/groups/[slug]/types';

interface GroupConfigTabProps {
    group: {
        id: string;
        slug: string;
        cycle_year: number;
        capital_books?: boolean | null;
        capital_books_locked_since?: string | null;
        failed_months_limit?: number | string | null;
    };
    groupConfig: GroupConfig;
    onRefresh: () => void;
    setSelectedModuleKey: (key: string) => void;
    setShowUnifiedConfig: (show: boolean) => void;
}

/**
 * La pestaña Configuración completa: módulos, comprobantes, gestión y avisos. Vive en su
 * propio archivo para que la página del grupo la cargue solo cuando se abre (antes todas
 * las pestañas viajaban en un mismo bloque de JavaScript de ~1 MB).
 */
export default function GroupConfigTab({ group, groupConfig, onRefresh, setSelectedModuleKey, setShowUnifiedConfig }: GroupConfigTabProps) {
    return (
        <ConfigTab
            groupId={group.id}
            groupSlug={group.slug}
            onRefresh={onRefresh}
            groupConfig={groupConfig}
            setSelectedModuleKey={setSelectedModuleKey}
            setShowUnifiedConfig={setShowUnifiedConfig}
            capitalCard={<CapitalBooksSetting groupSlug={group.slug} enabled={group.capital_books === true}
                lockedSince={group.capital_books_locked_since} onChanged={onRefresh} />}
        >
            <section className="flex flex-col gap-3">
                <SectionLabel title="Pagos por WhatsApp" text="Cómo se registran los comprobantes y por qué grupo de WhatsApp llegan." />
                <div className={cardGridClass}>
                    <ReceiptAutomationSettings groupId={group.id} groupSlug={group.slug} onSaved={onRefresh} />
                    <WhatsappGroupSetting groupId={group.id} />
                </div>
            </section>
            {groupConfig?.adminFee?.enabled && (
                <section className="flex flex-col gap-3">
                    <SectionLabel title="Gestión" text="Cuándo y a qué cuenta pasa cada mes la cuota de gestión." />
                    <div className={cardGridClass}>
                        <AdminFeePayoutSetting groupId={group.id} />
                    </div>
                </section>
            )}
            <section className="flex flex-col gap-3">
                <SectionLabel title="Multas" text="A dónde va el dinero de las multas que se cobran." />
                <div className={cardGridClass}>
                    <SomaFinesSetting groupId={group.id} />
                </div>
            </section>
            <section className="flex flex-col gap-3">
                <SectionLabel title="Avisos y atrasos" text="Qué le escribe SOMA a cada socio y cuándo queda para suspender." />
                <div className={cardGridClass}>
                    <NotificationsPanel cycleYear={group.cycle_year} groupId={group.id} />
                    <FailedMonthsSetting groupId={group.id} limit={Number(group.failed_months_limit ?? 0)} onChanged={onRefresh} />
                    <WelcomeMessageSetting groupId={group.id} />
                    <BirthdaySetting groupId={group.id} />
                    <GroupChatMessagesSetting groupId={group.id} />
                    {group.capital_books === true && <LoanSuggestionsSetting groupId={group.id} />}
                    <ResponsibilitiesSetting groupSlug={group.slug} onChanged={onRefresh} />
                </div>
            </section>
        </ConfigTab>
    );
}
