import { Module } from '@nestjs/common';
import { ChargesModule } from '../charges/charges.module';
import { DatabaseService } from '../database.service';
import { PhoneResolutionService } from './phone-resolution.service';
import { ReceiptsWebhookController } from './receipts-webhook.controller';
import { ReceiptsWebhookService } from './receipts-webhook.service';
import { ShadowModeService } from './shadow-mode.service';

@Module({
    imports: [ChargesModule],
    controllers: [ReceiptsWebhookController],
    providers: [ReceiptsWebhookService, PhoneResolutionService, ShadowModeService, DatabaseService],
    exports: [PhoneResolutionService, ShadowModeService],
})
export class ReceiptsModule { }
