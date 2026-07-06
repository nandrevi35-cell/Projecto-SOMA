import { Module } from '@nestjs/common';
import { ChargesController } from './charges.controller';
import { ChargesService } from './charges.service';
import { AllocationService } from './allocation.service';
import { DatabaseService } from '../database.service';

@Module({
    controllers: [ChargesController],
    providers: [ChargesService, AllocationService, DatabaseService],
    exports: [ChargesService, AllocationService],
})
export class ChargesModule { }
