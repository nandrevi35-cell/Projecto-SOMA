import { Module } from '@nestjs/common';
import { ChargesController } from './charges.controller';
import { ChargesService } from './charges.service';
import { AllocationService } from './allocation.service';
import { OcrService } from './ocr.service';
import { DatabaseService } from '../database.service';

@Module({
    controllers: [ChargesController],
    providers: [ChargesService, AllocationService, OcrService, DatabaseService],
    exports: [ChargesService, AllocationService, OcrService],
})
export class ChargesModule { }
