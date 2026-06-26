export class NotificationRecipientDto {
    userId: string;
    name: string;
    phone: string;
    message: string;
    category: 'payment_reminder' | 'fine_notice' | 'custom';
    period?: string;
}

export class SendNotificationsDto {
    recipients: NotificationRecipientDto[];
    dryRun?: boolean;
}
