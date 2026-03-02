import { Module } from '@nestjs/common';
import { HumanizationController } from './humanization.controller';
import { HumanizationService } from './humanization.service';
import { MessageQueueService } from './message-queue.service';
import { WhatsAppService } from '../whatsapp.service';

@Module({
    controllers: [HumanizationController],
    providers: [HumanizationService, MessageQueueService, WhatsAppService],
    exports: [HumanizationService, MessageQueueService],
})
export class HumanizationModule { }
