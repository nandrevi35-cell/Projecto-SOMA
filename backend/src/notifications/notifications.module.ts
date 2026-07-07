import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationAutomationService } from './notification-automation.service';
import { NotificationQueueService } from './notification-queue.service';
import { WhatsAppService } from '../whatsapp.service';
import { DatabaseService } from '../database.service';
import { TimeModule } from '../time/time.module';

@Module({
    imports: [TimeModule],
    controllers: [NotificationsController],
    providers: [NotificationsService, NotificationAutomationService, NotificationQueueService, WhatsAppService, DatabaseService],
    exports: [NotificationQueueService],
})
export class NotificationsModule { }
