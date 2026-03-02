import { Module } from '@nestjs/common';
import { ChargesController } from './charges.controller';
import { ChargesService } from './charges.service';
import { DatabaseService } from '../database.service';

@Module({
    controllers: [ChargesController],
    providers: [ChargesService, DatabaseService],
    exports: [ChargesService],
})
export class ChargesModule { }
