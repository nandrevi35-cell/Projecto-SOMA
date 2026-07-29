import { Module } from '@nestjs/common';
import { ChargesController } from './charges.controller';
import { ChargesService } from './charges.service';
import { ChargesReportsService } from './charges-reports.service';
import { AllocationService } from './allocation.service';
import { OcrService } from './ocr.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { HumanizationModule } from '../humanization/humanization.module';

@Module({
    imports: [NotificationsModule, HumanizationModule],
    controllers: [ChargesController],
    providers: [ChargesService, ChargesReportsService, AllocationService, OcrService],
    exports: [ChargesService, ChargesReportsService, AllocationService, OcrService],
})
export class ChargesModule { }
