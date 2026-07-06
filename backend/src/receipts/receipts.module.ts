import { Module } from '@nestjs/common';
import { ChargesModule } from '../charges/charges.module';
import { DatabaseService } from '../database.service';
import { PhoneResolutionService } from './phone-resolution.service';
import { ReceiptReviewController } from './receipt-review.controller';
import { ReceiptReviewService } from './receipt-review.service';
import { ReceiptsWebhookController } from './receipts-webhook.controller';
import { ReceiptsWebhookService } from './receipts-webhook.service';
import { ShadowModeService } from './shadow-mode.service';

@Module({
    imports: [ChargesModule],
    controllers: [ReceiptsWebhookController, ReceiptReviewController],
    providers: [ReceiptsWebhookService, PhoneResolutionService, ShadowModeService, ReceiptReviewService, DatabaseService],
    exports: [PhoneResolutionService, ShadowModeService],
})
export class ReceiptsModule { }
