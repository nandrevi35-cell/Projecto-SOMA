import { Module } from '@nestjs/common';
import { NotificationsController, SuspendedReminderController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationAutomationService } from './notification-automation.service';
import { NotificationQueueService } from './notification-queue.service';
import { AdminCommandsService } from './admin-commands.service';
import { WhatsAppService } from '../whatsapp.service';
import { TimeModule } from '../time/time.module';
import { PersonalReminderService } from './personal-reminder.service';

@Module({
    imports: [TimeModule],
    controllers: [NotificationsController, SuspendedReminderController],
    providers: [NotificationsService, NotificationAutomationService, PersonalReminderService, NotificationQueueService, AdminCommandsService, WhatsAppService],
    exports: [NotificationQueueService, AdminCommandsService],
})
export class NotificationsModule { }
