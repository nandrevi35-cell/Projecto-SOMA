import { Module } from '@nestjs/common';
import { ChargesModule } from '../charges/charges.module';
import { DatabaseService } from '../database.service';
import { PhoneResolutionService } from './phone-resolution.service';
import { ReceiptReviewController } from './receipt-review.controller';
import { ReceiptReviewService } from './receipt-review.service';
import { ReceiptsWebhookController } from './receipts-webhook.controller';
import { ReceiptsWebhookService } from './receipts-webhook.service';
import { ReceiptsTextWebhookController } from './receipts-text-webhook.controller';
import { ReceiptsTextWebhookService } from './receipts-text-webhook.service';
import { ShadowModeService } from './shadow-mode.service';
import { AutoApplyService } from './auto-apply.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { HumanizationModule } from '../humanization/humanization.module';
import { GroupsModule } from '../groups/groups.module';

@Module({
    imports: [ChargesModule, NotificationsModule, HumanizationModule, GroupsModule],
    controllers: [ReceiptsWebhookController, ReceiptsTextWebhookController, ReceiptReviewController],
    providers: [ReceiptsWebhookService, ReceiptsTextWebhookService, PhoneResolutionService, ShadowModeService, AutoApplyService, ReceiptReviewService, DatabaseService],
    exports: [PhoneResolutionService, ShadowModeService],
})
export class ReceiptsModule { }
