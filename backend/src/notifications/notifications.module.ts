import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationQueueService } from './notification-queue.service';
import { WhatsAppService } from '../whatsapp.service';
import { DatabaseService } from '../database.service';

@Module({
    controllers: [NotificationsController],
    providers: [NotificationsService, NotificationQueueService, WhatsAppService, DatabaseService],
})
export class NotificationsModule { }
