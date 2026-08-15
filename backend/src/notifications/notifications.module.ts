import { Module } from '@nestjs/common';
import { NotificationsController, SuspendedReminderController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationAutomationService } from './notification-automation.service';
import { NotificationQueueService } from './notification-queue.service';
import { WhatsAppService } from '../whatsapp.service';
import { TimeModule } from '../time/time.module';

@Module({
    imports: [TimeModule],
    controllers: [NotificationsController, SuspendedReminderController],
    providers: [NotificationsService, NotificationAutomationService, NotificationQueueService, WhatsAppService],
    exports: [NotificationQueueService],
})
export class NotificationsModule { }
