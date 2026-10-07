import { Module } from '@nestjs/common';
import { HumanizationController } from './humanization.controller';
import { HumanizationService } from './humanization.service';
import { MessageQueueService } from './message-queue.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
    imports: [NotificationsModule],
    controllers: [HumanizationController],
    providers: [HumanizationService, MessageQueueService],
    exports: [HumanizationService, MessageQueueService],
})
export class HumanizationModule { }
