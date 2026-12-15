import { Module } from '@nestjs/common';
import { ChargesModule } from '../charges/charges.module';
import { PhoneResolutionService } from './phone-resolution.service';
import { ReceiptReviewController } from './receipt-review.controller';
import { ReceiptReviewService } from './receipt-review.service';
import { ReceiptsWebhookController } from './receipts-webhook.controller';
import { ReceiptsWebhookService } from './receipts-webhook.service';
import { ReceiptsTextWebhookController } from './receipts-text-webhook.controller';
import { ReceiptsTextWebhookService } from './receipts-text-webhook.service';
import { ShadowModeService } from './shadow-mode.service';
import { AutoApplyService } from './auto-apply.service';
import { ReceiptGroupChoiceService } from './receipt-group-choice.service';
import { LoanInquiryService } from './loan-inquiry.service';
import { InboundRecoveryService } from './inbound-recovery.service';
import { WhatsAppService } from '../whatsapp.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { HumanizationModule } from '../humanization/humanization.module';
import { GroupsModule } from '../groups/groups.module';
import { ExtraSavingsModule } from '../capital/extra-savings.module';
import { LoanSuggestionsModule } from '../loan-suggestions/loan-suggestions.module';

@Module({
    imports: [ChargesModule, NotificationsModule, HumanizationModule, GroupsModule, ExtraSavingsModule, LoanSuggestionsModule],
    controllers: [ReceiptsWebhookController, ReceiptsTextWebhookController, ReceiptReviewController],
    providers: [ReceiptsWebhookService, ReceiptsTextWebhookService, PhoneResolutionService, ShadowModeService, AutoApplyService, ReceiptReviewService, ReceiptGroupChoiceService, LoanInquiryService, InboundRecoveryService, WhatsAppService],
    exports: [PhoneResolutionService, ShadowModeService],
})
export class ReceiptsModule { }
