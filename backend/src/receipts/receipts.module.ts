import { Module } from '@nestjs/common';
import { DatabaseService } from '../database.service';
import { ReceiptsWebhookController } from './receipts-webhook.controller';
import { ReceiptsWebhookService } from './receipts-webhook.service';

@Module({
    controllers: [ReceiptsWebhookController],
    providers: [ReceiptsWebhookService, DatabaseService],
})
export class ReceiptsModule { }
