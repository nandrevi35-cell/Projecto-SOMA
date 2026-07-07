import { Module } from '@nestjs/common';
import { ChargesController } from './charges.controller';
import { ChargesService } from './charges.service';
import { AllocationService } from './allocation.service';
import { OcrService } from './ocr.service';
import { DatabaseService } from '../database.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { HumanizationModule } from '../humanization/humanization.module';

@Module({
    imports: [NotificationsModule, HumanizationModule],
    controllers: [ChargesController],
    providers: [ChargesService, AllocationService, OcrService, DatabaseService],
    exports: [ChargesService, AllocationService, OcrService],
})
export class ChargesModule { }
