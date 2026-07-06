import { Module } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { PhoneResolutionService } from './phone-resolution.service';
import { ReceiptsWebhookController } from './receipts-webhook.controller';
import { ReceiptsWebhookService } from './receipts-webhook.service';

@Module({
    controllers: [ReceiptsWebhookController],
    providers: [ReceiptsWebhookService, PhoneResolutionService, DatabaseService],
    exports: [PhoneResolutionService],
})
export class ReceiptsModule { }
