import { OperationalMonitorService } from './operational-monitor.service';
import { WhatsappStatusController } from './whatsapp-status.controller';
import { Module } from '@nestjs/common';
import { NotificationsController, SuspendedReminderController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationAutomationService } from './notification-automation.service';
import { NotificationQueueService } from './notification-queue.service';
import { AdminCommandsService } from './admin-commands.service';
import { WhatsAppService } from '../whatsapp.service';
import { TimeModule } from '../time/time.module';
import { PersonalReminderService } from './personal-reminder.service';
import { BirthdayService } from './birthday.service';
import { BirthdayController } from './birthday.controller';
import { GroupChatService } from './group-chat.service';
import { GroupChatController } from './group-chat.controller';
import { AdminChannelService } from './admin-channel.service';
import { AdminChannelController } from './admin-channel.controller';

@Module({
    imports: [TimeModule],
    controllers: [NotificationsController, SuspendedReminderController, WhatsappStatusController, BirthdayController, GroupChatController, AdminChannelController],
    providers: [OperationalMonitorService, NotificationsService, NotificationAutomationService, PersonalReminderService, BirthdayService, GroupChatService, NotificationQueueService, AdminCommandsService, AdminChannelService, WhatsAppService],
    exports: [NotificationQueueService, AdminCommandsService, AdminChannelService],
})
export class NotificationsModule { }
